import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { LIVE_LIST_POLL_OPTIONS, LIVE_QUERY_OPTIONS, whileTabVisible } from '@/lib/query-options';
import { normalizePaymentStageGroups, type PaymentStageGroupData } from '@/lib/payment-stage-groups';
import { openExportPreview, showPdfPreview } from '@/lib/export-preview';
import type { RevenueReportData, RevenueReportParams } from '@/lib/revenue-report';
import type { ActivityHistoryItem, ApiResponse, AuditLogListResponse } from '@/lib/types';

const getActiveTabRefetchInterval = (ms: number) =>
  typeof document === 'undefined' || document.visibilityState === 'visible' ? ms : false;

// Dashboard
interface DashboardSummary {
  totalAppointmentsToday: number;
  pendingAppointments: number;
  activeProjects: number;
  completedProjects: number;
  totalProjects: number;
  pendingPayments: number;
  unpaidProjects: number;
  revenueThisMonth: number;
  /**
   * Verified payments this month (Manila, 1st -> today): the Revenue Report's own rows, so the Reports
   * cards match it (2026-12-05).
   */
  paymentsThisMonth?: number;
  conversionRate: number;
  fabricationInProgress: number;
  pendingVisitReports: number;
  /** Cash collections the cashier has not received yet (sales staff: only their own). */
  cashToReceive: number;
  /** Admin only: cash discrepancies not yet resolved. */
  discrepanciesToReview: number;
  totalUsers: number;
  pendingBlueprints: number;
  pendingInstallationConfirmations: { _id: string; title: string }[];
}

export function useDashboardSummary(enabled = true) {
  return useQuery({
    queryKey: ['reports', 'dashboard'],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<DashboardSummary>>('/reports/dashboard');
      return data.data;
    },
    enabled,
    refetchInterval: () => getActiveTabRefetchInterval(60_000),
  });
}

// Revenue
interface RevenueApiResponse {
  totalRevenue: number;
  totalPayments: number;
  byPeriod: Array<{
    period: string;
    revenue: number;
    count: number;
  }>;
}

export interface RevenueDataPoint {
  label: string;
  total: number;
  count: number;
}

export interface RevenueReport {
  items: RevenueDataPoint[];
  totalRevenue: number;
  totalPayments: number;
}

export function useRevenueReport(
  params?: { groupBy?: string; from?: string; to?: string },
  enabled = true,
) {
  return useQuery({
    queryKey: ['reports', 'revenue', params],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<RevenueApiResponse>>('/reports/revenue', {
        params: {
          groupBy: params?.groupBy,
          dateFrom: params?.from,
          dateTo: params?.to,
        },
      });

      return {
        items: (data.data.byPeriod || []).map((item) => ({
          label: item.period,
          total: item.revenue,
          count: item.count,
        })),
        totalRevenue: data.data.totalRevenue ?? 0,
        totalPayments: data.data.totalPayments ?? 0,
      } as RevenueReport;
    },
    enabled,
  });
}

// ── Revenue Report (Admin + Cashier, 2026-12-04) ──
// Live: AppLayout invalidates ['reports', 'revenue-report'] when a payment is verified or cash comes in.
export function useRevenueReportOverview(params: RevenueReportParams, enabled = true) {
  return useQuery({
    queryKey: ['reports', 'revenue-report', params],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<RevenueReportData>>('/reports/revenue-report', { params });
      return data.data;
    },
    enabled,
    // A new range or Group By keeps the last report on screen (dimmed) until the new one arrives.
    placeholderData: keepPreviousData,
    ...LIVE_QUERY_OPTIONS,
    // A range ending today keeps counting ("up to now"): re-check every minute while the tab is visible.
    // A finished range does not change, so it is not polled.
    refetchInterval: (query) => {
      const report = query.state.data;
      return report?.today && report.dateTo === report.today ? whileTabVisible(60_000)() : false;
    },
  });
}

/** Preview the server PDF for the date range and grouping shown on screen. */
export async function previewRevenueReportPdf(shown: RevenueReportParams) {
  const params: RevenueReportParams = {
    dateFrom: shown.dateFrom, dateTo: shown.dateTo, groupBy: shown.groupBy, ...(shown.interval ? { interval: shown.interval } : {}),
  };
  await openExportPreview('Revenue Report PDF', async () => {
    const response = await api.get<Blob>('/reports/revenue-report/pdf', { params, responseType: 'blob' });
    return response.data;
  }, showPdfPreview);
}

