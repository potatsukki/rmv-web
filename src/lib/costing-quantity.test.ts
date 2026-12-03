import { describe, expect, it } from 'vitest';
import { costingDraftLineItems, costingQuantity, costingRowsFromDraft, costingRowTotal, hasValidCostingQuantity } from './costing-quantity';
import { withFixedDesignFee } from './design-fee-costing';
import { getRevisionQuotation } from './blueprint-revision';
import type { Blueprint } from './types';

describe('engineer costing quantity', () => {
  it('defaults old rows to one unit without changing their amount', () => {
    const row = { material: 'Gate', amount: '5000' };
    expect(costingQuantity(row)).toBe(1);
    expect(costingRowTotal(row)).toBe(5000);
    expect(costingDraftLineItems([row])).toEqual([{ label: 'Gate', quantity: 1, materials: '5000', labor: '' }]);
  });

  it('saves the entered quantity and per-unit price, and totals the fixed fee once', () => {
    const rows = withFixedDesignFee([{ material: 'Tubes', quantity: '3', amount: '1200' }], 1000);
    expect(rows.map(costingRowTotal)).toEqual([3600, 1000]);
    expect(rows.reduce((sum, row) => sum + costingRowTotal(row), 0)).toBe(4600);
    expect(costingDraftLineItems(rows)).toEqual([
      { label: 'Tubes', quantity: 3, materials: '1200', labor: '' },
      { label: 'Shop Drawing', quantity: 1, materials: '1000', labor: '' },
    ]);
  });

  it('restores draft and revision quantities without multiplying a row total twice', () => {
    const saved = { label: 'Tubes', quantity: 3, materials: 1000, labor: 200, amount: 3600 };
    const revision = getRevisionQuotation({ quotation: { total: 3600, lineItems: [saved] } } as Blueprint);
    const restored = costingRowsFromDraft(revision?.lineItems);
    expect(restored).toEqual([{ material: 'Tubes', quantity: '3', amount: '1200' }]);
    expect(costingRowTotal(restored[0]!)).toBe(3600);
    const reloaded = costingRowsFromDraft(costingDraftLineItems(restored));
    expect(reloaded).toEqual(restored);
    expect(costingRowTotal(reloaded[0]!)).toBe(3600);
  });

  it.each(['', '0', '-1', 'not a number', 'Infinity'])('rejects invalid quantity %s', (quantity) => {
    const row = { material: 'Tubes', quantity, amount: '1200' };
    expect(hasValidCostingQuantity(row)).toBe(false);
    expect(costingRowTotal(row)).toBe(0);
  });

  it('accepts decimal quantities supported by the quotation API', () => {
    expect(costingRowTotal({ material: 'Work', quantity: '1.5', amount: '200' })).toBe(300);
  });

  it('resets an old design-fee quantity to one while preserving other item quantities', () => {
    const rows = withFixedDesignFee([
      { material: 'Tubes', quantity: '3', amount: '1200' },
      { material: 'Design Fee (Layout & Blueprint)', quantity: '5', amount: '1000' },
    ], 1000);
    expect(rows.map(costingQuantity)).toEqual([3, 1]);
    // The older label is saved as "Shop Drawing" from now on (QA #8).
    expect(rows[1]!.material).toBe('Shop Drawing');
  });
});
