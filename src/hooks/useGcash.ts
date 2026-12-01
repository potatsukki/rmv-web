import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { isValidGcashReference } from '@/lib/gcash-reference';
import type { ApiResponse, Payment } from '@/lib/types';
import type { GcashQueuePayment } from '@/pages/payments/components/GcashVerificationQueue';
import type { ReferenceCheckStatus } from '@/pages/payments/components/gcash-receipt-form';

export type GcashTarget = { bookingId: string; stageId?: never } | { stageId: string; bookingId?: never };
export interface GcashContext {
  reference: string;
  amountRequired: number;
  paymentStatus: 'unpaid' | 'pending_verification' | 'paid' | 'rejected';
  bookingStatus?: string;
  merchant: string;
  settings: { accountName: string; accountNumber: string; qrCodeKey?: string };
  attempts: Payment[];
}
export function useGcashContext(target: GcashTarget) {
  return useQuery({ queryKey: ['payments', 'gcash', target],
    queryFn: async () => (await api.get<ApiResponse<GcashContext>>('/payments/gcash/context', { params: target })).data.data,
    refetchInterval: () => document.visibilityState === 'visible' ? 5000 : false,
  });
}
export function useGcashSubmission() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (body: GcashTarget & { referenceNumber: string; proofKey?: string; acknowledgeNonRefundable?: boolean }) =>
    (await api.post<ApiResponse<Payment>>('/payments/gcash/submit', body)).data.data,
    onSettled: () => { qc.invalidateQueries({ queryKey: ['payments'] }); qc.invalidateQueries({ queryKey: ['payment-plans'] }); qc.invalidateQueries({ queryKey: ['appointments'] }); },
  });
}
/** Short pause after the customer stops typing before the reference is checked. */
export const GCASH_REFERENCE_CHECK_DEBOUNCE_MS = 400;

/** POST keeps the reference number out of URLs (and server access logs). Availability only. */
export async function fetchGcashReferenceAvailability(referenceNumber: string, signal?: AbortSignal) {
  return (await api.post<ApiResponse<{ available: boolean }>>('/payments/gcash/reference-check', { referenceNumber }, { signal })).data.data;
}

/** Maps the live check's query state to what the form shows. */
export function referenceCheckStatus(input: {
  valid: boolean;
  /** The debounced value is the field's current value (no newer typing pending). */
  current: boolean;
  isFetching: boolean;
  isError: boolean;
  data?: { available: boolean };
}): ReferenceCheckStatus {
  if (!input.valid) return 'idle';
  if (!input.current || input.isFetching) return 'checking';
  if (input.isError) return 'error';
  if (!input.data) return 'checking';
  return input.data.available ? 'available' : 'duplicate';
}

/**
 * Live "already used?" check for the GCash reference, before the customer submits (2026-12-01).
 * - Runs only for a valid 13-digit reference.
 * - Runs at once when OCR fills the field, ~400 ms after the customer stops typing otherwise.
 * - Keyed by the reference: a changed value clears the old result at once, and an answer for an
 *   earlier value can never show for the current one. Nothing is cached (gcTime 0).
 * The server re-checks on submit; "available" only means no duplicate, not a confirmed payment.
 */
export function useGcashReferenceCheck(reference: string, { enabled = true, autoFillCount = 0 }: { enabled?: boolean; autoFillCount?: number } = {}) {
  const valid = enabled && isValidGcashReference(reference);
  const [settled, setSettled] = useState<string | null>(null);
  const lastAutoFill = useRef(autoFillCount);
  useEffect(() => {
    if (!valid) {
      setSettled(null);
      return undefined;
    }
    if (autoFillCount !== lastAutoFill.current) {
      lastAutoFill.current = autoFillCount;
      setSettled(reference);
      return undefined;
    }
    const timer = setTimeout(() => setSettled(reference), GCASH_REFERENCE_CHECK_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [reference, valid, autoFillCount]);
  const current = settled === reference;
  const query = useQuery({
    queryKey: ['payments', 'gcash', 'reference-check', settled],
    enabled: valid && current,
    queryFn: ({ signal }) => fetchGcashReferenceAvailability(settled ?? '', signal),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return {
    status: referenceCheckStatus({ valid, current, isFetching: query.isFetching, isError: query.isError, data: query.data }),
    retry: () => { void query.refetch(); },
  };
}

export type GcashQueueFilter = 'all' | 'pending' | 'verified' | 'rejected' | 'flagged';

export function useGcashQueue(filter: GcashQueueFilter, enabled = true) {
  return useQuery({ queryKey: ['payments', 'gcash', 'queue', filter], enabled,
    queryFn: async () => (await api.get<ApiResponse<GcashQueuePayment[]>>('/payments/gcash/queue', { params: { filter, limit: 100 } })).data.data,
    refetchInterval: () => document.visibilityState === 'visible' ? 60000 : false,
  });
}
export function useSelectCash() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (body: GcashTarget & { acknowledgeNonRefundable?: boolean }) => (await api.post('/payments/gcash/cash', body)).data.data,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['payments'] }); qc.invalidateQueries({ queryKey: ['appointments'] }); },
  });
}
