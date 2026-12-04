import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { manilaToday } from '@/lib/delivery-schedule';
import { todayScheduleItems, todayScheduleParams, type TodayScheduleScope } from '@/lib/today-schedule';
import { useNow } from '@/hooks/useNow';
import type {
  ApiResponse,
  Appointment,
  AppointmentQueueResponse,
  PaginatedResponse,
  CustomerSiteDetails,
  CustomerQueueStatus,
  SelectedDesignTemplate,
} from '@/lib/types';
import type { SlotCode } from '@/lib/constants';
import type { CustomerSlotBooking } from '@/lib/customer-slot-booking';
import type { StaffBusyReason, StaffScheduleEntry } from '@/lib/staff-busy';
import { extractItems } from '@/lib/utils';
import { LIVE_LIST_POLL_OPTIONS, LIVE_QUERY_OPTIONS } from '@/lib/query-options';
import { UNPAID_OCULAR_FEE_STATUSES } from '@/lib/onsite-cash';
import { invalidateVisitReportQueries } from '@/lib/visit-report-queries';

// ── Keys ──
const KEYS = {
  all: ['appointments'] as const,
  list: (params?: Record<string, unknown>) => [...KEYS.all, 'list', params] as const,
  queue: (params?: Record<string, unknown>) => [...KEYS.all, 'queue', params] as const,
  detail: (id: string) => [...KEYS.all, id] as const,
  slots: (date: string, type: string) => [...KEYS.all, 'slots', date, type] as const,
};

function todayLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function syncAppointmentCaches(qc: ReturnType<typeof useQueryClient>, appointment: Appointment) {
  qc.setQueryData(KEYS.detail(appointment._id), appointment);
  qc.invalidateQueries({ queryKey: KEYS.all });
}

export function useUpdateAppointmentSalesNotes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, initialDesignNotes }: { id: string; initialDesignNotes: string }) => {
      const { data } = await api.put<ApiResponse<Appointment>>(`/appointments/${id}/sales-notes`, { initialDesignNotes });
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
      invalidateVisitReportQueries(qc);
      qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });
}

// ── Queries ──
// Appointment statuses change from other screens and other users, and each filter tab has its
// own cache entry. Always revalidate (cached rows still render first) so a tab never shows a
// list from before an appointment moved into it.
const LIVE_LIST_OPTIONS = LIVE_QUERY_OPTIONS;

/** `live`: a list page people keep open, which also re-checks every 30 s while the tab is visible. */
export function useAppointments(params?: Record<string, string>, enabled = true, options: { live?: boolean } = {}) {
  return useQuery({
    queryKey: KEYS.list(params),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<PaginatedResponse<Appointment>>>(
        '/appointments',
        { params },
      );
      return data.data;
    },
    enabled,
    ...(options.live ? LIVE_LIST_POLL_OPTIONS : LIVE_LIST_OPTIONS),
  });
}

/**
 * "Today's Schedule" (Sales Staff: own visits; Admin: scope 'all', every sales staff): the page and
 * the dashboard card read this same list, so the count always equals the rows. Live: a "New
 * Appointment Assigned" notice refetches it at once.
 */
export function useTodaySchedule(enabled = true, scope: TodayScheduleScope = 'mine') {
  // Server clock, re-read every 30 s, so "today" turns over at Manila midnight.
  const today = manilaToday(useNow());
  const query = useAppointments(todayScheduleParams(today, scope), enabled, { live: true });
  const items = useMemo(() => todayScheduleItems(query.data?.items ?? []), [query.data]);
  return { ...query, today, items };
}

export function useAppointmentQueue(params?: Record<string, string>, enabled = true, options: { live?: boolean } = {}) {
  return useQuery({
    queryKey: KEYS.queue(params),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<AppointmentQueueResponse>>(
        '/appointments/queue',
        { params },
      );
      return data.data;
    },
    enabled,
    ...(options.live ? LIVE_LIST_POLL_OPTIONS : LIVE_LIST_OPTIONS),
  });
}

