import { useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PageError } from '@/components/shared/PageError';
import { SavedReceipt } from '@/components/shared/ReceiptImageViewer';
import { useGcashContext, useGcashSubmission, type GcashTarget } from '@/hooks/useGcash';
import { useAuthenticatedUrl, useGetUploadUrl, uploadFileToR2 } from '@/hooks/useUploads';
import { isValidGcashReference, normalizeGcashReference } from '@/lib/gcash-reference';
import { extractErrorMessage } from '@/lib/utils';
import {
  inPersonPaymentNote,
  ONLINE_METHOD_LABELS,
  onlinePaymentMethods,
  paymentMethodLabel,
  type OnlinePaymentMethod,
} from '@/lib/payment-options';
import { GcashReceiptFields } from './GcashReceiptFields';
import { RECEIPT_FILE_ERROR, receiptFileError } from './gcash-receipt-form';
import { useGcashReceiptForm } from './useGcashReceiptForm';

const money = (value: number) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(value);
function actorName(actor: string | { firstName: string; lastName: string } | null | undefined) {
  return actor && typeof actor === 'object' ? `${actor.firstName} ${actor.lastName}` : actor || '—';
}

/**
 * The customer's payment card for every fee. There is no "cash or GCash" choice: the customer pays
 * online now (GCash, or QR Ph where offered), or pays in person and RMV records it.
 */
