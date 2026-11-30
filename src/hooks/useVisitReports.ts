import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { LIVE_LIST_POLL_OPTIONS } from '@/lib/query-options';
import { invalidateVisitReportQueries } from '@/lib/visit-report-queries';
import type { ApiResponse, PaginatedResponse, PendingVisitReportsResponse, VisitReport, LineItem, SiteConditions, ServiceSpecifications, UserAddress } from '@/lib/types';
import { getVisitReportReferenceId, mergeVisitReportCacheEntry } from '@/lib/visit-report-cache';

const KEYS = {
  all: ['visit-reports'] as const,
  list: (params?: Record<string, unknown>) => [...KEYS.all, 'list', params] as const,
  detail: (id: string) => [...KEYS.all, id] as const,
  byAppointment: (appointmentId: string) => [...KEYS.all, 'appointment', appointmentId] as const,
  pending: (params?: Record<string, string>) => [...KEYS.all, 'pending', params] as const,
};

function syncVisitReportCaches(qc: ReturnType<typeof useQueryClient>, report: VisitReport) {
  qc.setQueryData<VisitReport>(KEYS.detail(String(report._id)), (existing) => (
    mergeVisitReportCacheEntry(existing, report)
  ));

  const appointmentId = getVisitReportReferenceId(report.appointmentId);
  if (appointmentId) {
    qc.setQueryData(KEYS.byAppointment(appointmentId), (existing: VisitReport[] | undefined) => {
      if (!existing) return existing;
      const next = existing.map((item) => (
        String(item._id) === String(report._id)
          ? mergeVisitReportCacheEntry(item, report)
          : item
      ));
      return next.some((item) => String(item._id) === String(report._id)) ? next : [report, ...next];
    });
  }
}

export function useVisitReports(params?: Record<string, string>) {
  return useQuery({
    queryKey: KEYS.list(params),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<PaginatedResponse<VisitReport>>>('/visit-reports', {
        params,
      });
      return data.data;
    },
    staleTime: 15_000,
  });
}

/**
 * My Pending Reports (Sales Staff): a page of visits with draft or returned reports, filtered by
 * visit type and search on the server. Same rule as the dashboard's Pending Reports.
 */
export function usePendingVisitReports(params: Record<string, string>) {
  return useQuery({
    queryKey: KEYS.pending(params),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<PendingVisitReportsResponse>>('/visit-reports/pending', { params });
      return data.data;
    },
    ...LIVE_LIST_POLL_OPTIONS,
    // Keep the current page on screen while the next page or filter loads.
    placeholderData: keepPreviousData,
  });
}

export function useVisitReport(id: string) {
  return useQuery({
    queryKey: KEYS.detail(id),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<VisitReport>>(`/visit-reports/${id}`);
      return data.data;
    },
    enabled: !!id,
    staleTime: 15_000,
  });
}

/**
 * Returns an ARRAY of visit reports for an appointment (multiple projects per appointment).
 */
export function useVisitReportsByAppointment(appointmentId: string) {
  return useQuery({
    queryKey: KEYS.byAppointment(appointmentId),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<VisitReport[]>>(
        `/visit-reports/appointment/${appointmentId}`,
      );
      return data.data;
    },
    enabled: !!appointmentId,
    staleTime: 15_000,
  });
}

/**
 * @deprecated Use useVisitReportsByAppointment (plural) — returns array now.
 * Kept for backward compat; returns first report or null.
 */
export function useVisitReportByAppointment(appointmentId: string) {
  const query = useVisitReportsByAppointment(appointmentId);
  return {
    ...query,
    data: query.data?.[0] ?? null,
  };
}

export function useCreateVisitReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      appointmentId: string;
      serviceType: string;
      serviceTypeCustom?: string;
      visitType?: string;
    }) => {
      const { data } = await api.post<ApiResponse<VisitReport>>(
        '/visit-reports',
        body,
      );
      return data.data;
    },
    onSuccess: (report) => {
      syncVisitReportCaches(qc, report);
    },
  });
}

export function useUpdateVisitReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
      visitType?: string;
      actualVisitDateTime?: string;
      serviceType?: string;
      serviceTypeCustom?: string;
      measurementUnit?: string;
      lineItems?: LineItem[];
      measurements?: Record<string, unknown>;
      siteConditions?: SiteConditions;
      materials?: string;
      finishes?: string;
      preferredDesign?: string;
      specifications?: ServiceSpecifications;
      customerRequirements?: string;
      notes?: string;
      discussionNotes?: string;
      consultationOutcome?: 'schedule_ocular' | 'no_ocular';
      noOcularReason?: string;
      photoKeys?: string[];
      videoKeys?: string[];
      sketchKeys?: string[];
      referenceImageKeys?: string[];
      productsDiscussed?: string;
      designPreferences?: string;
      materialOptions?: string;
      projectScope?: string;
      initialDesignKeys?: string[];
      initialDesignNotes?: string;
      selectedDesignTemplateId?: string;
      selectedDesignTemplateName?: string;
      selectedDesignTemplateImageUrl?: string;
      recommendedOcularDate?: string;
      recommendedOcularSlot?: string;
      recommendedOcularAddressId?: string;
      recommendedOcularAddress?: UserAddress;
    }) => {
      const { data } = await api.put<ApiResponse<VisitReport>>(
        `/visit-reports/${id}`,
        body,
      );
      return data.data;
    },
    onSuccess: (report) => {
      syncVisitReportCaches(qc, report);
      if (report.initialDesignNotes !== undefined) {
        qc.invalidateQueries({ queryKey: ['appointments'] });
        qc.invalidateQueries({ queryKey: ['projects'] });
        qc.invalidateQueries({ queryKey: KEYS.all });
      }
    },
  });
}

export function useSubmitVisitReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<ApiResponse<VisitReport>>(
        `/visit-reports/${id}/submit`,
      );
      return data.data;
    },
    onSuccess: (report) => {
      syncVisitReportCaches(qc, report);
      // Every list (KEYS.list() alone missed lists with params), the pending queue and the dashboard count.
      invalidateVisitReportQueries(qc);
      qc.invalidateQueries({ queryKey: ['projects'] });
      // Submitting a report completes its appointment, so every appointment list/tab must refresh.
      qc.invalidateQueries({ queryKey: ['appointments'] });
    },
  });
}

export function useReturnVisitReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { data } = await api.post<ApiResponse<VisitReport>>(
        `/visit-reports/${id}/return`,
        { reason },
      );
      return data.data;
    },
    onSuccess: (report) => {
      syncVisitReportCaches(qc, report);
      invalidateVisitReportQueries(qc);
      qc.invalidateQueries({ queryKey: ['appointments'] });
    },
  });
}

export function useReopenVisitReportForRepair() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { data } = await api.post<ApiResponse<VisitReport>>(
        `/visit-reports/${id}/reopen-for-repair`,
        { reason },
      );
      return data.data;
    },
    onSuccess: (report) => {
      syncVisitReportCaches(qc, report);
      invalidateVisitReportQueries(qc);
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['appointments'] });
    },
  });
}

export function useDeleteVisitReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete<ApiResponse<{ deletedId: string }>>(
        `/visit-reports/${id}`,
      );
      return data.data;
    },
    onSuccess: () => {
      invalidateVisitReportQueries(qc);
    },
  });
}
