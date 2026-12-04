import { describe, expect, it } from 'vitest';
import {
  PAYMENT_STAGE_GROUPS, normalizePaymentStageGroups, paymentStageTooltipText, paymentStagesDescription,
} from './payment-stage-groups';

describe('Payment Stages groups (2026-12-04)', () => {
  it('keeps the six groups in a fixed order', () => {
    expect(PAYMENT_STAGE_GROUPS.map((group) => group.label)).toEqual(['Paid', 'For Verification', 'Due Now', 'Overdue', 'Declined', 'Not Yet Due']);
    expect(new Set(PAYMENT_STAGE_GROUPS.map((group) => group.color)).size).toBe(6);
  });

  it('puts the server groups in chart order and fills missing groups with zeros', () => {
    const groups = normalizePaymentStageGroups([
      { key: 'overdue', count: 3, amount: 58_601.5 },
      { key: 'paid', count: 110, amount: 2_450_000 },
      { key: 'mystery', count: 9, amount: 9 },
      { key: 'due_now', count: '2', amount: '47000' },
      null,
    ]);
    expect(groups).toEqual([
      { key: 'paid', count: 110, amount: 2_450_000 },
      { key: 'for_verification', count: 0, amount: 0 },
      { key: 'due_now', count: 2, amount: 47_000 },
      { key: 'overdue', count: 3, amount: 58_601.5 },
      { key: 'declined', count: 0, amount: 0 },
      { key: 'not_yet_due', count: 0, amount: 0 },
    ]);
  });

  it('turns bad numbers into zeros', () => {
    const groups = normalizePaymentStageGroups([{ key: 'paid', count: -2, amount: Number.NaN }]);
    expect(groups?.[0]).toEqual({ key: 'paid', count: 0, amount: 0 });
  });

  it('returns null when an old server sends no groups', () => {
    expect(normalizePaymentStageGroups(undefined)).toBeNull();
    expect(normalizePaymentStageGroups({ paid: 1 })).toBeNull();
  });

  it('writes the tooltip with the count and the peso amount', () => {
    expect(paymentStageTooltipText(3, 45_000)).toBe('3 stages · ₱45,000.00');
    expect(paymentStageTooltipText(1, 1234.5)).toBe('1 stage · ₱1,234.50');
  });

  it('writes the card description from the grace days in Settings', () => {
    expect(paymentStagesDescription(3)).toBe('Payment plan stages of active projects. Overdue = still unpaid 3 days after it became due.');
    expect(paymentStagesDescription(1)).toContain('still unpaid 1 day after');
    expect(paymentStagesDescription(Number.NaN)).toContain('still unpaid 3 days after');
  });
});
