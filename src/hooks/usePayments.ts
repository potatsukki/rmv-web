import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { ApiResponse, Payment, PaymentPlan } from '@/lib/types';
import { extractItems } from '@/lib/utils';
import { LIVE_QUERY_OPTIONS } from '@/lib/query-options';

const getActiveTabRefetchInterval = (ms: number) =>
  typeof document === 'undefined' || document.visibilityState === 'visible' ? ms : false;

export interface PaymentHistoryItem {
  _id: string;
  /** Ocular fee rows: the appointment the fee belongs to. */
  bookingId?: string;
  type: 'project_payment' | 'ocular_fee';
  amount: number;
  status: string;
  method?: string;
  referenceNumber?: string;
  /** The customer's own uploaded GCash receipt screenshot, when one was attached. */
  proofKey?: string;
  receiptNumber?: string;
  receiptKey?: string;
  description: string;
  date: string;
  declineReason?: string;
}

const KEYS = {
  all: ['payments'] as const,
  plans: ['payment-plans'] as const,
  planByProject: (projectId: string, projectItemId?: string) => [...KEYS.plans, projectId, projectItemId || 'legacy'] as const,
  byProject: (projectId: string, projectItemId?: string) => [...KEYS.all, 'project', projectId, projectItemId || 'legacy'] as const,
  pending: ['payments', 'pending'] as const,
  overdue: ['payments', 'overdue'] as const,
  detail: (id: string) => [...KEYS.all, id] as const,
  myHistory: ['payments', 'my-history'] as const,
};

export function usePaymentPlan(projectId: string, projectItemId?: string) {
  return useQuery({
    queryKey: KEYS.planByProject(projectId, projectItemId),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<PaymentPlan>>(
        `/payments/plan/${projectId}`,
        { params: projectItemId ? { projectItemId } : undefined },
      );
      return data.data;
    },
    enabled: !!projectId,
    refetchInterval: () => getActiveTabRefetchInterval(30_000),
    ...LIVE_QUERY_OPTIONS,
  });
}

export function useProjectPaymentPlans(projectId: string, projectItemIds: string[]) {
  return useQueries({
    queries: projectItemIds.map((projectItemId) => ({
      queryKey: KEYS.planByProject(projectId, projectItemId),
      queryFn: async () => {
        const { data } = await api.get<ApiResponse<PaymentPlan>>(
          `/payments/plan/${projectId}`,
          { params: { projectItemId } },
        );
        return data.data;
      },
      enabled: !!projectId && !!projectItemId,
      refetchInterval: () => getActiveTabRefetchInterval(30_000),
      ...LIVE_QUERY_OPTIONS,
    })),
  });
}

export type PaymentPlanQueryTarget = {
  projectId: string;
  projectItemId?: string;
};

export function usePaymentPlanQueries(targets: PaymentPlanQueryTarget[]) {
  return useQueries({
    queries: targets.map((target) => ({
      queryKey: KEYS.planByProject(target.projectId, target.projectItemId),
      queryFn: async () => {
        const { data } = await api.get<ApiResponse<PaymentPlan>>(
          `/payments/plan/${target.projectId}`,
          { params: target.projectItemId ? { projectItemId: target.projectItemId } : undefined },
        );
        return data.data;
      },
      enabled: !!target.projectId,
      refetchInterval: () => getActiveTabRefetchInterval(30_000),
      ...LIVE_QUERY_OPTIONS,
    })),
  });
}

export function usePaymentsByProject(projectId: string, projectItemId?: string) {
  return useQuery({
    queryKey: KEYS.byProject(projectId, projectItemId),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<Payment[]>>(
        `/payments/project/${projectId}`,
        { params: projectItemId ? { projectItemId } : undefined },
      );
      return extractItems<Payment>(data.data);
    },
    enabled: !!projectId,
    refetchInterval: () => getActiveTabRefetchInterval(30_000),
    ...LIVE_QUERY_OPTIONS,
  });
}

