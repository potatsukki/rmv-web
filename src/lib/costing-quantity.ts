import type { BlueprintMaterialCostCache } from './blueprint-draft-cache';
import type { BlueprintDraft } from './types';

export function costingQuantity(row: BlueprintMaterialCostCache) {
  return row.quantity === undefined ? 1 : Number(row.quantity);
}

export function hasValidCostingQuantity(row: BlueprintMaterialCostCache) {
  const quantity = costingQuantity(row);
  return Number.isFinite(quantity) && quantity >= 1;
}

export function costingRowTotal(row: BlueprintMaterialCostCache) {
  const unitPrice = Number(row.amount.replace(/,/g, ''));
  return hasValidCostingQuantity(row) && Number.isFinite(unitPrice) && unitPrice > 0
    ? unitPrice * costingQuantity(row) : 0;
}

export function costingDraftLineItems(rows: BlueprintMaterialCostCache[]) {
  return rows.map((row) => ({
    label: row.material, quantity: costingQuantity(row), materials: row.amount, labor: '',
    ...(row.group !== undefined ? { group: row.group } : {}),
    ...(row.unit ? { unit: row.unit } : {}),
  }));
}

export function costingRowsFromDraft(lines: NonNullable<BlueprintDraft['quotation']>['lineItems']): BlueprintMaterialCostCache[] {
  const money = (value: string) => Number(value.replace(/,/g, '')) || 0;
  return (lines ?? []).map((line) => ({
    material: line.label,
    quantity: String(line.quantity ?? 1),
    amount: String(money(line.materials) + money(line.labor) || ''),
    ...(line.group !== undefined ? { group: line.group } : {}),
    ...(line.unit ? { unit: line.unit } : {}),
  }));
}