// Payment stages
export interface PaymentStageData {
  status: string;
  count: number;
}

interface PaymentStageApiResponse {
  totalPlans: number;
  totalAmount: number;
  totalPaid: number;
  amountsReceivable?: number;
  /** Since 2026-12-04: the six chart groups in order (cancelled projects and ₱0 stages left out). */
  stageGroups?: unknown;
  overdueAfterDays?: number;
  byStatus: PaymentStageData[];
}

export interface PaymentStageReport {
  byStatus: PaymentStageData[];
  totalPlans: number;
  totalAmount: number;
  totalPaid: number;
  /** What customers still owe on the payment plans they chose (cancelled projects left out). Never negative. */
  amountsReceivable: number;
  /** Payment Stages chart groups in chart order; null from an older server. */
  stageGroups: PaymentStageGroupData[] | null;
  /** Days after a stage becomes due before it counts as overdue. */
  overdueAfterDays: number;
}

export function usePaymentStageReport(enabled = true) {
  return useQuery({
    queryKey: ['reports', 'payment-stages'],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<PaymentStageApiResponse>>(
        '/reports/payment-stages',
      );
      return {
        byStatus: data.data.byStatus || [],
        totalPlans: data.data.totalPlans ?? 0,
        totalAmount: data.data.totalAmount ?? 0,
        totalPaid: data.data.totalPaid ?? 0,
        amountsReceivable: Math.max(0, data.data.amountsReceivable ?? 0),
        stageGroups: normalizePaymentStageGroups(data.data.stageGroups),
        overdueAfterDays: data.data.overdueAfterDays ?? 3,
      } as PaymentStageReport;
    },
    enabled,
    // Realtime (2026-12-04): sockets reload it on payment changes (AppLayout); the 30 s poll catches
    // a stage turning Overdue as time passes.
    ...LIVE_LIST_POLL_OPTIONS,
  });
}

// Outstanding
interface OutstandingProject {
  projectId: string;
  projectTitle: string;
  totalCost: number;
  totalPaid: number;
  outstanding: number;
}

export function useOutstandingReport() {
  return useQuery({
    queryKey: ['reports', 'outstanding'],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<OutstandingProject[]>>(
        '/reports/outstanding',
      );
      return data.data;
    },
  });
}

// Pipeline
interface PipelineStage {
  status: string;
  count: number;
  percentage: number;
}

interface PipelineApiResponse {
  byStatus: PipelineStage[];
}

export function useProjectPipelineReport(enabled = true) {
  return useQuery({
    queryKey: ['reports', 'pipeline'],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<PipelineApiResponse>>('/reports/pipeline');
      return data.data.byStatus || [];
    },
    enabled,
  });
}

// Workload
interface WorkloadEntry {
  userId: string;
  userName: string;
  activeProjects: number;
  completedProjects: number;
}

interface WorkloadApiEntry {
  _id: string;
  name: string;
  activeProjects?: number;
  appointments?: number;
}

interface WorkloadApiResponse {
  engineers: WorkloadApiEntry[];
  fabrication: WorkloadApiEntry[];
  sales: WorkloadApiEntry[];
}

export function useWorkloadReport(enabled = true) {
  return useQuery({
    queryKey: ['reports', 'workload'],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<WorkloadApiResponse>>('/reports/workload');
      const engineers = (data.data.engineers || []).map((entry) => ({
        userId: `engineer:${entry._id}`,
        userName: entry.name,
        activeProjects: entry.activeProjects || 0,
        completedProjects: 0,
      }));
      const fabrication = (data.data.fabrication || []).map((entry) => ({
        userId: `fabrication:${entry._id}`,
        userName: entry.name,
        activeProjects: entry.activeProjects || 0,
        completedProjects: 0,
      }));
      const sales = (data.data.sales || []).map((entry) => ({
        userId: `sales:${entry._id}`,
        userName: entry.name,
        activeProjects: entry.appointments || 0,
        completedProjects: 0,
      }));

      return [...engineers, ...fabrication, ...sales] as WorkloadEntry[];
    },
    enabled,
  });
}