export function usePendingPayments() {
  return useQuery({
    queryKey: KEYS.pending,
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<Payment[]>>('/payments/pending');
      return extractItems<Payment>(data.data);
    },
    refetchInterval: () => getActiveTabRefetchInterval(60_000),
  });
}

export function usePayment(id: string) {
  return useQuery({
    queryKey: KEYS.detail(id),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<Payment>>(`/payments/${id}`);
      return data.data;
    },
    enabled: !!id,
  });
}

export function useCreatePaymentPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      projectId: string;
      projectItemId?: string;
      stages: { label: string; percentage: number }[];
    }) => {
      const { data } = await api.post<ApiResponse<PaymentPlan>>('/payments/plans', body);
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      qc.invalidateQueries({ queryKey: KEYS.plans });
    },
  });
}

export function useUpdatePaymentPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      stages,
    }: {
      id: string;
      stages: { label: string; percentage: number }[];
    }) => {
      const { data } = await api.patch<ApiResponse<PaymentPlan>>(`/payments/plans/${id}`, {
        stages,
      });
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      qc.invalidateQueries({ queryKey: KEYS.plans });
    },
  });
}

export function useSubmitPaymentProof() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      projectId: string;
      stageId: string;
      method: string;
      amountPaid: number;
      referenceNumber?: string;
      proofKey?: string;
      paymentDate: string;
    }) => {
      const { data } = await api.post<ApiResponse<Payment>>('/payments/submit-proof', body);
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useVerifyPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, signatureKey }: { id: string; signatureKey: string }) => {
      const { data } = await api.post<ApiResponse<Payment>>(`/payments/${id}/verify`, { signatureKey });
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: KEYS.plans });
    },
  });
}

export function useDeclinePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { data } = await api.post<ApiResponse<Payment>>(`/payments/${id}/decline`, {
        reason,
      });
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useMyPaymentHistory() {
  return useQuery({
    queryKey: KEYS.myHistory,
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<PaymentHistoryItem[]>>('/payments/my-history');
      return extractItems<PaymentHistoryItem>(data.data);
    },
  });
}

// ── Create QRPH Checkout for a Stage ──
export function useStageCheckout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (stageId: string) => {
      const { data } = await api.post<ApiResponse<{ checkoutUrl: string; sessionId: string; amount: number }>>(
        `/payments/stages/${stageId}/checkout`,
      );
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      qc.invalidateQueries({ queryKey: KEYS.plans });
    },
  });
}

// ── Customer: Request Cash Payment for a Stage ──
export function useRequestStageCashPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (stageId: string) => {
      const { data } = await api.post<ApiResponse<{
        paymentId: string;
        stageId: string;
        amountPaid: number;
        method: string;
        status: string;
      }>>(`/payments/stages/${stageId}/request-cash`);
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: KEYS.plans });
      qc.invalidateQueries({ queryKey: KEYS.pending });
    },
  });
}

// ⚠️ DEV ONLY: Simulate Stage Payment ──
export function useSimulateStagePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (stageId: string) => {
      const { data } = await api.post<ApiResponse<{ payment: Payment }>>(
        `/payments/stages/${stageId}/simulate`,
      );
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: KEYS.plans });
    },
  });
}

// ── Cashier: Record Cash Payment ──
export function useRecordCashPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { stageId: string; amountPaid: number }) => {
      const { data } = await api.post<ApiResponse<{ payment: Payment; receiptNumber: string }>>(
        '/payments/record-cash',
        body,
      );
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: KEYS.plans });
    },
  });
}

// ── Cashier: Overdue Payments ──

export interface OverduePaymentItem {
  projectId: string;
  projectTitle: string;
  customerId: string;
  customerName: string;
  stageId: string;
  stageLabel: string;
  amount: number;
  activatedAt: string;
  daysSinceActivation: number;
  remindersSent: number;
  escalatedToCashier: boolean;
}

export function useOverduePayments() {
  return useQuery({
    queryKey: KEYS.overdue,
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<OverduePaymentItem[]>>('/payments/overdue');
      return extractItems<OverduePaymentItem>(data.data);
    },
  });
}
