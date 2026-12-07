import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@/lib/constants';

const { auth, countQuery, reviewQuery, requests, todaySchedule } = vi.hoisted(() => ({
  auth: { user: { _id: 'staff-1', firstName: 'Test', roles: ['engineer'] } },
  countQuery: { data: { items: [{ _id: 'first-project' }], total: 173 } as { items: { _id: string }[]; total: number } | undefined, isLoading: false, isError: false },
  reviewQuery: { data: { items: [{ _id: 'review-project' }], total: 1 } as { items: { _id: string }[]; total: number } | undefined, isLoading: false, isError: false },
  requests: [] as { params: Record<string, string>; options: { live?: boolean; enabled?: boolean } }[],
  todaySchedule: { items: [] as { _id: string }[], loaded: true, enabledCalls: [] as boolean[], scopeCalls: [] as (string | undefined)[] },
}));

vi.mock('@/stores/auth.store', () => ({ useAuthStore: () => auth }));
vi.mock('@/hooks/useReports', () => ({
  useDashboardSummary: () => ({ data: { activeProjects: 18, fabricationInProgress: 7, pendingBlueprints: 7, totalAppointmentsToday: 9, cashToReceive: 23, discrepanciesToReview: 4, pendingVisitReports: 14 }, isLoading: false, isError: false }),
  useAuditLogs: () => ({ data: { items: [] }, isLoading: false }),
}));
vi.mock('@/hooks/useAppointments', () => ({
  useTodaySchedule: (enabled: boolean, scope?: string) => {
    todaySchedule.enabledCalls.push(enabled);
    todaySchedule.scopeCalls.push(scope);
    return { items: todaySchedule.items, data: todaySchedule.loaded ? { items: todaySchedule.items } : undefined };
  },
}));
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: () => ({ data: { items: [] }, isLoading: false }) }));
vi.mock('@/hooks/useProjects', () => ({
  useProjects: (params: Record<string, string>, options = {}) => {
    requests.push({ params, options });
    if (params.stage === 'design') return countQuery;
    if (params.stage === 'review') return reviewQuery;
    return { data: { items: [] }, isLoading: false };
  },
}));

import { DashboardPage } from './DashboardPage';

function renderDashboard() {
  return renderToStaticMarkup(<MemoryRouter><DashboardPage /></MemoryRouter>);
}

function designCard(html: string) {
  return html.match(/<a\b[^>]*href="\/projects\?stage=design"[^>]*>[\s\S]*?<\/a>/)?.[0];
}

beforeEach(() => {
  auth.user.roles = [Role.ENGINEER];
  countQuery.data = { items: [{ _id: 'first-project' }], total: 173 };
  countQuery.isLoading = false;
  countQuery.isError = false;
  reviewQuery.data = { items: [{ _id: 'review-project' }], total: 1 };
  reviewQuery.isLoading = false;
  reviewQuery.isError = false;
  requests.length = 0;
  todaySchedule.items = [];
  todaySchedule.loaded = true;
  todaySchedule.enabledCalls.length = 0;
  todaySchedule.scopeCalls.length = 0;
});

describe('Engineer Pending Review count and destination', () => {
  function reviewCard() {
    return renderDashboard().match(/<a\b[^>]*href="\/projects\?stage=review"[^>]*>[\s\S]*?<\/a>/)?.[0];
  }

  it('counts the visible For Review projects instead of the unrelated seven blueprint records', () => {
    const card = reviewCard();
    expect(card).toContain('Pending Review');
    expect(card).toContain('>1</div>');
    expect(card).not.toContain('>7</div>');
    expect(requests).toContainEqual({ params: { stage: 'review', limit: '1' }, options: { live: true, enabled: true } });
  });

  it('uses the full review total rather than the size of a page', () => {
    reviewQuery.data = { items: [{ _id: 'first-review' }], total: 128 };
    expect(reviewCard()).toContain('>128</div>');
  });

  it('shows zero when the For Review list is empty', () => {
    reviewQuery.data = { items: [], total: 0 };
    expect(reviewCard()).toContain('>0</div>');
  });

  it('shows an unknown count while review totals have not loaded', () => {
    reviewQuery.data = undefined;
    reviewQuery.isLoading = true;
    expect(reviewCard()).toContain('>\u2014</div>');
  });
});

