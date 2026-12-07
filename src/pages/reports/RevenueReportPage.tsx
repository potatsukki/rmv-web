import { Fragment, useEffect, useMemo, useState } from 'react';
import { addMonths, addYears, isAfter, isBefore, startOfMonth, startOfYear } from 'date-fns';
import { Link } from 'react-router';
import toast from 'react-hot-toast';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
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
  REVENUE_AMOUNT_COLUMNS, REVENUE_CHART_BAR_LIMIT, REVENUE_GROUP_BY_LABELS, REVENUE_PERIOD_ALLOWED_GROUP_BY,
  REVENUE_RANGES, REVENUE_RANGE_LABELS,
  dateToReportDay, defaultRevenueReportParams, formatPeso, formatReceivedAt, formatReportAmount, formatReportDay, formatReportRange,
  isReportDay, isRevenueGroupByAllowed, isRevenueHourlyChart, paymentCount, revenueAxisFormatter, revenueChartEnd, revenueChartPoints, revenueHourlyPoints, revenueColumnRowAmount, revenueColumnTotal, revenueRangeParams, revenueRangeProblem, reportDayToDate,
  sameRevenueParams,
  type RevenueChartPoint, type RevenueGroupBy, type RevenueRange, type RevenueReportData, type RevenueReportGroup, type RevenueReportParams,
  type RevenueReportRow, type RevenueReportTotals,
} from '@/lib/revenue-report';
import { serverNow } from '@/lib/server-clock';
import { TRANSACTION_TYPE_LABELS, formatTransactionMethod } from '@/lib/transactions';
import { cn, extractErrorMessage } from '@/lib/utils';
import { useThemeStore } from '@/stores/theme.store';

// Revenue graph colors, as on the Reports page graph it replaces (2026-12-04).
const BAR_COLOR = '#89a9c1';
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
  if (!point) return null;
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

