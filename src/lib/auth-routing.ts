import { Role } from '@/lib/constants';
import { normalizeAuthContinuationPath } from '@/lib/auth-session';

interface RouteRule {
  pattern: RegExp;
  allowedRoles: Role[] | null;
}

const PROTECTED_ROUTE_RULES: RouteRule[] = [
  { pattern: /^\/dashboard\/?$/i, allowedRoles: null },
  { pattern: /^\/notifications\/?$/i, allowedRoles: null },
  { pattern: /^\/help(?:\/.*)?\/?$/i, allowedRoles: null },
  { pattern: /^\/account(?:\/.*)?$/i, allowedRoles: null },
  { pattern: /^\/profile\/?$/i, allowedRoles: null },
  { pattern: /^\/change-password\/?$/i, allowedRoles: null },
  { pattern: /^\/appointments\/create-for-customer\/?$/i, allowedRoles: [Role.APPOINTMENT_AGENT, Role.SALES_STAFF] },
  { pattern: /^\/appointments\/book\/?$/i, allowedRoles: [Role.CUSTOMER] },
  { pattern: /^\/appointments\/[^/]+\/pay-ocular-fee\/?$/i, allowedRoles: [Role.CUSTOMER] },
  { pattern: /^\/appointments\/[^/]+\/site-details\/?$/i, allowedRoles: [Role.CUSTOMER] },
  { pattern: /^\/appointments\/[^/]+\/?$/i, allowedRoles: [Role.CUSTOMER, Role.APPOINTMENT_AGENT, Role.SALES_STAFF, Role.CASHIER, Role.ADMIN] },
  { pattern: /^\/appointments\/?$/i, allowedRoles: [Role.CUSTOMER, Role.APPOINTMENT_AGENT, Role.SALES_STAFF, Role.CASHIER, Role.ADMIN] },
  { pattern: /^\/ocular-fee-queue\/?$/i, allowedRoles: [Role.CASHIER, Role.ADMIN] },
  { pattern: /^\/projects\/create\/?$/i, allowedRoles: [Role.SALES_STAFF, Role.ADMIN] },
  {
    pattern: /^\/projects(?:\/[^/]+(?:\/(?:blueprint|payments|fabrication))?)?\/?$/i,
    allowedRoles: [Role.CUSTOMER, Role.SALES_STAFF, Role.ENGINEER, Role.FABRICATION_STAFF, Role.ADMIN],
  },
  { pattern: /^\/visit-reports(?:\/[^/]+)?\/?$/i, allowedRoles: [Role.SALES_STAFF, Role.ENGINEER, Role.ADMIN] },
  { pattern: /^\/payments\/?$/i, allowedRoles: [Role.CUSTOMER, Role.CASHIER, Role.SALES_STAFF, Role.ADMIN] },
  { pattern: /^\/cashier-queue\/?$/i, allowedRoles: [Role.CASHIER, Role.ADMIN] },


  { pattern: /^\/cash\/?$/i, allowedRoles: [Role.SALES_STAFF, Role.CASHIER, Role.ADMIN] },
  { pattern: /^\/reports\/?$/i, allowedRoles: [Role.CASHIER, Role.ADMIN] },
  { pattern: /^\/reports\/revenue\/?$/i, allowedRoles: [Role.CASHIER, Role.ADMIN] },
  { pattern: /^\/users\/?$/i, allowedRoles: [Role.ADMIN] },
  { pattern: /^\/settings\/?$/i, allowedRoles: [Role.ADMIN] },
  { pattern: /^\/slot-management\/?$/i, allowedRoles: [Role.ADMIN, Role.APPOINTMENT_AGENT] },
];

const LOGIN_EXCLUDED_PATHS = new Set([
  '/',
  '/login',
  '/register',
  '/verify-otp',
  '/verify-2fa',
  '/forgot-password',
  '/reset-password',
  '/complete-profile',
  '/privacy',
  '/terms',
  '/unauthorized',
]);

export function getDefaultAuthenticatedPath(): string {
  return '/dashboard';
}

export function canAccessPath(pathname: string, roles: Role[]): boolean {
  const safePath = normalizeAuthContinuationPath(pathname);
  if (!safePath) return false;

  const normalizedPath = safePath.split(/[?#]/)[0] || '/dashboard';
  const matchingRule = PROTECTED_ROUTE_RULES.find((rule) => rule.pattern.test(normalizedPath));

  if (!matchingRule) {
    return false;
  }

  if (!matchingRule.allowedRoles) {
    return true;
  }

  return roles.some((role) => matchingRule.allowedRoles?.includes(role));
}

/** Signed in but not allowed to self-book (staff): public booking buttons send them to the dashboard. */
export function isStaffViewer(roles?: Role[] | null): boolean {
  return Boolean(roles?.length) && !canAccessPath('/appointments/book', roles ?? []);
}

export function resolvePostLoginPath(pathname: string | null | undefined, roles: Role[]) {
  if (!pathname) {
    return { path: getDefaultAuthenticatedPath(), redirectReason: null as string | null };
  }

  const safePath = normalizeAuthContinuationPath(pathname);
  if (!safePath) {
    return { path: getDefaultAuthenticatedPath(), redirectReason: null as string | null };
  }

  const normalizedPath = safePath.split(/[?#]/)[0] || '/';
  if (LOGIN_EXCLUDED_PATHS.has(normalizedPath)) {
    return { path: getDefaultAuthenticatedPath(), redirectReason: null as string | null };
  }

  if (canAccessPath(safePath, roles)) {
    return { path: safePath, redirectReason: null as string | null };
  }

  return {
    path: getDefaultAuthenticatedPath(),
    redirectReason:
      'You were redirected to your dashboard because the previous page is not available for this account.',
  };
}
