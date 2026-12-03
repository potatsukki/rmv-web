import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type { BlueprintMaterialCostCache } from '@/lib/blueprint-draft-cache';
import {
  COSTING_UNITS,
  addCostingGroup,
  addCostingGroupItem,
  costingAttentionCount,
  costingRowNeedsAttention,
  costingSectionLetter,
  groupCostingRows,
  isBlankCostingRow,
  moveCostingGroup,
  newCostingGroupId,
  removeCostingGroup,
  renameCostingGroup,
  withCostingGroupIds,
  type CostingGroupView,
} from '@/lib/costing-groups';
import { costingRowTotal, hasValidCostingQuantity } from '@/lib/costing-quantity';
import { displayCostingLabel, isDesignFeeRow } from '@/lib/design-fee-costing';

type Row = BlueprintMaterialCostCache;
type Props = {
  rows: Row[];
  onChange: Dispatch<SetStateAction<Row[]>>;
  disabled: boolean;
  isDark: boolean;
  /** First item: the design fee is fixed (Settings amount) and cannot be removed. */
  fixedDesignFee: boolean;
};

const peso = (value: number) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Engineer costing: named costing rows (groups), each with its own items. */
export function CostingGroupsEditor({ rows, onChange, disabled, isDark, fixedDesignFee }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // Saved rows only carry the costing row name; give each costing row a stable client id.
  useEffect(() => {
    if (withCostingGroupIds(rows) !== rows) onChange((items) => withCostingGroupIds(items));
  }, [rows, onChange]);
  const groups = groupCostingRows(rows);
  const attention = costingAttentionCount(rows);
  const feeRows = rows.map((row, index) => ({ row, index })).filter(({ row }) => isDesignFeeRow(row));

  const muted = isDark ? 'text-slate-400' : 'text-[#6e6e73]';
  const strong = isDark ? 'text-slate-100' : 'text-[#1d1d1f]';
  const border = isDark ? 'border-slate-700/80' : 'border-[#d2d2d7]';
  const field = (invalid: boolean) => `h-10 w-full rounded-lg border px-3 text-sm transition-colors focus:outline-none focus:ring-2 disabled:opacity-70 ${invalid
    ? 'border-red-500/70 bg-red-500/10 focus:ring-red-400/30'
    : isDark
      ? 'border-slate-700 bg-slate-950/70 text-slate-100 placeholder:text-slate-500 focus:border-sky-400/70 focus:ring-sky-400/25'
      : 'border-[#d2d2d7] bg-[#f5f5f7]/50 focus:border-[#b8b8bd] focus:ring-[#6e6e73]'}`;
  const iconButton = `inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors disabled:opacity-50 ${isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-[#d2d2d7] text-[#6e6e73] hover:bg-[#e8e8ed]'}`;

  const updateRow = (index: number, patch: Partial<Row>) => onChange((items) => items.map((item, itemIndex) => (
    itemIndex === index ? { ...item, ...patch } : item
  )));
  const removeRow = (index: number) => onChange((items) => items.filter((_, itemIndex) => itemIndex !== index));
  const toggle = (key: string) => setCollapsed((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const addGroup = () => {
    const groupId = newCostingGroupId();
    onChange((items) => addCostingGroup(items, groupId));
    // Focus the new costing row's name so the engineer can type it right away.
    window.setTimeout(() => document.querySelector<HTMLInputElement>(`[data-costing-group-id="${groupId}"]`)?.focus(), 0);
  };
  const removeGroup = (group: CostingGroupView) => {
    const typed = group.indexes.some((index) => !isBlankCostingRow(rows[index]!));
    if (typed && !window.confirm(`Remove "${group.name || 'Untitled costing row'}" and its ${group.indexes.length} item(s)?`)) return;
    onChange((items) => removeCostingGroup(items, group));
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={addGroup}
          disabled={disabled}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-sky-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-60"
        >
          <Plus className="h-4 w-4" /> Add costing row
        </button>
      </div>

      {attention > 0 && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{attention} {attention === 1 ? 'row needs' : 'rows need'} attention. Complete the highlighted fields with values greater than zero.</span>
        </p>
      )}

      {groups.length === 0 && (
        <div className={`rounded-xl border border-dashed px-4 py-6 text-center text-sm ${border} ${muted}`}>
          No costing rows yet. Click <span className="font-semibold">Add costing row</span> to start.
        </div>
      )}

      {groups.map((group, groupIndex) => {
        const open = !collapsed.has(group.key);
        const first = rows[group.indexes[0]!]!;
        return (
          <section key={group.key} className={`rounded-xl border ${border} ${isDark ? 'bg-slate-900/40' : 'bg-white/70'}`}>
            <div className="flex flex-wrap items-center gap-2 px-3 py-3 sm:flex-nowrap sm:px-4">
              <button type="button" onClick={() => toggle(group.key)} className={`${muted} shrink-0`} aria-expanded={open} aria-label={open ? 'Collapse costing row' : 'Expand costing row'}>
                {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
              {/* Lettered like the RMV costing sheet: A. MATERIALS, B. FABRICATION… (QA #8, 2026-12-03). */}
              <span aria-hidden="true" className={`shrink-0 text-sm font-semibold tabular-nums ${strong}`}>{costingSectionLetter(groupIndex)}.</span>
              <input
                type="text"
                value={group.name}
                disabled={disabled}
                maxLength={100}
                data-costing-group-id={first.groupId}
                onChange={(event) => onChange((items) => renameCostingGroup(items, group, event.target.value))}
                placeholder="Untitled costing row"
                aria-label={`Costing row ${groupIndex + 1} name`}
                className={`min-w-0 grow basis-[calc(100%-2rem)] sm:basis-0 rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-semibold uppercase tracking-wider focus:outline-none focus:ring-2 ${isDark ? 'text-slate-100 placeholder:text-slate-500 hover:border-slate-700 focus:ring-sky-400/30' : 'text-[#1d1d1f] placeholder:text-[#8e8e93] hover:border-[#d2d2d7] focus:ring-sky-300'}`}
              />
              <span className={`rounded-full px-2 py-0.5 text-xs ${isDark ? 'bg-slate-800 text-slate-300' : 'bg-[#e8e8ed] text-[#3a3a3e]'}`}>{group.indexes.length}</span>
              <span className={`ml-auto text-sm font-semibold tabular-nums ${strong}`}>{peso(group.subtotal)}</span>
              {groups.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => onChange((items) => moveCostingGroup(items, groupIndex, -1))}
                    disabled={disabled || groupIndex === 0}
                    className={iconButton}
                    aria-label={`Move costing row ${groupIndex + 1} up`}
                    title="Move up"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange((items) => moveCostingGroup(items, groupIndex, 1))}
                    disabled={disabled || groupIndex === groups.length - 1}
                    className={iconButton}
                    aria-label={`Move costing row ${groupIndex + 1} down`}
                    title="Move down"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                </>
              )}
              <button type="button" onClick={() => removeGroup(group)} disabled={disabled} className={iconButton} aria-label={`Remove costing row ${groupIndex + 1}`}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            {open && (
              <div className={`space-y-3 border-t px-3 py-3 sm:px-4 ${border}`}>
                <div className={`hidden gap-3 text-xs font-medium lg:grid lg:grid-cols-[minmax(0,1fr)_88px_120px_150px_130px_36px] ${muted}`}>
                  <span>Description</span><span>Qty</span><span>Unit</span><span>Unit Price</span><span>Amount</span><span />
                </div>
                {group.indexes.map((index, position) => {
                  const row = rows[index]!;
                  const flagged = costingRowNeedsAttention(row);
                  const typed = !isBlankCostingRow(row);
                  const unitCost = Number(row.amount.replace(/,/g, ''));
                  const itemName = `item ${position + 1} of ${group.name.trim() || 'untitled costing row'}`;
                  const units = row.unit && !(COSTING_UNITS as readonly string[]).includes(row.unit) ? [row.unit, ...COSTING_UNITS] : COSTING_UNITS;
                  return (
                    <div key={index} className="grid grid-cols-2 items-center gap-3 lg:grid-cols-[minmax(0,1fr)_88px_120px_150px_130px_36px]">
                      <label className="col-span-2 lg:col-span-1">
                        <span className={`mb-1 block text-xs lg:sr-only ${muted}`}>Description</span>
                        <input
                          type="text"
                          value={row.material}
                          disabled={disabled}
                          maxLength={200}
                          onChange={(event) => updateRow(index, { material: event.target.value })}
                          placeholder="Enter description"
                          aria-label={`Description for ${itemName}`}
                          aria-invalid={typed && !row.material.trim()}
                          className={field(typed && !row.material.trim())}
                        />
                      </label>
                      <label>
                        <span className={`mb-1 block text-xs lg:sr-only ${muted}`}>Qty</span>
                        <input
                          type="number"
                          min={1}
                          step="any"
                          value={row.quantity ?? '1'}
                          disabled={disabled}
                          onChange={(event) => updateRow(index, { quantity: event.target.value })}
                          aria-label={`Quantity for ${itemName}`}
                          aria-invalid={!hasValidCostingQuantity(row)}
                          className={field(!hasValidCostingQuantity(row))}
                        />
                      </label>
                      <label>
                        <span className={`mb-1 block text-xs lg:sr-only ${muted}`}>Unit</span>
                        <select
                          value={row.unit ?? ''}
                          disabled={disabled}
                          onChange={(event) => updateRow(index, { unit: event.target.value })}
                          aria-label={`Unit for ${itemName}`}
                          className={field(false)}
                        >
                          <option value="">Select unit</option>
                          {units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                        </select>
                      </label>
                      <label>
                        <span className={`mb-1 block text-xs lg:sr-only ${muted}`}>Unit Price</span>
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          value={row.amount}
                          disabled={disabled}
                          onChange={(event) => updateRow(index, { amount: event.target.value })}
                          placeholder="₱ 0.00"
                          aria-label={`Unit price for ${itemName}`}
                          aria-invalid={typed && !(unitCost > 0)}
                          className={field(typed && !(unitCost > 0))}
                        />
                      </label>
                      <div>
                        <span className={`mb-1 block text-xs lg:sr-only ${muted}`}>Amount</span>
                        <output className={`flex h-10 items-center text-sm font-semibold tabular-nums ${flagged ? muted : strong}`}>
                          {peso(flagged ? 0 : costingRowTotal(row))}
                        </output>
                      </div>
                      <button type="button" onClick={() => removeRow(index)} disabled={disabled} className={`${iconButton} justify-self-end`} aria-label={`Remove ${itemName}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => onChange((items) => addCostingGroupItem(items, groupCostingRows(items)[groupIndex] ?? group))}
                  disabled={disabled}
                  className={`text-sm font-medium ${isDark ? 'text-sky-300 hover:text-sky-200' : 'text-blue-700 hover:text-blue-800'}`}
                >
                  + Add item
                </button>
              </div>
            )}
          </section>
        );
      })}

      {feeRows.map(({ row, index }) => (
        <div key={`fee-${index}`} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${border} ${isDark ? 'bg-slate-900/60' : 'bg-white'}`}>
          <div>
            <p className={`text-sm font-medium ${strong}`}>{displayCostingLabel(row.material)}</p>
            <p className={`text-xs ${muted}`}>Qty: 1 · Fixed shop drawing fee (set in Settings)</p>
          </div>
          <div className="flex items-center gap-3">
            <p className={`text-sm font-semibold tabular-nums ${strong}`}>{peso(costingRowTotal(row))}</p>
            {!fixedDesignFee && (
              <button type="button" onClick={() => removeRow(index)} disabled={disabled} className={iconButton} aria-label="Remove shop drawing">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
