import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  roles: ['cashier'] as string[],
  paymentStages: vi.fn(),
}));
const { loaded } = vi.hoisted(() => ({ loaded: (data: unknown) => () => ({ data, isLoading: false }) }));

vi.mock('@/stores/theme.store', () => ({ useThemeStore: () => ({ resolvedTheme: 'dark' }) }));
vi.mock('@/stores/auth.store', () => ({ useAuthStore: () => ({ user: { roles: mocks.roles } }) }));
vi.mock('../visit-reports/VisitReportsListPage', () => ({ VisitReportsListPage: () => null }));
vi.mock('./RevenueReportPage', () => ({ RevenueReportPage: () => <section>REVENUE-REPORT-TAB</section> }));
vi.mock('@/hooks/useReports', () => ({
  useProjectPipelineReport: loaded([]),
  usePaymentStageReport: mocks.paymentStages,
  useWorkloadReport: loaded([]),
  useConversionReport: loaded(undefined),
  useDashboardSummary: loaded({ revenueThisMonth: 70750.75, paymentsThisMonth: 4, activeProjects: 3 }),
}));

import { ReportsPage } from './ReportsPage';

const stageGroups = [
  { key: 'paid', count: 110, amount: 2_450_000 },
  { key: 'for_verification', count: 1, amount: 25_000 },
  { key: 'due_now', count: 2, amount: 47_000 },
  { key: 'overdue', count: 3, amount: 58_601 },
  { key: 'declined', count: 0, amount: 0 },
  { key: 'not_yet_due', count: 0, amount: 0 },
];

function render(paymentStages: unknown, path = '/reports') {
  mocks.paymentStages.mockReturnValue({ data: paymentStages, isLoading: false });
  // React separates neighbouring text with <!-- -->; drop it so the text reads as on screen.
  return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><ReportsPage /></MemoryRouter>).replace(/<!-- -->/g, '');
}

const TAB_LABELS = /<button type="button" class="([^"]*)">(Analytics Dashboard|Revenue Report|Visit Reports)<\/button>/g;
// The active tab is gold (QA 2026-12-05): gold text + gold underline, as the sidebar's active item.
const isActiveTab = (classes: string) => classes.includes('border-[#f5b400]') && classes.includes('text-[#ffd36b]');
const tabs = (html: string) => [...html.matchAll(TAB_LABELS)].map((match) => (isActiveTab(match[1]!) ? `[${match[2]}]` : match[2]));
const stages = { byStatus: [], stageGroups: [], overdueAfterDays: 3, amountsReceivable: 0, totalPlans: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.roles = ['cashier'];
});

describe('ReportsPage', () => {
  it('no longer shows the Revenue graph; it lives on the Revenue Report (2026-12-04)', () => {
    const html = render({ byStatus: [], stageGroups, overdueAfterDays: 3, amountsReceivable: 130601, totalPlans: 77 });
    expect(html).toContain('Total Payments');
    // 2026-12-05: both cards = the Revenue Report's own total and count for this month (not all-time).
    // Centavos like the Revenue Report's Total revenue (not rounded to ₱70,751).
    expect(html).toContain('₱70,750.75');
    expect(html).toContain('>4<');
    expect(html).toContain('Verified payments this month');
    expect(html).toContain('This month · same as the Revenue Report');
    expect(html).not.toContain('>132<');
    expect(html).not.toContain('Review incoming verified payments');
    expect(html).not.toContain('No revenue data available');
  });
});

describe('Payment Stages card (2026-12-04)', () => {
  it('shows the chart for the Cashier, with the overdue rule from Settings in the description', () => {
    const html = render({ byStatus: [], stageGroups, overdueAfterDays: 3, amountsReceivable: 130601, totalPlans: 77 });
    expect(mocks.paymentStages).toHaveBeenCalledWith(true);
    expect(html).toContain('Payment Stages');
    expect(html).toContain('Payment plan stages of active projects. Overdue = still unpaid 3 days after it became due.');
    expect(html).not.toContain('No payment data.');
    expect(html).not.toContain('overdue balances');
  });

  it('shows the same card to the Admin, following a 7-day grace period', () => {
    mocks.roles = ['admin'];
    const html = render({ byStatus: [], stageGroups, overdueAfterDays: 7, amountsReceivable: 130601, totalPlans: 77 });
    expect(mocks.paymentStages).toHaveBeenCalledWith(true);
    expect(html).toContain('Overdue = still unpaid 7 days after it became due.');
    expect(html).not.toContain('No payment data.');
  });

  it('says "No payment data." when every group is empty, or when an old server sends no groups', () => {
    const empty = stageGroups.map((group) => ({ ...group, count: 0, amount: 0 }));
    expect(render({ byStatus: [], stageGroups: empty, overdueAfterDays: 3, amountsReceivable: 0, totalPlans: 0 })).toContain('No payment data.');
    expect(render({ byStatus: [{ status: 'verified', count: 4 }], stageGroups: null, overdueAfterDays: 3, amountsReceivable: 0, totalPlans: 4 }))
      .toContain('No payment data.');
  });

  it('is not shown to the Engineer, and nothing is fetched for it', () => {
    mocks.roles = ['engineer'];
    const html = render(undefined);
    expect(mocks.paymentStages).toHaveBeenCalledWith(false);
    expect(html).not.toContain('Payment Stages');
    expect(html).not.toContain('No payment data.');
  });
});

describe('Revenue Report tab (moved from the sidebar, 2026-12-04)', () => {
  it('sits next to Analytics Dashboard for the Cashier', () => {
    const html = render(stages);
    expect(tabs(html)).toEqual(['[Analytics Dashboard]', 'Revenue Report']);
    expect(html).not.toContain('REVENUE-REPORT-TAB');
  });

  it('sits between Analytics Dashboard and Visit Reports for the Admin', () => {
    mocks.roles = ['admin'];
    expect(tabs(render(stages))).toEqual(['[Analytics Dashboard]', 'Revenue Report', 'Visit Reports']);
  });

  it('marks only the active tab gold, no cyan (QA 2026-12-05)', () => {
    mocks.roles = ['admin'];
    const html = render(stages);
    const classes = [...html.matchAll(TAB_LABELS)].map((match) => match[1]!);
    expect(classes.map(isActiveTab)).toEqual([true, false, false]);
    expect(classes.some((value) => value.includes('cyan'))).toBe(false);
  });

  it('is not offered to the Engineer', () => {
    mocks.roles = ['engineer'];
    expect(tabs(render(undefined))).toEqual(['[Analytics Dashboard]', 'Visit Reports']);
    expect(render(undefined, '/reports/revenue')).not.toContain('REVENUE-REPORT-TAB');
  });

  it('opens on /reports/revenue (bookmarks, Ctrl+K) with only the Revenue Report showing', () => {
    for (const roles of [['cashier'], ['admin']]) {
      mocks.roles = roles;
      const html = render(stages, '/reports/revenue');
      expect(tabs(html)[1]).toBe('[Revenue Report]');
      expect(tabs(html)[0]).toBe('Analytics Dashboard');
      expect(html).toContain('REVENUE-REPORT-TAB');
      expect(html).not.toContain('Total Payments');
      expect(html).not.toContain('Payment Stages');
    }
  });
});
