import { describe, expect, it } from 'vitest';
import {
  REVENUE_AMOUNT_COLUMNS, REVENUE_GROUP_BY, REVENUE_GROUP_BY_BUTTON_LABELS, REVENUE_GROUP_BY_LABELS, REVENUE_PERIOD_GROUP_BY,
  REVENUE_RANGES, isRevenueHourlyChart, revenueHourlyPoints, defaultRevenueReportParams, revenueDefaultRange, formatReceivedAt, formatReportAmount, formatReportDay, formatReportRange, isReportDay,
  paymentCount, revenueAxisFormatter, revenueChartPoints, revenueColumnRowAmount, revenueColumnTotal, revenuePeriods,
  revenueRangeProblem, revenueReportFileName, reportDayToDate, dateToReportDay,
  type RevenueReportData, type RevenueReportGroup,
} from './revenue-report';
import { manilaToday } from './delivery-schedule';

// Revenue Report (2026-12-04). Today in these tests is Friday, Dec 4, 2026; the week runs Mon Nov 30 to Sun Dec 6.

const TODAY = '2026-12-31';

describe('date range', () => {
  it('names the Periods Daily/Weekly/Monthly/Yearly; Group By, the heading and PDF use Day/Week/Month/Year', () => {
    expect(REVENUE_GROUP_BY.map((groupBy) => REVENUE_GROUP_BY_BUTTON_LABELS[groupBy])).toEqual(['Daily', 'Weekly', 'Monthly', 'Yearly']);
    expect(REVENUE_GROUP_BY.map((groupBy) => REVENUE_GROUP_BY_LABELS[groupBy])).toEqual(['Day', 'Week', 'Month', 'Year']);
  });

  // User spec (2026-12-07 evening): calendar periods, the current one to date. Today is Mon Dec 7, 2026.
  it('gives each Period its dates, ending today, one graph point per day, week, month or year', () => {
    const today = '2026-12-07';
    const labels = (period: 'day' | 'week' | 'month' | 'year', day = today) => {
      const groupBy = REVENUE_PERIOD_GROUP_BY[period];
      return revenueChartPoints({
        ...revenueDefaultRange(period, day), groupBy, groups: [], rowCount: 0, rowLimitReached: false,
        totals: { revenue: 0, count: 0, byType: { project_payment: 0, design_fee: 0, revision_fee: 0, ocular_fee: 0 }, byMethod: [] },
      }).map((point) => point.label);
    };
    expect(REVENUE_GROUP_BY.map((period) => revenueDefaultRange(period, today))).toEqual([
      { dateFrom: '2026-12-01', dateTo: today },
      { dateFrom: '2026-11-16', dateTo: today },
      { dateFrom: '2026-01-01', dateTo: today },
      { dateFrom: '2022-01-01', dateTo: today },
    ]);
    expect(labels('day')).toEqual(['Dec 1', 'Dec 2', 'Dec 3', 'Dec 4', 'Dec 5', 'Dec 6', 'Dec 7']);
    expect(labels('week')).toEqual(['Nov 16-22', 'Nov 23-29', 'Nov 30-Dec 6', 'Dec 7']);
    expect(labels('month')).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(labels('year')).toEqual(['2022', '2023', '2024', '2025', '2026']);
    expect(defaultRevenueReportParams(today)).toEqual({ dateFrom: '2026-12-01', dateTo: today, groupBy: 'day' });

    // Sunday -> Monday: the week of Sun Dec 6 is still Nov 30-Dec 6; Monday starts a new one.
    expect(revenueDefaultRange('week', '2026-12-06')).toEqual({ dateFrom: '2026-11-09', dateTo: '2026-12-06' });
    expect(labels('week', '2026-12-06')).toEqual(['Nov 9-15', 'Nov 16-22', 'Nov 23-29', 'Nov 30-Dec 6']);
    // Midnight in Manila (4 PM UTC) is what turns Sunday into Monday.
    expect(revenueDefaultRange('week', manilaToday(new Date('2026-12-06T15:59:59.000Z'))).dateFrom).toBe('2026-11-09');
    expect(revenueDefaultRange('week', manilaToday(new Date('2026-12-06T16:00:00.000Z'))).dateFrom).toBe('2026-11-16');

    // Month-end: the 31st (no such day in most months) and the 1st, leap February included.
    expect(revenueDefaultRange('month', '2026-08-31').dateFrom).toBe('2025-09-01');
    expect(revenueDefaultRange('month', '2026-09-01').dateFrom).toBe('2025-10-01');
    expect(revenueDefaultRange('month', '2028-02-29').dateFrom).toBe('2027-03-01');
    for (const day of ['2026-08-31', '2026-09-01', '2028-02-29']) expect(labels('month', day)).toHaveLength(12);
  });

  // 2026-12-07 (user spec): Daily by day, Weekly by week, Monthly by month, Yearly by year, Custom by day.
  it('fixes the grouping of every Period, Custom included (no Group By to choose)', () => {
    expect(REVENUE_RANGES.map((range) => [range, REVENUE_PERIOD_GROUP_BY[range]])).toEqual([
      ['day', 'day'], ['week', 'week'], ['month', 'month'], ['year', 'year'], ['custom', 'day'],
    ]);
  });

  // 2026-12-07 : a one-day report's graph shows its 24 Manila hours.
  it('splits a one-day report into its 24 Manila hours for the graph', () => {
    const pay = (id: string, receivedAt: string, amount: number) => ({
      id, source: 'payment' as const, receivedAt, day: '2026-12-07', customerName: 'Ivy Cruz', type: 'project_payment' as const,
      description: 'Down Payment', method: 'cash', amount,
    });
    const day = {
      dateFrom: '2026-12-07', dateTo: '2026-12-07', groupBy: 'day' as const,
      groups: [{
        key: '2026-12-07', label: 'Monday, December 7, 2026', dateFrom: '2026-12-07', dateTo: '2026-12-07',
        totals: { revenue: 0, count: 0, byType: { project_payment: 0, design_fee: 0, revision_fee: 0, ocular_fee: 0 } },
        rows: [
          pay('a', '2026-12-07T07:10:00.000Z', 0.1), // 3:10 PM Manila
          pay('b', '2026-12-07T07:55:00.000Z', 0.2), // 3:55 PM Manila
          pay('c', '2026-12-06T16:05:00.000Z', 1500), // 12:05 AM Manila (Dec 7)
          pay('d', '2026-12-07T15:59:00.000Z', 2500), // 11:59 PM Manila
        ],
      }],
    };
    expect(isRevenueHourlyChart(day)).toBe(true);
    expect(isRevenueHourlyChart({ ...day, groupBy: 'week' })).toBe(false);
    expect(isRevenueHourlyChart({ ...day, dateFrom: '2026-12-01' })).toBe(false);
    const points = revenueHourlyPoints(day);
    expect(points).toHaveLength(24);
    expect(points.map((point) => point.label).slice(0, 3)).toEqual(['12 AM', '1 AM', '2 AM']);
    expect(points[12]?.label).toBe('12 PM');
    expect(points[15]).toEqual({ key: 'hour:15', label: '3 PM', title: 'Mon, Dec 7, 2026, 3:00 PM - 3:59 PM', total: 0.3, count: 2 });
    expect(points[0]).toMatchObject({ total: 1500, count: 1 });
    expect(points[23]).toMatchObject({ label: '11 PM', total: 2500, count: 1 });
    expect(points.filter((point) => point.count === 0)).toHaveLength(21);
  });

  it('moves to the new month and year on Fri Jan 1, 2027; its week started in 2026', () => {
    expect(REVENUE_GROUP_BY.map((period) => revenueDefaultRange(period, '2026-12-31').dateFrom))
      .toEqual(['2026-12-25', '2026-12-07', '2026-01-01', '2022-01-01']);
    expect(REVENUE_GROUP_BY.map((period) => revenueDefaultRange(period, '2027-01-01').dateFrom))
      .toEqual(['2026-12-26', '2026-12-07', '2026-02-01', '2023-01-01']);
    for (const groupBy of REVENUE_GROUP_BY) {
      const range = revenueDefaultRange(groupBy, '2027-01-01');
      expect(revenueRangeProblem(range.dateFrom, range.dateTo, '2027-01-01')).toBeNull();
    }
    expect(revenueRangeProblem('2026-12-01', '2026-12-31', '2026-12-05')).toBe('Dates cannot be in the future.');
  });

  it('checks the range like the server', () => {
    expect(revenueRangeProblem('2026-12-01', '2026-12-04', TODAY)).toBeNull();
    expect(revenueRangeProblem('2026-12-04', '2026-12-04', TODAY)).toBeNull();
    expect(revenueRangeProblem('', '2026-12-04', TODAY)).toBe('Choose a From and a To date.');
    expect(revenueRangeProblem('2026-02-30', '2026-12-04', TODAY)).toBe('Choose a From and a To date.');
    expect(revenueRangeProblem('2026-12-05', '2026-12-04', TODAY)).toBe('The From date must be on or before the To date.');
    expect(revenueRangeProblem('2017-01-01', '2026-12-31', TODAY)).toBeNull();
    expect(revenueRangeProblem('2016-01-01', '2026-12-04', TODAY)).toBe('Choose a date range of 10 years or less.');
    // Custom dates never go past today in Manila (2026-12-05).
    expect(revenueRangeProblem('2026-12-01', '2026-12-05', '2026-12-05')).toBeNull();
    expect(revenueRangeProblem('2026-12-01', '2026-12-06', '2026-12-05')).toBe('Dates cannot be in the future.');
    expect(isReportDay('2024-02-29')).toBe(true);
    expect(isReportDay('2026-02-29')).toBe(false);
  });

  it('turns days into local calendar dates and back, without a time-zone shift (QA date picker 2026-12-05)', () => {
    const date = reportDayToDate('2026-12-01')!;
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([2026, 11, 1, 0]);
    expect(dateToReportDay(date)).toBe('2026-12-01');
    expect(dateToReportDay(new Date(2026, 10, 30, 23, 59))).toBe('2026-11-30');
    expect(reportDayToDate('')).toBeUndefined();
    expect(reportDayToDate('2026-02-30')).toBeUndefined();
  });
});

