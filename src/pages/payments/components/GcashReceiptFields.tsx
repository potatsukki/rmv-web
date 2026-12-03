import { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ImageOff, Info, Loader2, RefreshCw, Trash2, Upload, ZoomIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ReceiptImageViewer } from '@/components/shared/ReceiptImageViewer';
import { normalizeGcashReference } from '@/lib/gcash-reference';
import {
  detectedNumberToOffer,
  GCASH_REFERENCE_INPUT_MAX_LENGTH,
  OCR_STATUS_MESSAGES,
  RECEIPT_SCREENSHOT_TIP,
  REFERENCE_CHECK_MESSAGES,
  REFERENCE_REVIEW_REMINDER,
} from './gcash-receipt-form';
import type { GcashReceiptForm } from './useGcashReceiptForm';

const RECEIPT_LABEL = 'Your uploaded GCash receipt';

const OCR_TONE = {
  processing: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-400/30 dark:bg-sky-500/10 dark:text-sky-100',
  found: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-100',
  not_found: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-100',
  failed: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-100',
  duplicate: 'border-red-300 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200',
} as const;

const CHECK_TONE = {
  checking: 'text-slate-600 dark:text-slate-300',
  available: 'text-emerald-700 dark:text-emerald-300',
  error: 'text-red-700 dark:text-red-300',
} as const;

/**
 * The customer's GCash receipt screenshot and reference number, in the order the customer works:
 * upload → preview → OCR status → reference number → review reminder → duplicate check (2026-12-01).
 * The screenshot stays optional; typing the number by hand always works.
 */
