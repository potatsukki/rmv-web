import { describeDeliveryFee } from '@/lib/delivery-fee';
import type { Blueprint, QuotationInternalCosts } from '@/lib/types';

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

/** Read-only breakdown of the saved quotation; never changes billing or payment amounts. */
export function QuotationCostBreakdown({ quotation, isDark }: { quotation?: Blueprint['quotation']; isDark: boolean }) {
  if (!quotation) return null;
  const lines = quotation.lineItems ?? [];
  const internalRows = costLabels
    .filter(([key]) => amount(quotation.internalCosts?.[key]) > 0)
    .map(([key, label]) => ({ label, quantity: 1, amount: amount(quotation.internalCosts?.[key]) }));
  const usesInternalCosts = lines.length === 0 && internalRows.length > 0;
  const rows = lines.length ? lines : usesInternalCosts ? internalRows : [
    { label: 'Materials', quantity: 1, amount: amount(quotation.materials) },
    { label: 'Labor', quantity: 1, amount: amount(quotation.labor) },
  ].filter((row) => row.amount > 0);
  // Legacy category costing already includes delivery in its subtotal.
  const fees = usesInternalCosts ? 0 : amount(quotation.fees ?? quotation.deliveryFee?.amount);
  const subtotal = amount(quotation.subtotal) || rows.reduce((sum, row) => sum + amount(row.amount), fees);
  const discount = amount(quotation.discount);
  if (!rows.length && !fees) return (
    <p className={`mt-3 text-sm ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>
      An itemized breakdown was not provided for this quotation.
    </p>
  );

  return (
    <div className={`mt-3 space-y-2 text-sm ${isDark ? 'text-slate-200' : 'text-[var(--text-metal-color)]'}`}>
      <div className="overflow-x-auto rounded-lg border border-[color:var(--color-border)]/60">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Costing breakdown</caption>
          <thead className={isDark ? 'bg-slate-800/60' : 'bg-[color:var(--color-muted)]/65'}>
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Item / Work / Fee</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Qty</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--color-border)]/50">
            {rows.map((row, index) => (
              <tr key={index}>
                <td className="min-w-0 break-words px-3 py-2 [overflow-wrap:anywhere]">{row.label}</td>
                <td className="px-3 py-2 text-right align-top">{row.quantity}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">{peso(amount(row.amount))}</td>
              </tr>
            ))}
            {fees > 0 && (
              <tr>
                <td className="break-words px-3 py-2">{quotation.deliveryFee ? describeDeliveryFee(quotation.deliveryFee) : 'Other fees'}</td>
                <td className="px-3 py-2 text-right align-top">1</td>
                <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">{peso(fees)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="flex justify-between gap-3"><span>Subtotal</span><span className="tabular-nums">{peso(subtotal)}</span></p>
      {discount > 0 && <p className="flex justify-between gap-3"><span>Discount</span><span className="tabular-nums">-{peso(discount)}</span></p>}
    </div>
  );
}
