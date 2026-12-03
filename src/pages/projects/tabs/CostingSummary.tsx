import { AlertCircle } from 'lucide-react';
import type { CostingSummaryValues } from '@/lib/costing-groups';

const peso = (value: number) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

type Props = {
  values: CostingSummaryValues & { discount?: number };
  isDark: boolean;
  /** Label for the old delivery / other fee line (shown only when there is one). */
  feesLabel?: string;
  /** Engineer form only: how many typed rows were left out of the totals. */
  showExcluded?: boolean;
};

/** Read-only totals. Prices are VAT-inclusive, so VAT is shown as included, never added. */
export function CostingSummary({ values, isDark, feesLabel = 'Other fees', showExcluded = false }: Props) {
  const muted = isDark ? 'text-slate-400' : 'text-[#6e6e73]';
  const strong = isDark ? 'text-slate-50' : 'text-[#1d1d1f]';
  const line = (label: string, amount: string, className = '') => (
    <p className={`flex items-center justify-between gap-3 ${className}`}>
      <span>{label}</span>
      <span className="tabular-nums">{amount}</span>
    </p>
  );

  return (
    <section
      aria-label="Costing summary"
      className={`rounded-xl border p-4 text-sm ${isDark ? 'border-slate-700/70 bg-slate-950/45 text-slate-300' : 'border-[#d2d2d7] bg-white/70 text-[#3a3a3e]'}`}
    >
      <h4 className={`text-xs font-semibold uppercase tracking-[0.14em] ${muted}`}>Costing Summary</h4>
      <div className="mt-3 space-y-2">
        {line('Direct cost', peso(values.directCost))}
        {values.designFee > 0 && line('Fixed design fee', peso(values.designFee))}
        {values.otherFees > 0 && line(feesLabel, peso(values.otherFees))}
      </div>
      <div className={`my-3 border-t ${isDark ? 'border-slate-700/70' : 'border-[#d2d2d7]'}`} />
      <div className="space-y-2">
        {line('Subtotal', peso(values.subtotal), `font-semibold ${strong}`)}
        {(values.discount ?? 0) > 0 && line('Discount', `-${peso(values.discount!)}`)}
        {line('VAT (12%, included)', peso(values.vatIncluded))}
      </div>
      <div className={`mt-3 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${isDark ? 'border-sky-500/30 bg-sky-500/10' : 'border-sky-200 bg-sky-50'}`}>
        <div>
          <p className={`text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-sky-300' : 'text-sky-700'}`}>Grand Total</p>
          <p className={`text-xs ${isDark ? 'text-sky-200/70' : 'text-sky-700/80'}`}>VAT inclusive</p>
        </div>
        <p className={`text-xl font-bold tabular-nums sm:text-2xl ${isDark ? 'text-sky-300' : 'text-sky-700'}`}>{peso(values.grandTotal)}</p>
      </div>
      {showExcluded && values.excludedRows > 0 && (
        <p className="mt-3 flex items-center gap-2 text-xs font-medium text-red-600 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {values.excludedRows} incomplete or invalid {values.excludedRows === 1 ? 'row' : 'rows'} excluded from totals
        </p>
      )}
    </section>
  );
}
