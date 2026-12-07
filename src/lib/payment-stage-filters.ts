/**
 * Payments → "Find a payment-ready project" stage chips.
 * Fixed list and order (2026-12-05), so a chip never appears, disappears or moves while payment plans load.
 * Since 2026-12-07 the chips are only the stages that need a payment: Ocular (ocular fee), Design / Blueprint
 * (shop drawing and revision fees) and Fabrication (down / full / progress / final payments; Billing is
 * part of it). Fully Paid, For Review and Completed are no longer chips: those projects are under All only.
 */
export const PAYMENT_STAGE_FILTERS = ['pending_ocular', 'design', 'fabrication'] as const;

export type PaymentStageFilter = (typeof PAYMENT_STAGE_FILTERS)[number];

/** Project stages counted under another chip: Billing (For Payment / Down Payment / Full Payment) is Fabrication. */
const STAGE_ALIASES: Record<string, PaymentStageFilter> = { billing: 'fabrication' };

function chipOfStage(stage: string | null | undefined): PaymentStageFilter | null {
  if (!stage) return null;
  if (STAGE_ALIASES[stage]) return STAGE_ALIASES[stage];
  return (PAYMENT_STAGE_FILTERS as readonly string[]).includes(stage) ? stage as PaymentStageFilter : null;
}

/**
 * The chip a project belongs to, or null when it is under All only:
 * - fully paid (nothing left to pay), whatever its stage;
 * - payment plans still loading (it never sits under the wrong chip for a moment);
 * - a stage without a payment (For Review, Completed, Cancelled).
 */
export function paymentStageFilterOf(projectStage: string, paymentBucket: string | undefined): PaymentStageFilter | null {
  if (paymentBucket === 'paid' || paymentBucket === 'loading') return null;
  return chipOfStage(projectStage);
}

/** The chip a `?stage=` link opens. The older `?stage=billing` (Cashier "Pending Payments") opens Fabrication. */
export function paymentStageFilterFromUrl(value: string | null | undefined): PaymentStageFilter | null {
  return chipOfStage(value);
}
