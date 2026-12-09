import { TRANSACTION_TYPE_LABELS } from '@/lib/transactions';
import type { TransactionType } from '@/lib/types';

/**
 * Revenue Report (Admin + Cashier, 2026-12-04): verified payments received from one day to another,
 * grouped by day, week, month or year in Manila time. The shapes match GET /reports/revenue-report.
 */

/** The Report Interval's first four options (Daily, Weekly, Monthly, Yearly), in this order. */
export const REVENUE_GROUP_BY = ['day', 'week', 'month', 'year'] as const;
export type RevenueIntervalPeriod = (typeof REVENUE_GROUP_BY)[number];
/** How a report is grouped; `hour` (2026-12-08) = the Daily interval, one day by Manila hour (server groups). */
export type RevenueGroupBy = 'hour' | RevenueIntervalPeriod;
/** "Group By: Day" on the table heading and the PDF; "by day" in the chart subtitle. */
export const REVENUE_GROUP_BY_LABELS: Record<RevenueGroupBy, string> = { hour: 'Hour', day: 'Day', week: 'Week', month: 'Month', year: 'Year' };
/** The Report Interval dropdown's first four options (2026-12-07): each sets the dates (`revenueRangeParams`). */
export const REVENUE_GROUP_BY_BUTTON_LABELS: Record<RevenueIntervalPeriod, string> = { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' };
/** Shown beside the Weekly date range (2026-12-08, user): a week runs Sunday to Saturday. */
export const REVENUE_WEEK_LABEL = 'Sun to Sat';

/** A range may cover at most about ten years (the server's limit). */
export const REVENUE_REPORT_MAX_DAYS = 3660;
/**
 * Past this many periods the chart always scrolls sideways (2026-12-09 late, QA Errol: no line, no skipped days);
 * a Custom range also scrolls sooner, once a day has less room than REVENUE_CHART_SLOT_PX.
 */
export const REVENUE_CHART_BAR_LIMIT = 62;
/** Room per bar in a scrolling Custom graph: enough for every day's label ("Dec 10") with no skipping. */
export const REVENUE_CHART_SLOT_PX = 44;

export interface RevenueReportParams {
  dateFrom: string;
  dateTo: string;
  groupBy: RevenueGroupBy;
  /** The Report Interval (sent to the server: Weekly lists its ₱0 days, and the PDF names the week "Sun to Sat"). */
  interval?: RevenueRange;
}

export interface RevenueReportRow {
  id: string;
  source: 'payment' | 'appointment';
  /** When the payment was verified/received (ISO). */
  receivedAt: string;
  /** That moment's Manila day, YYYY-MM-DD. */
  day: string;
  receiptNumber?: string;
  customerName: string;
  projectId?: string;
  projectNumber?: string;
  appointmentId?: string;
  appointmentNumber?: string;
  type: TransactionType;
  description: string;
  method?: string;
  amount: number;
}

export interface RevenueReportTotals {
  revenue: number;
  count: number;
  byType: Record<TransactionType, number>;
}

export interface RevenueReportGroup {
  key: string;
  label: string;
  /** The part of this day/week/month/year inside the report range. */
  dateFrom: string;
  dateTo: string;
  /** The current day/week/month/year, still running (shown as "To Date"). */
  toDate?: boolean;
  totals: RevenueReportTotals;
  rows: RevenueReportRow[];
}

export interface RevenueReportData {
  dateFrom: string;
  dateTo: string;
  groupBy: RevenueGroupBy;
  /** The Report Interval the report was asked for. */
  interval?: RevenueRange;
  /** Today in Manila on the server. */
  today?: string;
  /** Payments up to this moment (ISO): the server's "now" when the report ends today, else the end of dateTo. */
  cutoffAt?: string;
  totals: RevenueReportTotals & { byMethod: Array<{ method: string; amount: number; count: number }> };
  groups: RevenueReportGroup[];
  /** Rows listed in the groups (the newest 5,000 at most); the totals always count every payment. */
  rowCount: number;
  rowLimitReached: boolean;
}

export interface RevenueAmountColumn {
  /** Column key: the main transaction type of the column. */
  type: TransactionType;
  label: string;
  /** Payment types added up in the column. */
  types: readonly TransactionType[];
}

/**
 * The amount columns of the table, in the same order as the PDF. Since 2026-12-02 the shop drawing is
 * billed in the project costing and paid in payment stages, so no new "Shop Drawing" (design_fee)
 * payments are made; the old ones are counted under Project Payment (2026-12-04) and their rows still
 * say "Shop Drawing — …" in Payment For. No Revision Fee column either (2026-12-05): revision fees
 * count under Project Payment too, their rows still say "Revision Fee — …".
 */
export const REVENUE_AMOUNT_COLUMNS: readonly RevenueAmountColumn[] = [
  { type: 'project_payment', label: TRANSACTION_TYPE_LABELS.project_payment, types: ['project_payment', 'design_fee', 'revision_fee'] },
  { type: 'ocular_fee', label: TRANSACTION_TYPE_LABELS.ocular_fee, types: ['ocular_fee'] },
];

/** The row's amount in a column: the payment amount when the column counts its type, else 0. */
export function revenueColumnRowAmount(column: RevenueAmountColumn, row: Pick<RevenueReportRow, 'type' | 'amount'>) {
  return column.types.includes(row.type) ? row.amount : 0;
}

/** A column's total from `byType`, added in cents so 0.1 + 0.2 stays 0.30. */
export function revenueColumnTotal(column: RevenueAmountColumn, totals: Pick<RevenueReportTotals, 'byType'>) {
  return column.types.reduce((cents, type) => cents + Math.round((Number(totals.byType?.[type]) || 0) * 100), 0) / 100;
}

// ── Days (YYYY-MM-DD). Calendar math runs in UTC so the device's time zone never shifts a day. ──

function toUtcDate(day: string): Date {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date));
}

