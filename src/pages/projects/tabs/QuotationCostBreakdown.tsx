import { describeDeliveryFee } from '@/lib/delivery-fee';
import { FIXED_COSTING_SECTIONS, costingSectionLetter, fixedCostingSectionKey, vatIncludedIn } from '@/lib/costing-groups';
import { DESIGN_FEE_COSTING_LABEL, isDesignFeeRow } from '@/lib/design-fee-costing';
import type { Blueprint, QuotationInternalCosts } from '@/lib/types';
import { CostingSummary } from './CostingSummary';

const costLabels: Array<[keyof QuotationInternalCosts, string]> = [
  ['estimatedMaterials', 'Materials'],
  ['fabricationWork', 'Fabrication Work'],
  ['finishingPolishing', 'Finishing / Polishing'],
  ['installation', 'Installation'],
  ['deliveryMobilization', 'Delivery / Mobilization'],
  ['overheadMisc', 'Overhead / Miscellaneous'],
  ['markupProfit', 'Markup / Profit'],
];
const amount = (value?: number) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
const peso = (value: number) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

type Row = { label: string; quantity: number; amount: number; unit?: string; group?: string };

/**
 * The saved quotation as rows and totals. Returns null when there is nothing to itemize.
 * Never changes billing or payment amounts.
 */
export function quotationBreakdown(quotation: NonNullable<Blueprint['quotation']>) {
  const lines = quotation.lineItems ?? [];
  const internalRows = costLabels
    .filter(([key]) => amount(quotation.internalCosts?.[key]) > 0)
    .map(([key, label]) => ({ label, quantity: 1, amount: amount(quotation.internalCosts?.[key]) }));
  const usesInternalCosts = lines.length === 0 && internalRows.length > 0;
  const rows: Row[] = lines.length ? lines : usesInternalCosts ? internalRows : [
    { label: 'Materials', quantity: 1, amount: amount(quotation.materials) },
    { label: 'Labor', quantity: 1, amount: amount(quotation.labor) },
  ].filter((row) => row.amount > 0);
  // Legacy category costing already includes delivery in its subtotal.
  const fees = usesInternalCosts ? 0 : amount(quotation.fees ?? quotation.deliveryFee?.amount);
  if (!rows.length && !fees) return null;

  // The Shop Drawing row (older label: design fee) is totaled on its own and shown first in D. Others.
  const itemRows = rows.filter((row) => !isDesignFeeRow({ material: row.label }));
  const designFeeRows = rows.filter((row) => isDesignFeeRow({ material: row.label }));
  const designFee = designFeeRows.reduce((sum, row) => sum + amount(row.amount), 0);
  const directCost = itemRows.reduce((sum, row) => sum + amount(row.amount), 0);
  const subtotal = amount(quotation.subtotal) || directCost + designFee + fees;
  const discount = amount(quotation.discount);
  const grandTotal = amount(quotation.total) || Math.max(subtotal - discount, 0);
  return { itemRows, designFeeRows, designFee, fees, directCost, subtotal, discount, grandTotal };
}

/**
 * Read-only costing in the same template as the engineer's form (2026-12-03): the fixed costing rows
 * A. Materials, B. Fabrication, C. Installation and D. Others (Shop Drawing first), then the Costing
 * Summary. Used for the customer, cashier, admin, engineer and the Review & Send preview. Never
 * changes billing or payment amounts.
 */
