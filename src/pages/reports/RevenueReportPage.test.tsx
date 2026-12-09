import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REVENUE_GROUP_BY, REVENUE_RANGES, REVENUE_RANGE_LABELS, revenueChartPoints, revenueDefaultRange, revenueRangeParams, sameRevenueParams,
  type RevenueReportData, type RevenueReportRow,
} from '@/lib/revenue-report';

const mocks = vi.hoisted(() => ({ overview: vi.fn(), preview: vi.fn() }));

vi.mock('@/stores/theme.store', () => ({ useThemeStore: () => ({ resolvedTheme: 'light' }) }));
vi.mock('@/lib/server-clock', () => ({ serverNow: () => new Date('2026-12-04T07:00:00.000Z') }));
vi.mock('@/hooks/useReports', () => ({
  useRevenueReportOverview: mocks.overview,
  previewRevenueReportPdf: mocks.preview,
}));

import { RevenueReportPage, RevenueReportView, revenueHourTickInterval } from './RevenueReportPage';

const row = (id: string, receivedAt: string, extra: Partial<RevenueReportRow> = {}): RevenueReportRow => ({
  id, source: 'payment', receivedAt, day: receivedAt.slice(0, 10), customerName: 'Lindsay Tredes', type: 'project_payment',
  description: 'Down Payment — Railings Project', method: 'cash', amount: 6000, ...extra,
});
const byType = (project: number, design: number, ocular: number) => ({ project_payment: project, design_fee: design, revision_fee: 0, ocular_fee: ocular });