export function useCustomerQueueStatus(enabled = true) {
  return useQuery({
    queryKey: [...KEYS.all, 'customer-queue'] as const,
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<CustomerQueueStatus | null>>(
        '/appointments/customer-queue',
      );
      return data.data;
    },
    enabled,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
}

export function useAppointment(id: string) {
  return useQuery({
    queryKey: KEYS.detail(id),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<Appointment>>(`/appointments/${id}`);
      return data.data;
    },
    enabled: !!id,
    staleTime: 0, // Always refetch — detail pages must show fresh status
  });
}

interface AvailableSlotOptions {
  /** Staff only: show just this sales staff member's availability. */
  salesStaffId?: string;
  /**
   * Ocular only: the pinned site's route, so only the visit's busy time must be free (else the whole
   * day), and the pin itself, so the server can chain it with the staff's other oculars that day.
   */
  route?: { travelMinutes?: number | null; distanceKm?: number | null; siteLat?: number | null; siteLng?: number | null };
  flow?: 'customer_booking';
  /** Staff, ocular: the project being scheduled, so its customer's own appointments are left out. */
  projectId?: string;
}

export function useAvailableSlots(
  date: string,
  type: string,
  { salesStaffId, route, flow, projectId }: AvailableSlotOptions = {},
) {
  const travelMinutes = route?.travelMinutes ?? undefined;
  const distanceKm = route?.distanceKm ?? undefined;
  const siteLat = route?.siteLat ?? undefined;
  const siteLng = route?.siteLng ?? undefined;
  return useQuery({
    queryKey: [...KEYS.slots(date, type), salesStaffId ?? '', travelMinutes ?? '', distanceKm ?? '', siteLat ?? '', siteLng ?? '', flow ?? '', projectId ?? ''],
    queryFn: async ({ signal }) => {
      const { data } = await api.get<
        ApiResponse<{
          date: string;
          slots: { slotCode: SlotCode; time: string; available: boolean; remaining: number; blocked: boolean; customerBooked?: boolean; customerBooking?: CustomerSlotBooking; staffBusy?: StaffBusyReason; heldForWaitingBooking?: boolean }[];
          /** With salesStaffId: that staff member's own schedules on the date. */
          staffSchedule?: StaffScheduleEntry[];
        }>
      >('/appointments/slots', {
        signal,
        params: {
          date,
          type,
          ...(flow ? { flow } : {}),
          ...(salesStaffId ? { salesStaffId } : {}),
          ...(projectId ? { projectId } : {}),
          ...(travelMinutes != null ? { travelMinutes: Math.ceil(travelMinutes), ...(distanceKm != null ? { distanceKm } : {}) } : {}),
          ...(travelMinutes != null && siteLat != null && siteLng != null ? { siteLat, siteLng } : {}),
        },
      });
      return data.data;
    },
    enabled: !!date && !!type,
    ...LIVE_LIST_POLL_OPTIONS,
    refetchOnMount: 'always',
  });
}

export type AvailableDayStatus = 'closed' | 'full' | 'partial' | 'open';
export interface AvailableDay { date: string; status: AvailableDayStatus; available: number; total: number }

/** Staff date pickers: every day of `month` (yyyy-MM) as closed, full, partial (others taken) or open. */
export function useAvailableDays(
  month: string,
  type: string,
  { salesStaffId, route, projectId, enabled = true }: Omit<AvailableSlotOptions, 'flow'> & { enabled?: boolean } = {},
) {
  const travelMinutes = route?.travelMinutes ?? undefined;
  const distanceKm = route?.distanceKm ?? undefined;
  const siteLat = route?.siteLat ?? undefined;
  const siteLng = route?.siteLng ?? undefined;
  return useQuery({
    queryKey: ['appointments', 'slot-days', month, type, salesStaffId ?? '', travelMinutes ?? '', distanceKm ?? '', siteLat ?? '', siteLng ?? '', projectId ?? ''],
    queryFn: async ({ signal }) => {
      const { data } = await api.get<ApiResponse<{ month: string; days: AvailableDay[] }>>('/appointments/slots/days', {
        signal,
        params: {
          month,
          type,
          ...(salesStaffId ? { salesStaffId } : {}),
          ...(projectId ? { projectId } : {}),
          ...(travelMinutes != null ? { travelMinutes: Math.ceil(travelMinutes), ...(distanceKm != null ? { distanceKm } : {}) } : {}),
          ...(travelMinutes != null && siteLat != null && siteLng != null ? { siteLat, siteLng } : {}),
        },
      });
      return data.data;
    },
    enabled: enabled && !!month && !!type,
    staleTime: 15_000,
  });
}