export function QuotationCostBreakdown({ quotation, isDark }: { quotation?: Blueprint['quotation']; isDark: boolean }) {
  if (!quotation) return null;
  const breakdown = quotationBreakdown(quotation);
  if (!breakdown) return (
    <p className={`mt-3 text-sm ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>
      An itemized breakdown was not provided for this quotation.
    </p>
  );
  const { itemRows, designFeeRows, designFee, fees, directCost, subtotal, discount, grandTotal } = breakdown;
  const sections = FIXED_COSTING_SECTIONS.map((section) => {
    const items = itemRows.filter((row) => fixedCostingSectionKey(row.group) === section.key);
    const rows = section.key === 'others'
      ? [...designFeeRows.map((row) => ({ ...row, label: DESIGN_FEE_COSTING_LABEL, unit: row.unit?.trim() || 'lot' })), ...items]
      : items;
    return { ...section, rows, subtotal: rows.reduce((sum, row) => sum + amount(row.amount), 0) };
  });

  const muted = isDark ? 'text-slate-400' : 'text-[#6e6e73]';
  const strong = isDark ? 'text-slate-100' : 'text-[#1d1d1f]';
  const border = isDark ? 'border-slate-700/80' : 'border-[#d2d2d7]';
  const cell = `flex min-h-10 items-center rounded-lg border px-3 py-2 ${isDark ? 'border-slate-700 bg-slate-950/70 text-slate-100' : 'border-[#d2d2d7] bg-[#f5f5f7]/50 text-[#1d1d1f]'}`;
  const label = `mb-1 block text-xs @2xl:sr-only ${muted}`;
  const columns = '@2xl:grid-cols-[minmax(0,1fr)_72px_88px_140px_130px]';

  return (
    <div className="@container mt-3 space-y-4 text-sm">
      {sections.map((section, sectionIndex) => {
        const letter = costingSectionLetter(sectionIndex);
        return (
          <section key={section.key} aria-label={`${letter}. ${section.name}`} className={`rounded-xl border ${border} ${isDark ? 'bg-slate-900/40' : 'bg-white/70'}`}>
            <div className="flex items-center gap-2 px-3 py-3 sm:px-4">
              <span aria-hidden="true" className={`shrink-0 text-sm font-semibold tabular-nums ${strong}`}>{letter}.</span>
              <h4 className={`min-w-0 px-2 py-1 text-sm font-semibold uppercase tracking-wider ${strong}`}>{section.name}</h4>
              <span className={`rounded-full px-2 py-0.5 text-xs ${isDark ? 'bg-slate-800 text-slate-300' : 'bg-[#e8e8ed] text-[#3a3a3e]'}`}>{section.rows.length}</span>
              <span className={`ml-auto text-sm font-semibold tabular-nums ${strong}`}>{peso(section.subtotal)}</span>
            </div>
            <div className={`space-y-3 border-t px-3 py-3 sm:px-4 ${border}`}>
              {section.rows.length > 0 ? (
                <div className={`hidden gap-3 text-xs font-medium @2xl:grid ${columns} ${muted}`}>
                  <span>Description</span><span>Qty</span><span>Unit</span><span>Unit Price</span><span>Amount</span>
                </div>
              ) : (
                <p className={`text-sm ${muted}`}>No items.</p>
              )}
              {section.rows.map((row, index) => {
                const quantity = row.quantity > 0 ? row.quantity : 1;
                return (
                  <div key={index} className={`grid grid-cols-2 items-center gap-3 ${columns}`}>
                    <div className="col-span-2 @2xl:col-span-1">
                      <span className={label}>Description</span>
                      <p className={`${cell} min-w-0 break-words [overflow-wrap:anywhere]`}>{row.label}</p>
                    </div>
                    <div><span className={label}>Qty</span><p className={`${cell} tabular-nums`}>{quantity}</p></div>
                    <div><span className={label}>Unit</span><p className={cell}>{row.unit?.trim() || '—'}</p></div>
                    <div><span className={label}>Unit Price</span><p className={`${cell} tabular-nums`}>{peso(amount(row.amount) / quantity)}</p></div>
                    <div><span className={label}>Amount</span><p className={`flex h-10 items-center font-semibold tabular-nums ${strong}`}>{peso(amount(row.amount))}</p></div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      <div className="@2xl:ml-auto @2xl:max-w-md">
        <CostingSummary
          isDark={isDark}
          feesLabel={quotation.deliveryFee ? describeDeliveryFee(quotation.deliveryFee) : 'Other fees'}
          values={{
            directCost,
            designFee,
            otherFees: fees,
            subtotal,
            discount,
            vatIncluded: vatIncludedIn(grandTotal),
            grandTotal,
            excludedRows: 0,
          }}
        />
      </div>
    </div>
  );
}