export function GcashPayment({ target, onQrPhCheckout, requireNonRefundableAck = false, nonRefundableNotice }: {
  target: GcashTarget;
  /** Offers PayMongo QR Ph next to GCash; the cashier verifies the payment afterwards. */
  onQrPhCheckout?: () => Promise<void>;
  /** Ocular or design fee: the customer must confirm the fee is non-refundable before paying. */
  requireNonRefundableAck?: boolean;
  /** Checkbox text; defaults to the ocular fee wording. */
  nonRefundableNotice?: string;
}) {
  const { data, isLoading, isError, refetch } = useGcashContext(target);
  const submit = useGcashSubmission();
  const upload = useGetUploadUrl();
  const qr = useAuthenticatedUrl(data?.settings.qrCodeKey);
  const methods = onlinePaymentMethods(Boolean(onQrPhCheckout));
  const [method, setMethod] = useState<OnlinePaymentMethod>('gcash');
  const receipt = useGcashReceiptForm({ enabled: method === 'gcash' });
  const [sending, setSending] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const [resubmitting, setResubmitting] = useState(false);
  const [nonRefundableAck, setNonRefundableAck] = useState(false);
  const ackPayload = requireNonRefundableAck ? { acknowledgeNonRefundable: nonRefundableAck } : {};
  if (isLoading) return <p role="status">Loading payment information…</p>;
  if (isError || !data) return <PageError onRetry={refetch} />;
  const configured = Boolean(data.settings.accountNumber || data.settings.qrCodeKey);
  const waiting = data.paymentStatus === 'pending_verification';
  const paid = data.paymentStatus === 'paid';
  const rejected = data.paymentStatus === 'rejected' && !resubmitting;
  const latest = data.attempts[0];
  const pendingAttempt = data.attempts.find((attempt) => attempt.paymentStatus === 'pending_verification');
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmissionError('');
    if (requireNonRefundableAck && !nonRefundableAck) {
      setSubmissionError('Please confirm that this fee is non-refundable before paying.');
      return;
    }
    setSending(true);
    try {
      if (onQrPhCheckout && method === 'qrph') {
        await onQrPhCheckout();
        return;
      }
      const { state } = receipt;
      if (receipt.blockReason) throw new Error(receipt.blockReason);
      if (!isValidGcashReference(state.reference)) throw new Error('Enter the 13-digit GCash reference number');
      let proofKey: string | undefined;
      // The screenshot uploaded is the one in the preview right now (Replace swaps it).
      const file = state.file;
      if (file) {
        if (receiptFileError(file)) throw new Error(RECEIPT_FILE_ERROR);
        const signed = await upload.mutateAsync({ folder: 'payment-proofs', fileName: file.name, contentType: file.type });
        await uploadFileToR2(signed.uploadUrl, file);
        proofKey = signed.fileKey;
      }
      await submit.mutateAsync({ ...target, referenceNumber: normalizeGcashReference(state.reference), proofKey, ...ackPayload });
      setResubmitting(false);
      receipt.reset();
      toast.success('Payment Submitted. Waiting for cashier verification.');
    } catch (error) {
      const message = extractErrorMessage(error, error instanceof Error ? error.message : 'Payment submission failed');
      setSubmissionError(message);
      toast.error(message);
      // The server found the reference already used (e.g. submitted elsewhere meanwhile): show it in the check too.
      if ((error as { response?: { status?: number } } | null)?.response?.status === 409) receipt.check.retry();
    }
    finally { setSending(false); }
  };
  return <div className="space-y-5">
    <Card className="metal-panel rounded-2xl"><CardHeader><CardTitle>Payment</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap justify-between gap-3"><div><p className="text-sm text-muted-foreground">Booking / Project Reference</p><p className="font-semibold break-all">{data.reference}</p></div><StatusBadge status={data.paymentStatus} /></div>
        {data.bookingStatus && <p>Booking Status: <span className="capitalize">{data.bookingStatus.replaceAll('_', ' ')}</span></p>}
        {waiting && <div role="status" className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-4 space-y-2"><h3 className="font-semibold">Payment Submitted</h3><p>Your GCash payment has been submitted and is waiting for verification by the cashier.</p><p>GCash Reference Number: {pendingAttempt?.referenceNumber}</p><p>Amount Submitted: {money(pendingAttempt?.amountPaid || 0)}</p><p>Payment Status: Pending Verification</p></div>}
        {paid && <p role="status" className="font-semibold text-emerald-600 dark:text-emerald-300">Payment Approved · Payment Status: Paid{data.bookingStatus === 'confirmed' ? ' · Booking Confirmed' : ''}</p>}
        {rejected && <div role="status" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 space-y-3"><h3 className="font-semibold">Payment Verification Failed</h3><p>Reason: {latest?.rejectionReason || latest?.declineReason}</p><Button onClick={() => setResubmitting(true)}>Submit Payment Again</Button></div>}
        {!waiting && !paid && !rejected && <form onSubmit={handleSubmit} className="space-y-5">
          <p className="text-lg font-semibold">Amount to Pay: {money(data.amountRequired)}</p>
          {methods.length > 1
            ? <fieldset className="flex flex-wrap gap-4"><legend className="mb-2 font-semibold">Pay online now</legend>{methods.map((value) => <label key={value} className="flex items-center gap-2"><input type="radio" name="paymentMethod" value={value} checked={method === value} onChange={() => setMethod(value)} />{ONLINE_METHOD_LABELS[value]}</label>)}</fieldset>
            : <p className="font-semibold">Pay online now: GCash</p>}
          {method === 'qrph' ? <p className="text-sm text-muted-foreground">Scan the PayMongo QR Ph code with GCash, Maya, or any bank app. After you pay, the cashier verifies your payment.</p> : <>
            {/* 1. RMV's GCash details and QR code (where to pay) — separate from the customer's own receipt below. */}
            <div className="rounded-xl border p-4 space-y-2"><h3 className="font-bold">Pay RMV with GCash</h3><p>Merchant: {data.merchant}</p>{data.settings.accountName && <p>Account Name: {data.settings.accountName}</p>}{data.settings.accountNumber && <p>GCash Number: {data.settings.accountNumber}</p>}{qr.url && <figure className="space-y-1"><img src={qr.url} alt="Official RMV GCash payment QR code" className="mx-auto max-h-64 max-w-full rounded-lg bg-white p-3" /><figcaption className="text-center text-xs text-muted-foreground">RMV payment QR code (scan this to pay)</figcaption></figure>}{qr.error && <p className="text-destructive">QR could not load. Please retry or use the configured GCash number.</p>}{!configured && <p className="text-amber-600 dark:text-amber-300">RMV GCash information has not been configured. Please contact RMV or pay in person.</p>}</div>
            <ol className="list-decimal pl-5 space-y-1 text-sm">
              <li>Open your GCash app and scan the RMV QR code above, or send {money(data.amountRequired)} to the GCash number above.</li>
              <li>Complete the payment and take a screenshot of your GCash receipt.</li>
              <li>Come back to this page and upload the screenshot below (optional). We read the reference number for you.</li>
              <li>Check that the reference number matches your receipt, or type it yourself.</li>
              <li>Tap Submit Payment for Verification. The cashier verifies your payment before it counts as paid.</li>
            </ol>
            {/* 2–7. Screenshot → preview → OCR status → reference number → reminder → duplicate check. */}
            <GcashReceiptFields form={receipt} amountLabel={money(data.amountRequired)} />
          </>}
          {requireNonRefundableAck && <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100"><input type="checkbox" className="mt-0.5" checked={nonRefundableAck} onChange={(e) => setNonRefundableAck(e.target.checked)} /><span>{nonRefundableNotice || `I understand the ocular visit fee of ${money(data.amountRequired)} is non-refundable, even if I do not continue with the project. Toll fees are shouldered by RMV.`}</span></label>}
          {submissionError && <p role="alert" className="text-sm text-destructive">{submissionError}</p>}
          {/* 8. The customer always submits; nothing is sent automatically. */}
          <Button type="submit" disabled={sending || (method === 'gcash' && (!configured || Boolean(receipt.blockReason))) || (requireNonRefundableAck && !nonRefundableAck)} className="w-full sm:w-auto">{sending ? (method === 'qrph' ? 'Opening QR Ph…' : 'Submitting…') : method === 'qrph' ? 'Pay with QR Ph' : 'Submit Payment for Verification'}</Button>
          <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">{inPersonPaymentNote(target)}</p>
        </form>}
      </CardContent>
    </Card>
    {data.attempts.length > 0 && <Card className="metal-panel rounded-2xl"><CardHeader><CardTitle>Payment Verification History</CardTitle></CardHeader><CardContent className="space-y-4">{data.attempts.map((attempt) => <div key={attempt._id} className="rounded-xl border p-4 space-y-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><span className="font-semibold">{money(attempt.amountPaid)} · {paymentMethodLabel(attempt.method)}</span><StatusBadge status={attempt.paymentStatus || attempt.status} /></div><p>Submitted: {new Date(attempt.createdAt).toLocaleString('en-PH')}</p>{attempt.referenceNumber && <p className="break-all">Reference: {attempt.referenceNumber}</p>}{attempt.verifiedAt && <p>Verified: {new Date(attempt.verifiedAt).toLocaleString('en-PH')} · Cashier: {actorName(attempt.verifiedBy)}</p>}{attempt.rejectedAt && <p>Rejected: {new Date(attempt.rejectedAt).toLocaleString('en-PH')} · Rejected By: {attempt.rejectionSource === 'system' ? 'System validation' : actorName(attempt.rejectedBy)}</p>}{attempt.duplicateReference && <p className="font-semibold text-destructive">Duplicate reference number - flagged</p>}{(attempt.rejectionReason || attempt.declineReason) && <p>Reason: {attempt.rejectionReason || attempt.declineReason}</p>}{(attempt.method === 'gcash' || attempt.proofKey) && <div className="space-y-1"><p className="text-muted-foreground">GCash receipt</p><SavedReceipt fileKey={attempt.proofKey} label="Your GCash receipt" compact /></div>}</div>)}</CardContent></Card>}
  </div>;
}