const report: RevenueReportData = {
  today: '2026-12-04',
  dateFrom: '2026-11-28',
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
      key: '2026-12-04', label: 'Friday, December 4, 2026', dateFrom: '2026-12-04', dateTo: '2026-12-04', toDate: true,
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

/** The generated report (shown after Generate Report). */
function renderView(data: RevenueReportData) {
  return renderToStaticMarkup(<MemoryRouter><RevenueReportView report={data} isDark={false} /></MemoryRouter>).replace(/<!-- -->/g, '');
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
      expect(renderView(data)).toContain('recharts-responsive-container');
      expect(revenueChartPoints(data).filter((point) => point.count > 0))
        .toEqual([expect.objectContaining({ key, total: 1000, count: 1 })]);
    });
  });

  // QA Issue #2 (2026-12-07): Period + Generate Report; nothing on screen until Generate Report.
  it('opens with Daily (today, by hour), no Group By, Generate Report, no report and Export PDF disabled', () => {
    // Even a cached report for this selection stays hidden until Generate Report.
    const html = render({ data: report });
    expect(mocks.overview).toHaveBeenCalledWith({ dateFrom: '2026-12-04', dateTo: '2026-12-04', groupBy: 'hour', interval: 'day' }, false);

    const trigger = (id: string) => html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>[\\s\\S]*?</button>`))?.[0] ?? '';
    // 2026-12-07 night: the label is "Report Interval" (was "Period"); the intervals are groupings, not exact lengths.
    expect(html).toMatch(/<label[^>]*for="revenue-range"[^>]*>Report Interval<\/label>/);
    expect(html).toContain('Choose a Report Interval, then click Generate Report.');
    expect(html).toContain('Choose a Report Interval (12/04/2026, 12:00 AM - 11:59 PM) and click');
    expect(html).not.toMatch(/>Period<|Choose a Period/);
    expect(trigger('revenue-range')).toContain('role="combobox"');
    expect(trigger('revenue-range').replace(/<[^>]+>/g, '')).toBe('Daily');
    // 2026-12-07 (QA: "alisin na yung group by"): the Period sets the grouping; no Group By dropdown.
    expect(html).not.toContain('revenue-group-by');
    expect(html).not.toContain('Group By (Graph)');
    expect(html).toContain('Generate Report');
    expect(html).not.toContain('Quick Range');

    // From/To only with Custom.
    for (const gone of ['id="revenue-custom-range"', 'id="revenue-date-from"', 'id="revenue-date-to"', 'type="date"']) expect(html).not.toContain(gone);

    // No report yet: no cards, graph, table or report Date range line.
    expect(html).toContain('No report yet.');
    for (const gone of ['Total revenue', 'Daily revenue', 'recharts-responsive-container', 'Verified Payments', 'id="revenue-selected-range"', 'Group By: Day']) {
      expect(html).not.toContain(gone);
    }
    const exportButton = html.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Export PDF<\/button>/)?.[0] ?? '';
    expect(exportButton).toContain('disabled=""');
    expect(html).not.toContain('Preview PDF');
  });

  it('the interval sets the dates and the grouping; Custom keeps the dates, by day (2026-12-08)', () => {
    expect(REVENUE_RANGES.map((range) => REVENUE_RANGE_LABELS[range])).toEqual(['Daily', 'Weekly', 'Monthly', 'Yearly', 'Custom']);
    const today = '2026-12-08';
    const selected = { dateFrom: '2026-11-01', dateTo: '2026-11-30', groupBy: 'week' as const };
    expect(REVENUE_GROUP_BY.map((range) => revenueRangeParams(range, selected, today))).toEqual([
      { dateFrom: today, dateTo: today, groupBy: 'hour', interval: 'day' },
      { dateFrom: '2026-12-06', dateTo: today, groupBy: 'day', interval: 'week' },
      { dateFrom: '2026-12-01', dateTo: today, groupBy: 'day', interval: 'month' },
      { dateFrom: '2026-01-01', dateTo: today, groupBy: 'month', interval: 'year' },
    ]);
    for (const range of REVENUE_GROUP_BY) expect(revenueRangeParams(range, selected, today)).toMatchObject(revenueDefaultRange(range, today));
    // Custom after any interval keeps the dates, by day.
    for (const groupBy of ['hour', ...REVENUE_GROUP_BY] as const) {
      expect(revenueRangeParams('custom', { ...selected, groupBy }, today)).toEqual({ ...selected, groupBy: 'day', interval: 'custom' });
    }
    expect(sameRevenueParams(selected, { ...selected })).toBe(true);
    expect(sameRevenueParams(selected, { ...selected, groupBy: 'day' })).toBe(false);
    expect(sameRevenueParams({ ...selected, interval: 'week' }, { ...selected, interval: 'custom' })).toBe(false);
  });

  it('Weekly: "Sun to Sat" beside the dates, Week-to-date revenue and the "through" note (2026-12-08)', () => {
    const weekly: RevenueReportData = {
      ...report, today: '2026-12-04', dateFrom: '2026-11-29', dateTo: '2026-12-04', groupBy: 'day', interval: 'week',
      cutoffAt: '2026-12-04T07:00:00.000Z',
    };
    const html = renderView(weekly);
    expect(html).toMatch(/id="revenue-selected-range"[^>]*>Date range: <span[^>]*>11\/29\/2026 - 12\/04\/2026 · Sun to Sat · up to now<\/span>/);
    expect(html).toMatch(/id="revenue-total-label"[^>]*>Week-to-date revenue<\/p>/);
    expect(html).toContain('Verified payments received, 11/29/2026 - 12/04/2026 · Sun to Sat, by day.');
    expect(html).toContain('id="revenue-chart-note"');
    expect(html).toContain('Revenue through 3:00 PM (Philippine time).');
    // Ends today: short "· up to now" after the dates (keeps counting), no badge; a past range has none.
    expect(html).toMatch(/Date range: <span[^>]*>11\/29\/2026 - 12\/04\/2026 · Sun to Sat · up to now<\/span>/);
    expect(html).not.toContain('revenue-live');
    expect(renderView({ ...weekly, today: '2026-12-08' })).not.toContain('up to now');
    // Monthly and Daily: no week label; their own totals.
    const monthly = renderView({ ...weekly, dateFrom: '2026-12-01', interval: 'month' });
    expect(monthly).not.toContain('Sun to Sat');
    expect(monthly).toMatch(/Month-to-date revenue<\/p>/);
    const daily = renderView({ ...weekly, dateFrom: '2026-12-04', groupBy: 'hour', interval: 'day' });
    expect(daily).toMatch(/Daily revenue<\/p>/);
    expect(daily).toContain('Verified payments received, 12/04/2026, 12:00 AM - 11:59 PM, by hour.');
  });

  it('the report view takes every date from the one generated report', () => {
    const html = renderView({ ...report, dateFrom: '2026-01-01', dateTo: '2026-12-04', groupBy: 'month' });
    expect(html).toMatch(/id="revenue-selected-range"[^>]*>Date range: <span[^>]*>01\/01\/2026 - 12\/04\/2026<\/span>/);
    expect(html).toContain('3 payments · 01/01/2026 - 12/04/2026');
    expect(html).toContain('Verified payments received, 01/01/2026 - 12/04/2026, by month.');
    expect(html).toContain('01/01/2026 - 12/04/2026 · Group By: Month');
    expect(html).not.toContain('11/28/2026');
  });

  it('shows a one-day report by hour in the graph, the table still by day (2026-12-07)', () => {
    const html = renderView({ ...report, dateFrom: '2026-12-04', dateTo: '2026-12-04', groupBy: 'day', groups: [report.groups[1]!] });
    expect(html).toContain('Verified payments received, 12/04/2026, 12:00 AM - 11:59 PM, by hour.');
    expect(html).toContain('12/04/2026, 12:00 AM - 11:59 PM · Group By: Day');
    expect(renderView({ ...report, groupBy: 'day' })).toContain('by day.');
  });

  it('Custom: no "by day" or "by hour" after the dates in the graph subtitle; the table heading keeps its Group By (2026-12-09 late)', () => {
    const custom = renderView({ ...report, dateFrom: '2026-01-01', dateTo: '2026-12-04', groupBy: 'day', interval: 'custom' });
    expect(custom).toContain('Verified payments received, 01/01/2026 - 12/04/2026.');
    expect(custom).not.toContain('by day.');
    expect(custom).toContain('01/01/2026 - 12/04/2026 · Group By: Day');
    const oneDay = renderView({ ...report, dateFrom: '2026-12-04', dateTo: '2026-12-04', groupBy: 'day', interval: 'custom', groups: [report.groups[1]!] });
    expect(oneDay).toContain('Verified payments received, 12/04/2026, 12:00 AM - 11:59 PM.');
    expect(oneDay).not.toContain('by hour.');
    // The other intervals keep it.
    expect(renderView({ ...report, dateFrom: '2026-12-01', dateTo: '2026-12-04', groupBy: 'day', interval: 'month' })).toContain('by day.');
  });
  // 2026-12-08: only Weekly gets P0 days from the server; the graph hides empty days on every other interval.
  it('lists the newest period first without a To Date badge and shows Weekly P0 days', () => {
    const zero = { revenue: 0, count: 0, byType: byType(0, 0, 0) };
    const [dec1, dec4] = report.groups;
    const days = [
      dec1!,
      { key: '2026-12-02', label: 'Wednesday, December 2, 2026', dateFrom: '2026-12-02', dateTo: '2026-12-02', totals: zero, rows: [] },
      { key: '2026-12-03', label: 'Thursday, December 3, 2026', dateFrom: '2026-12-03', dateTo: '2026-12-03', totals: zero, rows: [] },
      dec4!,
    ];
    const html = renderView({ ...report, groups: days, interval: 'week' });
    const table = html.match(/<table[\s\S]*<\/table>/)?.[0] ?? '';
    const order = [...table.matchAll(/(\w+day, December \d, 2026)(?: \(To Date\))? Totals \((\d+) payments?\)/g)].map(([, label, count]) => `${label}:${count}`);
    expect(order).toEqual([
      'Friday, December 4, 2026:1', 'Thursday, December 3, 2026:0', 'Wednesday, December 2, 2026:0', 'Tuesday, December 1, 2026:2',
    ]);
    expect(table).toContain('Friday, December 4, 2026 (To Date) Totals (1 payment)');
    expect(html).not.toContain('>To Date</span>');
    expect(table.match(/No verified payments\./g)).toHaveLength(2);
    // The graph still runs oldest to newest, the running day says To Date.
    expect(revenueChartPoints({ ...report, dateFrom: '2026-12-01', groups: days, interval: 'week' }).map((point) => [point.key, point.total, point.title])).toEqual([
      ['2026-12-01', 7700, 'Tuesday, December 1, 2026'], ['2026-12-02', 0, 'Wednesday, December 2, 2026'],
      ['2026-12-03', 0, 'Thursday, December 3, 2026'], ['2026-12-04', 1000, 'Friday, December 4, 2026 (To Date)'],
      ['2026-12-05', 0, 'Saturday, December 5, 2026'], // upcoming: label only (runs to Saturday)
    ]);
    // Monthly (QA Errol 12/9): every day, ₱0 ones too; the days after today are upcoming (label only).
    const monthly = revenueChartPoints({ ...report, dateFrom: '2026-12-01', groups: days, interval: 'month' });
    expect(monthly.slice(0, 5).map((point) => [point.label, point.total, Boolean(point.upcoming)])).toEqual([
      ['1', 7700, false], ['2', 0, false], ['3', 0, false], ['4', 1000, false], ['5', 0, true],
    ]);
    expect([monthly.length, monthly.at(-1)?.label]).toEqual([31, '31']);
  });

  // QA Errol 12/9: the cards back above the graph like the first layout, "By Method" removed.
  it('shows the total and By Type cards above the graph, no By Method card', () => {
    const html = renderView(report);
    expect(html).toContain('₱8,700.00');
    expect(html).toContain('3 payments · 11/28/2026 - 12/04/2026');
    expect(html).not.toMatch(/By method/i);
    expect(html).toContain('<div class="grid gap-3 md:grid-cols-2">');
    expect(html).not.toContain('17rem');
    expect(html.indexOf('id="revenue-total-label"')).toBeLessThan(html.indexOf('By type'));
    expect(html.indexOf('By type')).toBeLessThan(html.indexOf('Verified payments received'));
    // The payment methods still show in the table rows.
    expect(html).toContain('QR Ph');
  });

  it('has no Shop Drawing column; an old Shop Drawing payment counts under Project Payment (2026-12-04)', () => {
    const html = renderView(report);
    const text = (fragment: string) => fragment.replace(/<[^>]+>/g, '|').split('|').map((part) => part.trim()).filter(Boolean);

    const byTypeCard = html.match(/By type<\/p><dl[^>]*>([\s\S]*?)<\/dl>/)?.[1] ?? '';
    expect(text(byTypeCard)).toEqual(['Project Payment', '₱7,000.00', 'Ocular Fee', '₱1,700.00']);

    const header = html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/)?.[1] ?? '';
    expect(text(header)).toEqual(['Date', 'OR No.', 'Customer', 'Project ID', 'Payment For', 'Method', 'Project Payment', 'Ocular Fee', 'Total Rev.']);

    // The old row keeps its "Shop Drawing — …" text; its amount sits in Project Payment.
    const tableRows = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? [];
    const shopDrawingRow = tableRows.find((tableRow) => tableRow.includes('Shop Drawing — Railings Project')) ?? '';
    expect(text(shopDrawingRow).slice(-3)).toEqual(['1,000.00', '0.00', '1,000.00']);
    const groupTotals = tableRows.find((tableRow) => tableRow.includes('Friday, December 4, 2026 (To Date) Totals')) ?? '';
    expect(text(groupTotals).slice(-3)).toEqual(['1,000.00', '0.00', '1,000.00']);
    const grandTotal = tableRows.find((tableRow) => tableRow.includes('Grand Total')) ?? '';
    expect(text(grandTotal).slice(-3)).toEqual(['7,000.00', '1,700.00', '8,700.00']);
  });

  it('shows no "Revision Fee" type tag on a mobile card; its Payment For still names it (2026-12-05)', () => {
    const revision = row('p-revision', '2026-12-03T05:00:00.000Z', {
      type: 'revision_fee', amount: 500, description: 'Revision Fee — Kitchen Counter', receiptNumber: 'RMV-2026-00013',
    });
    const withRevision = { ...report, groups: [{ ...report.groups[0]!, rows: [revision] }] };
    const html = renderView(withRevision);
    const card = html.match(/<div class="space-y-1 px-4 py-3">([\s\S]*?RMV-2026-00013[\s\S]*?)<\/div><\/div>/)?.[1] ?? '';
    expect(card).toContain('Revision Fee — Kitchen Counter');
    expect(card).toContain('OR RMV-2026-00013');
    expect(card).not.toContain('<span>Revision Fee</span>');
    // Other rows keep their tag.
    expect(renderView(report)).toContain('<span>Ocular Fee</span>');
  });

  it('lists the payments like the PDF: gray bar, group headers, rows, Totals and Grand Total', () => {
    const html = renderView(report);
    expect(html).toContain('Verified Payments');
    expect(html).toContain('11/28/2026 - 12/04/2026 · Group By: Day');
    expect(html).toContain('Tuesday, December 1, 2026 Totals (2 payments)');
    expect(html).toContain('Friday, December 4, 2026 (To Date) Totals (1 payment)');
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

  it('keeps the ₱0 graph and says "No revenue for this date range." when no payment came in (2026-12-09)', () => {
    for (const interval of ['day', 'week', 'month', 'year', 'custom'] as const) {
      const html = renderView({ ...emptyReport, interval });
      expect(html).toContain('recharts-responsive-container');
      expect(html).toContain('id="revenue-chart-empty"');
      expect(html).toContain('id="revenue-table-empty"');
      expect(html.match(/No revenue for this date range\./g)).toHaveLength(2);
      expect(html).not.toContain('Grand Total');
      expect(html).toMatch(/<p id="revenue-total-label"[^>]*>[^<]+<\/p><p[^>]*>₱0\.00<\/p><p[^>]*>0 payments · /);
    }
    const emptyWeek = revenueChartPoints({ ...emptyReport, interval: 'week' });
    expect(emptyWeek.length).toBeGreaterThan(0);
    expect(emptyWeek.every((point) => point.total === 0 && point.count === 0)).toBe(true);
  });

  it('notes when the list was cut but the totals were not', () => {
    const html = renderView({ ...report, rowCount: 3, rowLimitReached: true, totals: { ...report.totals, count: 5001 } });
    expect(html).toContain('Showing the latest 3 of 5,001 payments. The totals include every payment.');
  });

  it('a failed load before any report keeps the filters (no full-page error before Generate Report)', () => {
    const html = render({ isError: true });
    expect(html).toContain('id="revenue-range"');
    expect(html).toContain('No report yet.');
  });

  it('Daily hour labels: every hour when they fit, else every 2 hours, never uneven (2026-12-09)', () => {
    expect(revenueHourTickInterval(57)).toBe(0);
    expect(revenueHourTickInterval(44)).toBe(0);
    expect(revenueHourTickInterval(43)).toBe(1);
    expect(revenueHourTickInterval(12)).toBe(1);
  });
});