describe('formatting', () => {
  it('writes dates, amounts and the PDF file name like the report', () => {
    expect(formatReportDay('2026-12-01')).toBe('12/01/2026');
    expect(formatReportRange('2026-12-01', '2026-12-04')).toBe('12/01/2026 - 12/04/2026');
    expect(revenueReportFileName({ dateFrom: '2026-12-01', dateTo: '2026-12-04', groupBy: 'month' }))
      .toBe('RMV-Revenue-Report_2026-12-01_to_2026-12-04_by-month.pdf');
    expect(formatReportAmount(15_500)).toBe('15,500.00');
    expect(formatReportAmount(0)).toBe('0.00');
    expect(paymentCount(1)).toBe('1 payment');
    expect(paymentCount(1234)).toBe('1,234 payments');
  });

  it('shows when a payment came in, in Manila time', () => {
    expect(formatReceivedAt('2026-12-03T16:30:00.000Z')).toEqual({ date: '12/04/2026', time: '12:30 AM' });
    expect(formatReceivedAt('2026-12-01T07:15:00.000Z')).toEqual({ date: '12/01/2026', time: '3:15 PM' });
    expect(formatReceivedAt('not a date')).toEqual({ date: '', time: '' });
  });

  it('keeps one tick style per axis: in full under 10,000, compact from there', () => {
    expect(revenueAxisFormatter(9_000)(2_000)).toBe('₱2,000');
    expect(revenueAxisFormatter(25_000)(10_000)).toBe('₱10K');
    expect(revenueAxisFormatter(25_000)(2_500)).toBe('₱2.5K');
  });
});

