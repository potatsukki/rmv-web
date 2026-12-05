/**
 * Payments → "Find a payment-ready project" stage chips (2026-12-05).
 * Fixed list and order, so a chip never appears, disappears or moves while payment plans load
 * (it used to be built from the loaded projects: a paid finished project showed as "Completed"
 * until its plans arrived, then moved to "Fully Paid"). "Completed" is always last.
 */
export const PAYMENT_STAGE_FILTERS = ['paid', 'pending_ocular', 'billing', 'design', 'review', 'fabrication', 'completed'] as const;

/**
 * The chip a project belongs to: "paid" (Fully Paid) once every plan is verified, even when the project
 * is Completed; null while its payment plans are still loading (it is listed under All only, so it
 * never sits under the wrong chip for a moment); otherwise its project stage.
 */
export function paymentStageFilterOf(projectStage: string, paymentBucket: string | undefined): string | null {
  if (paymentBucket === 'paid') return 'paid';
  if (paymentBucket === 'loading') return null;
  return projectStage;
}