// ── Mutations ──
export function useRequestAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      type: string;
      date: string;
      slotCode: string;
      purpose?: string;
      serviceTypes?: string[];
      serviceType?: string;
      serviceTypeCustom?: string;
      selectedDesignTemplateId?: string;
      selectedDesignTemplateName?: string;
      selectedDesignTemplateImageUrl?: string;
      selectedDesignTemplates?: SelectedDesignTemplate[];
      formattedAddress?: string;
      customerLocation?: { lat: number; lng: number };
      lockId?: string;
      addressStructured?: { street: string; barangay: string; city: string; province: string; zip: string };
      ocularFeePaymentChoice?: 'online' | 'cash';
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>('/appointments', body);
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      invalidateVisitReportQueries(qc);
    },
  });
}

export function useAgentCreateAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      customerId: string;
      type: string;
      date: string;
      slotCode: string;
      purpose?: string;
      formattedAddress?: string;
      customerLocation?: { lat: number; lng: number };
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>('/appointments/agent', body);
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      invalidateVisitReportQueries(qc);
    },
  });
}

export function useConfirmAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
      salesStaffId: string;
      internalNotes?: string;
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(`/appointments/${id}/confirm`, body);
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
    },
  });
}

export function useReassignAppointmentSales() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
      salesStaffId: string;
      reason?: string;
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(`/appointments/${id}/reassign-sales`, body);
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
      qc.invalidateQueries({ queryKey: KEYS.detail(appointment._id) });
    },
  });
}

export function useReviewAssignedAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      decision,
    }: {
      id: string;
      decision: 'accept';
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/sales-decision`,
        { decision },
      );
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
      qc.invalidateQueries({ queryKey: KEYS.detail(appointment._id) });
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useCompleteAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<ApiResponse<Appointment>>(`/appointments/${id}/complete`);
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
    },
  });
}

export function useUpdateVisitStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
    }: {
      id: string;
      status: 'preparing' | 'on_the_way' | 'arrived_at_site' | 'in_progress';
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(`/appointments/${id}/visit-status/${status}`);
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
    },
  });
}

export function useUpdateConsultationAttendance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
      action: 'check_in' | 'no_show' | 'customer_declined';
      actualArrivalAt?: string;
      notes?: string;
      overrideReason?: string;
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/consultation-attendance`,
        body,
      );
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
      invalidateVisitReportQueries(qc);
    },
  });
}

export function useCancelAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason?: string }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(`/appointments/${id}/cancel`, { reason });
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
    },
  });
}

export function useMarkNoShow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<ApiResponse<Appointment>>(`/appointments/${id}/no-show`, {});
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
    },
  });
}

export function useRequestReschedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
      newDate: string;
      newSlotCode: string;
      reason: string;
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/reschedule-request`,
        body,
      );
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      invalidateVisitReportQueries(qc);
    },
  });
}

export function useCompleteReschedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
      date: string;
      slotCode: string;
      salesStaffId?: string;
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/reschedule-complete`,
        body,
      );
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      invalidateVisitReportQueries(qc);
    },
  });
}

export function useRejectReschedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason?: string }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/reschedule-reject`,
        { reason },
      );
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      invalidateVisitReportQueries(qc);
    },
  });
}

export function useRecordOcularFee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
      ocularFee: number;
      ocularFeeMethod: string;
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/ocular-fee`,
        body,
      );
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useCreateOcularFeeCheckout() {
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<
        ApiResponse<{ checkoutUrl: string; sessionId: string }>
      >(`/appointments/${id}/ocular-fee-checkout`, { acknowledgeNonRefundable: true });
      return data.data;
    },
  });
}