describe('chart periods', () => {
  const keys = (from: string, to: string, groupBy: 'day' | 'week' | 'month' | 'year') =>
    revenuePeriods(from, to, groupBy).map((period) => [period.key, period.dateFrom, period.dateTo]);

  it('lists every day, week, month or year of the range, cut to it, keyed like the server', () => {
    expect(keys('2026-12-01', '2026-12-03', 'day')).toEqual([
      ['2026-12-01', '2026-12-01', '2026-12-01'], ['2026-12-02', '2026-12-02', '2026-12-02'], ['2026-12-03', '2026-12-03', '2026-12-03'],
    ]);
    expect(keys('2026-12-01', '2026-12-15', 'week')).toEqual([
      ['week:2026-11-30', '2026-12-01', '2026-12-06'], ['week:2026-12-07', '2026-12-07', '2026-12-13'], ['week:2026-12-14', '2026-12-14', '2026-12-15'],
    ]);
    expect(keys('2026-11-15', '2027-01-10', 'month')).toEqual([
      ['2026-11', '2026-11-15', '2026-11-30'], ['2026-12', '2026-12-01', '2026-12-31'], ['2027-01', '2027-01-01', '2027-01-10'],
    ]);
    expect(keys('2025-11-01', '2027-03-31', 'year')).toEqual([
      ['2025', '2025-11-01', '2025-12-31'], ['2026', '2026-01-01', '2026-12-31'], ['2027', '2027-01-01', '2027-03-31'],
    ]);
  });

  const totals = (revenue: number, count: number) => ({
    revenue, count, byType: { project_payment: revenue, design_fee: 0, revision_fee: 0, ocular_fee: 0 },
  });
  const report = (dateFrom: string, dateTo: string, groupBy: RevenueReportData['groupBy'], groups: RevenueReportGroup[] = []): RevenueReportData => ({
    dateFrom, dateTo, groupBy, groups, totals: { ...totals(0, 0), byMethod: [] }, rowCount: 0, rowLimitReached: false,
  });

  it('fills the days without payments with zero, so the time axis stays true', () => {
    const group = { key: '2026-12-02', label: 'Wednesday, December 2, 2026', dateFrom: '2026-12-02', dateTo: '2026-12-02', totals: totals(1500, 2), rows: [] };
    expect(revenueChartPoints(report('2026-12-01', '2026-12-03', 'day', [group]))).toEqual([
      { key: '2026-12-01', label: 'Dec 1', title: 'Tuesday, December 1, 2026', total: 0, count: 0 },
      { key: '2026-12-02', label: 'Dec 2', title: 'Wednesday, December 2, 2026', total: 1500, count: 2 },
      { key: '2026-12-03', label: 'Dec 3', title: 'Thursday, December 3, 2026', total: 0, count: 0 },
    ]);
  });

  it('orders the graph oldest to newest and marks the current period To Date in the tooltip (2026-12-05)', () => {
    const groups = [
      { key: '2026-11', label: 'November 2026', dateFrom: '2026-11-01', dateTo: '2026-11-30', totals: totals(700, 1), rows: [] },
      { key: '2026-12', label: 'December 2026', dateFrom: '2026-12-01', dateTo: '2026-12-05', toDate: true, totals: totals(300, 1), rows: [] },
    ];
    expect(revenueChartPoints(report('2026-10-01', '2026-12-05', 'month', groups)).map((point) => [point.label, point.title, point.total])).toEqual([
      ['Oct', 'October 2026', 0], ['Nov', 'November 2026', 700], ['Dec', 'December 2026 (To Date)', 300],
    ]);
  });

  it('labels weeks, months and years briefly on the axis and in full in the tooltip', () => {
    const points = (from: string, to: string, groupBy: RevenueReportData['groupBy']) =>
      revenueChartPoints(report(from, to, groupBy)).map((point) => [point.label, point.title]);
    expect(points('2026-12-01', '2026-12-31', 'week')).toEqual([
      ['Dec 1-6', 'Dec 1 - Dec 6, 2026'], ['Dec 7-13', 'Dec 7 - Dec 13, 2026'], ['Dec 14-20', 'Dec 14 - Dec 20, 2026'],
      ['Dec 21-27', 'Dec 21 - Dec 27, 2026'], ['Dec 28-31', 'Dec 28 - Dec 31, 2026'],
    ]);
    expect(points('2026-12-28', '2027-01-04', 'week')).toEqual([
      ['Dec 28-Jan 3', 'Dec 28, 2026 - Jan 3, 2027'], ['Jan 4', 'Jan 4, 2027'],
    ]);
    expect(points('2026-11-15', '2026-12-04', 'month')).toEqual([['Nov', 'November 2026'], ['Dec', 'December 2026']]);
    expect(points('2025-06-01', '2026-12-04', 'year')).toEqual([['2025', '2025'], ['2026', '2026']]);
  });

  it('gives every month of a one-year graph a short label, and keeps the year when the range spans years (2026-12-07)', () => {
    const points = (from: string, to: string) => revenueChartPoints(report(from, to, 'month')).map((point) => [point.label, point.title]);
    expect(points('2026-01-01', '2026-12-07').map(([label]) => label)).toEqual([
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ]);
    expect(points('2025-11-01', '2026-02-10')).toEqual([
      ['Nov 2025', 'November 2025'], ['Dec 2025', 'December 2025'], ['Jan 2026', 'January 2026'], ['Feb 2026', 'February 2026'],
    ]);
  });

  it('cuts the first and last week to the range: Nov 1-30, 2026 by week (2026-12-07)', () => {
    expect(revenueChartPoints(report('2026-11-01', '2026-11-30', 'week')).map((point) => point.label))
      .toEqual(['Nov 1', 'Nov 2-8', 'Nov 9-15', 'Nov 16-22', 'Nov 23-29', 'Nov 30']);
    expect(keys('2026-11-01', '2026-11-30', 'week').map(([, from, to]) => [from, to])).toEqual([
      ['2026-11-01', '2026-11-01'], ['2026-11-02', '2026-11-08'], ['2026-11-09', '2026-11-15'],
      ['2026-11-16', '2026-11-22'], ['2026-11-23', '2026-11-29'], ['2026-11-30', '2026-11-30'],
    ]);
  });
});

