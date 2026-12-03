import type { BlueprintMaterialCostCache } from './blueprint-draft-cache';
import { costingRowTotal, hasValidCostingQuantity } from './costing-quantity';
import { isDesignFeeRow, withFixedDesignFee } from './design-fee-costing';
import { getDesignTemplates } from './design-templates';
import { getServiceSpecificationSchema } from './service-specifications';
import type { ServiceSpecifications } from './types';

type CostingRow = BlueprintMaterialCostCache;

// lin.m. and holes as in the RMV costing sheet (QA #8, 2026-12-03).
export const COSTING_UNITS = ['pcs', 'set', 'lot', 'm', 'lin.m.', 'length', 'sheet', 'kg', 'sq.m', 'holes', 'trip'] as const;
/** Costing rows earlier versions added to every pre-made item; blank ones are removed when opened. */
export const STANDARD_COSTING_GROUPS = {
  general: 'General Requirements',
  fabrication: 'Fabrication Works',
  installation: 'Installation Works',
} as const;
/**
 * The fixed costing rows of the RMV costing sheet (rmvcos.xlsx): A. Materials, B. Fabrication,
 * C. Installation, D. Others. The engineer cannot add, rename, move or remove them (2026-12-03).
 */
export const FIXED_COSTING_SECTIONS = [
  { key: 'materials', name: 'Materials' },
  { key: 'fabrication', name: 'Fabrication' },
  { key: 'installation', name: 'Installation' },
  { key: 'others', name: 'Others' },
] as const;
export type FixedCostingSectionKey = (typeof FIXED_COSTING_SECTIONS)[number]['key'];
/** Prices are VAT-inclusive, like the Official Receipt (VATable = gross / 1.12). */
export const VAT_RATE = 0.12;

let groupSequence = 0;
export function newCostingGroupId() {
  groupSequence += 1;
  return `g-${Date.now().toString(36)}-${groupSequence}`;
}

const money = (value: string) => Number(value.replace(/,/g, ''));
const round2 = (value: number) => Math.round(value * 100) / 100;

export function isBlankCostingRow(row: CostingRow) {
  return !row.material.trim() && !row.amount.trim();
}

/** A blank row saved before costing rows existed; it belongs to no costing row and is not shown. */
function isPlaceholderRow(row: CostingRow) {
  return row.group === undefined && isBlankCostingRow(row);
}

/** Section letter of a costing row, as in the RMV costing sheet: A, B, … Z, AA, AB, … */
export function costingSectionLetter(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let letters = '';
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return letters;
}

/** Typed but incomplete: no name, a quantity below 1, or a unit cost of zero. */
export function costingRowNeedsAttention(row: CostingRow) {
  if (!hasValidCostingQuantity(row)) return true;
  if (isBlankCostingRow(row)) return false;
  const unitCost = money(row.amount);
  return !row.material.trim() || !Number.isFinite(unitCost) || unitCost <= 0;
}

export interface CostingGroupView {
  key: string;
  name: string;
  /** Indexes into the full row list. */
  indexes: number[];
  subtotal: number;
  attention: number;
}

const groupKey = (row: CostingRow) => row.groupId ?? `name:${row.group ?? ''}`;

/** Consecutive rows with the same costing row form one group; the fixed design fee is never in a group. */
export function groupCostingRows(rows: CostingRow[]): CostingGroupView[] {
  const groups: CostingGroupView[] = [];
  rows.forEach((row, index) => {
    if (isDesignFeeRow(row) || isPlaceholderRow(row)) return;
    const key = groupKey(row);
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, name: row.group ?? '', indexes: [], subtotal: 0, attention: 0 };
      groups.push(group);
    }
    group.indexes.push(index);
    if (costingRowNeedsAttention(row)) group.attention += 1;
    else group.subtotal += costingRowTotal(row);
  });
  // Two groups that share a key but are apart (e.g. after a delete) get their own keys.
  const seen = new Map<string, number>();
  return groups.map((group) => {
    const count = seen.get(group.key) ?? 0;
    seen.set(group.key, count + 1);
    return count ? { ...group, key: `${group.key}#${count}` } : group;
  });
}

/**
 * The fixed costing row a saved costing row name belongs to. Names from before the fixed rows:
 * "Materials (SS304, …)" → Materials, "Fabrication Works" → Fabrication, "Installation Works" →
 * Installation; anything else (no name, "General Requirements", "Labor", …) → Others.
 */
export function fixedCostingSectionKey(group?: string): FixedCostingSectionKey {
  const name = group?.trim() ?? '';
  if (/\bmaterials?\b/i.test(name)) return 'materials';
  if (/\bfabricat/i.test(name)) return 'fabrication';
  if (/\binstall/i.test(name)) return 'installation';
  return 'others';
}

const sectionIndex = (key: FixedCostingSectionKey) => FIXED_COSTING_SECTIONS.findIndex((section) => section.key === key);
const sectionName = (key: FixedCostingSectionKey) => FIXED_COSTING_SECTIONS[sectionIndex(key)]!.name;