const toDay = (date: Date) => date.toISOString().slice(0, 10);
const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);

/** True for a real calendar day written as YYYY-MM-DD (rejects 2026-02-30). */
export function isReportDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = toUtcDate(value);
  return !Number.isNaN(date.getTime()) && toDay(date) === value;
}

/** The day as a local-midnight Date for the calendar picker, or undefined when it is not a real day. */
export function reportDayToDate(day: string): Date | undefined {
  if (!isReportDay(day)) return undefined;
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, date);
}

/** The calendar picker's local Date back to YYYY-MM-DD. */
export function dateToReportDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(day: string, days: number): string {
  const date = toUtcDate(day);
  date.setUTCDate(date.getUTCDate() + days);
  return toDay(date);
}

export const daysBetween = (from: string, to: string) =>
  Math.round((toUtcDate(to).getTime() - toUtcDate(from).getTime()) / 86_400_000);

/** The Monday of the Monday-to-Sunday week holding the day (the server's week grouping). */
export const weekStart = (day: string) => addDays(day, -((toUtcDate(day).getUTCDay() + 6) % 7));

/** The Sunday of the Sunday-to-Saturday week holding the day: the Weekly interval (2026-12-08, "Sun to Sat"). */
export const sundayWeekStart = (day: string) => addDays(day, -toUtcDate(day).getUTCDay());

function lastDayOfMonth(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  return toDay(new Date(Date.UTC(year, monthNumber, 0)));
}

function nextMonth(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  return toDay(new Date(Date.UTC(year, monthNumber, 1))).slice(0, 7);
}

// ── Date range ──

/**
 * Each interval's dates: the current day/week/month/year so far, ending today (a Manila day)
 * (QA Errol 12/8, 2026-12-08): Daily = today, Weekly = this Sunday-to-Saturday week from its Sunday,
 * Monthly = from the 1st of this month, Yearly = from January 1. No past periods, no future days.
 */
export function revenueDefaultRange(period: RevenueIntervalPeriod, today: string): { dateFrom: string; dateTo: string } {
  let dateFrom: string;
  if (period === 'week') dateFrom = sundayWeekStart(today);
  else if (period === 'month') dateFrom = `${today.slice(0, 7)}-01`;
  else if (period === 'year') dateFrom = `${today.slice(0, 4)}-01-01`;
  else dateFrom = today;
  return { dateFrom, dateTo: today };
}

/**
 * How each interval groups the report (2026-12-08): Daily by hour (the server's hour groups), Weekly and
 * Monthly by day, Yearly by month, Custom by day (one day = per hour, see `revenueHourlyPoints`).
 * There is no Group By to choose.
 */
export const REVENUE_PERIOD_GROUP_BY: Record<RevenueRange, RevenueGroupBy> = { day: 'hour', week: 'day', month: 'day', year: 'month', custom: 'day' };

/** The page's first selection: Daily (today), by hour. No report until Generate Report. */
export function defaultRevenueReportParams(today: string): RevenueReportParams {
  return { ...revenueDefaultRange('day', today), groupBy: REVENUE_PERIOD_GROUP_BY.day, interval: 'day' };
}

