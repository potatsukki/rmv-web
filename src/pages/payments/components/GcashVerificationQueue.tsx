import { useState } from 'react';
import { Link } from 'react-router';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn, extractErrorMessage } from '@/lib/utils';
import { useSignature } from '@/hooks/useUsers';
import { useGcashQueue, type GcashQueueFilter } from '@/hooks/useGcash';
import { PageError } from '@/components/shared/PageError';
import { SavedReceipt } from '@/components/shared/ReceiptImageViewer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { SignatureRequiredDialog } from '@/components/shared/SignatureRequiredDialog';
import { StatusBadge } from '@/components/shared/StatusBadge';

export interface GcashQueuePayment {
  _id: string; customerName: string; projectTitle: string; bookingReference: string; service: string;
  customerId?: { email?: string; phone?: string }; bookingId?: { date?: string; slotCode?: string; customerAddress?: string };
  amountRequired: number; amountPaid: number; referenceNumber: string; paymentDate: string;
  proofKey?: string; createdAt: string; paymentStatus: string;
  duplicateReference?: boolean; rejectionReason?: string; declineReason?: string; rejectedAt?: string;
  rejectionSource?: 'system' | 'cashier'; rejectedBy?: { firstName: string; lastName: string } | null;
  verifiedAt?: string; verifiedBy?: { firstName: string; lastName: string } | null;
}
// QA 2026-11-30: Approve was the dark default button ("walang kulay") next to the red Reject.
// Same green as the Cashier Queue "Verify" (CashierQueuePage); the app is dark-only.
const APPROVE_BUTTON_CLASS = 'border border-emerald-400/45 bg-[linear-gradient(180deg,rgba(34,197,94,0.94)_0%,rgba(21,128,61,0.98)_100%)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_14px_28px_rgba(6,78,59,0.3)] hover:bg-[linear-gradient(180deg,rgba(52,211,153,0.98)_0%,rgba(22,163,74,0.98)_100%)]';
const money = (value: number) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(value);
const date = (value: string) => value ? new Date(value).toLocaleString('en-PH') : '—';
const queueDate = (value: string) => value ? new Date(value).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '-';
/**
 * The customer's GCash receipt image for the Cashier and the Admin (backup cashier): a thumbnail
 * that opens the zoom viewer, or "No receipt image attached." (2026-12-01).
 */
