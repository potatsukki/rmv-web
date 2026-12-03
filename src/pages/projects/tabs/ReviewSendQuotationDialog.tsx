import { useEffect, useState } from 'react';
import { CheckCircle, FileText, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { PROCEED_BUTTON_CLASS } from '@/lib/button-styles';
import type { BlueprintMaterialCostCache } from '@/lib/blueprint-draft-cache';
import { costingQuantity, costingRowTotal } from '@/lib/costing-quantity';
import type { Blueprint } from '@/lib/types';
import { QuotationDocument, type QuotationDocumentDetails } from './QuotationDocument';

export const REVIEW_SEND_NOTE = 'Sending approves the design and billing. The customer can view the quotation and choose a payment plan, or request a revision before choosing one.';
export const REVIEW_CHECKBOX_LABEL = 'I reviewed the blueprint, costing and materials.';

/** The quotation the customer will see, built from the engineer's costing rows (preview only). */
export function previewQuotationFromRows(
  rows: BlueprintMaterialCostCache[],
  options: { validityDays?: string; estimatedDuration?: string } = {},
): NonNullable<Blueprint['quotation']> {
  const lineItems = rows
    .filter((row) => row.material.trim() && costingRowTotal(row) > 0)
    .map((row) => {
      const quantity = costingQuantity(row);
      const amount = costingRowTotal(row);
      return {
        label: row.material.trim(), quantity, materials: amount / quantity, labor: 0, amount,
        ...(row.group !== undefined ? { group: row.group } : {}),
        ...(row.unit ? { unit: row.unit } : {}),
      };
    });
  const total = lineItems.reduce((sum, line) => sum + line.amount, 0);
  const validityDays = Number(options.validityDays);
  return {
    lineItems,
    subtotal: total,
    total,
    ...(Number.isFinite(validityDays) && validityDays > 0 ? { validityDays } : {}),
    ...(options.estimatedDuration ? { estimatedDuration: options.estimatedDuration } : {}),
  };
}

/**
 * The engineer's last step (QA #8/#9, 2026-12-03): review the blueprint, design and the quotation
 * exactly as the customer will see it, confirm, then approve and send. The cashier is not involved.
 */
export function ReviewSendQuotationDialog({
  open, onOpenChange, onSend, sending, quotation, details, files, costingUnchanged, isDark,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSend: () => void;
  sending: boolean;
  quotation?: Blueprint['quotation'];
  details: QuotationDocumentDetails;
  files: Array<{ label: string; name?: string }>;
  /** A blueprint-only revision: the sent costing stays as it is. */
  costingUnchanged?: boolean;
  isDark: boolean;
}) {
  const [reviewed, setReviewed] = useState(false);
  useEffect(() => {
    if (open) setReviewed(false);
  }, [open]);
  const muted = isDark ? 'text-slate-400' : 'text-[#6e6e73]';
  const strong = isDark ? 'text-slate-100' : 'text-[#1d1d1f]';

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!sending) onOpenChange(next); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl sm:max-w-3xl dark:border-slate-700 dark:bg-slate-900">
        <DialogHeader>
          <DialogTitle className="text-gray-900 dark:text-slate-100">Review &amp; Send Quotation</DialogTitle>
          <DialogDescription className="text-gray-500 dark:text-slate-400">
            Check the blueprint, design and quotation below. This is what the customer will see.
          </DialogDescription>
        </DialogHeader>

        <section aria-label="Files to send" className="space-y-2">
          {files.map((file) => (
            <div key={file.label} className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${isDark ? 'border-slate-700 bg-slate-950/45' : 'border-[#d2d2d7] bg-white'}`}>
              <FileText className={`h-4 w-4 shrink-0 ${muted}`} />
              <div className="min-w-0">
                <p className={`text-xs ${muted}`}>{file.label}</p>
                <p className={`truncate text-sm font-medium ${strong}`}>{file.name || '—'}</p>
              </div>
            </div>
          ))}
        </section>

        {costingUnchanged && (
          <p className={`rounded-xl border px-3 py-2 text-sm ${isDark ? 'border-sky-500/30 bg-sky-500/10 text-sky-100' : 'border-sky-200 bg-sky-50 text-sky-800'}`}>
            Costing stays the same as the sent quotation.
          </p>
        )}

        <QuotationDocument quotation={quotation} details={details} isDark={isDark} />

        <p className={`text-sm ${muted}`}>{REVIEW_SEND_NOTE}</p>
        <label className={`flex items-start gap-3 rounded-xl border p-3 text-sm ${isDark ? 'border-slate-700 text-slate-200' : 'border-[#d2d2d7] text-[#1d1d1f]'}`}>
          <input
            type="checkbox"
            className="mt-0.5"
            checked={reviewed}
            onChange={(event) => setReviewed(event.target.checked)}
          />
          <span>{REVIEW_CHECKBOX_LABEL}</span>
        </label>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="rounded-xl" disabled={sending} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" className={PROCEED_BUTTON_CLASS} disabled={!reviewed || sending} onClick={onSend}>
            {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle className="mr-2 h-4 w-4" />}
            Approve &amp; Send to Customer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