export function useRequestOcularCashPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/request-cash`,
        { acknowledgeNonRefundable: true },
      );
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useVerifyOcularFeeCheckout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<ApiResponse<{ verified: boolean }>>(
        `/appointments/${id}/ocular-fee-verify-checkout`,
        {},
      );
      return data.data;
    },
    onSuccess: (result) => {
      if (result.verified) {
        qc.invalidateQueries({ queryKey: ['appointments'] });
        invalidateVisitReportQueries(qc);
      }
    },
    onError: () => {
      qc.invalidateQueries({ queryKey: ['appointments'] });
      invalidateVisitReportQueries(qc);
    },
  });
}

// ⚠️ TESTING ONLY: Simulate payment without PayMongo. Remove for production.
export function useSimulateOcularPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<ApiResponse<{ verified: boolean }>>(
        `/appointments/${id}/simulate-ocular-payment`,
        {},
      );
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['appointments'] });
      invalidateVisitReportQueries(qc);
    },
  });
}
// ⚠️ END TESTING ONLY

export function useSubmitOcularFeeProof() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
      referenceNumber: string;
      proofKey: string;
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/ocular-fee-proof`,
        body,
      );
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useVerifyOcularFee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/ocular-fee-verify`,
        {},
      );
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
      qc.invalidateQueries({ queryKey: ['ocular-fee-queue'] });
      invalidateVisitReportQueries(qc);
    },
  });
}

export function useDeclineOcularFee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/ocular-fee-decline`,
        { reason },
      );
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
      qc.invalidateQueries({ queryKey: ['ocular-fee-queue'] });
      invalidateVisitReportQueries(qc);
    },
  });
}

export function usePendingOcularFees(enabled = true) {
  return useQuery({
    queryKey: ['ocular-fee-queue'],
    enabled,
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<Appointment[]>>(
        '/appointments/ocular-fee-queue',
      );
      return extractItems<Appointment>(data.data);
    },
  });
}

export function useUnpaidOcularFees() {
  const dateFrom = todayLocalDate();
  return useQuery({
    queryKey: [...KEYS.all, 'unpaid-ocular-fees', dateFrom],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<PaginatedResponse<Appointment>>>(
        '/appointments',
        // Every fee the customer can still pay: unpaid, the old "pay on-site" choice, or a rejected GCash.
        { params: { type: 'ocular', ocularFeeStatus: UNPAID_OCULAR_FEE_STATUSES.join(','), dateFrom, limit: '50' } },
      );
      return extractItems<Appointment>(data.data);
    },
  });
}

export function useSubmitSiteDetails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
    } & CustomerSiteDetails) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/site-details`,
        body,
      );
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useSkipSiteDetails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/skip-site-details`,
        {},
      );
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}


// ── Agent: Create Ocular (from consultation context) ──
export function useAgentCreateOcular() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      customerId: string;
      date: string;
      slotCode: string;
      visitReportId?: string;
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        '/appointments/agent-create-ocular',
        body,
      );
      return data.data;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

// ── Customer: Submit Ocular Location ──
export function useCustomerSubmitLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
      customerLocation: { lat: number; lng: number };
      formattedAddress?: string;
      addressStructured?: { street: string; barangay: string; city: string; province: string; zip: string };
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/submit-location`,
        body,
      );
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
    },
  });
}

// ── Agent: Finalize Ocular ──
export function useAgentFinalizeOcular() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: string;
      salesStaffId?: string;
      internalNotes?: string;
    }) => {
      const { data } = await api.post<ApiResponse<Appointment>>(
        `/appointments/${id}/finalize-ocular`,
        body,
      );
      return data.data;
    },
    onSuccess: (appointment) => {
      syncAppointmentCaches(qc, appointment);
    },
  });
}
