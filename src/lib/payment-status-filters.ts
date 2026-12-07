/**
 * Payments → "Find a payment-ready project" Payment Status chips (2026-12-07, Cashier QA: "filter … tungkol naman sa
 * payment statuses"), the second row under the stage chips. Fixed list and order, like the stage chips.
 * Each project goes under the chip of the Payment Status badge its row shows, so a chip never lists a badge it does
 * not name. Admin, Cashier and Sales Staff only; customers keep their "Needs Payment" stage chip.
 */
export const PAYMENT_STATUS_FILTERS = ['no_payment', 'for_verification', 'partially_paid', 'paid'] as const;

export type PaymentStatusFilter = (typeof PAYMENT_STATUS_FILTERS)[number];

export const PAYMENT_STATUS_FILTER_LABELS: Record<PaymentStatusFilter, string> = {
  no_payment: 'No Payment',
  for_verification: 'Awaiting Verification',
  partially_paid: 'Partially Paid',
  paid: 'Fully Paid',
};

/** Badge status (`StatusBadge status`) → chip. */
const CHIP_OF_BADGE: Record<string, PaymentStatusFilter> = {
  // "No Payment"; "Choose Payment Plan" / "Shop Drawing Due" / "Revision Fee Due" (nothing paid on the plan yet).
  no_payment: 'no_payment',
  payment_pending: 'no_payment',
  // "Payment Received, Awaiting Cashier Verification".
  payment_for_verification: 'for_verification',
  // "Down Payment Paid", "For Second Payment", "For Final Payment", "Partially Paid".
  down_payment_paid: 'partially_paid',
  for_second_payment: 'partially_paid',
  for_final_payment: 'partially_paid',
  partially_paid: 'partially_paid',
  // "Fully Paid".
  paid: 'paid',
};

/** The chip of a row's Payment Status badge, or null (Loading / Unavailable) when it is under All only. */
export function paymentStatusFilterOf(badgeStatus: string): PaymentStatusFilter | null {
  return CHIP_OF_BADGE[badgeStatus] ?? null;
}
