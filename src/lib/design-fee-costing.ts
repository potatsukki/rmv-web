import type { BlueprintMaterialCostCache } from './blueprint-draft-cache';

export const DESIGN_FEE_COSTING_LABEL = 'Design Fee (Layout & Blueprint)';

/** The fixed design fee line (its exact label, whatever its amount). */
export function isDesignFeeRow(item: { material: string }) {
  return item.material.trim().toLowerCase() === DESIGN_FEE_COSTING_LABEL.toLowerCase();
}

/**
 * The design fee is a fixed line with the Settings amount: never typed, edited or added by hand.
 * Removes any design fee row and appends one with `amount` (none when the amount is 0). Returns
 * the same array when it already matches, so callers can skip a state update.
 */
export function withFixedDesignFee(items: BlueprintMaterialCostCache[], amount: number): BlueprintMaterialCostCache[] {
  const configured = Number.isFinite(amount) && amount >= 0 ? amount : 1000;
  const others = items.filter((item) => !isDesignFeeRow(item));
  const fixedRows = configured > 0 ? [{ material: DESIGN_FEE_COSTING_LABEL, amount: String(configured) }] : [];
  const feeRows = items.filter(isDesignFeeRow);
  const alreadyFixed = feeRows.length === fixedRows.length
    && feeRows.every((row, index) => row.material === fixedRows[index]!.material && row.amount === fixedRows[index]!.amount
      && (row.quantity === undefined || row.quantity === '1'))
    && (feeRows.length === 0 || isDesignFeeRow(items[items.length - 1]!));
  if (alreadyFixed) return items;
  // Every other row stays as typed (blank new rows too); the fee row always comes last.
  return [...(others.length ? others : [{ material: '', amount: '' }]), ...fixedRows];
}

/** Ordinary quotation line: it follows the existing draft, approval, plan and receipt totals. */
export function withDesignFeeCosting(items: BlueprintMaterialCostCache[], amount: number): BlueprintMaterialCostCache[] {
  if (items.some((item) => /^design\s+fee\b/i.test(item.material.trim()))) return items;
  const configured = Number.isFinite(amount) && amount >= 0 ? amount : 1000;
  if (configured === 0) return items;
  return [...items.filter((item) => item.material.trim() || item.amount), { material: DESIGN_FEE_COSTING_LABEL, amount: String(configured) }];
}