/** The Period dropdown, in this order: Daily, Weekly, Monthly, Yearly, Custom (From/To). */
export const REVENUE_RANGES = [...REVENUE_GROUP_BY, 'custom'] as const;
export type RevenueRange = (typeof REVENUE_RANGES)[number];
export const REVENUE_RANGE_LABELS: Record<RevenueRange, string> = { ...REVENUE_GROUP_BY_BUTTON_LABELS, custom: 'Custom' };

/**
 * The selection after a Period pick: Daily/Weekly/Monthly/Yearly = its dates and its grouping;
 * Custom keeps the selected dates as From/To, by day.
 */
export function revenueRangeParams(range: RevenueRange, current: RevenueReportParams, today: string): RevenueReportParams {
  const dates = range === 'custom' ? { dateFrom: current.dateFrom, dateTo: current.dateTo } : revenueDefaultRange(range, today);
  return { ...dates, groupBy: REVENUE_PERIOD_GROUP_BY[range], interval: range };
}

/** True when two selections ask for the same report. */
export const sameRevenueParams = (a: RevenueReportParams, b: RevenueReportParams) =>
  a.dateFrom === b.dateFrom && a.dateTo === b.dateTo && a.groupBy === b.groupBy && (a.interval ?? null) === (b.interval ?? null);

/**
 * The total's name (2026-12-08): Daily revenue; Week/Month/Year-to-date revenue until the range reaches the
 * last day of its week (Saturday), month or year, then Weekly/Monthly/Yearly revenue; Custom = Total revenue.
 */
export function revenueTotalLabel(interval: RevenueRange | undefined, dateTo: string): string {
  if (interval === 'day') return 'Daily revenue';
  if (interval === 'week') return toUtcDate(dateTo).getUTCDay() === 6 ? 'Weekly revenue' : 'Week-to-date revenue';
  if (interval === 'month') return dateTo === lastDayOfMonth(dateTo.slice(0, 7)) ? 'Monthly revenue' : 'Month-to-date revenue';
  if (interval === 'year') return dateTo.slice(5) === '12-31' ? 'Yearly revenue' : 'Year-to-date revenue';
  return 'Total revenue';
}

/** The report's date range for the header: "12/06/2026 - 12/08/2026 · Sun to Sat" on Weekly. */
export const formatIntervalRange = (report: Pick<RevenueReportData, 'dateFrom' | 'dateTo' | 'interval'>) =>
  `${formatReportRange(report.dateFrom, report.dateTo)}${report.interval === 'week' ? ` · ${REVENUE_WEEK_LABEL}` : ''}`;

/**
 * "1:30 PM" when the report ends today and stops counting before the day is over (the server's cutoff,
 * Manila time), else null: the chart note says "Revenue through 1:30 PM (Philippine time)."
 */
export function revenueCutoffTime(report: Pick<RevenueReportData, 'dateTo' | 'today' | 'cutoffAt'>): string | null {
  if (!report.today || report.dateTo !== report.today || !report.cutoffAt) return null;
  const cutoff = new Date(report.cutoffAt);
  const endOfDay = new Date(`${report.dateTo}T23:59:59.999+08:00`);
  if (Number.isNaN(cutoff.getTime()) || cutoff >= endOfDay) return null;
  return MANILA_TIME.format(cutoff);
}

const COMPLETE_NAMES: Partial<Record<RevenueRange, string>> = { week: 'week', month: 'month', year: 'year' };

/**
 * The line under the graph, as in the layout reference: "Revenue through 1:30 PM (Philippine time)." while the
 * report's last day is still running; "Complete week/month/year (Philippine time)." once a Weekly/Monthly/Yearly
 * range reaches its last day and that day is over; else nothing.
 */
export function revenueChartNote(report: Pick<RevenueReportData, 'dateTo' | 'today' | 'cutoffAt' | 'interval'>): string | null {
  const through = revenueCutoffTime(report);
  if (through) return `Revenue through ${through} (Philippine time).`;
  const name = report.interval ? COMPLETE_NAMES[report.interval] : undefined;
  return name && !revenueTotalLabel(report.interval, report.dateTo).includes('-to-date') ? `Complete ${name} (Philippine time).` : null;
}

