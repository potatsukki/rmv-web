import { Fragment, useEffect, useState, useMemo } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { ClipboardList, ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import { format, parse } from 'date-fns';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CollectionToolbar } from '@/components/shared/CollectionToolbar';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageError } from '@/components/shared/PageError';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { usePendingVisitReports, useVisitReports } from '@/hooks/useVisitReports';
import { useAuthStore } from '@/stores/auth.store';
import { VisitReportStatus, Role, SERVICE_TYPE_LABELS } from '@/lib/constants';
import type { VisitReport } from '@/lib/types';
import { formatApiTimeAgo, parseApiTimestamp } from '@/lib/utils';
import {
  displayVisitReportStatus,
  groupSubmittedState,
  isDisplayedStatusFilter,
  matchesVisitReportStatusFilter,
  normalizeVisitReportStatusFilter,
  type SubmittedState,
} from '@/lib/visit-report-filters';

/* ── Helpers ── */

/** Mongoose `.populate()` may return an object — always extract the raw string ID. */
function rawId(field: unknown): string {
  if (typeof field === 'string') return field;
  if (field && typeof field === 'object' && '_id' in (field as Record<string, unknown>))
    return String((field as Record<string, unknown>)._id);
  return String(field);
}

/** Extract a display name from a populated `customerId` field. */
function customerDisplayName(report: VisitReport): string {
  const cid = report.customerId as unknown;
  if (cid && typeof cid === 'object') {
    const obj = cid as Record<string, unknown>;
    const first = obj.firstName ?? '';
    const last = obj.lastName ?? '';
    const name = `${first} ${last}`.trim();
    if (name) return name;
  }
  if (report.customerName) return report.customerName;
  return `Customer ${rawId(report.customerId).slice(-6)}`;
}

/** Derive an aggregate status for a group of reports. Priority: returned > draft > submitted > completed */
function groupStatus(reports: VisitReport[]): string {
  const statuses = new Set(reports.map(displayVisitReportStatus));
  if (statuses.has(VisitReportStatus.RETURNED)) return VisitReportStatus.RETURNED;
  if (statuses.has(VisitReportStatus.DRAFT)) return VisitReportStatus.DRAFT;
  if (statuses.has(VisitReportStatus.SUBMITTED)) return VisitReportStatus.SUBMITTED;
  if (statuses.has(VisitReportStatus.COMPLETED)) return VisitReportStatus.COMPLETED;
  return reports[0]?.status || VisitReportStatus.DRAFT;
}

/** Get service label for a single report. */
function serviceLabel(report: VisitReport): string {
  return (
    report.serviceTypeCustom ||
    SERVICE_TYPE_LABELS[report.serviceType] ||
    report.serviceType ||
    'General'
  );
}

function updatedLabel(value: string): string {
  const date = parseApiTimestamp(value);
  if (Number.isNaN(date.getTime())) return 'Updated recently';
  return `Updated ${format(date, 'MMM d, h:mm a')} (${formatApiTimeAgo(date)})`;
}

function updatedRelativeLabel(value: string): string {
  const date = parseApiTimestamp(value);
  if (Number.isNaN(date.getTime())) return 'Last updated recently';
  return `Last updated ${formatApiTimeAgo(date)}`;
}

