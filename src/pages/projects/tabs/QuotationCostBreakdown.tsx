import { describeDeliveryFee } from '@/lib/delivery-fee';
import { vatIncludedIn } from '@/lib/costing-groups';
import { isDesignFeeRow } from '@/lib/design-fee-costing';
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
type RowGroup = { name?: string; rows: Row[]; subtotal: number };

/** Consecutive rows with the same costing row name; rows saved before costing rows existed have no header. */
function groupRows(rows: Row[]): RowGroup[] {
  const groups: RowGroup[] = [];
  for (const row of rows) {
    const name = row.group?.trim() || undefined;
    let group = groups[groups.length - 1];
    if (!group || group.name !== name) {
      group = { name, rows: [], subtotal: 0 };
      groups.push(group);
    }
    group.rows.push(row);
    group.subtotal += amount(row.amount);
  }
  return groups;
}

export type QuotationRow = Row;

/**
 * The saved quotation as rows and totals (shared by this breakdown and the Quotation document).
 * Returns null when there is nothing to itemize. Never changes billing or payment amounts.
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

  // The fixed Shop Drawing row (older label: design fee) is shown on its own.
  const itemRows = rows.filter((row) => !isDesignFeeRow({ material: row.label }));
  const designFeeRows = rows.filter((row) => isDesignFeeRow({ material: row.label }));
  const designFee = designFeeRows.reduce((sum, row) => sum + amount(row.amount), 0);
  const directCost = itemRows.reduce((sum, row) => sum + amount(row.amount), 0);
  const subtotal = amount(quotation.subtotal) || directCost + designFee + fees;
  const discount = amount(quotation.discount);
  const grandTotal = amount(quotation.total) || Math.max(subtotal - discount, 0);
  return { itemRows, designFeeRows, groups: groupRows(itemRows), designFee, fees, directCost, subtotal, discount, grandTotal };
}

/** Read-only breakdown of the saved quotation; never changes billing or payment amounts. */
export function QuotationCostBreakdown({ quotation, isDark }: { quotation?: Blueprint['quotation']; isDark: boolean }) {
  if (!quotation) return null;
  const breakdown = quotationBreakdown(quotation);
  if (!breakdown) return (
    <p className={`mt-3 text-sm ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>
      An itemized breakdown was not provided for this quotation.
    </p>
  );
  const { itemRows, designFee, fees, directCost, subtotal, discount, grandTotal, groups } = breakdown;
  const hasUnits = itemRows.some((row) => row.unit?.trim());
  const columns = hasUnits ? 5 : 4;
  const headerRow = isDark ? 'bg-slate-800/40 text-slate-100' : 'bg-[color:var(--color-muted)]/40 text-[var(--color-card-foreground)]';

  return (
    <div className={`mt-3 space-y-3 text-sm ${isDark ? 'text-slate-200' : 'text-[var(--text-metal-color)]'}`}>
      {itemRows.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-[color:var(--color-border)]/60">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Costing breakdown</caption>
            <thead className={isDark ? 'bg-slate-800/60' : 'bg-[color:var(--color-muted)]/65'}>
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Description</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Qty</th>
                {hasUnits && <th scope="col" className="px-3 py-2 font-medium">Unit</th>}
                <th scope="col" className="px-3 py-2 text-right font-medium">Unit Price</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            {groups.map((group, groupIndex) => (
              <tbody key={groupIndex} className="divide-y divide-[color:var(--color-border)]/50 border-t border-[color:var(--color-border)]/50">
                {group.name && (
                  <tr className={headerRow}>
                    <th scope="rowgroup" colSpan={columns - 1} className="px-3 py-2 text-xs font-semibold uppercase tracking-wider">{group.name}</th>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-xs font-semibold tabular-nums">{peso(group.subtotal)}</td>
                  </tr>
                )}
                {group.rows.map((row, index) => (
                  <tr key={index}>
                    <td className="min-w-0 break-words px-3 py-2 [overflow-wrap:anywhere]">{row.label}</td>
                    <td className="px-3 py-2 text-right align-top">{row.quantity}</td>
                    {hasUnits && <td className="px-3 py-2 align-top">{row.unit?.trim() || '—'}</td>}
                    <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">{peso(amount(row.amount) / (row.quantity || 1))}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">{peso(amount(row.amount))}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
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
  );
}