export interface FixedCostingSectionView {
  key: FixedCostingSectionKey;
  name: string;
  /** Indexes into the full row list. */
  indexes: number[];
  subtotal: number;
  attention: number;
}

/** The four fixed costing rows with their items (always all four, even when empty). */
export function fixedCostingSectionViews(rows: CostingRow[]): FixedCostingSectionView[] {
  const views: FixedCostingSectionView[] = FIXED_COSTING_SECTIONS.map((section) => ({
    key: section.key, name: section.name, indexes: [], subtotal: 0, attention: 0,
  }));
  rows.forEach((row, index) => {
    if (isDesignFeeRow(row) || isPlaceholderRow(row)) return;
    const view = views[sectionIndex(fixedCostingSectionKey(row.group))]!;
    view.indexes.push(index);
    if (costingRowNeedsAttention(row)) view.attention += 1;
    else view.subtotal += costingRowTotal(row);
  });
  return views;
}

/**
 * Puts every item under its fixed costing row name, in A–D order (stable), drops hidden blank
 * placeholders and keeps the design fee last. Returns the same array when nothing changes.
 */
export function withFixedCostingSections(rows: CostingRow[]): CostingRow[] {
  const items: Array<{ row: CostingRow; order: number }> = [];
  const fees: CostingRow[] = [];
  rows.forEach((row) => {
    if (isDesignFeeRow(row)) { fees.push(row); return; }
    if (isPlaceholderRow(row)) return;
    const key = fixedCostingSectionKey(row.group);
    const name = sectionName(key);
    if (row.group === name && row.groupId === undefined) {
      items.push({ row, order: sectionIndex(key) });
      return;
    }
    const { groupId: _clientId, ...rest } = row;
    items.push({ row: { ...rest, group: name }, order: sectionIndex(key) });
  });
  const next = [...items.sort((a, b) => a.order - b.order).map(({ row }) => row), ...fees];
  return next.length === rows.length && next.every((row, index) => row === rows[index]) ? rows : next;
}

/** Adds a blank item at the end of a fixed costing row (before the next costing rows and the design fee). */
export function addFixedSectionItem(rows: CostingRow[], key: FixedCostingSectionKey): CostingRow[] {
  const order = sectionIndex(key);
  const blank: CostingRow = { material: '', quantity: '1', amount: '', group: sectionName(key), unit: '' };
  let at = 0;
  rows.forEach((row, index) => {
    if (isDesignFeeRow(row) || isPlaceholderRow(row)) return;
    if (sectionIndex(fixedCostingSectionKey(row.group)) <= order) at = index + 1;
  });
  return [...rows.slice(0, at), blank, ...rows.slice(at)];
}

/** Item rows the engineer edits (no design fee, no hidden placeholders). */
export function editableCostingRowCount(rows: CostingRow[]) {
  return rows.filter((row) => !isDesignFeeRow(row) && !isPlaceholderRow(row)).length;
}

export function costingAttentionCount(rows: CostingRow[]) {
  return rows.filter((row) => !isDesignFeeRow(row) && costingRowNeedsAttention(row)).length;
}

export function vatIncludedIn(total: number) {
  return total > 0 ? round2(total - total / (1 + VAT_RATE)) : 0;
}

export interface CostingSummaryValues {
  directCost: number;
  designFee: number;
  otherFees: number;
  subtotal: number;
  vatIncluded: number;
  grandTotal: number;
  excludedRows: number;
}

/** Engineer form totals: rows that need attention are left out. VAT is already in the prices. */
export function costingSummaryFromRows(rows: CostingRow[], otherFees = 0): CostingSummaryValues {
  let directCost = 0;
  let designFee = 0;
  let excludedRows = 0;
  for (const row of rows) {
    if (costingRowNeedsAttention(row)) {
      if (!isDesignFeeRow(row)) excludedRows += 1;
      continue;
    }
    if (isDesignFeeRow(row)) designFee += costingRowTotal(row);
    else directCost += costingRowTotal(row);
  }
  const subtotal = round2(directCost + designFee + otherFees);
  return {
    directCost: round2(directCost),
    designFee: round2(designFee),
    otherFees: round2(otherFees),
    subtotal,
    vatIncluded: vatIncludedIn(subtotal),
    grandTotal: subtotal,
    excludedRows,
  };
}

function valueText(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string') return value.trim();
  return '';
}

export interface PremadeCostingSource {
  serviceType?: string;
  selectedDesignTemplateId?: string;
  specifications?: ServiceSpecifications;
  /** "Material Type" / "Finish / Color" entered when the project was created. */
  materials?: string;
  finishes?: string;
}

interface MaterialEntry { key: string; label: string; value: string }

