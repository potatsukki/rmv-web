import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REVENUE_GROUP_BY, revenueChartPoints,
  type RevenueReportData, type RevenueReportRow,
} from '@/lib/revenue-report';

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
  // Custom From/To ranges (the Quick Range buttons were removed 2026-12-05), each ending on Fri Dec 4, 2026.
  describe.each([
    { label: 'Single day', dateFrom: '2026-12-04' },
    { label: 'Monday to today', dateFrom: '2026-11-30' },
    { label: 'Month to date', dateFrom: '2026-12-01' },
    { label: 'Year to date', dateFrom: '2026-01-01' },
  ])('$label revenue graph', ({ dateFrom }) => {
    it.each(REVENUE_GROUP_BY)('renders the graph grouped by %s', (groupBy) => {
      const today = '2026-12-04';
      const key = { day: today, week: 'week:2026-11-30', month: '2026-12', year: '2026' }[groupBy];
      const group = { ...report.groups[1]!, key };
      const data = {
        ...report, dateFrom, dateTo: today, groupBy, groups: [group],
        totals: { ...group.totals, byMethod: [{ method: 'gcash', amount: 1000, count: 1 }] }, rowCount: 1,
      };
      expect(render({ data })).toContain('recharts-responsive-container');
      expect(revenueChartPoints(data).filter((point) => point.count > 0))
        .toEqual([expect.objectContaining({ key, total: 1000, count: 1 })]);
    });
  });

  it('opens on Dec 1 to today (Manila), Daily, with From/To hidden behind Custom (2026-12-05)', () => {
    const html = render({ data: report });
    expect(mocks.overview).toHaveBeenCalledWith({ dateFrom: '2026-12-01', dateTo: '2026-12-04', groupBy: 'day' }, true);

    const group = html.match(/<div role="group" aria-labelledby="revenue-group-by"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
    expect([...group.matchAll(/aria-pressed="(true|false)"[^>]*>([^<]+)</g)].map(([, pressed, label]) => `${label}:${pressed}`))
      .toEqual(['Daily:true', 'Weekly:false', 'Monthly:false', 'Yearly:false']);
    for (const old of ['Day', 'Week', 'Month', 'Year']) expect(group).not.toContain(`>${old}<`);

    // Custom sits beside the grouping buttons, closed: no From/To on load.
    expect(html).toMatch(/<button type="button" aria-expanded="false" aria-controls="revenue-custom-range"[^>]*>[\s\S]*?Custom/);
    expect(group).not.toContain('Custom');
    for (const gone of ['id="revenue-custom-range"', 'id="revenue-date-from"', 'id="revenue-date-to"', 'type="date"']) expect(html).not.toContain(gone);

    // The report heading still names the active range while the inputs are hidden.
    expect(html).toContain('12/01/2026 - 12/04/2026 · Group By: Day');
    for (const gone of ['Quick range', 'Today', 'This Week', 'This Month', 'This Year']) expect(html).not.toContain(`>${gone}<`);
    expect(html).not.toContain('aria-label="Quick range"');
  });

  it('saves the PDF only when the screen shows the selected dates and grouping (2026-12-05)', () => {
    const saveButton = (html: string) => html.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Save as PDF<\/button>/)?.[0] ?? '';
    expect(saveButton(render({ data: report }))).toContain('Save as PDF');
    expect(saveButton(render({ data: report }))).not.toContain('disabled=""');
    // Still showing the previous report (new grouping or range on its way, or its refresh failed).
    expect(saveButton(render({ data: { ...report, groupBy: 'month' }, isFetching: true }))).toContain('disabled=""');
    expect(saveButton(render({ data: { ...report, dateFrom: '2026-11-01' }, isError: true }))).toContain('disabled=""');
    expect(saveButton(render({ isLoading: true }))).toContain('disabled=""');
  });

  it('shows the totals by type and method', () => {
    const html = render({ data: report });
    expect(html).toContain('₱8,700.00');
    expect(html).toContain('3 payments · 12/01/2026 - 12/04/2026');
    expect(html).toContain('QR Ph');
  });

  it('has no Shop Drawing column; an old Shop Drawing payment counts under Project Payment (2026-12-04)', () => {
    const html = render({ data: report });
    const text = (fragment: string) => fragment.replace(/<[^>]+>/g, '|').split('|').map((part) => part.trim()).filter(Boolean);

    const byTypeCard = html.match(/By type<\/p><dl[^>]*>([\s\S]*?)<\/dl>/)?.[1] ?? '';
    expect(text(byTypeCard)).toEqual(['Project Payment', '₱7,000.00', 'Ocular Fee', '₱1,700.00']);

    const header = html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/)?.[1] ?? '';
    expect(text(header)).toEqual(['Date', 'OR No.', 'Customer', 'Project ID', 'Payment For', 'Method', 'Project Payment', 'Ocular Fee', 'Total Rev.']);

    // The old row keeps its "Shop Drawing — …" text; its amount sits in Project Payment.
    const tableRows = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? [];
    const shopDrawingRow = tableRows.find((tableRow) => tableRow.includes('Shop Drawing — Railings Project')) ?? '';
    expect(text(shopDrawingRow).slice(-3)).toEqual(['1,000.00', '0.00', '1,000.00']);
    const groupTotals = tableRows.find((tableRow) => tableRow.includes('Friday, December 4, 2026 Totals')) ?? '';
    expect(text(groupTotals).slice(-3)).toEqual(['1,000.00', '0.00', '1,000.00']);
    const grandTotal = tableRows.find((tableRow) => tableRow.includes('Grand Total')) ?? '';
    expect(text(grandTotal).slice(-3)).toEqual(['7,000.00', '1,700.00', '8,700.00']);
  });

  it('shows no "Revision Fee" type tag on a mobile card; its Payment For still names it (2026-12-05)', () => {
    const revision = row('p-revision', '2026-12-03T05:00:00.000Z', {
      type: 'revision_fee', amount: 500, description: 'Revision Fee — Kitchen Counter', receiptNumber: 'RMV-2026-00013',
    });
    const withRevision = { ...report, groups: [{ ...report.groups[0]!, rows: [revision] }] };
    const html = render({ data: withRevision });
    const card = html.match(/<div class="space-y-1 px-4 py-3">([\s\S]*?RMV-2026-00013[\s\S]*?)<\/div><\/div>/)?.[1] ?? '';
    expect(card).toContain('Revision Fee — Kitchen Counter');
    expect(card).toContain('OR RMV-2026-00013');
    expect(card).not.toContain('<span>Revision Fee</span>');
    // Other rows keep their tag.
    expect(render({ data: report })).toContain('<span>Ocular Fee</span>');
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
    expect(html).toContain('recharts-responsive-container');
    expect(revenueChartPoints(emptyReport).map((point) => point.total)).toEqual([0, 0, 0, 0]);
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
