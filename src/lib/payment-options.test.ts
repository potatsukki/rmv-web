import { describe, expect, it } from 'vitest';
import { onlinePaymentMethods, paymentMethodLabel } from './payment-options';

describe('one payment form for every fee', () => {
  it('offers only online methods (no "cash or GCash" choice for the customer)', () => {
    expect(onlinePaymentMethods(false)).toEqual(['gcash']);
    expect(onlinePaymentMethods(true)).toEqual(['gcash', 'qrph']);
    expect(onlinePaymentMethods(true)).not.toContain('cash');
  });

  it('labels how a recorded payment was paid', () => {
    expect(paymentMethodLabel('gcash')).toBe('GCash');
    expect(paymentMethodLabel('qrph')).toBe('QR Ph');
    expect(paymentMethodLabel('cash')).toBe('Cash');
  });
});