/** Why the From/To dates cannot be reported, or null when they can (the server's rules). `today` is a Manila day. */
export function revenueRangeProblem(dateFrom: string, dateTo: string, today: string): string | null {
  if (!isReportDay(dateFrom) || !isReportDay(dateTo)) return 'Choose a From and a To date.';
  if (dateFrom > dateTo) return 'The From date must be on or before the To date.';
  if (dateTo > today) return 'Dates cannot be in the future.';
  if (daysBetween(dateFrom, dateTo) > REVENUE_REPORT_MAX_DAYS) return 'Choose a date range of 10 years or less.';
  return null;
}

// ── Formatting ──

/** "12/01/2026" for 2026-12-01, as on the report header. */
export function formatReportDay(day: string): string {
  const [year, month, date] = day.split('-');
  return `${month}/${date}/${year}`;
}

/** "12/01/2026 - 12/08/2026"; one day is the whole day: "12/08/2026, 12:00 AM - 11:59 PM" (2026-12-08). */
export const formatReportRange = (dateFrom: string, dateTo: string) => (dateFrom === dateTo
  ? `${formatReportDay(dateFrom)}, 12:00 AM - 11:59 PM`
  : `${formatReportDay(dateFrom)} - ${formatReportDay(dateTo)}`);

export const revenueReportFileName = ({ dateFrom, dateTo, groupBy }: RevenueReportParams) =>
  `RMV-Revenue-Report_${dateFrom}_to_${dateTo}_by-${groupBy}.pdf`;

const MANILA_DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: '2-digit', day: '2-digit', year: 'numeric' });
const MANILA_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });

/** When a payment was received, in Manila time: { date: '12/02/2026', time: '3:15 PM' }. */
export function formatReceivedAt(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { date: '', time: '' };
  return { date: MANILA_DATE.format(date), time: MANILA_TIME.format(date) };
}

/** "15,500.00": table amounts, like the PDF (the header says they are in PHP). */
export const formatReportAmount = (value: number) =>
  value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatPeso = (value: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(value);

export const paymentCount = (count: number) => `${count.toLocaleString('en-PH')} ${count === 1 ? 'payment' : 'payments'}`;

/** Y-axis ticks: in full under 10,000 (₱2,000), compact from there (₱10K), one style per axis. */
export function revenueAxisFormatter(maxValue: number) {
  const compact = maxValue >= 10_000;
  const format = new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    notation: compact ? 'compact' : 'standard',
    maximumFractionDigits: compact ? 1 : 0,
  });
  return (value: number) => format.format(value);
}

/**
 * Y-axis ticks for a scrolling graph (2026-12-09 late): its fixed ₱ axis and its bars are two charts, so both get
 * these same five ticks, 0 to a round top at or above the largest value (₱1.8M → ₱0, ₱500K … ₱2M).
 */
export function revenueAxisTicks(maxValue: number): number[] {
  if (!(maxValue > 0)) return [0];
  const magnitude = 10 ** Math.floor(Math.log10(maxValue / 4));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((candidate) => candidate * 4 >= maxValue)!;
  return [0, step, step * 2, step * 3, step * 4];
}

// ── Chart ──

const SHORT_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const LONG_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const SHORT_MONTH = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', year: 'numeric' });
const MONTH_ONLY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short' });
const LONG_MONTH = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });

const shortDay = (day: string) => SHORT_DAY.format(toUtcDate(day));

/** "Dec 1 - Dec 6, 2026", "Dec 28, 2026 - Jan 3, 2027" or "Dec 31, 2026": the server's week labels. */
function formatDaySpan(from: string, to: string): string {
  if (from === to) return `${shortDay(from)}, ${from.slice(0, 4)}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${shortDay(from)} - ${shortDay(to)}, ${to.slice(0, 4)}`;
  return `${shortDay(from)}, ${from.slice(0, 4)} - ${shortDay(to)}, ${to.slice(0, 4)}`;
}

interface RevenuePeriod {
  key: string;
  dateFrom: string;
  dateTo: string;
}

/** Every day/week/month/year of the range in order, cut to the range, keyed like the server's groups. */
export function revenuePeriods(dateFrom: string, dateTo: string, groupBy: RevenueGroupBy): RevenuePeriod[] {
  const periods: RevenuePeriod[] = [];
  const cut = (key: string, start: string, end: string) => periods.push({ key, dateFrom: later(start, dateFrom), dateTo: earlier(end, dateTo) });
  if (groupBy === 'day') {
    for (let day = dateFrom; day <= dateTo; day = addDays(day, 1)) cut(day, day, day);
  } else if (groupBy === 'week') {
    for (let start = weekStart(dateFrom); start <= dateTo; start = addDays(start, 7)) cut(`week:${start}`, start, addDays(start, 6));
  } else if (groupBy === 'month') {
    for (let month = dateFrom.slice(0, 7); month <= dateTo.slice(0, 7); month = nextMonth(month)) {
      cut(month, `${month}-01`, lastDayOfMonth(month));
    }
  } else {
    for (let year = Number(dateFrom.slice(0, 4)); year <= Number(dateTo.slice(0, 4)); year += 1) {
      cut(String(year), `${year}-01-01`, `${year}-12-31`);
    }
  }
  return periods;
}

