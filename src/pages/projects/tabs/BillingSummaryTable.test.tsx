import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Blueprint } from '@/lib/types';
import { BillingSummaryTable } from './BillingSummaryTable';

type Quotation = NonNullable<Blueprint['quotation']>;
const text = (quotation?: Quotation) => renderToStaticMarkup(
  <BillingSummaryTable quotation={quotation} isDark />,
).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const quotation: Quotation = { total: 9100, subtotal: 9100, lineItems: [
  { label: 'Tube 1x2 SS304', quantity: 3, materials: 1200, labor: 0, amount: 3600, group: 'Materials', unit: 'length' },
  { label: 'Base plate', quantity: 4, materials: 250, labor: 0, amount: 1000, group: 'Materials', unit: 'pcs' },
  { label: 'Welding and assembly', quantity: 1, materials: 2500, labor: 0, amount: 2500, group: 'Fabrication', unit: 'lot' },
  { label: 'Safety requirements', quantity: 1, materials: 1000, labor: 0, amount: 1000, group: 'Others', unit: 'lot' },
  { label: 'Shop Drawing', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
] };

describe("customer's billing summary table (2026-12-03)", () => {
  it('lists the items under the costing rows with continuous numbers, Shop Drawing first in Others, then the totals', () => {
    const result = text(quotation);
    expect(result).toContain('No. Description Qty Unit Unit Price Amount');
    expect(result).toContain('A. MATERIALS 1 Tube 1x2 SS304 3 length ₱1,200.00 ₱3,600.00 2 Base plate 4 pcs ₱250.00 ₱1,000.00');
    expect(result).toContain('B. FABRICATION 3 Welding and assembly 1 lot ₱2,500.00 ₱2,500.00');
    expect(result).toContain('D. OTHERS 4 Shop Drawing 1 lot ₱1,000.00 ₱1,000.00 5 Safety requirements 1 lot');
    // A costing row with no items is left out.
    expect(result).not.toContain('INSTALLATION');
    expect(result).toContain('Subtotal ₱9,100.00 VAT 12% (included) ₱975.00 TOTAL ₱9,100.00 VAT inclusive');
    expect(result).not.toContain('Discount');
  });

  it('shows only the billing summary: no quotation title, client details or signatures', () => {
    const result = text(quotation);
    for (const header of ['QUOTATION', 'RMV STAINLESS', 'Client', 'Quote No.', 'Valid until', 'Terms', 'Scope', 'Conforme', 'Prepared']) {
      expect(result).not.toContain(header);
    }
  });

  it('adds the delivery fee as a line in Others and shows a discount when there is one', () => {
    const result = text({ total: 4500, subtotal: 5000, discount: 500, fees: 1000, lineItems: [
      { label: 'Gate', quantity: 1, materials: 4000, labor: 0, amount: 4000, group: 'Materials', unit: 'set' },
    ] });
    expect(result).toContain('D. OTHERS 2 Other fees 1 lot ₱1,000.00 ₱1,000.00');
    expect(result).toContain('Subtotal ₱5,000.00 Discount -₱500.00');
    expect(result).toContain('TOTAL ₱4,500.00');
  });

  it('says when there is nothing to itemize', () => {
    expect(text({ total: 0 })).toBe('An itemized breakdown was not provided for this quotation.');
    expect(text(undefined)).toBe('');
  });
});
