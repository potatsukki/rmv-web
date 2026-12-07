import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROJECT_STAGE_LABELS } from './project-stage-filter';
import { PAYMENT_STAGE_FILTERS, paymentStageFilterFromUrl, paymentStageFilterOf } from './payment-stage-filters';

// Live QA 2026-12-05 (Cashier Payments): the "Completed" chip came and went.
// QA 2026-12-07: the chips are only the stages that need a payment; Billing is part of Fabrication.
describe('Payments stage chips', () => {
  it('are a fixed list of the stages that need a payment', () => {
    expect(PAYMENT_STAGE_FILTERS.map((stage) => PROJECT_STAGE_LABELS[stage])).toEqual(['Ocular', 'Design / Blueprint', 'Fabrication']);
  });

  it('puts each unpaid project under the chip of the payment it needs', () => {
    expect(paymentStageFilterOf('pending_ocular', 'not_billed')).toBe('pending_ocular');
    expect(paymentStageFilterOf('design', 'not_billed')).toBe('design');
    // For Payment / For Down Payment / For Full Payment / For Fabrication Team Assignment.
    expect(paymentStageFilterOf('billing', 'payment_pending')).toBe('fabrication');
    expect(paymentStageFilterOf('billing', 'not_billed')).toBe('fabrication');
    expect(paymentStageFilterOf('fabrication', 'partially_paid')).toBe('fabrication');
    expect(paymentStageFilterOf('fabrication', 'for_verification')).toBe('fabrication');
    expect(paymentStageFilterOf('fabrication', 'unavailable')).toBe('fabrication');
  });

  it('lists fully paid, loading and no-payment stages under All only', () => {
    expect(paymentStageFilterOf('fabrication', 'paid')).toBeNull();
    expect(paymentStageFilterOf('completed', 'paid')).toBeNull();
    expect(paymentStageFilterOf('billing', 'loading')).toBeNull();
    for (const stage of ['review', 'completed', 'cancelled', '']) {
      expect(paymentStageFilterOf(stage, 'partially_paid')).toBeNull();
    }
  });

  it('opens Fabrication from the Cashier card link and the older Billing link', () => {
    expect(paymentStageFilterFromUrl('fabrication')).toBe('fabrication');
    expect(paymentStageFilterFromUrl('billing')).toBe('fabrication');
    expect(paymentStageFilterFromUrl('pending_ocular')).toBe('pending_ocular');
    expect(paymentStageFilterFromUrl('design')).toBe('design');
    for (const value of ['paid', 'review', 'completed', 'nonsense', '', null, undefined]) {
      expect(paymentStageFilterFromUrl(value)).toBeNull();
    }
  });

  it('builds the page chips from the fixed list, not from the loaded projects', () => {
    const source = readFileSync(new URL('../pages/payments/PaymentsPage.tsx', import.meta.url), 'utf8');
    expect(source).toContain('...PAYMENT_STAGE_FILTERS.map((status) => ({');
    expect(source).not.toContain('projectStages');
    // "Fully Paid" stays as a row's payment status badge, but is no longer a chip.
    expect(source).not.toContain("if (status === 'paid') return 'Fully Paid';");
  });

  it('opens the Cashier "Pending Payments" card on Fabrication', () => {
    const source = readFileSync(new URL('../pages/DashboardPage.tsx', import.meta.url), 'utf8');
    expect(source).toContain("path: '/payments?stage=fabrication'");
    expect(source).not.toContain('stage=billing');
  });
});
