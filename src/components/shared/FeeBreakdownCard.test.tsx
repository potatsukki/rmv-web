import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FeeBreakdownCard } from './FeeBreakdownCard';
import type { ProjectFeeSummary } from '@/lib/types';

const baseSummary: ProjectFeeSummary = {
  projectId: 'project-1',
  projectCost: 55000,
  designFee: { amount: 1000, status: 'verified', paidAt: null, method: 'cash', referenceNumber: null, receiptNumber: 'RMV-2026-00001', acknowledgedAt: null },
  designFeeCredit: 1000,
  ocularFee: { applies: true, amount: 590, status: 'verified', treatment: 'separate', isWithinNCR: false, tollNote: 'Toll fees are shouldered by RMV.' },
  ocularFeeCredit: 0,
  installmentSurcharge: 0,
  revisionFees: { count: 0, amount: 0, paid: 0, pending: 0, items: [] },
  revisionPolicy: { freeRevisionLimit: 3, revisionFeeAmount: 1000 },
  totalCharges: 56590,
  totalCredits: 1000,
  totalAmountDue: 55590,
  paymentsReceived: 1590,
  planPaymentsReceived: 0,
  remainingBalance: 54000,
  hasPaymentPlan: true,
};

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('FeeBreakdownCard', () => {
  it('shows the saved costing design fee as included, leaving charges and balance unchanged', () => {
    const result = text(renderToStaticMarkup(<FeeBreakdownCard summary={{
      ...baseSummary, designFee: { ...baseSummary.designFee, status: 'not_required', amount: 0 },
      designFeeCredit: 0, costingDesignFee: { amount: 1000 },
    }} />));
    expect(result).toContain('Shop Drawing (Included in Project Cost)');
    expect(result).toMatch(/Shop Drawing \(Included in Project Cost\).*₱1,000\.00/);
    expect(result.match(/Shop Drawing/g)).toHaveLength(1);
    expect(result).not.toContain('Design Fee');
    expect(result).toContain('Total Amount Due ₱55,590.00');
    expect(result).toContain('Remaining Balance ₱54,000.00');
    expect(result).not.toContain('Unpaid');
  });

  it('shows every fee line, the design fee credit, and the balance', () => {
    const html = text(renderToStaticMarkup(<FeeBreakdownCard summary={baseSummary} />));

    expect(html).toContain('Project Cost');
    expect(html).toContain('Shop Drawing Credit');
    expect(html).toContain('−₱1,000.00');
    expect(html).toContain('Ocular Fee');
    expect(html).toContain('Toll fees are shouldered by RMV.');
    expect(html).toContain('Total Amount Due ₱55,590.00');
    expect(html).toContain('Remaining Balance ₱54,000.00');
    expect(html).not.toContain('Ocular Fee Credit');
  });

  it('shows the ocular fee as free and hides the credit before any design fee is paid', () => {
    const html = text(renderToStaticMarkup(<FeeBreakdownCard summary={{
      ...baseSummary,
      projectCost: null,
      designFee: { ...baseSummary.designFee, status: 'pending', receiptNumber: null },
      designFeeCredit: 0,
      ocularFee: { ...baseSummary.ocularFee, applies: false, amount: 0, status: 'not_applicable', isWithinNCR: true },
    }} />));

    expect(html).toContain('Pending costing');
    expect(html).toContain('Included in costing');
    expect(html).not.toContain('Due before blueprint');
    expect(html).toContain('Free');
    expect(html).not.toContain('Design Fee Credit');
  });

  it('shows the ocular fee credit only when the policy deducts it', () => {
    const html = text(renderToStaticMarkup(<FeeBreakdownCard summary={{
      ...baseSummary,
      ocularFee: { ...baseSummary.ocularFee, treatment: 'credit' },
      ocularFeeCredit: 590,
    }} />));

    expect(html).toContain('Ocular Fee Credit');
    expect(html).toContain('−₱590.00');
  });

  it('shows the delivery fee as part of the project cost without changing the total', () => {
    const html = text(renderToStaticMarkup(<FeeBreakdownCard summary={{
      ...baseSummary,
      deliveryFee: { amount: 2550, label: 'Delivery / Mobilization (25 km · Truck ×1 trip)' },
    }} />));

    expect(html).toMatch(/Delivery \/ Mobilization \(25 km · Truck ×1 trip\) Included in the project cost\..* ₱2,550\.00/);
    expect(html).toContain('Included in the project cost');
    expect(html).toContain('Total Amount Due ₱55,590.00');
    expect(text(renderToStaticMarkup(<FeeBreakdownCard summary={baseSummary} />))).not.toContain('Delivery / Mobilization');
  });

  it('shows the installment surcharge and paid revision fees', () => {
    const html = text(renderToStaticMarkup(<FeeBreakdownCard summary={{
      ...baseSummary,
      projectCost: 50000,
      installmentSurcharge: 4900,
      revisionFees: { count: 1, amount: 1000, paid: 0, pending: 1000, items: [] },
    }} />));

    expect(html).toMatch(/Installment Surcharge .* ₱4,900.00/);
    expect(html).toContain('Revision Fees');
    expect(html).toContain('₱1,000.00 unpaid');
    expect(html).toContain('Non-refundable');
  });
});
