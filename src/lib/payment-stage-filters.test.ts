import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROJECT_STAGE_LABELS } from './project-stage-filter';
import { PAYMENT_STAGE_FILTERS, paymentStageFilterOf } from './payment-stage-filters';

// Live QA 2026-12-05 (Cashier Payments): the "Completed" chip came and went.
describe('Payments stage chips', () => {
  it('are a fixed list with Completed last', () => {
    const labels = PAYMENT_STAGE_FILTERS.map((stage) => (stage === 'paid' ? 'Fully Paid' : PROJECT_STAGE_LABELS[stage]));
    expect(labels).toEqual(['Fully Paid', 'Ocular', 'Billing', 'Design / Blueprint', 'For Review', 'Fabrication', 'Completed']);
  });

  it('puts a paid Completed project under Fully Paid only, and a loading one under no chip', () => {
    expect(paymentStageFilterOf('completed', 'paid')).toBe('paid');
    expect(paymentStageFilterOf('completed', 'loading')).toBeNull();
    expect(paymentStageFilterOf('completed', 'partial')).toBe('completed');
    expect(paymentStageFilterOf('completed', 'unavailable')).toBe('completed');
    expect(paymentStageFilterOf('pending_ocular', 'not_billed')).toBe('pending_ocular');
  });

  it('builds the page chips from the fixed list, not from the loaded projects', () => {
    const source = readFileSync(new URL('../pages/payments/PaymentsPage.tsx', import.meta.url), 'utf8');
    expect(source).toContain('...PAYMENT_STAGE_FILTERS.map((status) => ({');
    expect(source).not.toContain('projectStages');
  });
});
