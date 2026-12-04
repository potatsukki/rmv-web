/**
 * Payment Stages chart on Reports (2026-12-04, Cashier + Admin). The server puts every stage of a
 * chosen payment plan in one group; cancelled projects and ₱0 stages are left out.
 */
export type PaymentStageGroupKey = 'paid' | 'for_verification' | 'due_now' | 'overdue' | 'declined' | 'not_yet_due';

export interface PaymentStageGroupData {
  key: PaymentStageGroupKey;
  /** Number of stages in the group. */
  count: number;
  /** Paid: the stage amounts. Others: the balance still owed. */
  amount: number;
}

/**
 * Chart order and colors. Checked with the dataviz validator on the page's dark (#0b1222) and light
 * (#eef2f7) chart surfaces: adjacent pairs pass the color-vision and normal-vision checks; each bar
 * also carries its name and count, so color is never the only cue. Not Yet Due is gray on purpose.
 */
export const PAYMENT_STAGE_GROUPS: ReadonlyArray<{ key: PaymentStageGroupKey; label: string; color: string }> = [
  { key: 'paid', label: 'Paid', color: '#38c993' },
  { key: 'for_verification', label: 'For Verification', color: '#4fb6f6' },
  { key: 'due_now', label: 'Due Now', color: '#f5b84a' },
  { key: 'overdue', label: 'Overdue', color: '#e45151' },
  { key: 'declined', label: 'Declined', color: '#c084fc' },
  { key: 'not_yet_due', label: 'Not Yet Due', color: '#7c8797' },
];

/**
 * The six groups in chart order, zeros included. Null when the server sent no groups (a server
 * from before 2026-12-04), so the card shows its empty text instead of wrong numbers.
 */
export function normalizePaymentStageGroups(raw: unknown): PaymentStageGroupData[] | null {
  if (!Array.isArray(raw)) return null;
  const byKey = new Map<string, { count?: unknown; amount?: unknown }>();
  for (const entry of raw) {
    if (entry && typeof entry === 'object' && typeof (entry as { key?: unknown }).key === 'string') {
      byKey.set((entry as { key: string }).key, entry as { count?: unknown; amount?: unknown });
    }
  }
  return PAYMENT_STAGE_GROUPS.map(({ key }) => {
    const entry = byKey.get(key);
    const count = Number(entry?.count);
    const amount = Number(entry?.amount);
    return {
      key,
      count: Number.isFinite(count) && count > 0 ? count : 0,
      amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
    };
  });
}

const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Tooltip line, e.g. "3 stages · ₱45,000.00". */
export function paymentStageTooltipText(count: number, amount: number) {
  return `${count} ${count === 1 ? 'stage' : 'stages'} · ${peso.format(amount)}`;
}

/** Card description; `overdueAfterDays` is the payment reminder grace period from Settings. */
export function paymentStagesDescription(overdueAfterDays: number) {
  const days = Number.isFinite(overdueAfterDays) && overdueAfterDays >= 0 ? overdueAfterDays : 3;
  return `Payment plan stages of active projects. Overdue = still unpaid ${days} ${days === 1 ? 'day' : 'days'} after it became due.`;
}