describe('amount columns (2026-12-04: no Shop Drawing column)', () => {
  const byType = { project_payment: 6000.1, design_fee: 1000.2, revision_fee: 1000, ocular_fee: 1700 };

  it('lists Project Payment and Ocular Fee only (no Revision Fee, 2026-12-05), like the PDF', () => {
    expect(REVENUE_AMOUNT_COLUMNS.map((column) => column.label)).toEqual(['Project Payment', 'Ocular Fee']);
  });

  it('puts an old Shop Drawing payment and a revision fee under Project Payment', () => {
    const shopDrawing = { type: 'design_fee' as const, amount: 1000 };
    expect(REVENUE_AMOUNT_COLUMNS.map((column) => revenueColumnRowAmount(column, shopDrawing))).toEqual([1000, 0]);
    expect(REVENUE_AMOUNT_COLUMNS.map((column) => revenueColumnRowAmount(column, { type: 'revision_fee', amount: 500 }))).toEqual([500, 0]);
    expect(REVENUE_AMOUNT_COLUMNS.map((column) => revenueColumnRowAmount(column, { type: 'ocular_fee', amount: 1700 }))).toEqual([0, 1700]);
  });

  it('adds the column totals up to the total revenue, counting in cents', () => {
    const totals = REVENUE_AMOUNT_COLUMNS.map((column) => revenueColumnTotal(column, { byType }));
    expect(totals).toEqual([8000.3, 1700]);
    expect(totals.reduce((sum, amount) => sum + amount, 0)).toBeCloseTo(9700.3, 2);
  });
});
