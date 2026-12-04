import { describe, expect, it } from 'vitest';
import { Role } from '@/lib/constants';
import { normalizeAuthContinuationPath } from '@/lib/auth-session';
import { canAccessPath, getDefaultAuthenticatedPath, isStaffViewer, resolvePostLoginPath } from '@/lib/auth-routing';

describe('auth routing guards', () => {
  it('reserves project creation for sales staff and administrators while retaining project visibility', () => {
    expect(canAccessPath('/projects/create', [Role.SALES_STAFF])).toBe(true);
    expect(canAccessPath('/projects/create?customerId=customer-123', [Role.ADMIN])).toBe(true);
    for (const role of [Role.CUSTOMER, Role.ENGINEER, Role.FABRICATION_STAFF]) {
      expect(canAccessPath('/projects/project-123', [role])).toBe(true);
      expect(canAccessPath('/projects/create', [role])).toBe(false);
    }
    expect(canAccessPath('/projects/create', [Role.APPOINTMENT_AGENT])).toBe(false);
    expect(canAccessPath('/projects/create', [Role.CASHIER])).toBe(false);
  });

  it('allows a role to keep an allowed protected route after login', () => {
    expect(resolvePostLoginPath('/appointments/create-for-customer', [Role.APPOINTMENT_AGENT])).toEqual({
      path: '/appointments/create-for-customer',
      redirectReason: null,
    });
    expect(resolvePostLoginPath('/appointments/create-for-customer', [Role.SALES_STAFF])).toEqual({
      path: '/appointments/create-for-customer',
      redirectReason: null,
    });
  });

  it('redirects role-exclusive routes to dashboard when the new role cannot access them', () => {
    expect(resolvePostLoginPath('/appointments/create-for-customer', [Role.CUSTOMER])).toEqual({
      path: getDefaultAuthenticatedPath(),
      redirectReason:
        'You were redirected to your dashboard because the previous page is not available for this account.',
    });
  });

  it('treats unknown protected paths as unsafe and redirects to dashboard', () => {
    expect(resolvePostLoginPath('/admin/legacy-secret', [Role.ADMIN]).path).toBe('/dashboard');
  });

  it('allows authenticated shared routes for all signed-in roles', () => {
    expect(canAccessPath('/dashboard', [Role.CUSTOMER])).toBe(true);
    expect(canAccessPath('/account/security', [Role.ENGINEER])).toBe(true);
  });

  it('restricts customer self-booking pages to customers only', () => {
    expect(canAccessPath('/appointments/book', [Role.CUSTOMER])).toBe(true);
    expect(canAccessPath('/appointments/book', [Role.SALES_STAFF])).toBe(false);
    expect(canAccessPath('/appointments/book', [Role.APPOINTMENT_AGENT])).toBe(false);
  });

  it('treats signed-in users who cannot self-book as staff viewers', () => {
    for (const role of [Role.APPOINTMENT_AGENT, Role.SALES_STAFF, Role.ENGINEER, Role.CASHIER, Role.FABRICATION_STAFF, Role.ADMIN]) {
      expect(isStaffViewer([role])).toBe(true);
    }
    expect(isStaffViewer([Role.CUSTOMER])).toBe(false);
    expect(isStaffViewer([Role.CUSTOMER, Role.SALES_STAFF])).toBe(false);
  });

  it('does not treat guests as staff viewers', () => {
    expect(isStaffViewer(undefined)).toBe(false);
    expect(isStaffViewer(null)).toBe(false);
    expect(isStaffViewer([])).toBe(false);
  });

  it('restricts customer site-detail follow-up pages to customers only', () => {
    expect(canAccessPath('/appointments/appointment-123/site-details', [Role.CUSTOMER])).toBe(true);
    expect(canAccessPath('/appointments/appointment-123/site-details', [Role.SALES_STAFF])).toBe(false);
    expect(resolvePostLoginPath('/appointments/appointment-123/site-details?step=location', [Role.CUSTOMER])).toEqual({
      path: '/appointments/appointment-123/site-details?step=location',
      redirectReason: null,
    });
  });

  it('preserves a complete safe booking URL for a customer', () => {
    const bookingPath = '/appointments/book?serviceType=railings&designId=balcony-rail&design=Balcony+Rail#review';

    expect(resolvePostLoginPath(bookingPath, [Role.CUSTOMER])).toEqual({
      path: bookingPath,
      redirectReason: null,
    });
    expect(canAccessPath(bookingPath, [Role.CUSTOMER])).toBe(true);
  });

  it('builds a continuation from a router location without losing search or hash', () => {
    expect(normalizeAuthContinuationPath({
      pathname: '/appointments/book',
      search: '?serviceType=gates&design=Swing+Gate',
      hash: '#schedule',
    })).toBe('/appointments/book?serviceType=gates&design=Swing+Gate#schedule');
  });

  it('rejects external, scheme-relative, encoded-backslash, and malformed continuations', () => {
    expect(normalizeAuthContinuationPath('https://example.com/appointments/book')).toBeNull();
    expect(normalizeAuthContinuationPath('//example.com/appointments/book')).toBeNull();
    expect(normalizeAuthContinuationPath('/%5C%5Cexample.com/appointments/book')).toBeNull();
    expect(normalizeAuthContinuationPath('/appointments/book%ZZ')).toBeNull();
    expect(resolvePostLoginPath('//example.com/appointments/book', [Role.CUSTOMER]).path).toBe('/dashboard');
  });

  it('keeps public or auth pages from being used as post-login redirects', () => {
    expect(resolvePostLoginPath('/login', [Role.ADMIN])).toEqual({
      path: '/dashboard',
      redirectReason: null,
    });
  });

  it('opens the Revenue Report for cashiers and admins only (2026-12-04)', () => {
    expect(canAccessPath('/reports/revenue', [Role.CASHIER])).toBe(true);
    expect(canAccessPath('/reports/revenue', [Role.ADMIN])).toBe(true);
    for (const role of [Role.CUSTOMER, Role.APPOINTMENT_AGENT, Role.SALES_STAFF, Role.ENGINEER, Role.FABRICATION_STAFF]) {
      expect(canAccessPath('/reports/revenue', [role])).toBe(false);
    }
    expect(resolvePostLoginPath('/reports/revenue', [Role.CASHIER]).path).toBe('/reports/revenue');
    expect(resolvePostLoginPath('/reports/revenue', [Role.ENGINEER]).path).toBe('/dashboard');
  });
});