/** Same look as the Revenue graph that used to be on Reports → Analytics Dashboard (moved here 2026-12-04). */
function RevenueChart({ report, isDark, range }: { report: RevenueReportData; isDark: boolean; range?: RevenueRange }) {
  // A one-day report (Daily) shows its 24 hours; every other report one bar per day/week/month/year (2026-12-07).
  // Monthly runs to the month's last week (`revenueChartEnd`).
  const hourly = isRevenueHourlyChart(report);
  const points = useMemo(
    () => (hourly ? revenueHourlyPoints(report) : revenueChartPoints(report, revenueChartEnd(range, report))),
    [hourly, range, report],
  );
  const formatAxis = useMemo(() => revenueAxisFormatter(Math.max(0, ...points.map((point) => point.total))), [points]);

  const tick = { fontSize: 12, fill: AXIS_TEXT };
  // Hourly: a label every 3 hours (12 AM, 3 AM … 9 PM), every 6 on a narrow screen, always evenly spaced;
  // the tooltip names each hour.
  const hourTicks = useMemo(() => (hourly ? points.filter((_, hour) => hour % 3 === 0).map((point) => point.label) : undefined), [hourly, points]);
  const xAxis = hourly
    ? <XAxis dataKey="label" ticks={hourTicks} interval="equidistantPreserveStart" tick={tick} stroke={GRID} tickLine={false} axisLine={false} minTickGap={8} />
    // Month labels ("Jan" … "Dec") get a smaller gap so all 12 show on a desktop screen (2026-12-07).
    : <XAxis dataKey="label" tick={tick} stroke={GRID} tickLine={false} axisLine={false} minTickGap={report.groupBy === 'month' ? 4 : 12} />;
  const yAxis = <YAxis width={68} tick={tick} stroke={GRID} tickLine={false} axisLine={false} tickFormatter={formatAxis} />;
  const grid = <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />;

  return (
    <Card className={cn(isDark ? 'metal-panel-strong' : 'metal-panel', 'rounded-[1.6rem] border-[color:var(--color-border)]/60')}>
      <CardContent className="p-4 sm:p-5">
        <h2 className={cn('text-base font-semibold', isDark ? 'text-slate-50' : 'text-[var(--color-card-foreground)]')}>Revenue</h2>
        <p className={cn('mt-1 text-sm', isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]')}>
          Verified payments received, {formatReportRange(report.dateFrom, report.dateTo)}, by {hourly ? 'hour' : REVENUE_GROUP_BY_LABELS[report.groupBy].toLowerCase()}.
        </p>
        <div className={cn('mt-3 rounded-[1.35rem] border border-[color:var(--color-border)]/55 p-3', isDark ? CHART_SURFACE.dark : CHART_SURFACE.light)}>
          <ResponsiveContainer width="100%" height={260}>
            {points.length <= REVENUE_CHART_BAR_LIMIT ? (
              <BarChart data={points}>
                {grid}
                {xAxis}
                {yAxis}
                <Tooltip cursor={false} content={<ChartTooltip isDark={isDark} />} />
                <Bar dataKey="total" name="Revenue" fill={BAR_COLOR} maxBarSize={points.length === 1 ? 96 : undefined} activeBar={false} radius={[6, 6, 0, 0]} />
              </BarChart>
            ) : (
              <AreaChart data={points}>
                {grid}
                {xAxis}
                {yAxis}
                <Tooltip cursor={{ stroke: AXIS_TEXT, strokeWidth: 1 }} content={<ChartTooltip isDark={isDark} />} />
                <Area
                  type="linear"
                  dataKey="total"
                  name="Revenue"
                  stroke={BAR_COLOR}
                  strokeWidth={2}
                  fill={BAR_COLOR}
                  fillOpacity={0.25}
                  dot={false}
                  activeDot={{ r: 4, fill: BAR_COLOR, stroke: 'var(--color-card)', strokeWidth: 2 }}
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

function SummaryCards({ report }: { report: RevenueReportData }) {
  const { totals } = report;
  return (
    <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-1">
      <Card className="rounded-2xl">
        <CardContent className="p-3">
          <p className={cn('text-xs font-medium uppercase tracking-wider', mutedText)}>Total revenue</p>
          <p className="mt-0.5 text-xl font-bold">{formatPeso(totals.revenue)}</p>
          <p className={cn('mt-1 text-xs', mutedText)}>
            {paymentCount(totals.count)} · {formatReportRange(report.dateFrom, report.dateTo)}
          </p>
        </CardContent>
      </Card>
      <Card className="rounded-2xl">
        <CardContent className="p-3">
          <p className={cn('text-xs font-medium uppercase tracking-wider', mutedText)}>By type</p>
          <dl className="mt-1.5 space-y-0.5 text-sm">
            {REVENUE_AMOUNT_COLUMNS.map((column) => (
              <div key={column.type} className="flex items-center justify-between gap-3">
                <dt className={mutedText}>{column.label}</dt>
                <dd className="font-semibold tabular-nums">{formatPeso(revenueColumnTotal(column, totals))}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <Card className="rounded-2xl">
        <CardContent className="p-3">
          <p className={cn('text-xs font-medium uppercase tracking-wider', mutedText)}>By method</p>
          {totals.byMethod.length === 0 ? (
            <p className={cn('mt-1.5 text-sm', mutedText)}>—</p>
          ) : (
            <dl className="mt-1.5 space-y-0.5 text-sm">
              {totals.byMethod.map((entry) => (
                <div key={entry.method} className="flex items-center justify-between gap-3">
                  <dt className={mutedText}>{formatTransactionMethod(entry.method)} <span className="text-xs">({entry.count})</span></dt>
                  <dd className="font-semibold tabular-nums">{formatPeso(entry.amount)}</dd>
                </div>
              ))}
            </dl>
          )}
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

/** "To Date" next to the current day/week/month/year, which is still running (2026-12-05). */
function ToDateBadge({ group }: { group: RevenueReportGroup }) {
  if (!group.toDate) return null;
  return (
    <span className="ml-2 inline-block rounded-full border border-[#f5b400]/40 bg-[#f5b400]/10 px-2 py-0.5 align-middle text-[11px] font-semibold text-[#9a6b00] no-underline dark:text-[#ffd36b]">
      To Date
    </span>
  );
}

const totalsLabel = (group: RevenueReportGroup) => `${group.label}${group.toDate ? ' (To Date)' : ''} Totals (${paymentCount(group.totals.count)})`;
const noPayments = <p className={cn('px-4 py-3 text-xs', mutedText)}>No verified payments.</p>;

/**
 * The report as on the PDF: a gray "Verified Payments" bar, then per group its rows and Totals.
 * Newest period first (2026-12-05); a period without payments shows P0.
 */
function ReportTable({ report }: { report: RevenueReportData }) {
  const groups = useMemo(() => [...report.groups].reverse(), [report.groups]);
  return (
    <>
      {/* Phones and narrow windows: cards */}
      <div className="@min-[56rem]/report:hidden">
        {groups.map((group) => (
          <section key={group.key} className="border-b border-[color:var(--color-border)]">
            <h3 className="px-4 pt-4 text-sm font-bold"><span className="underline underline-offset-4">{group.label}</span><ToDateBadge group={group} /></h3>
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
                    <span className="underline underline-offset-4">{group.label}</span><ToDateBadge group={group} />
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
 * The Period sets the dates, ending today (Manila) (user spec, 2026-12-07): Daily = today (hourly graph), Weekly =
 * the last 7 days by day, Monthly = this month by week, Yearly = this year by month, Custom =
 * From/To. Only Custom shows a Group By dropdown (2026-12-07, QA: "alisin na yung group by"). Choosing changes nothing on screen: the report (cards, graph, table, PDF)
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
  // The Period of the report on screen: picking another Period does not change the graph until Generate Report.
  const [appliedRange, setAppliedRange] = useState<RevenueRange>('day');
  const customOpen = range === 'custom';
  const [previewing, setPreviewing] = useState(false);

  const rangeProblem = revenueRangeProblem(draft.dateFrom, draft.dateTo, today);
  const overview = useRevenueReportOverview(applied ?? draft, Boolean(applied));
  const { isError, isFetching, refetch } = overview;
  // Nothing before the first Generate Report, even if this selection is in the cache from an earlier visit.
  const report = applied ? overview.data : undefined;
  // The PDF is the generated report, once it is on screen.
  const showsApplied = Boolean(report && applied && sameRevenueParams(report, applied));
  const changed = Boolean(applied && !sameRevenueParams(applied, draft));
  const selectedRange = isReportDay(draft.dateFrom) && isReportDay(draft.dateTo) ? formatReportRange(draft.dateFrom, draft.dateTo) : '—';

  const setDate = (key: 'dateFrom' | 'dateTo', value: string) => setDraft((current) => ({ ...current, [key]: value }));
  // Only the Group By options the Period offers (QA Issue #1, 2026-12-07); a Period pick resets the Group By.
  const setGroupBy = (groupBy: RevenueGroupBy) => {
    if (isRevenueGroupByAllowed(range, groupBy)) setDraft((current) => ({ ...current, groupBy }));
  };
  const pickRange = (next: RevenueRange) => {
    setDraft((current) => revenueRangeParams(next, current, today));
    setRange(next);
  };
  const generate = () => {
    if (rangeProblem || !isRevenueGroupByAllowed(range, draft.groupBy)) return;
    setAppliedRange(range);
    if (applied && sameRevenueParams(applied, draft)) void refetch();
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
            Choose a Period, then click Generate Report.
          </p>
        </div>
        <Button variant="gold" className="rounded-lg" onClick={handleExportPdf} disabled={previewing || !showsApplied}>
          {previewing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
          Export PDF
        </Button>
      </div>

      <Card className="rounded-2xl">
        <CardContent className="space-y-4 p-4">
          {/* Period sets the dates and the grouping; only Custom has a Group By to choose (2026-12-07). */}
          <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
            <div className={cn('min-w-0 space-y-1.5 sm:w-44', !customOpen && 'col-span-2 sm:col-span-1')}>
              <Label htmlFor="revenue-range" className="block">Period</Label>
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
            {customOpen && <div className="min-w-0 space-y-1.5 sm:w-44">
              <Label htmlFor="revenue-group-by" className="block">Group By (Graph)</Label>
              <Select value={draft.groupBy} onValueChange={(value) => setGroupBy(value as RevenueGroupBy)}>
                <SelectTrigger id="revenue-group-by" className={selectClass}>
                  <SelectValue>{REVENUE_GROUP_BY_LABELS[draft.groupBy]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {REVENUE_PERIOD_ALLOWED_GROUP_BY[range].map((option) => (
                    <SelectItem key={option} value={option} className="data-[state=checked]:font-semibold">{REVENUE_GROUP_BY_LABELS[option]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>}
            <Button
              variant="gold"
              className="col-span-2 h-10 rounded-xl sm:col-span-1"
              onClick={generate}
              disabled={Boolean(rangeProblem)}
            >
              {applied && isFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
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
            Choose a Period ({selectedRange}) and click <span className="font-semibold text-[#9a6b00] dark:text-[#ffd36b]">Generate Report</span>.
          </p>
        </div>
      ) : isError && !report ? (
        <PageError message="Failed to load the revenue report" onRetry={refetch} />
      ) : !report ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_17rem] xl:items-start">
          <div className="grid gap-3 md:grid-cols-3 xl:order-2 xl:grid-cols-1">
            {[0, 1, 2].map((key) => <Skeleton key={key} className="h-24 w-full rounded-2xl" />)}
          </div>
          <Skeleton className="h-80 w-full rounded-2xl xl:order-1" />
        </div>
      ) : (
        <RevenueReportView report={report} isDark={isDark} isFetching={isFetching} range={appliedRange} />
      )}
    </div>
  );
}

/** The generated report: its date range, cards, graph and table, all from the same report. */
export function RevenueReportView({ report, isDark, isFetching = false, range }: {
  report: RevenueReportData; isDark: boolean; isFetching?: boolean; /** The Period it was generated with. */ range?: RevenueRange;
}) {
  return (
    <div className={cn('space-y-4 transition-opacity', isFetching && 'opacity-60')} aria-busy={isFetching}>
      <p id="revenue-selected-range" className={cn('text-sm', mutedText)}>
        Date range: <span className="font-semibold text-[#171b21] dark:text-slate-100">{formatReportRange(report.dateFrom, report.dateTo)}</span>
      </p>
      {/* Wide screens: the graph left, the cards in a column on its right, so the graph shows without scrolling (2026-12-07). */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_17rem] xl:items-start">
        <div className="min-w-0 xl:order-2"><SummaryCards report={report} /></div>
        <div className="min-w-0 xl:order-1"><RevenueChart report={report} isDark={isDark} range={range} /></div>
      </div>

      <Card className="overflow-hidden rounded-2xl">
        <CardContent className="@container/report p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <h2 className="text-base font-semibold">
              {formatReportRange(report.dateFrom, report.dateTo)} · Group By: {REVENUE_GROUP_BY_LABELS[report.groupBy]}
            </h2>
            <span className={cn('text-xs', mutedText)}>Amounts in PHP</span>
          </div>
          <div className="border-y border-[color:var(--color-border)] bg-slate-200/80 px-4 py-2 text-center text-sm font-bold dark:bg-slate-800">
            Verified Payments
          </div>
          {report.groups.length === 0 ? (
            <p className={cn('p-6 text-center text-sm', mutedText)}>
              No verified payments from {formatReportDay(report.dateFrom)} to {formatReportDay(report.dateTo)}.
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
