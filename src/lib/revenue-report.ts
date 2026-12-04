import { TRANSACTION_TYPE_LABELS } from '@/lib/transactions';
import type { TransactionType } from '@/lib/types';

/**
 * Revenue Report (Admin + Cashier, 2026-12-04): verified payments received from one day to another,
 * grouped by day, week, month or year in Manila time. The shapes match GET /reports/revenue-report.
 */

export const REVENUE_GROUP_BY = ['day', 'week', 'month', 'year'] as const;
export type RevenueGroupBy = (typeof REVENUE_GROUP_BY)[number];
export const REVENUE_GROUP_BY_LABELS: Record<RevenueGroupBy, string> = { day: 'Day', week: 'Week', month: 'Month', year: 'Year' };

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
  totals: RevenueReportTotals;
  rows: RevenueReportRow[];
}

export interface RevenueReportData {
  dateFrom: string;
  dateTo: string;
  groupBy: RevenueGroupBy;
  totals: RevenueReportTotals & { byMethod: Array<{ method: string; amount: number; count: number }> };
  groups: RevenueReportGroup[];
  /** Rows listed in the groups (at most 5,000); the totals always count every payment. */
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
 * say "Shop Drawing — …" in Payment For.
 */
export const REVENUE_AMOUNT_COLUMNS: readonly RevenueAmountColumn[] = [
  { type: 'project_payment', label: TRANSACTION_TYPE_LABELS.project_payment, types: ['project_payment', 'design_fee'] },
  { type: 'revision_fee', label: TRANSACTION_TYPE_LABELS.revision_fee, types: ['revision_fee'] },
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

export type RevenueQuickRange = 'today' | 'this_week' | 'this_month' | 'this_year';

export const REVENUE_QUICK_RANGES: Array<{ value: RevenueQuickRange; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'this_year', label: 'This Year' },
];

/** From/To of a quick range ending today (a Manila day). Weeks start on Monday, like the report's weeks. */
export function quickRangeDates(range: RevenueQuickRange, today: string) {
  const dateFrom = range === 'today'
    ? today
    : range === 'this_week'
      ? weekStart(today)
      : range === 'this_month'
        ? `${today.slice(0, 7)}-01`
        : `${today.slice(0, 4)}-01-01`;
  return { dateFrom, dateTo: today };
}

/** The page opens on This Month, grouped by day. */
export function defaultRevenueReportParams(today: string): RevenueReportParams {
  return { ...quickRangeDates('this_month', today), groupBy: 'day' };
}

/** Why the From/To dates cannot be reported, or null when they can (the server's rules). */
export function revenueRangeProblem(dateFrom: string, dateTo: string): string | null {
  if (!isReportDay(dateFrom) || !isReportDay(dateTo)) return 'Choose a From and a To date.';
  if (dateFrom > dateTo) return 'The From date must be on or before the To date.';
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

function axisLabel(period: RevenuePeriod, groupBy: RevenueGroupBy): string {
  if (groupBy === 'day') return shortDay(period.dateFrom);
  if (groupBy === 'week') {
    if (period.dateFrom === period.dateTo) return shortDay(period.dateFrom);
    const sameMonth = period.dateFrom.slice(0, 7) === period.dateTo.slice(0, 7);
    return `${shortDay(period.dateFrom)}-${sameMonth ? Number(period.dateTo.slice(8)) : shortDay(period.dateTo)}`;
  }
  if (groupBy === 'month') return SHORT_MONTH.format(toUtcDate(`${period.key}-01`));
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
  /** Short axis label: "Dec 2", "Dec 1-6", "Dec 2026" or "2026". */
  label: string;
  /** Full label for the tooltip, the same as the group header. */
  title: string;
  total: number;
  count: number;
}

/** One point per period of the range, with zero where no payment came in, so the time axis stays true. */
export function revenueChartPoints(report: RevenueReportData): RevenueChartPoint[] {
  const groups = new Map(report.groups.map((group) => [group.key, group]));
  return revenuePeriods(report.dateFrom, report.dateTo, report.groupBy).map((period) => {
    const group = groups.get(period.key);
    return {
      key: period.key,
      label: axisLabel(period, report.groupBy),
      title: group?.label ?? periodTitle(period, report.groupBy),
      total: group?.totals.revenue ?? 0,
      count: group?.totals.count ?? 0,
    };
  });
}
