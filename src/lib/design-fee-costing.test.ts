import { describe, expect, it } from 'vitest';
import { DESIGN_FEE_COSTING_LABEL, withDesignFeeCosting } from './design-fee-costing';

describe('design fee in quotation lines', () => {
  it('adds an editable costing row without creating a separate payment or duplicating an existing row', () => {
    const rows = withDesignFeeCosting([{ material: 'Stainless railing', amount: '20000' }], 1000);
    expect(rows).toEqual([{ material: 'Stainless railing', amount: '20000' }, { material: DESIGN_FEE_COSTING_LABEL, amount: '1000' }]);
    expect(rows.reduce((total, row) => total + Number(row.amount), 0)).toBe(21000);
    expect(withDesignFeeCosting(rows, 1000)).toEqual(rows);
    expect(withDesignFeeCosting([{ material: 'Design Fee', amount: '750' }], 1000)).toEqual([{ material: 'Design Fee', amount: '750' }]);
  });

  it('uses the configured suggestion, respects a waived fee and drops only an empty placeholder', () => {
    expect(withDesignFeeCosting([{ material: '', amount: '' }], 1500)).toEqual([{ material: DESIGN_FEE_COSTING_LABEL, amount: '1500' }]);
    expect(withDesignFeeCosting([], 0)).toEqual([]);
  });
});
