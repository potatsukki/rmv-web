import { useState } from 'react';
import { format } from 'date-fns';
import { QrCode, CheckCircle, XCircle, Eye, MapPin, Calendar } from 'lucide-react';
import toast from 'react-hot-toast';

import { extractErrorMessage } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageError } from '@/components/shared/PageError';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  usePendingOcularFees,
  useVerifyOcularFee,
  useDeclineOcularFee,
} from '@/hooks/useAppointments';
import { useGetDownloadUrl } from '@/hooks/useUploads';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth.store';
import { canReviewPayments } from '@/lib/payment-roles';

const formatCurrency = (v: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(v);

const statusBadge = (status?: string) => {
  switch (status) {
    case 'proof_submitted':
      return (
        <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 dark:bg-blue-900/40 dark:text-blue-200 dark:hover:bg-blue-900/40">
          Proof Submitted
        </Badge>
      );
    case 'pending':
      return (
        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-900/40 dark:text-amber-200 dark:hover:bg-amber-900/40">
          Awaiting Payment
        </Badge>
      );
    case 'declined':
      return (
        <Badge className="bg-red-100 text-red-800 hover:bg-red-100 dark:bg-red-900/40 dark:text-red-200 dark:hover:bg-red-900/40">Declined</Badge>
      );
    case 'verified':
      return (
        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-900/40 dark:text-emerald-200 dark:hover:bg-emerald-900/40">
          Verified
        </Badge>
      );
    default:
      return null;
  }
};

export function OcularFeeQueuePage({ isEmbedded = false, appointmentIds }: {
  isEmbedded?: boolean;
  /** Show only these bookings (e.g. the ocular visit of the project being viewed). */
  appointmentIds?: string[];
}) {
  const { data: queue, isLoading, isError, refetch } = usePendingOcularFees();
  const appointments = appointmentIds ? queue?.filter((appointment) => appointmentIds.includes(appointment._id)) : queue;
  const verifyMutation = useVerifyOcularFee();
  const qc = useQueryClient();
  // Cashier and Admin (the backup cashier, QA 2026-11-30) record cash received at the office.
  const canRecordCash = useAuthStore((state) => canReviewPayments(state.user?.roles));
  const recordCash = useMutation({ mutationFn: (id: string) => api.post(`/appointments/${id}/ocular-fee`, { paymentMethod: 'cash' }),
    // The recorded card leaves this list at once, like Verify / Decline (it stayed until a refetch before 2026-11-30).
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['appointments'] }); qc.invalidateQueries({ queryKey: ['payments'] }); qc.invalidateQueries({ queryKey: ['ocular-fee-queue'] }); },
  });
  const declineMutation = useDeclineOcularFee();
  const getDownloadUrl = useGetDownloadUrl();

  const [verifyId, setVerifyId] = useState('');
  const [declineDialog, setDeclineDialog] = useState({ open: false, id: '' });
  const [declineReason, setDeclineReason] = useState('');
  const [proofImageUrl, setProofImageUrl] = useState('');
  const [proofViewOpen, setProofViewOpen] = useState(false);

  // Anything not waiting on an online proof is an unpaid booking the cashier can collect cash for (walk-ins included).
  const isRecordingCash = appointments?.find((appointment) => appointment._id === verifyId)?.ocularFeeStatus !== 'proof_submitted';

  const handleVerify = async () => {
    try {
      if (isRecordingCash) await recordCash.mutateAsync(verifyId);
      else await verifyMutation.mutateAsync(verifyId);
      toast.success(isRecordingCash ? 'Cash payment recorded' : 'Ocular fee verified');
      setVerifyId('');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Verification failed'));
    }
  };

  const handleDecline = async () => {
    if (!declineReason.trim()) {
      toast.error('Please provide a reason');
      return;
    }
    try {
      await declineMutation.mutateAsync({
        id: declineDialog.id,
        reason: declineReason,
      });
      toast.success('Ocular fee declined');
      setDeclineDialog({ open: false, id: '' });
      setDeclineReason('');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Decline failed'));
    }
  };

  const handleViewProof = async (proofKey: string) => {
    try {
      const result = await getDownloadUrl.mutateAsync(proofKey);
      setProofImageUrl(result.downloadUrl);
      setProofViewOpen(true);
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to load proof image'));
    }
  };

  if (isError) return <PageError onRetry={refetch} />;
  // Inside a project, stay out of the way when its ocular fee is already settled.
  if (appointmentIds && !isLoading && !appointments?.length) return null;

  return (
    <div className="space-y-6">
      {!isEmbedded && (
        <div className="metal-panel rounded-[1.75rem] p-5">
          <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f]">
            Ocular Fee Queue
          </h1>
          <p className="text-[#6e6e73] text-sm dark:text-slate-300">
            Review and verify ocular fee payments from customers
          </p>
        </div>
      )}
      {isEmbedded && (
        <div className="flex items-center gap-2 pt-2">
          <QrCode className="h-5 w-5 text-[#6e6e73] dark:text-slate-300" />
          <h2 className="text-lg font-semibold text-[var(--color-card-foreground)]">{appointmentIds ? 'Ocular Fee' : 'Ocular Fee Queue'}</h2>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="rounded-xl border-[#c8c8cd]/50">
              <CardContent className="p-4">
                <Skeleton className="h-24 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : !appointments?.length ? (
        <EmptyState
          icon={<QrCode className="h-16 w-16" />}
          title="No pending ocular fees"
          description="All ocular fee submissions have been reviewed."
        />
      ) : (
        <div className="space-y-3">
          {appointments.map((appt) => (
            <Card
              key={appt._id}
              className="metal-panel rounded-xl border-[#c8c8cd]/50 transition-shadow hover:shadow-md dark:border-slate-700"
            >
              <CardContent className="p-5 space-y-3">
                {/* Customer & status row */}
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-semibold text-[#1d1d1f] dark:text-slate-100">
                      {appt.customerName || 'Customer'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#6e6e73] dark:text-slate-300">
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {format(new Date(appt.date), 'MMM d, yyyy')}
                      </span>
                      <span className="flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {appt.formattedAddress || appt.address || 'N/A'}
                      </span>
                    </div>
                  </div>
                  {statusBadge(appt.ocularFeeStatus)}
                </div>

                {/* Fee details */}
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <div>
                    <span className="text-[#6e6e73] dark:text-slate-300">Fee: </span>
                    <span className="font-semibold text-[#1d1d1f] dark:text-slate-100">
                      {formatCurrency(
                        appt.ocularFee ?? appt.ocularFeeBreakdown?.total ?? 0,
                      )}
                    </span>
                  </div>
                  {appt.ocularFeePaymentMethod && (
                    <div>
                      <span className="text-[#6e6e73] dark:text-slate-300">Method: </span>
                      <span className="font-medium text-[#1d1d1f] dark:text-slate-100">
                        {({ qrph: 'QR Ph (PayMongo)', cash: 'Cash', gcash: 'GCash' } as Record<string, string>)[appt.ocularFeePaymentMethod] || appt.ocularFeePaymentMethod}
                      </span>
                    </div>
                  )}
                  {appt.ocularFeeReferenceNumber && (
                    <div>
                      <span className="text-[#6e6e73] dark:text-slate-300">Ref: </span>
                      <span className="font-medium text-[#1d1d1f] dark:text-slate-100">
                        {appt.ocularFeeReferenceNumber}
                      </span>
                    </div>
                  )}
                  {appt.distanceKm != null && (
                    <div>
                      <span className="text-[#6e6e73] dark:text-slate-300">Distance: </span>
                      <span className="font-medium text-[#1d1d1f] dark:text-slate-100">
                        {appt.distanceKm.toFixed(1)} km
                      </span>
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {appt.ocularFeeProofKey && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="rounded-lg border-[#d2d2d7] dark:border-slate-600"
                      onClick={() => handleViewProof(appt.ocularFeeProofKey!)}
                      disabled={getDownloadUrl.isPending}
                    >
                      <Eye className="mr-1 h-3.5 w-3.5" />
                      View Proof
                    </Button>
                  )}
                  {canRecordCash && ['pending', 'declined', 'cash_pending'].includes(appt.ocularFeeStatus || '') && <Button size="sm" onClick={() => setVerifyId(appt._id)}>Record Cash Received</Button>}
                  {appt.ocularFeeStatus === 'proof_submitted' && (
                    <>
                      <Button
                        size="sm"
                        variant="prominent"
                        className="rounded-lg"
                        onClick={() => setVerifyId(appt._id)}
                        disabled={verifyMutation.isPending}
                      >
                        <CheckCircle className="mr-1 h-3.5 w-3.5" />
                        Verify
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="rounded-lg"
                        onClick={() =>
                          setDeclineDialog({ open: true, id: appt._id })
                        }
                      >
                        <XCircle className="mr-1 h-3.5 w-3.5" />
                        Decline
                      </Button>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Verify Confirm */}
      <ConfirmDialog
        open={!!verifyId}
        onOpenChange={(open) => !open && setVerifyId('')}
        title={isRecordingCash ? 'Record Cash Payment' : 'Verify Ocular Fee'}
        description={isRecordingCash
          ? 'Confirm that you received the full ocular fee in cash from this customer. The booking is then marked paid.'
          : "Confirm that this customer's ocular fee payment has been received. The assigned sales staff can then finalize and proceed with the ocular visit."}
        confirmLabel={isRecordingCash ? 'Record Cash' : 'Verify'}
        isLoading={verifyMutation.isPending || recordCash.isPending}
        onConfirm={handleVerify}
      />

      {/* Decline Dialog */}
      <Dialog
        open={declineDialog.open}
        onOpenChange={(open) => {
          setDeclineDialog({ open, id: open ? declineDialog.id : '' });
          if (!open) setDeclineReason('');
        }}
      >
        <DialogContent className="rounded-2xl dark:border-slate-700 dark:bg-slate-950">
          <DialogHeader>
            <DialogTitle className="text-[#1d1d1f] dark:text-slate-100">Decline Ocular Fee</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-300">Reason</Label>
            <Input
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="Why is this payment being declined?"
              className="h-11 bg-[#f5f5f7]/50 border-[#d2d2d7] focus:border-[#c8c8cd] focus:ring-[#6e6e73]"
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="border-[#d2d2d7] rounded-lg"
              onClick={() => setDeclineDialog({ open: false, id: '' })}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              className="rounded-lg"
              onClick={handleDecline}
              disabled={declineMutation.isPending}
            >
              Decline
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Proof Image Viewer */}
      <Dialog open={proofViewOpen} onOpenChange={setProofViewOpen}>
        <DialogContent className="rounded-2xl max-w-lg dark:border-slate-700 dark:bg-slate-950">
          <DialogHeader>
            <DialogTitle className="text-[#1d1d1f] dark:text-slate-100">Payment Proof</DialogTitle>
          </DialogHeader>
          {proofImageUrl ? (
            <img
              src={proofImageUrl}
              alt="Payment proof"
              className="w-full rounded-lg object-contain max-h-[70vh]"
            />
          ) : (
            <Skeleton className="h-64 w-full" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
