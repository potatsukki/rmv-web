import { describe, expect, it } from 'vitest';
import {
  DESIGN_FEE_COSTING_LABEL,
  LEGACY_DESIGN_FEE_COSTING_LABEL,
  displayCostingLabel,
  isDesignFeeRow,
  withDesignFeeCosting,
  withFixedDesignFee,
} from './design-fee-costing';

describe('Shop Drawing (QA #8, 2026-12-03: the design fee renamed)', () => {
  it('names the fixed row "Shop Drawing" and still knows the older label', () => {
    expect(DESIGN_FEE_COSTING_LABEL).toBe('Shop Drawing');
    expect(isDesignFeeRow({ material: 'Shop Drawing' })).toBe(true);
    expect(isDesignFeeRow({ material: ` ${LEGACY_DESIGN_FEE_COSTING_LABEL} ` })).toBe(true);
    expect(isDesignFeeRow({ material: 'Shop drawing revision' })).toBe(false);
  });

  it('shows an older saved row as "Shop Drawing" and leaves other labels alone', () => {
    expect(displayCostingLabel(LEGACY_DESIGN_FEE_COSTING_LABEL)).toBe('Shop Drawing');
    expect(displayCostingLabel('Tube 1x2')).toBe('Tube 1x2');
  });

  it('renames an older draft row to "Shop Drawing" with the Settings amount', () => {
    expect(withFixedDesignFee([{ material: 'Railing', amount: '20000' }, { material: LEGACY_DESIGN_FEE_COSTING_LABEL, amount: '1000' }], 1000))
      .toEqual([{ material: 'Railing', amount: '20000' }, { material: 'Shop Drawing', amount: '1000' }]);
  });

  it('does not add a second fee when a quotation already has a Shop Drawing row', () => {
    const rows = [{ material: 'Shop Drawing', amount: '1200' }];
    expect(withDesignFeeCosting(rows, 1000)).toBe(rows);
  });
});

describe('withFixedDesignFee (fixed Settings amount, user decision 2026-12-02)', () => {
  const fee = (amount: string) => ({ material: DESIGN_FEE_COSTING_LABEL, amount });

  it('resets an edited amount and keeps one fee row, last', () => {
    expect(withFixedDesignFee([fee('750'), { material: 'Railing', amount: '20000' }, fee('1000')], 1000))
      .toEqual([{ material: 'Railing', amount: '20000' }, fee('1000')]);
  });

  it('returns the same array when already fixed, and keeps a new blank row above the fee', () => {
    const rows = [{ material: 'Railing', amount: '20000' }, fee('1000')];
    expect(withFixedDesignFee(rows, 1000)).toBe(rows);
    expect(withFixedDesignFee([...rows, { material: '', amount: '' }], 1000))
      .toEqual([{ material: 'Railing', amount: '20000' }, { material: '', amount: '' }, fee('1000')]);
  });

  it('adds the fee to an empty form, removes it when Settings is 0, and leaves other "design fee" wording alone', () => {
    expect(withFixedDesignFee([], 1500)).toEqual([{ material: '', amount: '' }, fee('1500')]);
    expect(withFixedDesignFee([{ material: 'Railing', amount: '5' }, fee('1000')], 0)).toEqual([{ material: 'Railing', amount: '5' }]);
    expect(withFixedDesignFee([{ material: 'Design fee extra', amount: '5' }], 1000))
      .toEqual([{ material: 'Design fee extra', amount: '5' }, fee('1000')]);
  });
});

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