describe('Dashboard Design / Blueprint count', () => {
  it.each([Role.ENGINEER, Role.SALES_STAFF, Role.ADMIN])('shows the complete matching total and filtered link for %s', (role) => {
    auth.user.roles = [role];
    const card = designCard(renderDashboard());
    expect(card).toBeDefined();
    expect(card).toContain('Design / Blueprint');
    expect(card).toContain('>173</div>');
    expect(requests).toContainEqual({ params: { stage: 'design', limit: '1' }, options: { live: true, enabled: true } });
  });

  it('shows zero when no visible projects are in the design stage', () => {
    countQuery.data = { items: [], total: 0 };
    expect(designCard(renderDashboard())).toContain('>0</div>');
  });

  it.each(['loading', 'error'])('does not report a false zero while the count is %s', (state) => {
    countQuery.data = undefined;
    countQuery.isLoading = state === 'loading';
    countQuery.isError = state === 'error';
    const card = designCard(renderDashboard());
    expect(card).toContain('>\u2014</div>');
    expect(card).not.toContain('>0</div>');
  });

  it.each([Role.CUSTOMER, Role.APPOINTMENT_AGENT, Role.CASHIER, Role.FABRICATION_STAFF])('keeps the card and count request inactive for %s', (role) => {
    auth.user.roles = [role];
    expect(designCard(renderDashboard())).toBeUndefined();
    expect(requests).toContainEqual({ params: { stage: 'design', limit: '1' }, options: { live: true, enabled: false } });
  });
});

describe('Cash to Receive / Pending Turnover card', () => {
  function cashCard(html: string) {
    return html.split('<a ').slice(1)
      .map((chunk) => chunk.slice(0, chunk.indexOf('</a>')))
      .find((card) => card.includes('href="/payments?tab=cash-collections&amp;status=collected"'));
  }

  it.each([Role.CASHIER, Role.ADMIN])('%s: counts collected cash to receive and opens the same filtered Cash Collections list', (role) => {
    auth.user.roles = [role];
    const html = renderDashboard();
    const card = cashCard(html);
    expect(card).toContain('Cash to Receive');
    expect(card).toContain('>23</div>');
    expect(html).not.toContain('Pending Cash<');
  });

  it("Sales Staff: shows their own collections awaiting turnover", () => {
    auth.user.roles = [Role.SALES_STAFF];
    const html = renderDashboard();
    const card = cashCard(html);
    expect(card).toContain('Pending Turnover');
    expect(card).toContain('>23</div>');
    expect(card).not.toContain('Cash to Receive');
    expect(html).not.toContain('Pending Cash<');
  });

  it.each([Role.ENGINEER, Role.APPOINTMENT_AGENT, Role.CUSTOMER, Role.FABRICATION_STAFF])('has no cash card for %s', (role) => {
    auth.user.roles = [role];
    expect(cashCard(renderDashboard())).toBeUndefined();
  });
});

describe('Admin Discrepancies to Review card', () => {
  function discrepancyCard(html: string) {
    return html.split('<a ').slice(1)
      .map((chunk) => chunk.slice(0, chunk.indexOf('</a>')))
      .find((card) => card.includes('href="/payments?tab=cash-collections&amp;discrepancy=unresolved"'));
  }

  it('counts unresolved discrepancies and opens the same Unresolved list in Cash Collections', () => {
    auth.user.roles = [Role.ADMIN];
    const card = discrepancyCard(renderDashboard());
    expect(card).toContain('Discrepancies to Review');
    expect(card).toContain('>4</div>');
  });

  it.each([Role.CASHIER, Role.SALES_STAFF, Role.ENGINEER])('is admin only (not for %s)', (role) => {
    auth.user.roles = [role];
    expect(discrepancyCard(renderDashboard())).toBeUndefined();
  });
});