/** The visit's booked day and time, from the populated appointment ("Nov 15, 2026 · 9:00 AM"). */
function visitDateLabel(report: VisitReport): string | undefined {
  const appointment = report.appointmentId;
  if (!appointment || typeof appointment !== 'object' || !appointment.date) return undefined;
  const day = parse(String(appointment.date).slice(0, 10), 'yyyy-MM-dd', new Date());
  if (Number.isNaN(day.getTime())) return undefined;
  const [hour, minute] = String(appointment.slotCode || '').split(':').map(Number);
  const time = hour === undefined || Number.isNaN(hour)
    ? ''
    : ` · ${hour % 12 || 12}:${String(minute || 0).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
  return `${format(day, 'MMM d, yyyy')}${time}`;
}

/** "—" until a report is submitted; "Not recorded" for submissions from before times were saved. */
function submittedLabel(state: SubmittedState): string {
  if (state.kind === 'not_submitted') return '—';
  if (state.kind === 'not_recorded') return 'Not recorded';
  const date = parseApiTimestamp(state.at);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : format(date, 'MMM d, yyyy · h:mm a');
}

/** Group structure for one appointment's worth of reports. */
interface AppointmentGroup {
  appointmentId: string;
  reports: VisitReport[];
  customerName: string;
  /** "Consultation", "Ocular" (or both, for a visit with both kinds of reports). */
  visitTypeLabel: string;
  status: string;
  latestUpdate: string;
  visitDate?: string;
  /** Latest submission among the group's submitted reports. */
  submitted: SubmittedState;
}

interface ReportSection {
  key: string;
  groups: AppointmentGroup[];
}

/* ── Constants ── */

const STATUS_FILTERS = [
  { label: 'All Reports', value: '' },
  { label: 'Draft', value: VisitReportStatus.DRAFT },
  { label: 'Submitted', value: VisitReportStatus.SUBMITTED },
  // Returned reports are listed under Draft (both are still with Sales); their badge says Returned.
  { label: 'Completed', value: VisitReportStatus.COMPLETED },
];

const statusConfig: Record<string, { label: string; dot: string }> = {
  [VisitReportStatus.DRAFT]: {
    label: 'Draft',
    dot: 'bg-[#9099a3]',
  },
  [VisitReportStatus.SUBMITTED]: {
    label: 'Submitted',
    dot: 'bg-[#8da4b8]',
  },
  [VisitReportStatus.RETURNED]: {
    label: 'Returned',
    dot: 'bg-[#c7aa7a]',
  },
  [VisitReportStatus.COMPLETED]: {
    label: 'Completed',
    dot: 'bg-[#93ad9d]',
  },
};

const defaultConfig = { label: 'Draft', dot: 'bg-[#9099a3]' };

/** "Consultation", "Ocular", or "Consultation + Ocular" for a visit with both kinds of reports. */
export function visitTypeLabel(visitTypes: string[]): string {
  const labels = [...new Set(visitTypes.map((type) => (type === 'ocular' ? 'Ocular' : 'Consultation')))].sort();
  return labels.join(' + ') || 'Consultation';
}

/* ── Component ── */

/**
 * Where the list sits: Appointments → Visit Reports shows consultation reports ("appointment"),
 * Projects → Visit Reports shows ocular reports ("project") (user decision 2026-11-27).
 * Without a stage (Reports page) every report is listed.
 */
export type VisitReportListStage = 'appointment' | 'project';

const STAGE_COPY: Record<VisitReportListStage | 'all', { description: string; empty: string }> = {
  appointment: {
    description: 'Consultation reports from appointments. Ocular reports are under Projects → Visit Reports. Search by customer name or report ID, then narrow the queue by review state.',
    empty: 'Consultation reports appear here after appointments are confirmed.',
  },
  project: {
    description: 'Ocular visit reports of projects. Consultation reports are under Appointments → Visit Reports. Search by customer name or report ID, then narrow the queue by review state.',
    empty: 'Ocular visit reports appear here once an ocular visit is scheduled.',
  },
  all: {
    description: 'Search by customer name or report ID, then narrow the queue by review state.',
    empty: 'Visit reports will appear here after appointments are confirmed and inspections begin.',
  },
};

/**
 * `mode="pending"` is My Pending Reports (Sales Staff, QA 2026-11-30): the consultation and ocular
 * visits behind the dashboard's Pending Reports, grouped and paged on the server.
 */
export function VisitReportsListPage({ isEmbedded, stage, mode }: {
  isEmbedded?: boolean;
  stage?: VisitReportListStage;
  mode?: 'pending';
} = {}) {
  if (mode === 'pending') return <PendingVisitReportsList isEmbedded={isEmbedded} />;
  return <StageVisitReportsList isEmbedded={isEmbedded} stage={stage} />;
}

function StageVisitReportsList({ isEmbedded, stage }: { isEmbedded?: boolean; stage?: VisitReportListStage }) {
  const { user } = useAuthStore();
  const location = useLocation();
  // Back on a report returns to this tab and filter.
  const reportLinkState = { from: `${location.pathname}${location.search}` };
  const copy = STAGE_COPY[stage ?? 'all'];
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = normalizeVisitReportStatusFilter(searchParams.get('reportStatus'));
  const [search, setSearch] = useState('');

  const filtersByDisplayedStatus = isDisplayedStatusFilter(statusFilter);
  const params: Record<string, string> = {};
  if (stage) params.stage = stage;
  // Draft (draft + returned), Submitted and Completed filter the loaded reports below.
  if (statusFilter && !filtersByDisplayedStatus) params.status = statusFilter;
  if (filtersByDisplayedStatus) params.limit = '100';
  if (search) params.search = search;

  const { data, isLoading, isError, refetch } = useVisitReports(params);

  const handleStatusFilterChange = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('reportStatus', value);
    else next.delete('reportStatus');
    setSearchParams(next, { replace: true });
  };

  const loadedReports = data?.items || [];
  const reports = filtersByDisplayedStatus
    ? loadedReports.filter((report) => matchesVisitReportStatusFilter(report, statusFilter))
    : loadedReports;

  /* ── Group reports by appointment ── */
  const groups: AppointmentGroup[] = useMemo(() => {
    const map = new Map<string, VisitReport[]>();
    for (const r of reports) {
      const key = rawId(r.appointmentId);
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }

    return Array.from(map.entries()).map(([apptId, reps]) => {
      // Sort so the most recently updated report comes first (clicked first)
      reps.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      const first = reps[0]!; // guaranteed at least 1 entry per group
      return {
        appointmentId: apptId,
        reports: reps,
        customerName: customerDisplayName(first),
        visitTypeLabel: visitTypeLabel([first.visitType]),
        status: groupStatus(reps),
        latestUpdate: first.updatedAt,
        visitDate: visitDateLabel(first),
        submitted: groupSubmittedState(reps),
      };
    }).sort((a, b) => new Date(b.latestUpdate).getTime() - new Date(a.latestUpdate).getTime());
  }, [reports]);

  const sections: ReportSection[] = useMemo(() => {
    const actionable = groups.filter((group) => group.status !== VisitReportStatus.COMPLETED);
    const history = groups.filter((group) => group.status === VisitReportStatus.COMPLETED);

    return [
      { key: 'upcoming', groups: actionable },
      { key: 'recent', groups: history },
    ].filter((section) => section.groups.length > 0);
  }, [groups]);

  const isEngineer = user?.roles.includes(Role.ENGINEER);
  const pageTitle = isEngineer ? 'Visit Report Queue' : 'Visit Reports';
  const pageDescription = isEngineer
    ? 'Review submitted visit reports and create projects.'
    : 'Manage your visit reports and site inspection records.';

  if (isError) return <PageError onRetry={refetch} />;

  return (
    <div className={isEmbedded ? "space-y-4" : "space-y-6"}>
      {!isEmbedded && <ListHeader title={pageTitle} description={pageDescription} />}

      {/* Filters */}
      <CollectionToolbar
        title="Find the right report faster"
        description={copy.description}
        searchPlaceholder="Search by customer name or report ID"
        searchValue={search}
        onSearchChange={setSearch}
        filters={STATUS_FILTERS}
        activeFilter={statusFilter}
        onFilterChange={handleStatusFilterChange}
      />

      {/* Content */}
      {isLoading ? (
        <ReportListSkeleton />
      ) : !groups.length ? (
        <EmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title="No visit reports found"
          description={search || statusFilter
            ? 'Try adjusting the search terms or review-state filter.'
            : copy.empty}
          action={(search || statusFilter) ? (
            <ClearFiltersButton
              onClick={() => {
                setSearch('');
                handleStatusFilterChange('');
              }}
            />
          ) : undefined}
        />
      ) : (
        <ReportGroupsView
          sections={sections}
          reportLinkState={reportLinkState}
          footer={`${groups.length} report group${groups.length !== 1 ? 's' : ''}`}
        />
      )}
    </div>
  );
}

/* ── My Pending Reports (Sales Staff) ── */

const PENDING_PAGE_SIZE = 20;

const PENDING_COPY = {
  title: 'My Pending Reports',
  description: 'Consultation and ocular visits with a draft or returned report. The total matches Pending Reports on your dashboard.',
  toolbar: 'One row per visit, with every pending service report in it. Search by customer name or report ID, then narrow by visit type.',
};

function normalizePendingVisitType(value: string | null): '' | 'consultation' | 'ocular' {
  return value === 'consultation' || value === 'ocular' ? value : '';
}

function PendingVisitReportsList({ isEmbedded }: { isEmbedded?: boolean }) {
  const location = useLocation();
  // Back on a report returns to this filter, search and page.
  const reportLinkState = { from: `${location.pathname}${location.search}` };
  const [searchParams, setSearchParams] = useSearchParams();
  const visitType = normalizePendingVisitType(searchParams.get('type'));
  const page = Math.max(parseInt(searchParams.get('page') || '1', 10) || 1, 1);
  const search = searchParams.get('q') ?? '';

  const params: Record<string, string> = { page: String(page), limit: String(PENDING_PAGE_SIZE) };
  if (visitType) params.visitType = visitType;
  if (search.trim()) params.search = search.trim();
  const { data, isLoading, isError, refetch } = usePendingVisitReports(params);

  const updateParams = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setSearchParams(next, { replace: true });
  };

  const total = data?.total ?? 0;
  const lastPage = Math.max(Math.ceil(total / PENDING_PAGE_SIZE), 1);
  // A page emptied by submitted reports moves back to the last page that still has visits.
  useEffect(() => {
    if (data && !data.items.length && total > 0 && page > lastPage) {
      const next = new URLSearchParams(searchParams);
      if (lastPage > 1) next.set('page', String(lastPage));
      else next.delete('page');
      setSearchParams(next, { replace: true });
    }
  }, [data, lastPage, page, searchParams, setSearchParams, total]);

  const groups: AppointmentGroup[] = useMemo(() => (data?.items ?? [])
    .filter((item) => item.reports.length > 0)
    .map((item) => ({
      appointmentId: String(item.appointmentId),
      reports: item.reports,
      customerName: customerDisplayName(item.reports[0]!),
      visitTypeLabel: visitTypeLabel(item.visitTypes),
      status: item.status,
      latestUpdate: item.latestUpdate,
      visitDate: visitDateLabel(item.reports[0]!),
      submitted: { kind: 'not_submitted' as const },
    })), [data]);

  const counts = data?.counts;
  const withCount = (label: string, count?: number) => (count === undefined ? label : `${label} (${count})`);
  const filters = [
    { label: withCount('All', counts?.all), value: '' },
    { label: withCount('Consultation', counts?.consultation), value: 'consultation' },
    { label: withCount('Ocular', counts?.ocular), value: 'ocular' },
  ];

  if (isError) return <PageError onRetry={refetch} />;

  const first = (page - 1) * PENDING_PAGE_SIZE + 1;
  const last = Math.min(page * PENDING_PAGE_SIZE, total);
  const totalText = `${total} pending visit${total !== 1 ? 's' : ''}`;

  return (
    <div className={isEmbedded ? 'space-y-4' : 'space-y-6'}>
      {!isEmbedded && <ListHeader title={PENDING_COPY.title} description={PENDING_COPY.description} />}

      <CollectionToolbar
        title="Finish your pending reports"
        description={PENDING_COPY.toolbar}
        searchPlaceholder="Search by customer name or report ID"
        searchValue={search}
        onSearchChange={(value) => updateParams({ q: value || null, page: null })}
        filters={filters}
        filterGroupLabel="Visit type"
        activeFilter={visitType}
        onFilterChange={(value) => updateParams({ type: value || null, page: null })}
      />

      {isLoading ? (
        <ReportListSkeleton />
      ) : !groups.length ? (
        <EmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title="No pending reports"
          description={search || visitType
            ? 'No pending visit matches this search or visit type.'
            : 'Every visit report is submitted. New drafts appear here when a visit is confirmed.'}
          action={(search || visitType) ? (
            <ClearFiltersButton onClick={() => updateParams({ q: null, type: null, page: null })} />
          ) : undefined}
        />
      ) : (
        <>
          <ReportGroupsView
            sections={[{ key: 'pending', groups }]}
            reportLinkState={reportLinkState}
            pending
            footer={total > PENDING_PAGE_SIZE ? `${totalText} · Showing ${first}–${last}` : totalText}
          />
          {lastPage > 1 && (
            <nav aria-label="Pending reports pages" className="flex items-center justify-between gap-3">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => updateParams({ page: page - 1 > 1 ? String(page - 1) : null })}
                className="text-[#171b21] dark:text-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="mr-1 h-4 w-4" /> Previous
              </Button>
              <span className="text-xs font-medium text-[#6e6e73] dark:text-slate-400">Page {page} of {lastPage}</span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= lastPage}
                onClick={() => updateParams({ page: String(page + 1) })}
                className="text-[#171b21] dark:text-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
              >
                Next <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

/* ── Shared pieces ── */

function ListHeader({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f] dark:text-slate-100">
          {title}
        </h1>
        <p className="text-[#6e6e73] dark:text-slate-400 mt-1 text-sm">{description}</p>
      </div>
    </div>
  );
}

function ClearFiltersButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="outline"
      className="text-[#171b21] dark:text-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
      onClick={onClick}
    >
      Clear Filters
    </Button>
  );
}

function ReportListSkeleton() {
  return (
    <>
      {/* Mobile skeleton */}
      <div className="space-y-3 md:hidden">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="metal-panel rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Skeleton className="h-2 w-2 rounded-full" />
                <Skeleton className="h-4 w-32" />
              </div>
              <Skeleton className="h-5 w-18 rounded-full" />
            </div>
            <div className="flex items-center gap-3">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3.5 w-16" />
            </div>
          </div>
        ))}
      </div>
      {/* Desktop skeleton */}
      <div className="metal-panel hidden overflow-hidden rounded-xl md:block">
        <div className="p-4 space-y-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="h-4 w-4 rounded-full" />
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/**
 * The rows: cards below md, a table from md. `pending` (My Pending Reports) counts pending items
 * and has no Submitted column, since nothing in it is submitted.
 */
function ReportGroupsView({ sections, reportLinkState, footer, pending = false }: {
  sections: ReportSection[];
  reportLinkState: { from: string };
  footer: string;
  pending?: boolean;
}) {
  const navigate = useNavigate();
  const itemNoun = pending ? 'pending item' : 'item';

  return (
    <>
      {/* ── Mobile list (< md) ── */}
      <div className="md:hidden space-y-2">
        {sections.map((section) => (
          <div key={section.key} className="space-y-2">
        {section.groups.map((group) => {
          const { reports: reps, status, customerName: custName } = group;
          const firstReport = reps[0]!;
          const projectCount = reps.length;
          const projectLabels = reps.map(serviceLabel);
          const config = statusConfig[status] ?? defaultConfig;

          return (
            <Link
              key={group.appointmentId}
              to={`/visit-reports/${firstReport._id}`}
              state={reportLinkState}
              className="group block"
            >
              <div className="metal-panel rounded-xl px-4 py-3.5 transition-colors active:bg-white/45">
                {/* Row 1: Status dot + Name + Badge + Chevron */}
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className={`h-2 w-2 rounded-full flex-shrink-0 ${config.dot}`} />
                    <p className="font-medium text-[#1d1d1f] dark:text-slate-100 text-[15px] truncate">
                      {custName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <StatusBadge
                      status={status}
                      label={config.label}
                      className="h-5 px-1.5 py-0 text-[10px] font-bold uppercase tracking-wider"
                    />
                    <ChevronRight className="h-4 w-4 text-[#c8c8cd] dark:text-slate-500" />
                  </div>
                </div>

                {/* Row 2: Meta — visit type · project count */}
                <div className="flex items-center gap-1.5 mt-2 ml-[18px] text-xs text-[#86868b] dark:text-slate-400">
                  <span>{group.visitTypeLabel}</span>
                  <span className="text-[#d2d2d7] dark:text-slate-500">·</span>
                  <span>{projectCount} {itemNoun}{projectCount !== 1 ? 's' : ''}</span>
                </div>
                <div className="mt-1.5 ml-[18px] space-y-0.5 text-xs text-[#6e6e73] dark:text-slate-400">
                  <p>Visit: {group.visitDate ?? '—'}</p>
                  {!pending && <p>Submitted: {submittedLabel(group.submitted)}</p>}
                </div>
                <p className="mt-1 ml-[18px] text-[10px] font-medium italic text-[#8b95a0] dark:text-slate-500">
                  {updatedRelativeLabel(group.latestUpdate)}
                </p>

                {/* Row 3: Service type chips */}
                <div className="flex flex-wrap gap-1 mt-2 ml-[18px]">
                  {projectLabels.map((label, i) => (
                    <span
                      key={i}
                      className="metal-pill inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium text-[#171b21] dark:text-slate-100"
                    >
                      {label}
                    </span>
                  ))}
                </div>
              </div>
            </Link>
          );
        })}
          </div>
        ))}
        <div className="rounded-xl border border-[#dde3ea] bg-white/55 px-4 py-3 dark:border-slate-700 dark:bg-[#101824]/70">
          <p className="text-[11px] font-medium text-[#6e6e73] dark:text-slate-400">
            {footer}
          </p>
        </div>
      </div>

      {/* ── Desktop table (md+) ── */}
      <div className="metal-panel hidden overflow-hidden rounded-xl md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-[#e8e8ed] hover:bg-transparent">
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#86868b] pl-5">Customer</TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#86868b]">Visit Type</TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#86868b]">{pending ? 'Pending Items' : 'Items'}</TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#86868b] hidden lg:table-cell">Services</TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#86868b]">Visit Date</TableHead>
              {!pending && <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#86868b]">Submitted</TableHead>}
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#86868b] hidden xl:table-cell">Updated</TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#86868b]">Status</TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#86868b] w-10 pr-5"><span className="sr-only">View</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sections.map((section) => (
              <Fragment key={section.key}>
            {section.groups.map((group) => {
              const { reports: reps, status, customerName: custName } = group;
              const firstReport = reps[0]!;
              const projectCount = reps.length;
              const projectLabels = reps.map(serviceLabel);
              const config = statusConfig[status] ?? defaultConfig;

              return (
                <TableRow
                  key={group.appointmentId}
                  onClick={() => navigate(`/visit-reports/${firstReport._id}`, { state: reportLinkState })}
                  className="border-b border-[#f0f0f5] cursor-pointer transition-colors hover:bg-[#f9f9fb] group dark:border-slate-700 dark:hover:bg-slate-800/50"
                >
                  {/* Customer */}
                  <TableCell className="pl-5 py-5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`h-2.5 w-2.5 rounded-full flex-shrink-0 ${config.dot}`} />
                      <div className="min-w-0">
                        <p className="font-medium text-[#1d1d1f] dark:text-slate-100 text-[15px] truncate group-hover:text-[#0066cc] dark:group-hover:text-sky-300 transition-colors">
                          {custName}
                        </p>
                      </div>
                    </div>
                  </TableCell>

                  {/* Visit Type */}
                  <TableCell className="py-5">
                    <div className="flex items-center gap-1.5 text-sm font-medium text-[#6e6e73] dark:text-slate-400">
                      <Layers className="h-3.5 w-3.5 text-[#86868b] dark:text-slate-500" />
                      <span>{group.visitTypeLabel}</span>
                    </div>
                  </TableCell>

                  {/* Projects */}
                  <TableCell className="py-5">
                    <span className="text-sm text-[#1d1d1f] dark:text-slate-100 font-medium">
                      {projectCount}
                    </span>
                    <span className="text-xs text-[#86868b] dark:text-slate-400 ml-1">
                      item{projectCount !== 1 ? 's' : ''}
                    </span>
                  </TableCell>

                  {/* Services — hidden below lg */}
                  <TableCell className="py-5 hidden lg:table-cell">
                    <div className="flex flex-wrap gap-1 max-w-[280px]">
                      {projectLabels.map((label, i) => (
                        <span
                          key={i}
                          className="metal-pill inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium text-[#171b21] dark:text-slate-100"
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  </TableCell>

                  {/* Visit Date */}
                  <TableCell className="py-5">
                    <span className="whitespace-nowrap text-sm text-[#1d1d1f] dark:text-slate-100">
                      {group.visitDate ?? '—'}
                    </span>
                  </TableCell>

                  {/* Submitted */}
                  {!pending && (
                    <TableCell className="py-5">
                      <span className="whitespace-nowrap text-sm text-[#6e6e73] dark:text-slate-300">
                        {submittedLabel(group.submitted)}
                      </span>
                    </TableCell>
                  )}

                  {/* Updated — hidden below xl */}
                  <TableCell className="py-5 hidden xl:table-cell">
                    <p className="text-[10px] font-medium italic text-[#8b95a0] dark:text-slate-500">
                      {updatedLabel(group.latestUpdate)}
                    </p>
                  </TableCell>

                  {/* Status */}
                  <TableCell className="py-5">
                    <StatusBadge
                      status={status}
                      label={config.label}
                      className="text-[11px] font-bold uppercase tracking-wider"
                    />
                  </TableCell>

                  {/* Arrow */}
                  <TableCell className="py-5 pr-5">
                    <ChevronRight className="h-4 w-4 text-[#c8c8cd] dark:text-slate-500 group-hover:text-[#86868b] dark:group-hover:text-slate-300 transition-colors" />
                  </TableCell>
                </TableRow>
              );
            })}
              </Fragment>
            ))}
          </TableBody>
        </Table>
        <div className="border-t border-[#dde3ea] bg-[#f8fafc]/65 px-5 py-3 dark:border-slate-700 dark:bg-[#101824]/80">
          <p className="text-xs font-medium text-[#6e6e73] dark:text-slate-400">
            {footer}
          </p>
        </div>
      </div>
    </>
  );
}