/** "bodyMaterial" -> "Body Material". */
function keyLabel(key: string) {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Filled Materials & Design values: the service's fields first (with their labels), then any other key. */
function materialsDesignEntries(
  values: Record<string, unknown> | undefined,
  fields: Array<{ key: string; label: string }>,
): MaterialEntry[] {
  if (!values) return [];
  const known = new Set(fields.map((field) => field.key));
  return [
    ...fields.map((field) => ({ key: field.key, label: field.label, value: valueText(values[field.key]) })),
    ...Object.keys(values)
      .filter((key) => !known.has(key))
      .map((key) => ({ key, label: keyLabel(key), value: valueText(values[key]) })),
  ].filter((entry) => entry.value);
}

/**
 * The Materials costing row auto-fill would add for a portfolio (pre-made) item: the item's
 * "Materials & Design" values with no prices. Auto-fill is off for now; used to remove old rows. Returns
 * null for a custom item (no portfolio design), which starts with no costing rows.
 */
export function premadeCostingRows(item?: PremadeCostingSource | null): CostingRow[] | null {
  const designId = item?.selectedDesignTemplateId?.trim();
  if (!item || !designId) return null;
  const fields = getServiceSpecificationSchema(item.serviceType).sections
    .find((section) => section.key === 'materialsDesign')?.fields ?? [];
  const fromItem = materialsDesignEntries(item.specifications?.materialsDesign, fields);
  const typedOnProject = [
    { key: 'materials', label: 'Material', value: valueText(item.materials) },
    { key: 'finishes', label: 'Finish', value: valueText(item.finishes) },
  ].filter((entry) => entry.value
    && !fromItem.some((existing) => existing.value.toLowerCase() === entry.value.toLowerCase()));
  let entries = [...fromItem, ...typedOnProject];
  if (!entries.length) {
    const design = getDesignTemplates(item.serviceType).find((template) => template.id === designId);
    entries = materialsDesignEntries(design?.suggestedSpecifications?.materialsDesign, fields);
  }
  const material = entries.find((entry) => /material|grade/i.test(entry.key))?.value;
  const finish = entries.find((entry) => /finish|coating/i.test(entry.key))?.value;
  const materialsName = [material, finish].filter(Boolean).length
    ? `Materials (${[material, finish].filter(Boolean).join(', ')})`
    : 'Materials';

  const row = (group: string, groupId: string, material = ''): CostingRow => ({
    material, quantity: '1', amount: '', group, unit: '', groupId,
  });
  const materialsId = newCostingGroupId();
  const materialRows = entries.length
    ? entries.map(({ label, value }) => row(materialsName, materialsId, `${label}: ${value}`))
    : [row(materialsName, materialsId)];
  return materialRows;
}

const standardGroupNames = new Set<string>(Object.values(STANDARD_COSTING_GROUPS));

/**
 * Auto-fill is off for now. Drops what an earlier version added to a pre-made item's draft and the
 * engineer never touched (no unit cost, no unit, Qty 1, same name and costing row), plus blank rows
 * of those costing rows. Custom items are unchanged. Same array when nothing goes.
 */
export function withoutAutoFilledRows(rows: CostingRow[], source: PremadeCostingSource | null | undefined): CostingRow[] {
  const autoFilled = premadeCostingRows(source);
  if (!autoFilled) return rows;
  const materialsGroup = autoFilled[0]?.group ?? '';
  const autoFilledNames = new Set(autoFilled.map((row) => row.material).filter(Boolean));
  const kept = rows.filter((row) => {
    if (isDesignFeeRow(row)) return true;
    const untouched = !row.amount.trim() && !row.unit && (row.quantity ?? '1') === '1';
    if (!untouched) return true;
    const group = row.group ?? '';
    if (!row.material.trim()) return !(standardGroupNames.has(group) || group === materialsGroup);
    return !(group === materialsGroup && autoFilledNames.has(row.material.trim()));
  });
  return kept.length === rows.length ? rows : kept;
}

/**
 * A brand-new costing (nothing typed yet besides the fixed design fee) starts with one blank item in
 * each fixed costing row; the first item gets the design fee. Anything already typed is returned
 * unchanged, after removing untouched auto-filled rows from an earlier version (auto-fill is off).
 */
export function seedNewCostingRows(
  items: CostingRow[],
  source: PremadeCostingSource | null | undefined,
  options: { firstItem: boolean; designFee: number },
): CostingRow[] {
  const current = withoutAutoFilledRows(items, source);
  // The design fee is added automatically, so it does not count as typed.
  if (current.some((item) => !isDesignFeeRow(item) && (item.material.trim() || item.amount))) return current;
  const blanks: CostingRow[] = FIXED_COSTING_SECTIONS.map((section) => ({
    material: '', quantity: '1', amount: '', group: section.name, unit: '',
  }));
  const seeded = [...blanks, ...current.filter(isDesignFeeRow)];
  return options.firstItem ? withFixedDesignFee(seeded, options.designFee) : seeded;
}
