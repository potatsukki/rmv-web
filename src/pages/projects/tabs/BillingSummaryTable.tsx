import { FIXED_COSTING_SECTIONS, costingSectionLetter, fixedCostingSectionKey, vatIncludedIn } from '@/lib/costing-groups';
import { describeDeliveryFee } from '@/lib/delivery-fee';
import { DESIGN_FEE_COSTING_LABEL } from '@/lib/design-fee-costing';
import type { Blueprint } from '@/lib/types';
import { quotationBreakdown } from './QuotationCostBreakdown';

export interface BillingSummaryLine { no: number; label: string; quantity: number; unit: string; unitPrice: number; amount: number }
export interface BillingSummarySection { title: string; lines: BillingSummaryLine[] }

const money = (value?: number) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);
const peso = (value: number) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The quotation as numbered lines under the fixed costing rows (A. Materials … D. Others, with
 * Shop Drawing and any delivery/other fee in D. Others), leaving out rows with no items.
 * Null when there is nothing to itemize.
 */
export function billingSummarySections(quotation: NonNullable<Blueprint['quotation']>) {
  const breakdown = quotationBreakdown(quotation);
  if (!breakdown) return null;
  let no = 0;
  const line = (row: { label: string; quantity: number; amount: number; unit?: string }, unit = row.unit?.trim() || ''): BillingSummaryLine => {
    const quantity = row.quantity > 0 ? row.quantity : 1;
    return { no: 0, label: row.label, quantity, unit, unitPrice: money(row.amount) / quantity, amount: money(row.amount) };
  };
  const sections: BillingSummarySection[] = FIXED_COSTING_SECTIONS.map((section, index) => {
    const items = breakdown.itemRows.filter((row) => fixedCostingSectionKey(row.group) === section.key).map((row) => line(row));
    const lines = section.key === 'others'
      ? [
          ...breakdown.designFeeRows.map((row) => line({ ...row, label: DESIGN_FEE_COSTING_LABEL }, row.unit?.trim() || 'lot')),
          ...items,
          ...(breakdown.fees > 0
            ? [line(
                { label: quotation.deliveryFee ? describeDeliveryFee(quotation.deliveryFee) : 'Other fees', quantity: 1, amount: breakdown.fees },
                quotation.deliveryFee ? 'trip' : 'lot',
              )]
            : []),
        ]
      : items;
    return { title: `${costingSectionLetter(index)}. ${section.name.toUpperCase()}`, lines };
  }).filter((section) => section.lines.length > 0);
  // Numbered 1…n across the rows, in the order shown.
  for (const section of sections) for (const item of section.lines) item.no = ++no;
  return { sections, breakdown };
}

/**
 * The customer's billing summary (2026-12-03): the quotation's items and totals only, in the table
 * layout of the RMV quotation sheet, without its header (company, client, quote no.) or signatures.
 * Read-only; prices are VAT-inclusive. Never changes billing or payment amounts.
 */
export function BillingSummaryTable({ quotation, isDark }: { quotation?: Blueprint['quotation']; isDark: boolean }) {
  if (!quotation) return null;
  const built = billingSummarySections(quotation);
  const muted = isDark ? 'text-slate-400' : 'text-[#6e6e73]';
  const strong = isDark ? 'text-slate-50' : 'text-[#1d1d1f]';
  const border = isDark ? 'border-slate-700/70' : 'border-[#d2d2d7]';
  if (!built) return <p className={`text-sm ${muted}`}>An itemized breakdown was not provided for this quotation.</p>;
  const { breakdown } = built;
  const total = (label: string, value: string, className = '') => (
    <p className={`flex items-center justify-between gap-4 ${className}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </p>
  );

  return (
    <section aria-label="Billing summary" className={`space-y-4 text-sm ${isDark ? 'text-slate-300' : 'text-[#3a3a3e]'}`}>
      <div className={`overflow-x-auto rounded-lg border ${border}`}>
        <table className="w-full min-w-[560px] text-left text-sm">
          <caption className="sr-only">Billing summary items</caption>
          <thead className={isDark ? 'bg-slate-800/60 text-slate-100' : 'bg-[#f0f0f5] text-[#1d1d1f]'}>
            <tr>
              <th scope="col" className="w-12 px-3 py-2 font-medium">No.</th>
              <th scope="col" className="px-3 py-2 font-medium">Description</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Qty</th>
              <th scope="col" className="px-3 py-2 font-medium">Unit</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Unit Price</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          {built.sections.map((section) => (
            <tbody key={section.title} className={`divide-y border-t ${isDark ? 'divide-slate-800 border-slate-700/70' : 'divide-[#e8e8ed] border-[#d2d2d7]'}`}>
              <tr className={isDark ? 'bg-slate-900/70' : 'bg-[#f5f5f7]'}>
                <th scope="rowgroup" colSpan={6} className={`px-3 py-2 text-xs font-semibold uppercase tracking-wider ${strong}`}>{section.title}</th>
              </tr>
              {section.lines.map((item) => (
                <tr key={item.no}>
                  <td className={`px-3 py-2 align-top tabular-nums ${muted}`}>{item.no}</td>
                  <td className="min-w-0 break-words px-3 py-2 [overflow-wrap:anywhere]">{item.label}</td>
                  <td className="px-3 py-2 text-right align-top tabular-nums">{item.quantity}</td>
                  <td className="px-3 py-2 align-top">{item.unit || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">{peso(item.unitPrice)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">{peso(item.amount)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>

      <div aria-label="Billing summary totals" className="ml-auto w-full space-y-1.5 sm:max-w-xs">
        {total('Subtotal', peso(breakdown.subtotal))}
        {breakdown.discount > 0 && total('Discount', `-${peso(breakdown.discount)}`)}
        {total('VAT 12% (included)', peso(vatIncludedIn(breakdown.grandTotal)))}
        <div className={`border-t pt-2 ${border}`}>
          {total('TOTAL', peso(breakdown.grandTotal), `text-base font-bold ${strong}`)}
          <p className={`text-right text-xs ${muted}`}>VAT inclusive</p>
        </div>
      </div>
    </section>
  );
}
