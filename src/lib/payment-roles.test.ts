import { describe, expect, it } from 'vitest';

import { Role } from '@/lib/constants';
import { canReviewPayments, paymentSignatureCard } from './payment-roles';

describe('canReviewPayments (the Admin is the backup cashier, QA 2026-11-30)', () => {
  it('lets the Cashier and the Admin approve, reject and record payments', () => {
    expect(canReviewPayments([Role.CASHIER])).toBe(true);
    expect(canReviewPayments([Role.ADMIN])).toBe(true);
    expect(canReviewPayments([Role.ADMIN, Role.CASHIER])).toBe(true);
  });

  it('keeps every other role out', () => {
    for (const role of [Role.SALES_STAFF, Role.CUSTOMER, Role.ENGINEER, Role.APPOINTMENT_AGENT, Role.FABRICATION_STAFF]) {
      expect(canReviewPayments([role])).toBe(false);
    }
    expect(canReviewPayments([])).toBe(false);
    expect(canReviewPayments(undefined)).toBe(false);
  });
});

describe('paymentSignatureCard (Account → Profile)', () => {
  it('keeps the Cashier Signature card as it was', () => {
    expect(paymentSignatureCard([Role.CASHIER])).toEqual({
      title: 'Cashier Signature',
      description: 'Draw the signature used for cashier payment verification records.',
    });
    expect(paymentSignatureCard([Role.ADMIN, Role.CASHIER])?.title).toBe('Cashier Signature');
  });

  it('gives the Admin a signature for the receipts of the payments they approve', () => {
    expect(paymentSignatureCard([Role.ADMIN])).toEqual({
      title: 'Signature',
      description: 'Draw the signature used on receipts when you verify or approve payments.',
    });
  });

  it('shows no signature card to other roles', () => {
    expect(paymentSignatureCard([Role.SALES_STAFF])).toBeNull();
    expect(paymentSignatureCard([Role.CUSTOMER])).toBeNull();
    expect(paymentSignatureCard(undefined)).toBeNull();
  });
});