/**
 * Month labels drop the year when the whole range is one year ("Jan" … "Dec"), so all 12 fit under the
 * Monthly graph; the date range above the graph shows the year (2026-12-07, QA "hindi nakikita ang label ng months").
 */
function axisLabel(period: RevenuePeriod, groupBy: RevenueGroupBy, sameYear: boolean): string {
  if (groupBy === 'day') return shortDay(period.dateFrom);
  if (groupBy === 'week') {
    if (period.dateFrom === period.dateTo) return shortDay(period.dateFrom);
    const sameMonth = period.dateFrom.slice(0, 7) === period.dateTo.slice(0, 7);
    return `${shortDay(period.dateFrom)}-${sameMonth ? Number(period.dateTo.slice(8)) : shortDay(period.dateTo)}`;
  }
  if (groupBy === 'month') return (sameYear ? MONTH_ONLY : SHORT_MONTH).format(toUtcDate(`${period.key}-01`));
  return period.key;
}

function periodTitle(period: RevenuePeriod, groupBy: RevenueGroupBy): string {
  if (groupBy === 'day') return LONG_DAY.format(toUtcDate(period.dateFrom));
  if (groupBy === 'week') return formatDaySpan(period.dateFrom, period.dateTo);
  if (groupBy === 'month') return LONG_MONTH.format(toUtcDate(`${period.key}-01`));
  return period.key;
}

