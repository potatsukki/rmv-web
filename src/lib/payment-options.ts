/**
 * One way to pay for every fee: the customer pays online now (GCash, or QR Ph where offered), or
 * pays in person (cash or GCash) — RMV records it. The customer no longer picks "cash or GCash"
 * beforehand; whoever receives the payment records how it was paid.
 */
export type OnlinePaymentMethod = 'gcash' | 'qrph';

export function onlinePaymentMethods(hasQrPh: boolean): readonly OnlinePaymentMethod[] {
  return hasQrPh ? ['gcash', 'qrph'] : ['gcash'];
}

export const ONLINE_METHOD_LABELS: Record<OnlinePaymentMethod, string> = {
  gcash: 'GCash',
  qrph: 'QR Ph (PayMongo)',
};

/** How a recorded payment was paid, for the payment history. */
export function paymentMethodLabel(method?: string | null) {
  if (method === 'gcash') return 'GCash';
  if (method === 'qrph') return 'QR Ph';
  if (method === 'bank_transfer') return 'Bank Transfer';
  return 'Cash';
}
