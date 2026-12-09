import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addMonths, addYears, isAfter, isBefore, startOfMonth, startOfYear } from 'date-fns';
import { Link } from 'react-router';
import toast from 'react-hot-toast';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarRange, ChevronDown, FileChartColumn, FileText, Loader2 } from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PageError } from '@/components/shared/PageError';
import { previewRevenueReportPdf, useRevenueReportOverview } from '@/hooks/useReports';
import { manilaToday } from '@/lib/delivery-schedule';
import { PreviewBlockedError } from '@/lib/export-preview';
import {
  REVENUE_AMOUNT_COLUMNS, REVENUE_CHART_BAR_LIMIT, REVENUE_CHART_SLOT_PX, REVENUE_GROUP_BY_LABELS,
  REVENUE_RANGES, REVENUE_RANGE_LABELS,
  REVENUE_WEEK_LABEL,
  dateToReportDay, defaultRevenueReportParams, formatIntervalRange, formatPeso, formatReceivedAt, formatReportAmount, formatReportDay, formatReportRange,
  isReportDay, isRevenueHourlyChart, paymentCount, revenueAxisFormatter, revenueAxisTicks, revenueChartNote, revenueChartPoints, revenueCutoffTime, revenueHourlyPoints, revenueColumnRowAmount, revenueColumnTotal, revenueRangeParams, revenueRangeProblem, reportDayToDate,
  revenueTotalLabel, sameRevenueParams,
  type RevenueChartPoint, type RevenueRange, type RevenueReportData, type RevenueReportGroup, type RevenueReportParams,
  type RevenueReportRow, type RevenueReportTotals,
} from '@/lib/revenue-report';
import { serverNow } from '@/lib/server-clock';
import { TRANSACTION_TYPE_LABELS, formatTransactionMethod } from '@/lib/transactions';
import { cn, extractErrorMessage } from '@/lib/utils';
import { useThemeStore } from '@/stores/theme.store';

// Revenue graph colors, as on the Reports page graph it replaces (2026-12-04).
const BAR_COLOR = '#89a9c1';
// The hour/day/month still running, gold as in the layout reference (2026-12-08).
const CURRENT_BAR_COLOR = '#f5b400';
const CHART_SURFACE = {
  light: 'bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.74),rgba(238,242,247,0.96)_68%)]',
  dark: 'bg-[radial-gradient(circle_at_top,rgba(148,163,184,0.16),rgba(2,6,23,0.94)_62%)]',
} as const;
const AXIS_TEXT = 'var(--text-metal-muted-color)';
const GRID = 'var(--color-border)';
// On screen the PDF's six text columns are stacked in three (Date/OR No., Customer/Project, Payment For/Method),
// so the amount columns (Project Payment, Ocular Fee) and Total Rev. fit a 1280 px window.
const TEXT_COLUMN_COUNT = 3;
const COLUMN_COUNT = TEXT_COLUMN_COUNT + REVENUE_AMOUNT_COLUMNS.length + 1;

const mutedText = 'text-slate-500 dark:text-slate-400';

// Wheel distance (px) or finger swipe (px) that moves the calendar one month.
const WHEEL_STEP = 60;
const SWIPE_STEP = 40;
const monthNavButton = cn(buttonVariants({ variant: 'outline', size: 'icon' }), 'h-8 w-8 rounded-full aria-disabled:pointer-events-none aria-disabled:opacity-40');