export interface RevenueChartPoint {
  key: string;
  /** Short axis label: "1 PM", "Sun" (Weekly), "8" (Monthly), "Dec 2", "Dec 1-6", "Dec" ("Dec 2026" across years) or "2026". */
  label: string;
  /** Second axis line, Weekly only: "Dec 6" under "Sun". */
  detail?: string;
  /** Full label for the tooltip, the same as the group header. */
  title: string;
  total: number;
  count: number;
  /** The hour/day/month still running (drawn gold), ₱0 too. */
  current?: boolean;
  /** An hour/day/month after the report's last day or hour, not here yet (label only, no bar or value). */
  upcoming?: boolean;
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' });

/**
 * The graph's last day (2026-12-09, user: the whole period, the part not here yet dimmed like Weekly):
 * Weekly its Saturday, Monthly the month's last day, Yearly December 31, Custom its To date.
 */
function revenueChartEnd(report: Pick<RevenueReportData, 'dateFrom' | 'dateTo' | 'interval'>): string {
  if (report.interval === 'week') return later(addDays(sundayWeekStart(report.dateFrom), 6), report.dateTo);
  if (report.interval === 'month') return lastDayOfMonth(report.dateTo.slice(0, 7));
  if (report.interval === 'year') return `${report.dateTo.slice(0, 4)}-12-31`;
  return report.dateTo;
}

/** The Manila hour (0-23) a report still counting today has reached, or null once its last day is over. */
function runningHour(report: Pick<RevenueReportData, 'dateTo' | 'today' | 'cutoffAt'>): number | null {
  if (!revenueCutoffTime(report) || !report.cutoffAt) return null;
  return new Date(new Date(report.cutoffAt).getTime() + MANILA_OFFSET_MS).getUTCHours();
}

/**
 * Every hour/day/month of the period, oldest first, ₱0 ones included (QA Errol 12/9, "kahit yung mga walang kita
 * na araw dapat lumitaw sa graph"; this replaces the Dec 8 "only with payments, except Weekly"). The graph runs
 * to the end of its period (`revenueChartEnd`; Daily = all 24 hours): what comes after the report's last day or
 * hour is `upcoming`, a label with no bar. No payment at all still draws every ₱0 bar.
 */
export function revenueChartPoints(report: RevenueReportData): RevenueChartPoint[] {
  const groups = new Map(report.groups.map((group) => [group.key, group]));
  const sameYear = report.dateFrom.slice(0, 4) === report.dateTo.slice(0, 4);
  const titleOf = (title: string, current: boolean) => `${title}${current ? ' (To Date)' : ''}`;
  const nowHour = runningHour(report);

  if (report.groupBy === 'hour') {
    const day = LONG_DAY.format(toUtcDate(report.dateFrom));
    return Array.from({ length: 24 }, (_, hour) => {
      const key = `hour:${report.dateFrom}T${String(hour).padStart(2, '0')}`;
      const group = groups.get(key);
      const current = Boolean(group?.toDate) || hour === nowHour;
      return {
        key,
        label: hourLabel(hour),
        title: titleOf(group?.label ?? `${day}, ${hourStart(hour)} - ${hourEnd(hour)}`, current),
        total: group?.totals.revenue ?? 0,
        count: group?.totals.count ?? 0,
        current,
        ...(nowHour !== null && hour > nowHour ? { upcoming: true } : {}),
      };
    });
  }

  const weekly = report.interval === 'week' && report.groupBy === 'day';
  // The running day/month holds today; it is gold even before its first payment.
  const today = nowHour === null ? undefined : report.today;
  return revenuePeriods(report.dateFrom, revenueChartEnd(report), report.groupBy).map((period) => {
    const group = groups.get(period.key);
    const day = report.groupBy === 'day' ? toUtcDate(period.dateFrom) : null;
    const current = Boolean(group?.toDate) || (today !== undefined && period.dateFrom <= today && today <= period.dateTo);
    return {
      key: period.key,
      label: day && weekly ? WEEKDAY.format(day)
        : day && report.interval === 'month' ? String(day.getUTCDate())
          : axisLabel(period, report.groupBy, sameYear),
      ...(day && weekly ? { detail: shortDay(period.dateFrom) } : {}),
      title: titleOf(group?.label ?? periodTitle(period, report.groupBy), current),
      total: group?.totals.revenue ?? 0,
      count: group?.totals.count ?? 0,
      current,
      ...(period.dateFrom > report.dateTo ? { upcoming: true } : {}),
    };
  });
}

// ── Hourly graph (a one-day Custom report) ──

/**
 * A one-day Custom report by day: its graph shows the day hour by hour (2026-12-07), from its listed rows.
 * Daily uses the server's hour groups instead (they stay right when the rows are capped), and a one-day
 * Weekly/Monthly report (a Sunday, the 1st) keeps its one day bar.
 */
export const isRevenueHourlyChart = (report: Pick<RevenueReportData, 'dateFrom' | 'dateTo' | 'groupBy' | 'interval'>) =>
  report.groupBy === 'day' && report.dateFrom === report.dateTo && (!report.interval || report.interval === 'custom');

const MANILA_OFFSET_MS = 8 * 3_600_000; // Manila is UTC+8 all year (no daylight saving).
const hourLabel = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
const hourStart = (hour: number) => `${hour % 12 || 12}:00 ${hour < 12 ? 'AM' : 'PM'}`;
const hourEnd = (hour: number) => `${hour % 12 || 12}:59 ${hour < 12 ? 'AM' : 'PM'}`;
const WEEKDAY_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

/**
 * The 24 hours of a one-day report (12 AM to 11 PM, Manila time), ₱0 ones included (2026-12-09), from the payments
 * listed in its groups: each payment counts in the hour it was received. When the day is today, the hour now is
 * current and the later hours are upcoming. Added in cents.
 */
export function revenueHourlyPoints(
  report: Pick<RevenueReportData, 'dateFrom' | 'dateTo' | 'today' | 'cutoffAt' | 'groups'>,
): RevenueChartPoint[] {
  const cents = Array.from({ length: 24 }, () => 0);
  const counts = Array.from({ length: 24 }, () => 0);
  for (const group of report.groups) {
    for (const row of group.rows) {
      const time = new Date(row.receivedAt).getTime();
      if (Number.isNaN(time)) continue;
      const hour = new Date(time + MANILA_OFFSET_MS).getUTCHours();
      cents[hour] = (cents[hour] ?? 0) + Math.round((Number(row.amount) || 0) * 100);
      counts[hour] = (counts[hour] ?? 0) + 1;
    }
  }
  const day = WEEKDAY_DAY.format(toUtcDate(report.dateFrom));
  const nowHour = runningHour(report);
  return cents.map((total, hour) => ({
    key: `hour:${String(hour).padStart(2, '0')}`,
    label: hourLabel(hour),
    title: `${day}, ${hourStart(hour)} - ${hourEnd(hour)}`,
    total: total / 100,
    count: counts[hour] ?? 0,
    current: hour === nowHour,
    ...(nowHour !== null && hour > nowHour ? { upcoming: true } : {}),
  }));
}
