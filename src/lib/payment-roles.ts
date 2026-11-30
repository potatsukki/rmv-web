import { Role } from '@/lib/constants';

/**
 * Who approves, rejects and records customer payments. The Admin is the backup cashier
 * (QA 2026-11-30): GCash Approve/Reject in the Cashier Queue and Record Cash Received in Ocular Fees.
 */
export function canReviewPayments(roles?: readonly string[] | null): boolean {
  return Boolean(roles?.some((role) => role === Role.CASHIER || role === Role.ADMIN));
}

/**
 * The Profile signature card. The signature goes on the receipt of every payment the user
 * approves, so the Admin needs their own too. Null = no card for this user.
 */
export function paymentSignatureCard(roles?: readonly string[] | null): { title: string; description: string } | null {
  if (roles?.includes(Role.CASHIER)) {
    return { title: 'Cashier Signature', description: 'Draw the signature used for cashier payment verification records.' };
  }
  if (roles?.includes(Role.ADMIN)) {
    return { title: 'Signature', description: 'Draw the signature used on receipts when you verify or approve payments.' };
  }
  return null;
}