describe("Today's Schedule card", () => {
  /** The dashboard link with this exact href that holds the Today's Schedule card. */
  function todayCard(html: string, href: string) {
    return html.split('<a ').slice(1)
      .map((chunk) => chunk.slice(0, chunk.indexOf('</a>')))
      .find((card) => card.includes(`href="${href}"`) && card.includes('Today&#x27;s Schedule'));
  }

  it("opens the Sales Staff Today's Schedule page and counts the same Appointed rows", () => {
    auth.user.roles = [Role.SALES_STAFF];
    todaySchedule.items = [{ _id: 'office-9am' }, { _id: 'ocular-10am' }];
    const card = todayCard(renderDashboard(), '/appointments/today');
    expect(card).toBeDefined();
    expect(card).toContain('>2</div>');
    expect(card).not.toContain('>9</div>');
    expect(todaySchedule.enabledCalls).toContain(true);
  });

  it('shows a dash, not a false zero, until the Sales Staff list has loaded', () => {
    auth.user.roles = [Role.SALES_STAFF];
    todaySchedule.loaded = false;
    expect(todayCard(renderDashboard(), '/appointments/today')).toContain('>—</div>');
  });

  it("Sales Staff list asks for the staff member's own visits", () => {
    auth.user.roles = [Role.SALES_STAFF];
    renderDashboard();
    expect(todaySchedule.scopeCalls).toContain('mine');
    expect(todaySchedule.scopeCalls).not.toContain('all');
  });

  // User request 2026-11-29: Admin opens every sales staff's Appointed visits today.
  it("Admin: counts every sales staff's Appointed visits and opens the Today's Schedule page", () => {
    auth.user.roles = [Role.ADMIN];
    todaySchedule.items = [{ _id: 'kendl-9am' }, { _id: 'darwin-10am' }, { _id: 'kendl-1pm' }];
    const html = renderDashboard();
    const card = todayCard(html, '/appointments/today');
    expect(card).toContain('>3</div>');
    expect(card).not.toContain('>9</div>');
    expect(todayCard(html, '/appointments')).toBeUndefined();
    expect(todaySchedule.enabledCalls).toContain(true);
    expect(todaySchedule.scopeCalls).toContain('all');
  });

  it('Admin: shows a dash, not a false zero, until the list has loaded', () => {
    auth.user.roles = [Role.ADMIN];
    todaySchedule.loaded = false;
    expect(todayCard(renderDashboard(), '/appointments/today')).toContain('>—</div>');
  });

  it('keeps the Appointment Agent card on the server count and the Appointments page', () => {
    auth.user.roles = [Role.APPOINTMENT_AGENT];
    const html = renderDashboard();
    expect(todayCard(html, '/appointments/today')).toBeUndefined();
    expect(todayCard(html, '/appointments')).toContain('>9</div>');
    expect(todaySchedule.enabledCalls.every((enabled) => !enabled)).toBe(true);
  });
});

// QA 2026-11-30: the card said 14 but opened the consultation-only Appointments list (9).
describe('Sales Staff Pending Reports card', () => {
  function pendingCard(html: string) {
    return html.split('<a ').slice(1)
      .map((chunk) => chunk.slice(0, chunk.indexOf('</a>')))
      .find((card) => card.includes('Pending Reports'));
  }

  it('opens My Pending Reports (consultation + ocular), the list with the same total', () => {
    auth.user.roles = [Role.SALES_STAFF];
    const card = pendingCard(renderDashboard());
    expect(card).toContain('href="/visit-reports/pending"');
    expect(card).toContain('>14</div>');
    expect(card).not.toContain('reportStatus=draft');
  });

  it.each([Role.ENGINEER, Role.ADMIN, Role.CASHIER])('is not shown to %s', (role) => {
    auth.user.roles = [role];
    expect(pendingCard(renderDashboard())).toBeUndefined();
  });
});
