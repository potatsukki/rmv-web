import type { BlueprintMaterialCostCache } from './blueprint-draft-cache';

export const DESIGN_FEE_COSTING_LABEL = 'Design Fee (Layout & Blueprint)';

/** Ordinary quotation line: it follows the existing draft, approval, plan and receipt totals. */
export function withDesignFeeCosting(items: BlueprintMaterialCostCache[], amount: number): BlueprintMaterialCostCache[] {
  if (items.some((item) => /^design\s+fee\b/i.test(item.material.trim()))) return items;
  const configured = Number.isFinite(amount) && amount >= 0 ? amount : 1000;
  if (configured === 0) return items;
  return [...items.filter((item) => item.material.trim() || item.amount), { material: DESIGN_FEE_COSTING_LABEL, amount: String(configured) }];
}