/** The date grid supports wheel and swipe navigation in addition to month and year selection. */
function ReportDateField({ id, value, min, max, onChange }: {
  id: string; value: string; min?: string; max: string; onChange: (day: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = reportDayToDate(value);
  const minDate = min ? reportDayToDate(min) : undefined;
  const maxDate = reportDayToDate(max) ?? new Date();
  // Match DayPicker's year dropdown range when the report provides no lower date bound.
  const firstMonth = minDate ? startOfMonth(minDate) : startOfYear(addYears(maxDate, -100));
  const lastMonth = startOfMonth(maxDate);
  const [month, setMonth] = useState(() => startOfMonth(selected ?? maxDate));
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (next) setMonth(startOfMonth(selected ?? maxDate));
    setOpen(next);
  };

  const firstTime = firstMonth.getTime();
  const lastTime = lastMonth.getTime();

  // Native listeners: a React wheel listener is passive, so it could not keep the page from scrolling.
  useEffect(() => {
    const dialog = scroller?.closest('[role="dialog"]');
    if (!scroller || !dialog) return;
    const canNavigate = (event: Event) =>
      dialog.scrollHeight <= dialog.clientHeight
      && event.target instanceof Element
      && Boolean(event.target.closest('table'));
    const step = (by: number) => setMonth((current) => {
      const next = addMonths(current, by);
      if (by > 0 && isAfter(next, lastTime)) return current;
      if (by < 0 && isBefore(next, firstTime)) return current;
      return next;
    });
    let wheel = 0;
    let touchY: number | null = null;
    const onWheel = (event: WheelEvent) => {
      if (!canNavigate(event) || event.ctrlKey) return;
      event.preventDefault();
      wheel += event.deltaMode === 1 ? event.deltaY * 40 : event.deltaY;
      if (Math.abs(wheel) < WHEEL_STEP) return;
      step(wheel > 0 ? 1 : -1);
      wheel = 0;
    };
    const onTouchStart = (event: TouchEvent) => {
      touchY = canNavigate(event) && event.touches.length === 1 ? event.touches[0]?.clientY ?? null : null;
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY;
      if (touchY === null || y === undefined || event.touches.length !== 1) return;
      event.preventDefault();
      if (Math.abs(y - touchY) < SWIPE_STEP) return;
      step(y < touchY ? 1 : -1); // Swipe up shows the next month.
      touchY = y;
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    scroller.addEventListener('touchstart', onTouchStart, { passive: true });
    scroller.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('touchstart', onTouchStart);
      scroller.removeEventListener('touchmove', onTouchMove);
    };
  }, [scroller, firstTime, lastTime]);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <button
          id={id}
          type="button"
          className="metal-input flex h-10 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/80"
        >
          <CalendarRange className="h-4 w-4 shrink-0 opacity-60" />
          <span className="min-w-0 truncate">
            {isReportDay(value) ? formatReportDay(value) : <span className="text-muted-foreground">Pick a date</span>}
          </span>
          {/* Phones: no room for the chevron beside the full date in a half-width field. */}
          <ChevronDown className="ml-auto hidden h-4 w-4 shrink-0 opacity-50 sm:block" />
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-sm gap-2 overscroll-contain rounded-2xl border-[color:var(--color-border)] p-3 sm:rounded-2xl sm:p-4"
      >
        <DialogTitle className="pr-8 text-base">{id === 'revenue-date-from' ? 'Choose start date' : 'Choose end date'}</DialogTitle>
        <div ref={setScroller} data-testid={`${id}-calendar`} className="min-w-0 [@media(min-height:480px)]:[&_table]:touch-pinch-zoom">
          <Calendar
            mode="single"
            captionLayout="dropdown"
            navLayout="around"
            reverseYears
            fixedWeeks
            selected={selected}
            month={month}
            onMonthChange={setMonth}
            startMonth={firstMonth}
            endMonth={lastMonth}
            disabled={[{ after: maxDate }, ...(minDate ? [{ before: minDate }] : [])]}
            onSelect={(date) => {
              if (!date) return;
              onChange(dateToReportDay(date));
              setOpen(false);
            }}
            className="p-0 [&_td]:h-[clamp(2rem,8dvh,2.75rem)] [&_td_button]:h-full [&_td_button]:w-full [&_td_button]:text-base [&_td[data-selected=true]]:rounded-lg"
            classNames={{
              month: 'grid w-full min-w-0 grid-cols-[2rem_minmax(0,1fr)_2rem] items-center gap-y-2',
              month_caption: 'flex h-9 min-w-0 items-center justify-center px-1',
              button_previous: monthNavButton,
              button_next: monthNavButton,
              month_grid: 'col-span-full block w-full [&>thead]:block [&>tbody]:block',
              dropdowns: 'flex min-w-0 items-center gap-1.5',
              dropdown_root: 'min-w-0',
              dropdown: 'h-8 w-full rounded-md border border-input bg-background px-1.5 text-sm font-medium text-foreground dark:scheme-dark',
              caption_label: 'sr-only',
              weekdays: 'grid grid-cols-7 gap-1',
              week: 'mt-1 grid grid-cols-7 gap-1',
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RecordLink({ row }: { row: RevenueReportRow }) {
  if (row.projectId) {
    return <Link to={`/projects/${row.projectId}`} className="font-mono text-xs underline underline-offset-4">{row.projectNumber || 'Project'}</Link>;
  }
  if (row.appointmentId) {
    return <Link to={`/appointments/${row.appointmentId}`} className="font-mono text-xs underline underline-offset-4">{row.appointmentNumber || 'Appointment'}</Link>;
  }
  return <span className={cn('text-xs', mutedText)}>—</span>;
}

function ChartTooltip({ active, payload, isDark }: { active?: boolean; payload?: ReadonlyArray<{ payload?: RevenueChartPoint }>; isDark: boolean }) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point || point.upcoming) return null;
  return (
    <div className={isDark
      ? 'metal-panel-strong rounded-lg px-3 py-2 text-slate-50 shadow-[0_18px_34px_rgba(18,22,27,0.18)]'
      : 'metal-panel rounded-lg px-3 py-2 text-[var(--color-card-foreground)] shadow-[0_12px_24px_rgba(18,22,27,0.08)]'}
    >
      <p className={cn('text-xs font-medium', isDark ? 'text-slate-300' : 'text-[var(--text-metal-muted-color)]')}>{point.title}</p>
      <p className="text-sm font-semibold">{formatPeso(point.total)}</p>
      <p className={cn('text-xs', isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]')}>{paymentCount(point.count)}</p>
    </div>
  );
}

// Module constants: new props on every render would make recharts replay the bar animation (values blink).
const BAR_RADIUS: [number, number, number, number] = [6, 6, 0, 0];
/** A ₱0 day keeps a thin bar; an upcoming Weekly day (null) has none. */
const barMinPointSize = (value: unknown) => (value === null || value === undefined ? 0 : 2);

/**
 * Two-line Weekly tick ("Sun" over "Dec 6"); one line elsewhere. Days not here yet are dimmed.
 * A narrow chart (phone) shows only the day number ("6"), so all seven days fit.
 */
function ChartTick({ x, y, payload, points, compact }: { x?: number; y?: number; payload?: { value?: string; index?: number }; points: RevenueChartPoint[]; compact: boolean }) {
  const point = payload?.index === undefined ? undefined : points[payload.index];
  const detail = point?.detail && compact ? point.detail.split(' ').at(-1) : point?.detail;
  return (
    <text x={x} y={y} dy={12} textAnchor="middle" fontSize={12} fill={AXIS_TEXT} opacity={point?.upcoming ? 0.5 : 1}>
      <tspan x={x} fontWeight={point?.detail ? 600 : undefined}>{payload?.value}</tspan>
      {detail ? <tspan x={x} dy={15} fontSize={11}>{detail}</tspan> : null}
    </text>
  );
}

/** Room a bar needs for its value on top ("₱6K", "₱1.2M"); narrower (Yearly's 12 months on a phone), no values. */
const VALUE_LABEL_MIN_PX = 30;
const Y_AXIS_WIDTH = 68;
const CHART_HEIGHT = 260;
/** Room an hour label needs ("11 AM" at 12px, plus a gap). */
const HOUR_LABEL_MIN_PX = 44;

/**
 * Hourly graph labels (2026-12-09): every hour when they fit, else every 2 hours (12 AM, 2 AM, ...), never
 * recharts' own uneven skipping (it dropped 1 AM, 10 AM, 12 PM and 10 PM on a wide screen).
 */
export function revenueHourTickInterval(slotWidth: number): 0 | 1 {
  return slotWidth >= HOUR_LABEL_MIN_PX ? 0 : 1;
}

/**
 * Same look as the Revenue graph that used to be on Reports → Analytics Dashboard (moved here 2026-12-04).
 * 2026-12-09 (QA Errol 12/9): every hour/day/month of the period gets a bar and a label, ₱0 ones too; what is not
 * here yet is a dimmed label with no bar (as Weekly since Dec 8); the one still running is gold; values sit on the
 * bars (not on Monthly's many days; with many bars only on those with payments, when they fit); a note says how far
 * the report counts.
 * 2026-12-09 late (QA Errol, live Custom 01/01-12/09 was a line with a label every ~12 days): a Custom range whose
 * days do not fit scrolls sideways inside the card instead: every day a bar and a label, the ₱ axis fixed on the
 * left, opened at the newest day.
 */
function RevenueChart({ report, isDark }: { report: RevenueReportData; isDark: boolean }) {
  // A one-day Custom report shows its hours from its rows; Daily uses the server's hour groups.
  const hourly = isRevenueHourlyChart(report);
  const fresh = useMemo(
    () => (hourly ? revenueHourlyPoints(report) : revenueChartPoints(report)),
    [hourly, report],
  );
  // A background refresh brings a new report object (a later cutoffAt) with the same bars: keep the same points,
  // so recharts does not replay its bar animation, which hides the values on top until it ends (the "blink").
  const pointsJson = JSON.stringify(fresh);
  const points = useMemo(() => JSON.parse(pointsJson) as RevenueChartPoint[], [pointsJson]);
  const formatAxis = useMemo(() => revenueAxisFormatter(Math.max(0, ...points.map((point) => point.total))), [points]);
  const formatValue = useMemo(() => revenueAxisFormatter(Math.max(10_000, ...points.map((point) => point.total))), [points]);
  const byHour = hourly || report.groupBy === 'hour';
  // Many bars (Daily's 24 hours, a long Custom): a value only on the bars with payments, no row of "₱0".
  const manyBars = points.length > 16;
  // Upcoming hours/days/months get a null value: an axis label, but no bar and no ₱0.
  const bars = useMemo(() => points.map((point) => ({
    ...point,
    bar: point.upcoming ? null : point.total,
    barValue: point.upcoming || (manyBars && point.count === 0) ? null : point.total,
  })), [points, manyBars]);
  // No payment in the whole range: the ₱0 bars still show, with the message under the graph.
  const empty = !points.some((point) => point.count > 0);
  const weekly = points.some((point) => point.detail);
  const note = revenueChartNote(report);
  // Width inside the chart surface; 0 until measured (and in server rendering).
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [chartWidth, setChartWidth] = useState(0);
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setChartWidth(Math.floor(entry?.contentRect.width ?? 0)));
    observer.observe(surface);
    return () => observer.disconnect();
  }, []);
  const fitSlot = chartWidth > 0 ? (chartWidth - 76) / points.length : 0;
  // Custom (or any range past 62 bars) scrolls once a day has less room than its label needs.
  const scroll = (report.interval === 'custom' || points.length > REVENUE_CHART_BAR_LIMIT)
    && chartWidth > 0 && fitSlot < REVENUE_CHART_SLOT_PX;
  const slotWidth = scroll ? REVENUE_CHART_SLOT_PX : fitSlot;
  // Room per day too small for "Dec 10" (about 48 px) → the tick shows "10".
  const compact = chartWidth > 0 && slotWidth < 48;
  const showValues = report.interval !== 'month' && slotWidth >= VALUE_LABEL_MIN_PX;
  const hourTickInterval = byHour && !scroll && chartWidth > 0 ? revenueHourTickInterval(slotWidth) : undefined;

  const groupByMonth = report.groupBy === 'month';
  // The scrolling graph is two charts (fixed ₱ axis, scrolling bars): both get the same ticks.
  const axisTicks = useMemo(() => (empty ? [0] : revenueAxisTicks(Math.max(0, ...points.map((point) => point.total)))), [empty, points]);
  // Opens at the newest day (the end); scrolling left shows older days.
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (scroll && scroller) scroller.scrollLeft = scroller.scrollWidth;
  }, [scroll, points]);

  // The graph is built only when its inputs change: a background refresh re-renders this card (the note's time),
  // and fresh recharts props would replay the bar animation, which hides the values on the bars (the "blink").
  const chart = useMemo(() => {
  const tick = { fontSize: 12, fill: AXIS_TEXT };
  // Every bar keeps its label when they fit; recharts skips some only when they would overlap (many bars, or
  // Yearly's months and a short Custom's days on a phone). Weekly's short ticks always fit. ChartTick dims the
  // labels of what is not here yet.
  const xAxis = (
    <XAxis
      dataKey="label"
      tick={<ChartTick points={points} compact={compact} />}
      height={weekly ? 44 : 30}
      interval={hourTickInterval ?? (scroll || weekly || (points.length <= 16 && !compact) ? 0 : 'preserveStartEnd')}
      stroke={GRID}
      tickLine={false}
      axisLine={false}
      minTickGap={groupByMonth ? 4 : 8}
    />
  );
  // All ₱0: one "₱0" tick at the bottom (recharts would repeat ₱0 up an empty axis).
  const yAxis = (
    <YAxis
      width={68}
      tick={tick}
      stroke={GRID}
      tickLine={false}
      axisLine={false}
      tickFormatter={formatAxis}
      {...(empty ? { domain: [0, 1], ticks: [0] } : {})}
    />
  );
  const grid = <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />;
  const margin = { top: showValues ? 22 : 8, right: 8, left: 0, bottom: 0 };
  const series = (
    <Bar dataKey="bar" name="Revenue" fill={BAR_COLOR} maxBarSize={56} activeBar={false} radius={BAR_RADIUS} minPointSize={barMinPointSize}>
      {points.map((point) => <Cell key={point.key} fill={point.current ? CURRENT_BAR_COLOR : BAR_COLOR} />)}
      {showValues ? (
        <LabelList dataKey="barValue" position="top" offset={6} fontSize={11} fontWeight={700} fill={isDark ? '#dfebf6' : '#2b3440'} formatter={(value) => formatValue(Number(value) || 0)} />
      ) : null}
    </Bar>
  );
  const tooltip = <Tooltip cursor={false} content={<ChartTooltip isDark={isDark} />} />;

  if (scroll) {
    const domain: [number, number] = [0, axisTicks.at(-1) || 1];
    return (
      <div id="revenue-chart-scroll" className="flex">
        {/* The ₱ axis stays put; its plot area is a few pixels wide and empty. */}
        <BarChart width={Y_AXIS_WIDTH + 2} height={CHART_HEIGHT} data={bars} margin={{ ...margin, right: 2 }} className="shrink-0">
          <XAxis dataKey="label" height={30} tick={false} tickLine={false} axisLine={false} />
          <YAxis width={Y_AXIS_WIDTH} tick={tick} stroke={GRID} tickLine={false} axisLine={false} tickFormatter={formatAxis} domain={domain} ticks={axisTicks} />
          {/* recharts draws an axis only for a chart with a series: an invisible one. */}
          <Bar dataKey="bar" fill="none" isAnimationActive={false} activeBar={false} />
        </BarChart>
        <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden pb-1">
          <BarChart width={points.length * REVENUE_CHART_SLOT_PX + 8} height={CHART_HEIGHT} data={bars} margin={margin}>
            {grid}
            {xAxis}
            <YAxis hide domain={domain} ticks={axisTicks} />
            {tooltip}
            {series}
          </BarChart>
        </div>
      </div>
    );
  }

  return (
          <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
            <BarChart data={bars} margin={margin}>
              {grid}
              {xAxis}
              {yAxis}
              {tooltip}
              {series}
            </BarChart>
          </ResponsiveContainer>
          );
  }, [points, bars, showValues, empty, weekly, compact, groupByMonth, isDark, formatAxis, formatValue, scroll, axisTicks, hourTickInterval]);

  return (
    <Card className={cn(isDark ? 'metal-panel-strong' : 'metal-panel', 'rounded-[1.6rem] border-[color:var(--color-border)]/60')}>
      <CardContent className="p-4 sm:p-5">
        <h2 className={cn('text-base font-semibold', isDark ? 'text-slate-50' : 'text-[var(--color-card-foreground)]')}>Revenue</h2>
        <p className={cn('mt-1 text-sm', isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]')}>
          {/* Custom: no "by day" (QA Errol 12/9 late); the graph shows how it is grouped. */}
          Verified payments received, {formatIntervalRange(report)}
          {report.interval === 'custom' ? '' : `, by ${byHour ? 'hour' : REVENUE_GROUP_BY_LABELS[report.groupBy].toLowerCase()}`}.
        </p>
        <div ref={surfaceRef} className={cn('mt-3 rounded-[1.35rem] border border-[color:var(--color-border)]/55 p-3', isDark ? CHART_SURFACE.dark : CHART_SURFACE.light)}>
          {chart}
        </div>
        {scroll && (
          <p id="revenue-chart-scroll-hint" className={cn('mt-2 text-xs', isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]')}>
            Scroll the graph sideways to see every day from {formatReportDay(report.dateFrom)}.
          </p>
        )}
        {empty && (
          <p id="revenue-chart-empty" className={cn('mt-2 text-sm font-medium', isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]')}>
            No revenue for this date range.
          </p>
        )}
        {note && <p id="revenue-chart-note" className={cn('mt-2 text-xs', isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]')}>{note}</p>}
      </CardContent>
    </Card>
  );
}

/** The cards above the graph (QA Errol 12/9: back on top like the first layout, "By Method" removed). */
function SummaryCards({ report }: { report: RevenueReportData }) {
  const { totals } = report;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Card className="rounded-2xl">
        <CardContent className="p-4">
          {/* Week-to-date / Month-to-date / Year-to-date revenue while the period runs (2026-12-08). */}
          <p id="revenue-total-label" className={cn('text-xs font-medium uppercase tracking-wider', mutedText)}>{revenueTotalLabel(report.interval, report.dateTo)}</p>
          <p className="mt-1 text-2xl font-bold">{formatPeso(totals.revenue)}</p>
          <p className={cn('mt-1 text-xs', mutedText)}>
            {paymentCount(totals.count)} · {formatIntervalRange(report)}
          </p>
        </CardContent>
      </Card>
      <Card className="rounded-2xl">
        <CardContent className="p-4">
          <p className={cn('text-xs font-medium uppercase tracking-wider', mutedText)}>By type</p>
          <dl className="mt-2 space-y-1 text-sm">
            {REVENUE_AMOUNT_COLUMNS.map((column) => (
              <div key={column.type} className="flex items-center justify-between gap-3">
                <dt className={mutedText}>{column.label}</dt>
                <dd className="font-semibold tabular-nums">{formatPeso(revenueColumnTotal(column, totals))}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}

const cellPadding = 'px-3 py-3 @min-[72rem]/report:px-4';
const amountCell = cn(cellPadding, 'whitespace-nowrap text-right text-xs tabular-nums @min-[72rem]/report:text-sm');

function AmountCells({ totals }: { totals: RevenueReportTotals }) {
  return (
    <>
      {REVENUE_AMOUNT_COLUMNS.map((column) => (
        <TableCell key={column.type} className={amountCell}>{formatReportAmount(revenueColumnTotal(column, totals))}</TableCell>
      ))}
      <TableCell className={amountCell}>{formatReportAmount(totals.revenue)}</TableCell>
    </>
  );
}

function StackedHead({ top, bottom, className }: { top: string; bottom?: string; className?: string }) {
  return (
    <TableHead scope="col" className={cn('h-auto align-bottom text-xs leading-snug', cellPadding, className)}>
      <span className="block">{top}</span>
      {bottom && <span className="block font-normal">{bottom}</span>}
    </TableHead>
  );
}

const totalsLabel = (group: RevenueReportGroup) => `${group.label}${group.toDate ? ' (To Date)' : ''} Totals (${paymentCount(group.totals.count)})`;
const noPayments = <p className={cn('px-4 py-3 text-xs', mutedText)}>No verified payments.</p>;

/**
 * The report as on the PDF: a gray "Verified Payments" bar, then per group its rows and Totals.
 * Newest period first (2026-12-05). Only Weekly lists days without payments (P0, 2026-12-08); the server sends
 * no empty groups for the other intervals.
 */
function ReportTable({ report }: { report: RevenueReportData }) {
  const groups = useMemo(() => [...report.groups].reverse(), [report.groups]);
  return (
    <>
      {/* Phones and narrow windows: cards */}
      <div className="@min-[56rem]/report:hidden">
        {groups.map((group) => (
          <section key={group.key} className="border-b border-[color:var(--color-border)]">
            <h3 className="px-4 pt-4 text-sm font-bold underline underline-offset-4">{group.label}</h3>
            {group.rows.length === 0 && noPayments}
            <div className="divide-y divide-[color:var(--color-border)]/70">
              {group.rows.map((row) => {
                const received = formatReceivedAt(row.receivedAt);
                return (
                  <div key={`${row.source}-${row.id}`} className="space-y-1 px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold">{row.customerName}</p>
                        <p className={cn('break-words text-xs', mutedText)}>{row.description}</p>
                      </div>
                      <p className="shrink-0 text-sm font-bold tabular-nums">{formatPeso(row.amount)}</p>
                    </div>
                    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-xs', mutedText)}>
                      {/* No "Revision Fee" tag (2026-12-05): no Revision Fee column; Payment For already names it. */}
                      {row.type !== 'revision_fee' && <span>{TRANSACTION_TYPE_LABELS[row.type]}</span>}
                      <span>{formatTransactionMethod(row.method)}</span>
                      <span>{received.date} {received.time}</span>
                      {row.receiptNumber && <span className="font-mono">OR {row.receiptNumber}</span>}
                      <RecordLink row={row} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-start justify-between gap-3 bg-slate-100/80 px-4 py-2 text-sm font-semibold dark:bg-slate-800/60">
              <span>{totalsLabel(group)}</span>
              <span className="shrink-0 tabular-nums">{formatPeso(group.totals.revenue)}</span>
            </div>
          </section>
        ))}
        <div className="flex items-start justify-between gap-3 bg-slate-200/80 px-4 py-3 text-sm font-bold dark:bg-slate-800">
          <span>Grand Total ({paymentCount(report.totals.count)})</span>
          <span className="shrink-0 tabular-nums">{formatPeso(report.totals.revenue)}</span>
        </div>
      </div>

      {/* Wide windows: the PDF's table */}
      <div className="hidden @min-[56rem]/report:block">
        <Table className="table-fixed">
          <colgroup>
            <col className="w-[16%]" />
            <col className="w-[18%]" />
            <col />
            <col className="w-[14%]" />
            <col className="w-[12%]" />
            <col className="w-[14%]" />
          </colgroup>
          <TableHeader>
            <TableRow>
              <StackedHead top="Date" bottom="OR No." />
              <StackedHead top="Customer" bottom="Project ID" />
              <StackedHead top="Payment For" bottom="Method" />
              {REVENUE_AMOUNT_COLUMNS.map((column) => <StackedHead key={column.type} top={column.label} className="text-right" />)}
              <StackedHead top="Total Rev." className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((group) => (
              <Fragment key={group.key}>
                <TableRow className="hover:bg-transparent dark:hover:bg-transparent">
                  <TableCell colSpan={COLUMN_COUNT} className={cn(cellPadding, 'pt-4 text-sm font-bold')}>
                    <span className="underline underline-offset-4">{group.label}</span>
                  </TableCell>
                </TableRow>
                {group.rows.length === 0 && (
                  <TableRow className="hover:bg-transparent dark:hover:bg-transparent">
                    <TableCell colSpan={COLUMN_COUNT} className={cn(cellPadding, 'text-xs', mutedText)}>No verified payments.</TableCell>
                  </TableRow>
                )}
                {group.rows.map((row) => {
                  const received = formatReceivedAt(row.receivedAt);
                  return (
                    <TableRow key={`${row.source}-${row.id}`}>
                      <TableCell className={cn(cellPadding, 'align-top text-xs')}>
                        <p>{received.date} <span className={cn(mutedText, 'whitespace-nowrap')}>{received.time}</span></p>
                        <p className="mt-1 font-mono text-[11px] [overflow-wrap:anywhere]">{row.receiptNumber || '-'}</p>
                      </TableCell>
                      <TableCell className={cn(cellPadding, 'align-top text-sm [overflow-wrap:anywhere]')}>
                        <p>{row.customerName}</p>
                        <p className="mt-1"><RecordLink row={row} /></p>
                      </TableCell>
                      <TableCell className={cn(cellPadding, 'align-top text-sm [overflow-wrap:anywhere]')}>
                        <p>{row.description}</p>
                        <p className={cn('mt-1 text-xs', mutedText)}>{formatTransactionMethod(row.method)}</p>
                      </TableCell>
                      {REVENUE_AMOUNT_COLUMNS.map((column) => {
                        const amount = revenueColumnRowAmount(column, row);
                        return (
                          <TableCell
                            key={column.type}
                            className={cn(amountCell, amount === 0 && 'text-slate-400 dark:text-slate-500')}
                          >
                            {formatReportAmount(amount)}
                          </TableCell>
                        );
                      })}
                      <TableCell className={cn(amountCell, 'font-semibold')}>{formatReportAmount(row.amount)}</TableCell>
                    </TableRow>
                  );
                })}
                <TableRow className="border-t-2 border-t-slate-400 bg-slate-100/70 text-sm font-semibold hover:bg-slate-100/70 dark:border-t-slate-500 dark:bg-slate-800/50 dark:hover:bg-slate-800/50">
                  <TableCell colSpan={TEXT_COLUMN_COUNT} className={cn(cellPadding, 'text-right')}>{totalsLabel(group)}</TableCell>
                  <AmountCells totals={group.totals} />
                </TableRow>
              </Fragment>
            ))}
            <TableRow className="border-t-[3px] border-t-slate-600 bg-slate-200/80 text-sm font-bold hover:bg-slate-200/80 dark:border-t-slate-400 dark:bg-slate-800 dark:hover:bg-slate-800">
              <TableCell colSpan={TEXT_COLUMN_COUNT} className={cn(cellPadding, 'text-right')}>Grand Total ({paymentCount(report.totals.count)})</TableCell>
              <AmountCells totals={report.totals} />
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </>
  );
}

/**
 * Revenue Report (Admin + Cashier): verified payments by day, week, month or year, with a PDF.
 * The Report Interval sets the dates: the current period so far, ending today (Manila) (QA Errol 12/8, 2026-12-08):
 * Daily = today by hour (up to now), Weekly = this Sunday-to-Saturday week by day ("Sun to Sat", ₱0 days shown),
 * Monthly = this month by day, Yearly = this year by month, Custom = From/To by day (one day = hourly graph).
 * The table and PDF list only hours/days/months with payments, except Weekly; the graph shows every one of the
 * period, ₱0 too (2026-12-09). No interval has a Group By dropdown (2026-12-07).
 * Choosing changes nothing on screen: the report (cards, graph, table, PDF)
 * changes only on Generate Report. Export PDF is the generated report, disabled until there is one.
 */
export function RevenueReportPage() {
  const { resolvedTheme } = useThemeStore();
  const isDark = resolvedTheme === 'dark';
  const today = useMemo(() => manilaToday(serverNow()), []);
  // What is being chosen (draft) and the report on screen (applied, null until the first Generate Report).
  const [draft, setDraft] = useState<RevenueReportParams>(() => defaultRevenueReportParams(today));
  const [applied, setApplied] = useState<RevenueReportParams | null>(null);
  const [range, setRange] = useState<RevenueRange>('day');
  const customOpen = range === 'custom';
  const [previewing, setPreviewing] = useState(false);

  const rangeProblem = revenueRangeProblem(draft.dateFrom, draft.dateTo, today);
  const overview = useRevenueReportOverview(applied ?? draft, Boolean(applied));
  const { isError, isFetching, refetch } = overview;
  // Busy (dimmed + spinner) only for a load the user started: a new selection or Generate Report on the same one.
  // Background refreshes (every minute, socket, focus) update quietly, so the bars and their values never blink.
  const [refreshing, setRefreshing] = useState(false);
  const busy = Boolean(applied) && isFetching && (!overview.data || overview.isPlaceholderData || refreshing);
  // Nothing before the first Generate Report, even if this selection is in the cache from an earlier visit.
  const report = applied ? overview.data : undefined;
  // The PDF is the generated report, once it is on screen.
  const showsApplied = Boolean(report && applied && sameRevenueParams(report, applied));
  const changed = Boolean(applied && !sameRevenueParams(applied, draft));
  const selectedRange = isReportDay(draft.dateFrom) && isReportDay(draft.dateTo)
    ? `${formatReportRange(draft.dateFrom, draft.dateTo)}${draft.interval === 'week' ? ` · ${REVENUE_WEEK_LABEL}` : ''}`
    : '—';

  const setDate = (key: 'dateFrom' | 'dateTo', value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const pickRange = (next: RevenueRange) => {
    setDraft((current) => revenueRangeParams(next, current, today));
    setRange(next);
  };
  const generate = () => {
    if (rangeProblem) return;
    if (applied && sameRevenueParams(applied, draft)) {
      setRefreshing(true);
      void refetch().finally(() => setRefreshing(false));
    }
    else setApplied({ ...draft });
  };

  const handleExportPdf = async () => {
    if (!report) return;
    setPreviewing(true);
    try {
      await previewRevenueReportPdf(report);
    } catch (error) {
      toast.error(error instanceof PreviewBlockedError ? error.message : extractErrorMessage(error, 'Failed to open the Revenue Report PDF'));
    } finally {
      setPreviewing(false);
    }
  };

  const selectClass = 'h-10 rounded-xl border-[color:var(--color-border)] bg-white/50 text-[#161a20] dark:border-[color:var(--color-border)] dark:bg-slate-900/50 dark:text-slate-100';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#171b21] dark:text-slate-100">
            <FileChartColumn className="h-6 w-6" /> Revenue Report
          </h1>
          <p className="mt-1 text-sm text-[#616a74] dark:text-slate-400">
            Choose a Report Interval, then click Generate Report.
          </p>
        </div>
        <Button variant="gold" className="rounded-lg" onClick={handleExportPdf} disabled={previewing || !showsApplied}>
          {previewing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
          Export PDF
        </Button>
      </div>

      <Card className="rounded-2xl">
        <CardContent className="space-y-4 p-4">
          {/* Report Interval sets the dates and the grouping; Custom shows From/To (2026-12-07). */}
          <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
            <div className="col-span-2 min-w-0 space-y-1.5 sm:col-span-1 sm:w-44">
              <Label htmlFor="revenue-range" className="block">Report Interval</Label>
              <Select value={range} onValueChange={(value) => pickRange(value as RevenueRange)}>
                <SelectTrigger id="revenue-range" className={selectClass}>
                  <SelectValue>{REVENUE_RANGE_LABELS[range]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {REVENUE_RANGES.map((option) => (
                    <SelectItem key={option} value={option} className="data-[state=checked]:font-semibold">{REVENUE_RANGE_LABELS[option]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              variant="gold"
              className="col-span-2 h-10 rounded-xl sm:col-span-1"
              onClick={generate}
              disabled={Boolean(rangeProblem)}
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Generate Report
            </Button>
          </div>
          {customOpen && (
            <div id="revenue-custom-range" className="grid grid-cols-2 gap-3 sm:max-w-[22.75rem]">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="revenue-date-from" className="block">From</Label>
                <ReportDateField id="revenue-date-from" value={draft.dateFrom}
                  max={draft.dateTo && draft.dateTo < today ? draft.dateTo : today}
                  onChange={(day) => setDate('dateFrom', day)} />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="revenue-date-to" className="block">To</Label>
                <ReportDateField id="revenue-date-to" value={draft.dateTo} min={draft.dateFrom || undefined} max={today}
                  onChange={(day) => setDate('dateTo', day)} />
              </div>
            </div>
          )}
          {rangeProblem && <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{rangeProblem}</p>}
          {!rangeProblem && changed && (
            <p id="revenue-changed" role="status" className="rounded-lg border border-[#f5b400]/40 bg-[#f5b400]/10 px-3 py-2 text-sm text-[#9a6b00] dark:text-[#ffd36b]">
              Selected {selectedRange}, by {REVENUE_GROUP_BY_LABELS[draft.groupBy].toLowerCase()}. The report below has not changed. Click Generate Report.
            </p>
          )}
          {isError && report && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              Could not refresh the report.{' '}
              <button type="button" className="font-medium underline underline-offset-4" onClick={() => refetch()}>Try again</button>
            </p>
          )}
        </CardContent>
      </Card>

      {!applied ? (
        <div id="revenue-no-report" className="rounded-2xl border border-dashed border-[color:var(--color-border)] px-4 py-8 text-center">
          <p className="text-sm font-medium text-[#171b21] dark:text-slate-100">No report yet.</p>
          <p className={cn('mt-1 text-sm', mutedText)}>
            Choose a Report Interval ({selectedRange}) and click <span className="font-semibold text-[#9a6b00] dark:text-[#ffd36b]">Generate Report</span>.
          </p>
        </div>
      ) : isError && !report ? (
        <PageError message="Failed to load the revenue report" onRetry={refetch} />
      ) : !report ? (
        <div className="space-y-6">
          <div className="grid gap-3 md:grid-cols-2">
            {[0, 1].map((key) => <Skeleton key={key} className="h-24 w-full rounded-2xl" />)}
          </div>
          <Skeleton className="h-80 w-full rounded-2xl" />
        </div>
      ) : (
        <RevenueReportView report={report} isDark={isDark} isFetching={busy} />
      )}
    </div>
  );
}

/** The generated report: its date range, cards, graph and table, all from the same report. */
export function RevenueReportView({ report, isDark, isFetching = false }: {
  report: RevenueReportData; isDark: boolean; isFetching?: boolean;
}) {
  return (
    <div className={cn('space-y-6 transition-opacity', isFetching && 'opacity-60')} aria-busy={isFetching}>
      {/* A range ending today keeps counting by itself: short "· up to now", no badge (user 2026-12-08). */}
      <p
        id="revenue-selected-range"
        className={cn('text-sm', mutedText)}
        title={revenueCutoffTime(report) ? 'Counting up to now. New verified payments are added automatically.' : undefined}
      >
        Date range: <span className="font-semibold text-[#171b21] dark:text-slate-100">{formatIntervalRange(report)}{revenueCutoffTime(report) ? ' · up to now' : ''}</span>
      </p>
      {/* Cards above the graph on every screen (QA Errol 12/9; replaces the Dec 7 cards-right-of-the-graph). */}
      <SummaryCards report={report} />
      <RevenueChart report={report} isDark={isDark} />

      <Card className="overflow-hidden rounded-2xl">
        <CardContent className="@container/report p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <h2 className="text-base font-semibold">
              {formatIntervalRange(report)} · Group By: {REVENUE_GROUP_BY_LABELS[report.groupBy]}
            </h2>
            <span className={cn('text-xs', mutedText)}>Amounts in PHP</span>
          </div>
          <div className="border-y border-[color:var(--color-border)] bg-slate-200/80 px-4 py-2 text-center text-sm font-bold dark:bg-slate-800">
            Verified Payments
          </div>
          {report.groups.length === 0 ? (
            <p id="revenue-table-empty" className={cn('p-6 text-center text-sm', mutedText)}>
              No revenue for this date range.
            </p>
          ) : (
            <ReportTable report={report} />
          )}
          {report.rowLimitReached && (
            <p className={cn('px-4 py-3 text-xs', mutedText)}>
              Showing the latest {report.rowCount.toLocaleString('en-PH')} of {report.totals.count.toLocaleString('en-PH')} payments. The totals include every payment.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
