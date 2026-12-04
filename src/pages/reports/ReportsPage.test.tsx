import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

const { loaded } = vi.hoisted(() => ({ loaded: (data: unknown) => () => ({ data, isLoading: false }) }));

vi.mock('@/stores/theme.store', () => ({ useThemeStore: () => ({ resolvedTheme: 'dark' }) }));
vi.mock('@/stores/auth.store', () => ({ useAuthStore: () => ({ user: { roles: ['cashier'] } }) }));
vi.mock('../visit-reports/VisitReportsListPage', () => ({ VisitReportsListPage: () => null }));
vi.mock('@/hooks/useReports', () => ({
  useRevenueReport: loaded({ items: [{ label: '2026-12', total: 128147 }], totalPayments: 132 }),
  useProjectPipelineReport: loaded([]),
  usePaymentStageReport: loaded({ byStatus: [], amountsReceivable: 130601, totalPlans: 77 }),
  useWorkloadReport: loaded([]),
  useConversionReport: loaded(undefined),
  useDashboardSummary: loaded({ revenueThisMonth: 128147, activeProjects: 3 }),
}));

import { ReportsPage } from './ReportsPage';

describe('ReportsPage', () => {
  it('no longer shows the Revenue graph; it lives on the Revenue Report (2026-12-04)', () => {
    const html = renderToStaticMarkup(<MemoryRouter><ReportsPage /></MemoryRouter>).replace(/<!-- -->/g, '');
    expect(html).toContain('Total Payments');
    expect(html).toContain('>132<');
    expect(html).not.toContain('Review incoming verified payments');
    expect(html).not.toContain('No revenue data available');
  });
});