export function GcashReceiptFields({ form, amountLabel }: { form: GcashReceiptForm; amountLabel: string }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const { state, check } = form;
  const offer = detectedNumberToOffer(state);
  // A used reference number is reported in the status box above the field, in place of the OCR
  // message, also when the customer typed it without uploading a receipt (2026-12-03).
  const duplicate = check.status === 'duplicate';
  const statusTone = duplicate ? 'duplicate' : state.ocrStatus === 'idle' ? null : state.ocrStatus;
  const chooseFile = () => fileInput.current?.click();

  return (
    <div className="space-y-4">
      {/* Screenshot controls stay beside the receipt preview. */}
      <section aria-labelledby="gcash-receipt-heading" className="space-y-2">
        <h3 id="gcash-receipt-heading" className="font-semibold">Your GCash receipt screenshot <span className="font-normal text-muted-foreground">(optional, up to 5 MB)</span></h3>
        <p className="text-xs text-muted-foreground">Upload the receipt GCash shows after you pay. We read the reference number from it, and you can still type it yourself.</p>
        <input
          ref={fileInput}
          id="gcash-proof"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            event.target.value = '';
            if (chosen) form.selectFile(chosen);
          }}
        />
        {!state.file && (
          <Button type="button" variant="outline" onClick={chooseFile} className="h-auto min-h-10 max-w-full whitespace-normal text-left">
            <Upload className="mr-2 h-4 w-4" aria-hidden="true" /> Upload receipt screenshot
          </Button>
        )}
        {state.fileError && <p role="alert" className="text-sm font-medium text-destructive">{state.fileError}</p>}

        {state.file && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Uploaded receipt</p>
            <p className="break-all text-sm font-medium">{state.file.name}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={chooseFile}>
                <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" /> Replace
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={form.removeFile}>
                <Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" /> Remove
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* 3. OCR status, or "already used" when the reference number was used before */}
      {statusTone && (
        <div id="gcash-reference-status" role="status" aria-live="polite" className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${OCR_TONE[statusTone]}`}>
          {statusTone === 'processing'
            ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            : statusTone === 'found'
              ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          <div className="space-y-2">
            <p className={duplicate ? 'font-medium' : undefined}>{statusTone === 'duplicate' ? REFERENCE_CHECK_MESSAGES.duplicate : OCR_STATUS_MESSAGES[statusTone]}</p>
            {offer && (
              <p className="flex flex-wrap items-center gap-2">
                <span>Your typed number was kept. The receipt shows <span className="font-mono font-semibold">{offer}</span>.</span>
                <Button type="button" size="sm" variant="outline" onClick={form.applyDetectedNumber}>Use this number</Button>
              </p>
            )}
          </div>
        </div>
      )}

      {/* 4. Editable reference number */}
      <div className="space-y-2">
        <Label htmlFor="gcash-reference">GCash Reference Number</Label>
        <Input
          id="gcash-reference"
          inputMode="numeric"
          autoComplete="off"
          value={state.reference}
          onChange={(event) => form.editReference(event.target.value)}
          onPaste={(event) => {
            event.preventDefault();
            const input = event.currentTarget;
            const start = input.selectionStart ?? input.value.length;
            const end = input.selectionEnd ?? start;
            const available = Math.max(0, GCASH_REFERENCE_INPUT_MAX_LENGTH - (input.value.length - (end - start)));
            const pasted = normalizeGcashReference(event.clipboardData.getData('text')).replace(/\D/g, '').slice(0, available);
            form.editReference(input.value.slice(0, start) + pasted + input.value.slice(end));
            requestAnimationFrame(() => input.setSelectionRange(start + pasted.length, start + pasted.length));
          }}
          required
          pattern="[0-9]{13}"
          maxLength={GCASH_REFERENCE_INPUT_MAX_LENGTH}
          className="min-w-0 text-base"
          aria-invalid={check.status === 'duplicate' || undefined}
          aria-describedby={`${statusTone ? 'gcash-reference-status ' : ''}gcash-reference-reminder gcash-reference-check gcash-reference-help`}
        />

        {/* 5. Persistent review reminder and screenshot tip: always shown, separate from the OCR and duplicate messages. */}
        <div id="gcash-reference-reminder" className="flex items-start gap-2 rounded-xl border border-sky-300 bg-sky-50 p-3 text-sm text-sky-950 dark:border-sky-400/30 dark:bg-sky-500/10 dark:text-sky-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p>{REFERENCE_REVIEW_REMINDER}</p>
            <p className="font-medium">{RECEIPT_SCREENSHOT_TIP}</p>
          </div>
        </div>

        {/* 6. Reference check status (a used number is shown in the status box above instead) */}
        <div id="gcash-reference-check" role="status" aria-live="polite" className="min-h-[1.25rem] text-sm">
          {check.status !== 'idle' && check.status !== 'duplicate' && (
            <p className={`flex flex-wrap items-center gap-2 font-medium ${CHECK_TONE[check.status]}`}>
              {check.status === 'checking' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {check.status === 'available' && <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              {check.status === 'error' && <AlertTriangle className="h-4 w-4" aria-hidden="true" />}
              <span>{REFERENCE_CHECK_MESSAGES[check.status]}</span>
              {check.status === 'error' && <Button type="button" size="sm" variant="outline" onClick={check.retry}>Retry</Button>}
            </p>
          )}
        </div>

        <p id="gcash-reference-help" className="text-xs text-muted-foreground">
          The reference number is 13 digits. Each GCash reference number can only be used once. The amount ({amountLabel}) and payment date are recorded automatically.
        </p>
      </div>

    </div>
  );
}

/** The same uploaded image and zoom viewer, placed in the payment layout's right column. */
export function GcashReceiptPreview({ form }: { form: GcashReceiptForm }) {
  const previewButton = useRef<HTMLButtonElement>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const { state, previewUrl } = form;

  return (
    <figure className="min-w-0 space-y-2">
      <figcaption className="text-center text-sm font-semibold">{RECEIPT_LABEL}</figcaption>
      {state.previewFailed ? (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">
          <ImageOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>We couldn&apos;t display this image. Replace it with a PNG, JPEG, or WebP screenshot, or remove it and type the reference number.</span>
        </div>
      ) : previewUrl ? (
        <button
          ref={previewButton}
          type="button"
          onClick={() => setViewerOpen(true)}
          aria-label={`Enlarge ${RECEIPT_LABEL.toLowerCase()}`}
          className="group relative block w-full overflow-hidden rounded-xl border border-slate-300 bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 dark:border-slate-700 dark:bg-slate-950"
        >
          <img
            key={previewUrl}
            src={previewUrl}
            alt={RECEIPT_LABEL}
            onError={form.previewFailed}
            className="mx-auto block h-auto max-h-[min(70vh,42rem)] w-auto max-w-full object-contain"
          />
          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-1 text-xs font-medium text-white">
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" /> Enlarge
          </span>
        </button>
      ) : (
        <div className="h-48 w-full animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
      )}
      <ReceiptImageViewer open={viewerOpen && Boolean(previewUrl)} onOpenChange={setViewerOpen} src={previewUrl} alt={RECEIPT_LABEL} title={RECEIPT_LABEL} returnFocusRef={previewButton} />
    </figure>
  );
}
