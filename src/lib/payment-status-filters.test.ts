import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAYMENT_STATUS_FILTERS, PAYMENT_STATUS_FILTER_LABELS, paymentStatusFilterOf } from './payment-status-filters';
import { resolvePaymentWorkflowStatus } from './workflow-status';

// Cashier QA 2026-12-07: a Payment Status filter row under the stage chips.
describe('Payments payment status chips', () => {
  it('are a fixed list', () => {
    expect(PAYMENT_STATUS_FILTERS.map((status) => PAYMENT_STATUS_FILTER_LABELS[status]))
      .toEqual(['No Payment', 'Awaiting Verification', 'Partially Paid', 'Fully Paid']);
  });

  it('puts each project under the chip of the badge its row shows', () => {
    // Badges from resolvePaymentWorkflowStatus (a project with a payment plan).
    expect(paymentStatusFilterOf('no_payment')).toBe('no_payment');
    expect(paymentStatusFilterOf('payment_for_verification')).toBe('for_verification');
    for (const key of ['down_payment_paid', 'for_second_payment', 'for_final_payment', 'partially_paid']) {
      expect(paymentStatusFilterOf(key)).toBe('partially_paid');
    }
    expect(paymentStatusFilterOf('paid')).toBe('paid');
    // No plan yet: "Choose Payment Plan" / "Shop Drawing Due" / "Revision Fee Due" use payment_pending.
    expect(paymentStatusFilterOf('payment_pending')).toBe('no_payment');
  });

  it('keeps Loading and Payment Status Unavailable under All only', () => {
    for (const key of ['draft', 'declined', '', 'nonsense']) expect(paymentStatusFilterOf(key)).toBeNull();
  });

  it('has a chip for every badge a payment plan can show', () => {
    const stage = (status: string, extra: Record<string, unknown> = {}) => ({ stageId: status, amount: 100, status, ...extra });
    const plans = [
      [stage('pending'), stage('pending')],
      [stage('verified'), stage('pending')],
      [stage('verified'), stage('pending', { activatedAt: '2026-12-01' }), stage('pending')],
      [stage('verified'), stage('pending', { activatedAt: '2026-12-01' })],
      [stage('verified'), stage('verified'), stage('pending'), stage('pending')],
      [stage('pending', { amountPaid: 40 }), stage('pending')],
      [stage('proof_submitted'), stage('pending')],
      [stage('verified'), stage('verified')],
    ];
    for (const stages of plans) {
      const key = resolvePaymentWorkflowStatus([{ stages } as never]).key;
      expect(paymentStatusFilterOf(key), key).not.toBeNull();
    }
  });

  it('shows the row only for staff, under the stage chips, and filters on the row badge', () => {
    const source = readFileSync(new URL('../pages/payments/PaymentsPage.tsx', import.meta.url), 'utf8');
    expect(source).toContain('...PAYMENT_STATUS_FILTERS.map((status) => ({');
    expect(source).toContain('footer={isCustomer ? undefined : (');
    expect(source).toContain('paymentStatusFilterOf(getPaymentBadge(');
  });
});