function PaymentProof({ fileKey }: { fileKey?: string }) {
  return <div className="space-y-1"><p className="text-sm text-muted-foreground">Customer&apos;s GCash receipt</p><SavedReceipt fileKey={fileKey} label="Customer's GCash receipt" /></div>;
}
// Pending verification is its own section; the history tabs cover everything already reviewed.
const HISTORY_FILTERS: { value: GcashQueueFilter; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'verified', label: 'Verified' },
  { value: 'rejected', label: 'Rejected' }, { value: 'flagged', label: 'Flagged (Duplicate)' },
];
export function GcashVerificationQueue({ readOnly = false }: { readOnly?: boolean } = {}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<GcashQueueFilter>('all');
  const pending = useGcashQueue('pending');
  const history = useGcashQueue(filter);
  const pendingPayments = pending.data || [];
  const historyPayments = history.data || [];
  const { data: savedSignature } = useSignature();
  const [selected, setSelected] = useState<GcashQueuePayment | null>(null);
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [signatureRequiredOpen, setSignatureRequiredOpen] = useState(false);
  const startApprove = (payment: GcashQueuePayment) => {
    if (!savedSignature?.signatureKey) {
      // Only the Signature Required dialog: selecting the payment here also opened the
      // GCash Payment Details dialog underneath it (an Admin's first Approve, 2026-11-30).
      setSelected(null);
      setSignatureRequiredOpen(true);
      return;
    }
    setSelected(payment);
    setDecision('approve');
  };
  const review = async () => {
    if (!selected || !decision || selected.paymentStatus !== 'pending_verification') return;
    if (decision === 'approve' && selected.duplicateReference) return;
    if (decision === 'approve' && !savedSignature?.signatureKey) return;
    if (decision === 'reject' && !reason.trim()) { toast.error('Enter a rejection reason'); return; }
    setBusy(true);
    try {
      await api.post(`/payments/gcash/${selected._id}/${decision}`, decision === 'approve' ? { signatureKey: savedSignature!.signatureKey } : { reason: reason.trim() });
      toast.success(decision === 'approve' ? 'Payment approved. Customer notified.' : 'Payment rejected. Customer can resubmit.');
      setDecision(null); setSelected(null); setReason('');
      for (const key of ['payments', 'payment-plans', 'appointments', 'projects', 'reports']) qc.invalidateQueries({ queryKey: [key] });
    } catch (error) { toast.error(extractErrorMessage(error, 'Payment review failed')); }
    finally { setBusy(false); }
  };
  const actions = (payment: GcashQueuePayment, layout: 'table' | 'card') => (
    <div className={cn('flex gap-2', layout === 'card' ? 'flex-wrap' : 'w-max flex-nowrap')}>
      <Button size="sm" variant="outline" onClick={() => setSelected(payment)}>View</Button>
      {!readOnly && payment.paymentStatus === 'pending_verification' && (
        <>
          {!payment.duplicateReference && <Button size="sm" className={APPROVE_BUTTON_CLASS} onClick={() => startApprove(payment)}>Approve</Button>}
          <Button size="sm" variant="destructive" onClick={() => { setSelected(payment); setDecision('reject'); }}>Reject</Button>
        </>
      )}
    </div>
  );
  const duplicateNote = <p className="mt-1 font-sans font-semibold text-destructive">Duplicate reference number</p>;
  // Switch to cards before the panel gets too narrow for the dates and the action buttons.
  const renderTable = (rows: GcashQueuePayment[]) => <div className="@container min-w-0">
    <table className="hidden w-full text-sm @5xl:table"><thead><tr className="border-b text-left">{['Booking', 'Customer', 'Amount', 'GCash Reference', 'Dates', 'Status', 'Actions'].map((label) => <th scope="col" className="p-3 whitespace-nowrap" key={label}>{label}</th>)}</tr></thead><tbody>{rows.map((payment) => <tr key={payment._id} className="border-b align-top">
      <td className="p-3"><p className="font-medium whitespace-nowrap">{payment.bookingReference}</p><p className="text-xs text-muted-foreground">{payment.service}</p></td>
      <td className="p-3 [overflow-wrap:anywhere]">{payment.customerName}</td>
      <td className="p-3 whitespace-nowrap"><p className="font-semibold">{money(payment.amountPaid)}</p><p className="text-xs text-muted-foreground">Required {money(payment.amountRequired)}</p></td>
      <td className="p-3"><p className="font-mono">{payment.referenceNumber}</p><p className="text-xs text-muted-foreground">Proof: {payment.proofKey ? 'Uploaded' : 'None'}</p>{payment.duplicateReference && duplicateNote}</td>
      <td className="p-3 text-xs">
        <dl className="space-y-2">
          <div><dt className="text-muted-foreground">Paid</dt><dd className="whitespace-nowrap">{queueDate(payment.paymentDate)}</dd></div>
          <div><dt className="text-muted-foreground">Submitted</dt><dd className="whitespace-nowrap">{queueDate(payment.createdAt)}</dd></div>
        </dl>
      </td>
      <td className="p-3"><StatusBadge status={payment.paymentStatus} /></td>
      <td className="w-px p-3">{actions(payment, 'table')}</td>
    </tr>)}</tbody></table>
    <ul className="space-y-3 @5xl:hidden">{rows.map((payment) => <li key={payment._id} className="space-y-3 rounded-xl border border-white/10 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="font-semibold">{payment.bookingReference}</p><p className="text-muted-foreground">{payment.customerName} · {payment.service}</p></div><StatusBadge status={payment.paymentStatus} /></div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 [overflow-wrap:anywhere]">{Object.entries({ 'Amount Required': money(payment.amountRequired), 'Amount Submitted': money(payment.amountPaid), 'GCash Reference': payment.referenceNumber, Proof: payment.proofKey ? 'Uploaded' : 'None', 'Payment Date': date(payment.paymentDate), 'Date Submitted': date(payment.createdAt) }).map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className={label === 'GCash Reference' ? 'font-mono' : 'font-medium'}>{value}</dd></div>)}</dl>
      {payment.duplicateReference && duplicateNote}
      {actions(payment, 'card')}
    </li>)}</ul>
  </div>;
  return <>
    <section className="metal-panel rounded-2xl p-4 space-y-4"><h2 className="text-lg font-bold">GCash Payment Verification{pendingPayments.length > 0 && ` (${pendingPayments.length} pending)`}</h2>
      <p className="text-sm text-muted-foreground">{readOnly ? "Payments waiting for cashier review." : "Payments waiting for your review."}</p>
      {pending.isLoading && <p role="status">Loading pending GCash payments…</p>}
      {pending.isError && <PageError onRetry={pending.refetch} />}
      {!pending.isLoading && !pending.isError && !pendingPayments.length && <p className="text-sm text-muted-foreground">No GCash payments are waiting for verification.</p>}
      {pendingPayments.length > 0 && renderTable(pendingPayments)}
    </section>
    <section className="metal-panel rounded-2xl p-4 space-y-4"><h2 className="text-lg font-bold">GCash Payment History</h2>
      <div role="tablist" aria-label="GCash payment history filters" className="flex flex-wrap gap-2">{HISTORY_FILTERS.map((item) => <Button key={item.value} role="tab" aria-selected={filter === item.value} size="sm" variant={filter === item.value ? 'default' : 'outline'} onClick={() => setFilter(item.value)}>{item.label}</Button>)}</div>
      {filter === 'flagged' && <p className="text-sm text-muted-foreground">Attempts that reused a GCash reference number that was already submitted. They are rejected automatically; showing the latest {historyPayments.length}.</p>}
      {history.isLoading && <p role="status">Loading GCash payment history…</p>}
      {history.isError && <PageError onRetry={history.refetch} />}
      {!history.isLoading && !history.isError && !historyPayments.length && <p className="text-sm text-muted-foreground">No {filter === 'all' ? '' : `${HISTORY_FILTERS.find((item) => item.value === filter)?.label.toLowerCase()} `}GCash payments yet.</p>}
      {historyPayments.length > 0 && renderTable(historyPayments)}
    </section>
    <Dialog open={!!selected && !decision} onOpenChange={(open) => !open && setSelected(null)}><DialogContent className="metal-panel-strong max-h-[90vh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>GCash Payment Details</DialogTitle></DialogHeader>{selected && <><dl className="grid grid-cols-2 gap-3 text-sm">{Object.entries({ Customer: selected.customerName, Email: selected.customerId?.email || '—', Phone: selected.customerId?.phone || '—', 'Booking Reference': selected.bookingReference, Service: selected.service, 'Booking Date': selected.bookingId?.date || '—', 'Required Amount': money(selected.amountRequired), 'Submitted Amount': money(selected.amountPaid), 'GCash Reference': selected.referenceNumber, 'Payment Date': date(selected.paymentDate), 'Date Submitted': date(selected.createdAt), Status: selected.paymentStatus.replaceAll('_', ' '), ...(selected.rejectionReason || selected.declineReason ? { 'Rejection Reason': selected.rejectionReason || selected.declineReason } : {}), ...(selected.verifiedAt ? { 'Verified At': date(selected.verifiedAt), 'Verified By': selected.verifiedBy ? `${selected.verifiedBy.firstName} ${selected.verifiedBy.lastName}` : '—' } : {}), ...(selected.rejectedAt ? { 'Rejected At': date(selected.rejectedAt), 'Rejected By': selected.rejectedBy ? `${selected.rejectedBy.firstName} ${selected.rejectedBy.lastName}` : selected.rejectionSource === 'system' ? 'System validation' : 'Unknown' } : {}) }).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold break-all">{value}</dd></div>)}</dl><PaymentProof fileKey={selected.proofKey} />{selected.duplicateReference && <p role="status" className="font-semibold text-destructive">Duplicate reference number - flagged and rejected.</p>}{!readOnly && selected.paymentStatus === 'pending_verification' && <div className="flex gap-2">{!selected.duplicateReference && <Button className={APPROVE_BUTTON_CLASS} onClick={() => startApprove(selected)}>Approve Payment</Button>}<Button variant="destructive" onClick={() => setDecision('reject')}>Reject Payment</Button></div>}</>}</DialogContent></Dialog>
    <ConfirmDialog open={decision === 'approve'} onOpenChange={(open) => !open && setDecision(null)} title="Approve Payment" description="Are you sure you want to approve this payment?" confirmLabel="Approve Payment" onConfirm={review} isLoading={busy} confirmDisabled={busy || !savedSignature?.signatureKey} confirmClassName={`min-w-[8.5rem] ${APPROVE_BUTTON_CLASS}`}>
      {selected && <div className="space-y-3"><p>{selected.customerName} · {money(selected.amountPaid)}</p><p>Required: {money(selected.amountRequired)} · Reference: {selected.referenceNumber}</p><PaymentProof fileKey={selected.proofKey} />{savedSignature?.signatureKey ? <p className="text-sm text-muted-foreground">Your saved signature will be used on the receipt.</p> : <p className="text-sm text-destructive">Set up your signature in <Link to="/account/profile" className="underline">your profile</Link> before approving payments.</p>}</div>}
    </ConfirmDialog>
    <ConfirmDialog open={decision === 'reject'} onOpenChange={(open) => { if (!open) { setDecision(null); setReason(''); } }} title="Reject Payment" description="Enter the reason the customer needs to correct their payment." confirmLabel="Reject Payment" onConfirm={review} isLoading={busy} confirmDisabled={busy || !reason.trim()}>
      <div className="space-y-2"><Label htmlFor="gcash-rejection">Rejection Reason</Label><Input id="gcash-rejection" list="gcash-rejection-reasons" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Choose or enter a rejection reason" /><datalist id="gcash-rejection-reasons">{['Invalid reference number', 'Duplicate reference number', 'Payment not found', 'Incorrect amount', 'Invalid proof of payment'].map((value) => <option key={value} value={value} />)}</datalist></div>
    </ConfirmDialog>
    <SignatureRequiredDialog open={signatureRequiredOpen} onOpenChange={setSignatureRequiredOpen} />
  </>;
}
