import { TRANSACTION_TYPE_LABELS } from '@/lib/transactions';
import type { TransactionType } from '@/lib/types';

/**
 * Revenue Report (Admin + Cashier, 2026-12-04): verified payments received from one day to another,
 * grouped by day, week, month or year in Manila time. The shapes match GET /reports/revenue-report.
 */

export const REVENUE_GROUP_BY = ['day', 'week', 'month', 'year'] as const;
export type RevenueGroupBy = (typeof REVENUE_GROUP_BY)[number];
/** "Group By: Day" on the table heading and the PDF; "by day" in the chart subtitle. */
export const REVENUE_GROUP_BY_LABELS: Record<RevenueGroupBy, string> = { day: 'Day', week: 'Week', month: 'Month', year: 'Year' };
/** The Period dropdown's first four options (2026-12-07): each sets the dates (`revenueRangeParams`). */
export const REVENUE_GROUP_BY_BUTTON_LABELS: Record<RevenueGroupBy, string> = { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' };

/** A range may cover at most about ten years (the server's limit). */
export const REVENUE_REPORT_MAX_DAYS = 3660;
/** Up to this many periods the chart shows columns; past it, a line with a light wash. */
export const REVENUE_CHART_BAR_LIMIT = 62;

export interface RevenueReportParams {
  dateFrom: string;
  dateTo: string;
  groupBy: RevenueGroupBy;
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
  /** Today in Manila on the server. */
  today?: string;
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

/** The Monday of the Monday-to-Sunday week holding the day. */
export const weekStart = (day: string) => addDays(day, -((toUtcDate(day).getUTCDay() + 6) % 7));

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
 * Each Period's dates, ending today (a Manila day) (user spec, 2026-12-07): Daily = today only, Weekly = the
 * last 7 days (today and the 6 before it), Monthly = the 1st of this month to today, Yearly = January 1 of this
 * year to today.
 */
export function revenueDefaultRange(period: RevenueGroupBy, today: string): { dateFrom: string; dateTo: string } {
  const [year, month] = today.split('-').map(Number) as [number, number];
  let dateFrom: string;
  if (period === 'week') dateFrom = addDays(today, -6);
  else if (period === 'month') dateFrom = `${year}-${String(month).padStart(2, '0')}-01`;
  else if (period === 'year') dateFrom = `${year}-01-01`;
  else dateFrom = today;
  return { dateFrom, dateTo: today };
}

/**
 * How each Period groups the report (2026-12-07, user spec): Daily = today by day (its graph is per hour, see
 * `revenueHourlyPoints`), Weekly by day, Monthly by week (Monday to Sunday), Yearly by month. Only Custom has a
 * Group By to choose.
 */
export const REVENUE_PERIOD_GROUP_BY: Record<RevenueGroupBy, RevenueGroupBy> = { day: 'day', week: 'day', month: 'week', year: 'month' };

/** The page's first selection: Period Daily (today), by day. No report until Generate Report. */
export function defaultRevenueReportParams(today: string): RevenueReportParams {
  return { ...revenueDefaultRange('day', today), groupBy: REVENUE_PERIOD_GROUP_BY.day };
}

/** The Period dropdown, in this order: Daily, Weekly, Monthly, Yearly, Custom (From/To). */
export const REVENUE_RANGES = [...REVENUE_GROUP_BY, 'custom'] as const;
export type RevenueRange = (typeof REVENUE_RANGES)[number];
export const REVENUE_RANGE_LABELS: Record<RevenueRange, string> = { ...REVENUE_GROUP_BY_BUTTON_LABELS, custom: 'Custom' };

/**
 * The Group By each Period may use (2026-12-07): its own (Daily = Day, Weekly = Day, Monthly = Week, Yearly =
 * Month), fixed (no Group By dropdown); Custom = any of the four, picked in its Group By dropdown.
 */
export const REVENUE_PERIOD_ALLOWED_GROUP_BY: Record<RevenueRange, readonly RevenueGroupBy[]> = {
  day: ['day'],
  week: ['day'],
  month: ['week'],
  year: ['month'],
  custom: REVENUE_GROUP_BY,
};

export const isRevenueGroupByAllowed = (range: RevenueRange, groupBy: RevenueGroupBy) =>
  REVENUE_PERIOD_ALLOWED_GROUP_BY[range].includes(groupBy);

/**
 * The selection after a Period pick: Daily/Weekly/Monthly/Yearly = its dates and its starting Group By;
 * Custom keeps the selected dates and Group By as From/To.
 */
export function revenueRangeParams(range: RevenueRange, current: RevenueReportParams, today: string): RevenueReportParams {
  return range === 'custom' ? current : { ...revenueDefaultRange(range, today), groupBy: REVENUE_PERIOD_GROUP_BY[range] };
}

/** True when two selections ask for the same report. */
export const sameRevenueParams = (a: RevenueReportParams, b: RevenueReportParams) =>
  a.dateFrom === b.dateFrom && a.dateTo === b.dateTo && a.groupBy === b.groupBy;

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

export const formatReportRange = (dateFrom: string, dateTo: string) => `${formatReportDay(dateFrom)} - ${formatReportDay(dateTo)}`;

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
 * Yearly graph; the date range above the graph shows the year (2026-12-07, QA "hindi nakikita ang label ng months").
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
  /** Short axis label: "Dec 2", "Dec 1-6", "Dec" ("Dec 2026" when the range spans years) or "2026". */
  label: string;
  /** Full label for the tooltip, the same as the group header. */
  title: string;
  total: number;
  count: number;
}

/**
 * The last day the graph shows. Monthly shows every week of its month, the weeks still to come at ₱0
 * (2026-12-07, user: "makikita dapat ang ilang weeks meron ang buwan"); every other Period ends with the report.
 */
export function revenueChartEnd(range: RevenueRange | undefined, report: Pick<RevenueReportData, 'dateTo'>): string {
  return range === 'month' ? lastDayOfMonth(report.dateTo.slice(0, 7)) : report.dateTo;
}

/**
 * One point per period from the report's start to `through` (the report's end unless the graph shows more),
 * with zero where no payment came in, so the time axis stays true.
 */
export function revenueChartPoints(report: RevenueReportData, through: string = report.dateTo): RevenueChartPoint[] {
  const groups = new Map(report.groups.map((group) => [group.key, group]));
  const sameYear = report.dateFrom.slice(0, 4) === through.slice(0, 4);
  return revenuePeriods(report.dateFrom, through, report.groupBy).map((period) => {
    const group = groups.get(period.key);
    return {
      key: period.key,
      label: axisLabel(period, report.groupBy, sameYear),
      title: `${group?.label ?? periodTitle(period, report.groupBy)}${group?.toDate ? ' (To Date)' : ''}`,
      total: group?.totals.revenue ?? 0,
      count: group?.totals.count ?? 0,
    };
  });
}

// ── Hourly graph (Daily) ──

/** A one-day report by day: its graph shows the day hour by hour (2026-12-07, user spec "Daily = revenue per hour"). */
export const isRevenueHourlyChart = (report: Pick<RevenueReportData, 'dateFrom' | 'dateTo' | 'groupBy'>) =>
  report.groupBy === 'day' && report.dateFrom === report.dateTo;

const MANILA_OFFSET_MS = 8 * 3_600_000; // Manila is UTC+8 all year (no daylight saving).
const hourLabel = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
const hourStart = (hour: number) => `${hour % 12 || 12}:00 ${hour < 12 ? 'AM' : 'PM'}`;
const hourEnd = (hour: number) => `${hour % 12 || 12}:59 ${hour < 12 ? 'AM' : 'PM'}`;
const WEEKDAY_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

/**
 * The 24 hours of a one-day report (12 AM to 11 PM, Manila time), from the payments listed in its groups:
 * each payment counts in the hour it was received; hours without payments are 0. Added in cents.
 */
export function revenueHourlyPoints(report: Pick<RevenueReportData, 'dateFrom' | 'groups'>): RevenueChartPoint[] {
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
  return cents.map((total, hour) => ({
    key: `hour:${String(hour).padStart(2, '0')}`,
    label: hourLabel(hour),
    title: `${day}, ${hourStart(hour)} - ${hourEnd(hour)}`,
    total: total / 100,
    count: counts[hour] ?? 0,
  }));
}