// Conversion
interface ConversionApiResponse {
  totalAppointments: number;
  completed: number;
  cancelled: number;
  noShow: number;
  projectsCreated: number;
  conversionRate: number;
  completionRate: number;
  byType: { office: number; ocular: number };
}

export interface ConversionData {
  totalAppointments: number;
  completed: number;
  cancelled: number;
  noShow: number;
  convertedToProjects: number;
  rate: number;
  completionRate: number;
  byType: { office: number; ocular: number };
}

export function useConversionReport(enabled = true) {
  return useQuery({
    queryKey: ['reports', 'conversion'],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<ConversionApiResponse>>('/reports/conversion');
      return {
        totalAppointments: data.data.totalAppointments,
        completed: data.data.completed ?? 0,
        cancelled: data.data.cancelled ?? 0,
        noShow: data.data.noShow ?? 0,
        convertedToProjects: data.data.projectsCreated,
        rate: (data.data.conversionRate || 0) / 100,
        completionRate: (data.data.completionRate || 0) / 100,
        byType: data.data.byType ?? { office: 0, ocular: 0 },
      } as ConversionData;
    },
    enabled,
  });
}

// ── Audit Logs (Admin recent activity + Activity Log page) ──
export interface AuditLogFilters {
  limit?: number;
  page?: number;
  action?: string;
  targetType?: string;
  targetId?: string;
  actorId?: string;
  dateFrom?: string;
  dateTo?: string;
}

export function useAuditLogs(params?: AuditLogFilters, enabled = true) {
  return useQuery({
    queryKey: ['reports', 'audit-logs', params],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<AuditLogListResponse>>(
        '/reports/audit-logs',
        { params },
      );
      return data.data;
    },
    enabled,
  });
}

export interface LifecycleMismatchHotspot {
  targetType?: string;
  currentStatus?: string;
  attemptedStatus?: string;
  refreshRequired?: boolean;
  count: number;
  lastSeenAt?: string;
  hotspotKey?: string;
  isAcknowledged?: boolean;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  acknowledgmentNote?: string;
  escalation?: {
    ownerTeam: string;
    ownerRole: string;
    slaHours: number;
    runbookPath: string;
  };
}

interface LifecycleMismatchHotspotsResponse {
  total: number;
  limit: number;
  refreshRequiredTotal: number;
  acknowledgedCount?: number;
  unacknowledgedCount?: number;
  byTargetType: Array<{ targetType: string; count: number }>;
  escalationSummary?: {
    topTargetType: string;
    ownerTeam: string;
    ownerRole: string;
    slaHours: number;
    runbookPath: string;
  };
  trend: {
    previousWindowTotal: number | null;
    trendDelta: number | null;
    trendPercent: number | null;
  };
  items: LifecycleMismatchHotspot[];
}

export function useLifecycleMismatchHotspots(
  params?: { dateFrom?: string; dateTo?: string; limit?: number },
  enabled = true,
) {
  return useQuery({
    queryKey: ['reports', 'lifecycle-mismatch-hotspots', params],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<LifecycleMismatchHotspotsResponse>>(
        '/reports/lifecycle-mismatch-hotspots',
        { params },
      );
      return data.data;
    },
    enabled,
    refetchInterval: () => getActiveTabRefetchInterval(60_000),
  });
}

export function useAcknowledgeLifecycleMismatchHotspot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      targetType?: string;
      currentStatus?: string;
      attemptedStatus?: string;
      refreshRequired?: boolean;
      acknowledged?: boolean;
      note?: string;
    }) => {
      const { data } = await api.post('/reports/lifecycle-mismatch-hotspots/acknowledge', payload);
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports', 'lifecycle-mismatch-hotspots'] });
    },
  });
}

// ── Activity history of one record (staff only) ──
export function useActivityHistory(kind: 'appointments' | 'projects', id: string, enabled = true) {
  return useQuery({
    queryKey: [kind, id, 'history'],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<ActivityHistoryItem[]>>(`/${kind}/${id}/history`);
      return data.data;
    },
    enabled: enabled && Boolean(id),
  });
}
