import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RevenueReportData, RevenueReportRow } from '@/lib/revenue-report';

const mocks = vi.hoisted(() => ({ overview: vi.fn(), download: vi.fn() }));

vi.mock('@/stores/theme.store', () => ({ useThemeStore: () => ({ resolvedTheme: 'light' }) }));
vi.mock('@/lib/server-clock', () => ({ serverNow: () => new Date('2026-12-04T07:00:00.000Z') }));
vi.mock('@/hooks/useReports', () => ({
  useRevenueReportOverview: mocks.overview,
  downloadRevenueReportPdf: mocks.download,
}));

import { RevenueReportPage } from './RevenueReportPage';

const row = (id: string, receivedAt: string, extra: Partial<RevenueReportRow> = {}): RevenueReportRow => ({
  id, source: 'payment', receivedAt, day: receivedAt.slice(0, 10), customerName: 'Lindsay Tredes', type: 'project_payment',
  description: 'Down Payment — Railings Project', method: 'cash', amount: 6000, ...extra,
});
const byType = (project: number, design: number, ocular: number) => ({ project_payment: project, design_fee: design, revision_fee: 0, ocular_fee: ocular });

const report: RevenueReportData = {
  dateFrom: '2026-12-01',
  dateTo: '2026-12-04',
  groupBy: 'day',
  totals: {
    revenue: 8700, count: 3, byType: byType(6000, 1000, 1700),
    byMethod: [{ method: 'cash', amount: 6000, count: 1 }, { method: 'qrph', amount: 1700, count: 1 }, { method: 'gcash', amount: 1000, count: 1 }],
  },
  groups: [
    {
      key: '2026-12-01', label: 'Tuesday, December 1, 2026', dateFrom: '2026-12-01', dateTo: '2026-12-01',
      totals: { revenue: 7700, count: 2, byType: byType(6000, 0, 1700) },
      rows: [
        row('p-stage', '2026-12-01T02:00:00.000Z', { receiptNumber: 'RMV-2026-00010', projectId: 'project-1', projectNumber: 'PRJ-2026-00095' }),
        row('appt-1', '2026-12-01T07:15:00.000Z', {
          source: 'appointment', type: 'ocular_fee', method: 'qrph', amount: 1700, customerName: 'Ivy Cruz',
          appointmentId: 'appt-1', appointmentNumber: 'APT-20261128-0004', description: 'Ocular Fee — railings',
        }),
      ],
    },
    {
      key: '2026-12-04', label: 'Friday, December 4, 2026', dateFrom: '2026-12-04', dateTo: '2026-12-04',
      totals: { revenue: 1000, count: 1, byType: byType(0, 1000, 0) },
      rows: [row('p-design', '2026-12-03T16:30:00.000Z', { type: 'design_fee', method: 'gcash', amount: 1000, description: 'Shop Drawing — Railings Project', projectId: 'project-1', projectNumber: 'PRJ-2026-00095' })],
    },
  ],
  rowCount: 3,
  rowLimitReached: false,
};

const emptyReport: RevenueReportData = {
  ...report, groups: [], rowCount: 0, totals: { revenue: 0, count: 0, byType: byType(0, 0, 0), byMethod: [] },
};

function render(state: Record<string, unknown>) {
  mocks.overview.mockReturnValue({ data: undefined, isLoading: false, isError: false, isFetching: false, refetch: vi.fn(), ...state });
  // React separates neighbouring text with <!-- -->; drop it so the text reads as on screen.
  return renderToStaticMarkup(<MemoryRouter><RevenueReportPage /></MemoryRouter>).replace(/<!-- -->/g, '');
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('RevenueReportPage', () => {
  it('opens on This Month (Dec 1 to today, Manila) grouped by Day', () => {
    const html = render({ data: report });
    expect(mocks.overview).toHaveBeenCalledWith({ dateFrom: '2026-12-01', dateTo: '2026-12-04', groupBy: 'day' }, true);
    expect(html).toContain('value="2026-12-01"');
    expect(html).toContain('value="2026-12-04"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>This Month</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Day</);
    expect(html).toContain('Save as PDF');
  });

  it('shows the totals by type and method', () => {
    const html = render({ data: report });
    expect(html).toContain('₱8,700.00');
    expect(html).toContain('3 payments · 12/01/2026 - 12/04/2026');
    expect(html).toContain('QR Ph');
    expect(html).toContain('Shop Drawing');
  });

  it('lists the payments like the PDF: gray bar, group headers, rows, Totals and Grand Total', () => {
    const html = render({ data: report });
    expect(html).toContain('Verified Payments');
    expect(html).toContain('12/01/2026 - 12/04/2026 · Group By: Day');
    expect(html).toContain('Tuesday, December 1, 2026 Totals (2 payments)');
    expect(html).toContain('Friday, December 4, 2026 Totals (1 payment)');
    expect(html).toContain('Grand Total (3 payments)');
    expect(html).toContain('RMV-2026-00010');
    expect(html).toContain('href="/projects/project-1"');
    expect(html).toContain('href="/appointments/appt-1"');
    expect(html).toContain('7,700.00');
    expect(html).toContain('8,700.00');
    // Received 12:30 AM on Dec 4 in Manila, though the UTC date is Dec 3.
    expect(html).toContain('12/04/2026');
    expect(html).toContain('12:30 AM');
  });

  it('says so when no payment came in', () => {
    const html = render({ data: emptyReport });
    expect(html).toContain('No verified payments from 12/01/2026 to 12/04/2026.');
    expect(html).not.toContain('Grand Total');
  });

  it('notes when the list was cut but the totals were not', () => {
    const html = render({ data: { ...report, rowCount: 3, rowLimitReached: true, totals: { ...report.totals, count: 5001 } } });
    expect(html).toContain('Showing the first 3 of 5,001 payments. The totals include every payment.');
  });

  it('shows loading placeholders, then an error with a retry', () => {
    expect(render({ isLoading: true })).not.toContain('Verified Payments');
    expect(render({ isError: true })).toContain('Failed to load the revenue report');
  });
});
