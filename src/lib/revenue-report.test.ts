import { describe, expect, it } from 'vitest';
import {
  REVENUE_AMOUNT_COLUMNS, REVENUE_GROUP_BY, REVENUE_GROUP_BY_BUTTON_LABELS, REVENUE_GROUP_BY_LABELS, REVENUE_PERIOD_GROUP_BY,
  REVENUE_RANGES, isRevenueHourlyChart, revenueHourlyPoints, defaultRevenueReportParams, revenueDefaultRange, formatReceivedAt, formatReportAmount, formatReportDay, formatReportRange, isReportDay,
  formatIntervalRange, paymentCount, revenueAxisFormatter, revenueAxisTicks, revenueChartNote, revenueChartPoints, revenueColumnRowAmount, revenueColumnTotal, revenueCutoffTime, revenuePeriods,
  revenueRangeProblem, revenueReportFileName, revenueTotalLabel, reportDayToDate, dateToReportDay, sundayWeekStart,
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

  // QA Errol 12/8 (2026-12-08): the current day/week/month/year so far, no past periods, no future days.
  // Today is Tue Dec 8, 2026; the week runs Sun Dec 6 to Sat Dec 12 ("Sun to Sat").
  it('gives each interval its current period so far, ending today', () => {
    const today = '2026-12-08';
    expect(REVENUE_GROUP_BY.map((period) => revenueDefaultRange(period, today))).toEqual([
      { dateFrom: today, dateTo: today },
      { dateFrom: '2026-12-06', dateTo: today },
      { dateFrom: '2026-12-01', dateTo: today },
      { dateFrom: '2026-01-01', dateTo: today },
    ]);
    expect(defaultRevenueReportParams(today)).toEqual({ dateFrom: today, dateTo: today, groupBy: 'hour', interval: 'day' });

    // Weekly grows day by day: Dec 9 -> Dec 6-9; Sat Dec 12 is the full week; Sun Dec 13 starts a new one.
    expect(revenueDefaultRange('week', '2026-12-09')).toEqual({ dateFrom: '2026-12-06', dateTo: '2026-12-09' });
    expect(revenueDefaultRange('week', '2026-12-12')).toEqual({ dateFrom: '2026-12-06', dateTo: '2026-12-12' });
    expect(revenueDefaultRange('week', '2026-12-13')).toEqual({ dateFrom: '2026-12-13', dateTo: '2026-12-13' });
    expect(sundayWeekStart('2026-12-06')).toBe('2026-12-06');
    // Midnight in Manila (4 PM UTC) is what turns Saturday into Sunday.
    expect(revenueDefaultRange('week', manilaToday(new Date('2026-12-12T15:59:59.000Z'))).dateFrom).toBe('2026-12-06');
    expect(revenueDefaultRange('week', manilaToday(new Date('2026-12-12T16:00:00.000Z'))).dateFrom).toBe('2026-12-13');

    // Monthly from the 1st to today, using each month's real length; Yearly from January 1.
    expect(revenueDefaultRange('month', '2026-12-31')).toEqual({ dateFrom: '2026-12-01', dateTo: '2026-12-31' });
    expect(revenueDefaultRange('month', '2028-02-29')).toEqual({ dateFrom: '2028-02-01', dateTo: '2028-02-29' });
    expect(revenueDefaultRange('month', '2027-01-01')).toEqual({ dateFrom: '2027-01-01', dateTo: '2027-01-01' });
    expect(revenueDefaultRange('year', '2027-01-01')).toEqual({ dateFrom: '2027-01-01', dateTo: '2027-01-01' });
  });

  it('names the total, the range, the week and the note by interval', () => {
    expect(revenueTotalLabel('day', '2026-12-08')).toBe('Daily revenue');
    expect(revenueTotalLabel('week', '2026-12-08')).toBe('Week-to-date revenue');
    expect(revenueTotalLabel('week', '2026-12-12')).toBe('Weekly revenue');
    expect(revenueTotalLabel('month', '2026-12-08')).toBe('Month-to-date revenue');
    expect(revenueTotalLabel('month', '2026-12-31')).toBe('Monthly revenue');
    expect(revenueTotalLabel('month', '2028-02-29')).toBe('Monthly revenue');
    expect(revenueTotalLabel('year', '2026-12-08')).toBe('Year-to-date revenue');
    expect(revenueTotalLabel('year', '2026-12-31')).toBe('Yearly revenue');
    expect(revenueTotalLabel('custom', '2026-12-08')).toBe('Total revenue');

    expect(formatIntervalRange({ dateFrom: '2026-12-06', dateTo: '2026-12-08', interval: 'week' })).toBe('12/06/2026 - 12/08/2026 · Sun to Sat');
    expect(formatIntervalRange({ dateFrom: '2026-12-08', dateTo: '2026-12-08', interval: 'day' })).toBe('12/08/2026, 12:00 AM - 11:59 PM');
    expect(formatIntervalRange({ dateFrom: '2026-12-01', dateTo: '2026-12-08', interval: 'month' })).toBe('12/01/2026 - 12/08/2026');

    // 1:30 PM on Dec 8 (server cutoff) while the day runs; a full week/month/year once its last day is over.
    const running = { dateTo: '2026-12-08', today: '2026-12-08', cutoffAt: '2026-12-08T05:30:00.000Z' };
    expect(revenueCutoffTime(running)).toBe('1:30 PM');
    expect(revenueChartNote({ ...running, interval: 'week' })).toBe('Revenue through 1:30 PM (Philippine time).');
    expect(revenueChartNote({ dateTo: '2026-12-12', today: '2026-12-13', cutoffAt: '2026-12-12T15:59:59.999Z', interval: 'week' }))
      .toBe('Complete week (Philippine time).');
    expect(revenueChartNote({ dateTo: '2026-12-08', today: '2026-12-13', cutoffAt: '2026-12-08T15:59:59.999Z', interval: 'custom' })).toBeNull();
  });

  // 2026-12-08: Daily by hour, Weekly and Monthly by day, Yearly by month, Custom by day.
  it('fixes the grouping of every interval, Custom included (no Group By to choose)', () => {
    expect(REVENUE_RANGES.map((range) => [range, REVENUE_PERIOD_GROUP_BY[range]])).toEqual([
      ['day', 'hour'], ['week', 'day'], ['month', 'day'], ['year', 'month'], ['custom', 'day'],
    ]);
  });

  // 2026-12-07: a one-day Custom report's graph shows its Manila hours; 2026-12-09: all 24, ₱0 ones too.
  it('splits a one-day Custom report into its 24 Manila hours for the graph', () => {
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
    expect(isRevenueHourlyChart({ ...day, interval: 'custom' })).toBe(true);
    // A Sunday's Weekly or a 1st's Monthly report is one day too, but keeps its day bar.
    expect(isRevenueHourlyChart({ ...day, interval: 'week' })).toBe(false);
    expect(isRevenueHourlyChart({ ...day, interval: 'month' })).toBe(false);
    expect(isRevenueHourlyChart({ ...day, groupBy: 'week' })).toBe(false);
    expect(isRevenueHourlyChart({ ...day, dateFrom: '2026-12-01' })).toBe(false);
    const points = revenueHourlyPoints(day);
    expect(points).toHaveLength(24);
    expect(points.filter((point) => point.count > 0).map((point) => point.label)).toEqual(['12 AM', '3 PM', '11 PM']);
    expect(points[15]).toEqual({ key: 'hour:15', label: '3 PM', title: 'Mon, Dec 7, 2026, 3:00 PM - 3:59 PM', total: 0.3, count: 2, current: false });
    expect(points[0]).toMatchObject({ total: 1500, count: 1 });
    expect(points[1]).toEqual({ key: 'hour:01', label: '1 AM', title: 'Mon, Dec 7, 2026, 1:00 AM - 1:59 AM', total: 0, count: 0, current: false });
    expect(points[23]).toMatchObject({ label: '11 PM', total: 2500, count: 1 });
    expect(points.some((point) => point.upcoming)).toBe(false);

    // The same day still running at 3:30 PM: 3 PM is current, 4 PM to 11 PM not here yet.
    const running = revenueHourlyPoints({ ...day, today: '2026-12-07', cutoffAt: '2026-12-07T07:30:00.000Z' });
    expect(running.filter((point) => point.current).map((point) => point.label)).toEqual(['3 PM']);
    expect(running.filter((point) => point.upcoming).map((point) => point.label)).toEqual(
      ['4 PM', '5 PM', '6 PM', '7 PM', '8 PM', '9 PM', '10 PM', '11 PM'],
    );
  });

  it('moves to the new week, month and year on Fri Jan 1, 2027; its week started in 2026', () => {
    expect(REVENUE_GROUP_BY.map((period) => revenueDefaultRange(period, '2026-12-31').dateFrom))
      .toEqual(['2026-12-31', '2026-12-27', '2026-12-01', '2026-01-01']);
    expect(REVENUE_GROUP_BY.map((period) => revenueDefaultRange(period, '2027-01-01').dateFrom))
      .toEqual(['2027-01-01', '2026-12-27', '2027-01-01', '2027-01-01']);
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
    expect(formatReportRange('2026-12-08', '2026-12-08')).toBe('12/08/2026, 12:00 AM - 11:59 PM');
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

  it('gives a scrolling graph five round ticks from 0 to at least the largest value (2026-12-09 late)', () => {
    expect(revenueAxisTicks(1_800_000)).toEqual([0, 500_000, 1_000_000, 1_500_000, 2_000_000]);
    expect(revenueAxisTicks(6_000)).toEqual([0, 2_000, 4_000, 6_000, 8_000]);
    expect(revenueAxisTicks(1_000)).toEqual([0, 250, 500, 750, 1_000]);
    expect(revenueAxisTicks(0)).toEqual([0]);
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

  const dayGroup = (day: string, label: string, revenue: number, count: number, toDate = false): RevenueReportGroup => ({
    key: day, label, dateFrom: day, dateTo: day, ...(toDate ? { toDate } : {}), totals: totals(revenue, count), rows: [],
  });

  // QA Errol 12/9: "kunwari december 1 to december 9 … dapat kahit yung mga walang kita na araw dapat lumitaw sa graph".
  it('shows every day of a Custom range, ₱0 days too (2026-12-09)', () => {
    const group = dayGroup('2026-12-02', 'Wednesday, December 2, 2026', 1500, 2);
    expect(revenueChartPoints({ ...report('2026-12-01', '2026-12-03', 'day', [group]), interval: 'custom' })).toEqual([
      { key: '2026-12-01', label: 'Dec 1', title: 'Tuesday, December 1, 2026', total: 0, count: 0, current: false },
      { key: '2026-12-02', label: 'Dec 2', title: 'Wednesday, December 2, 2026', total: 1500, count: 2, current: false },
      { key: '2026-12-03', label: 'Dec 3', title: 'Thursday, December 3, 2026', total: 0, count: 0, current: false },
    ]);
    // A long Custom range (the QA screenshot, 01/01-12/09): every day, in order (the page draws a line past 62).
    const year = revenueChartPoints({ ...report('2026-01-01', '2026-12-09', 'day', [group]), interval: 'custom' });
    expect(year).toHaveLength(343);
    expect([year[0]?.key, year.at(-1)?.key, year.filter((point) => point.count > 0).length]).toEqual(['2026-01-01', '2026-12-09', 1]);
    expect(year.some((point) => point.upcoming)).toBe(false);
  });

  it('Monthly: every day of the month, the day number only; the running day current, the rest of the month upcoming', () => {
    const group = dayGroup('2026-12-02', 'Wednesday, December 2, 2026', 1500, 2);
    const monthly = {
      ...report('2026-12-01', '2026-12-08', 'day', [group, dayGroup('2026-12-08', 'Tuesday, December 8, 2026', 300, 1, true)]),
      interval: 'month' as const,
    };
    const points = revenueChartPoints(monthly);
    expect(points).toHaveLength(31);
    expect(points.slice(0, 9).map((point) => [point.label, point.total, point.current, Boolean(point.upcoming)])).toEqual([
      ['1', 0, false, false], ['2', 1500, false, false], ['3', 0, false, false], ['4', 0, false, false], ['5', 0, false, false],
      ['6', 0, false, false], ['7', 0, false, false], ['8', 300, true, false], ['9', 0, false, true],
    ]);
    expect(points.filter((point) => point.upcoming).map((point) => point.label)).toEqual(
      Array.from({ length: 23 }, (_, index) => String(index + 9)),
    );
    // Today with no payment yet is still the gold (current) day, titled To Date.
    const quiet = { ...monthly, groups: [group], today: '2026-12-08', cutoffAt: '2026-12-08T05:30:00.000Z' };
    expect(revenueChartPoints(quiet).filter((point) => point.current).map((point) => [point.label, point.total, point.title]))
      .toEqual([['8', 0, 'Tuesday, December 8, 2026 (To Date)']]);
  });

  it('Weekly (Sun to Sat) keeps its zero days and shows the days to Saturday as upcoming', () => {
    const weekly = {
      ...report('2026-12-06', '2026-12-08', 'day', [dayGroup('2026-12-08', 'Tuesday, December 8, 2026', 2000, 1, true)]),
      interval: 'week' as const,
    };
    expect(revenueChartPoints(weekly).map((point) => [point.label, point.detail, point.total, point.count, point.current, Boolean(point.upcoming)])).toEqual([
      ['Sun', 'Dec 6', 0, 0, false, false], ['Mon', 'Dec 7', 0, 0, false, false], ['Tue', 'Dec 8', 2000, 1, true, false],
      ['Wed', 'Dec 9', 0, 0, false, true], ['Thu', 'Dec 10', 0, 0, false, true],
      ['Fri', 'Dec 11', 0, 0, false, true], ['Sat', 'Dec 12', 0, 0, false, true],
    ]);
    // Saturday (the full week): nothing upcoming.
    const saturday = { ...report('2026-12-06', '2026-12-12', 'day', [dayGroup('2026-12-12', 'Saturday, December 12, 2026', 500, 1)]), interval: 'week' as const };
    expect(revenueChartPoints(saturday).map((point) => [point.label, Boolean(point.upcoming)])).toEqual([
      ['Sun', false], ['Mon', false], ['Tue', false], ['Wed', false], ['Thu', false], ['Fri', false], ['Sat', false],
    ]);
    // A week with no payment at all: still every day at ₱0 (the page adds "No revenue for this date range.").
    expect(revenueChartPoints({ ...weekly, groups: [] }).map((point) => [point.label, point.total, point.count, Boolean(point.upcoming)])).toEqual([
      ['Sun', 0, 0, false], ['Mon', 0, 0, false], ['Tue', 0, 0, false],
      ['Wed', 0, 0, true], ['Thu', 0, 0, true], ['Fri', 0, 0, true], ['Sat', 0, 0, true],
    ]);
  });

  it('keeps the count of a bucket whose payments net to zero', () => {
    const net = dayGroup('2026-12-03', 'Thursday, December 3, 2026', 0, 2);
    expect(revenueChartPoints({ ...report('2026-12-01', '2026-12-08', 'day', [net]), interval: 'month' })
      .filter((point) => point.count > 0).map((point) => [point.label, point.total, point.count])).toEqual([['3', 0, 2]]);
  });

  it('Daily: all 24 hours, the server hour groups on theirs, the running hour current, the later hours upcoming', () => {
    const hour = (key: string, label: string, revenue: number, toDate = false): RevenueReportGroup => ({
      key, label, dateFrom: '2026-12-08', dateTo: '2026-12-08', ...(toDate ? { toDate } : {}), totals: totals(revenue, 1), rows: [],
    });
    const daily = {
      ...report('2026-12-08', '2026-12-08', 'hour', [
        hour('hour:2026-12-08T08', 'Tuesday, December 8, 2026, 8:00 AM - 8:59 AM', 1000),
        hour('hour:2026-12-08T13', 'Tuesday, December 8, 2026, 1:00 PM - 1:59 PM', 2000, true),
      ]),
      interval: 'day' as const,
    };
    expect(isRevenueHourlyChart(daily)).toBe(false); // server groups, not the listed rows
    const points = revenueChartPoints(daily);
    expect(points).toHaveLength(24);
    expect(points.filter((point) => point.count > 0).map((point) => [point.label, point.title, point.total, point.current])).toEqual([
      ['8 AM', 'Tuesday, December 8, 2026, 8:00 AM - 8:59 AM', 1000, false],
      ['1 PM', 'Tuesday, December 8, 2026, 1:00 PM - 1:59 PM (To Date)', 2000, true],
    ]);
    expect(points[9]).toEqual({
      key: 'hour:2026-12-08T09', label: '9 AM', title: 'Tuesday, December 8, 2026, 9:00 AM - 9:59 AM', total: 0, count: 0, current: false,
    });
    // No cutoff sent: nothing is upcoming. Running at 1:30 PM: 2 PM to 11 PM are upcoming.
    expect(points.some((point) => point.upcoming)).toBe(false);
    const running = revenueChartPoints({ ...daily, today: '2026-12-08', cutoffAt: '2026-12-08T05:30:00.000Z' });
    expect(running.filter((point) => point.upcoming).map((point) => point.label)).toEqual(
      ['2 PM', '3 PM', '4 PM', '5 PM', '6 PM', '7 PM', '8 PM', '9 PM', '10 PM', '11 PM'],
    );
    expect(running.filter((point) => point.current).map((point) => point.label)).toEqual(['1 PM']);
  });

  it('Yearly: Jan to Dec by month name, ₱0 months too, the running month To Date, later months upcoming', () => {
    const groups = [
      { key: '2026-03', label: 'March 2026', dateFrom: '2026-03-01', dateTo: '2026-03-31', totals: totals(700, 1), rows: [] },
      { key: '2026-06', label: 'June 2026', dateFrom: '2026-06-01', dateTo: '2026-06-08', toDate: true, totals: totals(300, 1), rows: [] },
    ];
    expect(revenueChartPoints({ ...report('2026-01-01', '2026-06-08', 'month', groups), interval: 'year' })
      .map((point) => [point.label, point.total, point.current, Boolean(point.upcoming)])).toEqual([
      ['Jan', 0, false, false], ['Feb', 0, false, false], ['Mar', 700, false, false], ['Apr', 0, false, false],
      ['May', 0, false, false], ['Jun', 300, true, false], ['Jul', 0, false, true], ['Aug', 0, false, true],
      ['Sep', 0, false, true], ['Oct', 0, false, true], ['Nov', 0, false, true], ['Dec', 0, false, true],
    ]);
    expect(revenueChartPoints({ ...report('2026-01-01', '2026-06-08', 'month', groups), interval: 'year' })[5]?.title).toBe('June 2026 (To Date)');
  });

  it('labels weeks, months and years briefly on the axis and in full in the tooltip (Custom groupings kept)', () => {
    const points = (from: string, to: string, groupBy: RevenueReportData['groupBy']) =>
      revenueChartPoints(report(from, to, groupBy, revenuePeriods(from, to, groupBy).map((period) => ({
        key: period.key, label: `${period.key} label`, dateFrom: period.dateFrom, dateTo: period.dateTo, totals: totals(1, 1), rows: [],
      })))).map((point) => point.label);
    expect(points('2026-12-01', '2026-12-31', 'week')).toEqual(['Dec 1-6', 'Dec 7-13', 'Dec 14-20', 'Dec 21-27', 'Dec 28-31']);
    expect(points('2026-12-28', '2027-01-04', 'week')).toEqual(['Dec 28-Jan 3', 'Jan 4']);
    expect(points('2026-11-15', '2026-12-04', 'month')).toEqual(['Nov', 'Dec']);
    expect(points('2025-11-01', '2026-02-10', 'month')).toEqual(['Nov 2025', 'Dec 2025', 'Jan 2026', 'Feb 2026']);
    expect(points('2025-06-01', '2026-12-04', 'year')).toEqual(['2025', '2026']);
    expect(points('2026-11-01', '2026-11-30', 'week')).toEqual(['Nov 1', 'Nov 2-8', 'Nov 9-15', 'Nov 16-22', 'Nov 23-29', 'Nov 30']);
  });

  it('cuts the first and last week to the range: Nov 1-30, 2026 by week (2026-12-07)', () => {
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
