import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Blueprint } from '@/lib/types';
import { QuotationCostBreakdown } from './QuotationCostBreakdown';
import { previewQuotationFromRows } from './ReviewSendQuotationDialog';

type Quotation = NonNullable<Blueprint['quotation']>;
const text = (quotation?: Quotation) => renderToStaticMarkup(
  <QuotationCostBreakdown quotation={quotation} isDark />,
).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('saved costing, read only (same template as the engineer form, 2026-12-03)', () => {
  it('shows the fixed A. Materials, B. Fabrication, C. Installation and D. Others with Shop Drawing first in Others', () => {
    const result = text({ total: 9100, subtotal: 9100, lineItems: [
      { label: 'Tube 1x2 SS304', quantity: 3, materials: 1200, labor: 0, amount: 3600, group: 'Materials', unit: 'length' },
      { label: 'Base plate', quantity: 4, materials: 250, labor: 0, amount: 1000, group: 'Materials', unit: 'pcs' },
      { label: 'Welding and assembly', quantity: 1, materials: 2500, labor: 0, amount: 2500, group: 'Fabrication', unit: 'lot' },
      { label: 'Safety requirements', quantity: 1, materials: 1000, labor: 0, amount: 1000, group: 'Others', unit: 'lot' },
      { label: 'Shop Drawing', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
    ] });
    expect(result).toContain('A. Materials 2 ₱4,600.00 Description Qty Unit Unit Price Amount Description Tube 1x2 SS304 Qty 3 Unit length Unit Price ₱1,200.00 Amount ₱3,600.00');
    expect(result).toContain('B. Fabrication 1 ₱2,500.00');
    expect(result).toContain('C. Installation 0 ₱0.00 No items.');
    expect(result).toContain('D. Others 2 ₱2,000.00 Description Qty Unit Unit Price Amount Description Shop Drawing Qty 1 Unit lot Unit Price ₱1,000.00 Amount ₱1,000.00 Description Safety requirements');
    expect(result).toContain('Direct cost ₱8,100.00 Shop Drawing ₱1,000.00');
    expect(result).toContain('Grand Total VAT inclusive ₱9,100.00');
    // No Excel-style quotation header (removed 2026-12-03).
    expect(result).not.toContain('QUOTATION');
    expect(result).not.toContain('Quote No.');
    expect(result).not.toContain('Scope:');
  });

  it('puts older costing row names under the fixed costing rows and shows an older design fee as Shop Drawing', () => {
    const result = text({ total: 6100, subtotal: 6100, lineItems: [
      { label: 'Tube Material: SS304 tubular', quantity: 3, materials: 1200, labor: 0, amount: 3600, group: 'Materials (SS304, Brushed)', unit: 'length' },
      { label: 'Welding and assembly', quantity: 1, materials: 500, labor: 0, amount: 500, group: 'Fabrication Works', unit: 'lot' },
      { label: 'Permit', quantity: 1, materials: 1000, labor: 0, amount: 1000, group: 'General Requirements' },
      { label: 'Design Fee (Layout & Blueprint)', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
    ] });
    expect(result).toContain('A. Materials 1 ₱3,600.00');
    expect(result).toContain('B. Fabrication 1 ₱500.00');
    expect(result).toContain('D. Others 2 ₱2,000.00');
    expect(result).toContain('Description Shop Drawing Qty 1 Unit lot');
    expect(result).toContain('Description Permit Qty 1 Unit — Unit Price ₱1,000.00');
    expect(result).not.toContain('Design Fee (Layout');
    expect(result.match(/Shop Drawing/g)).toHaveLength(2); // the row and the summary line
  });

  it('shows extra fees and discount without multiplying stored amounts again', () => {
    const result = text({ total: 5400, subtotal: 5700, fees: 200, discount: 300, lineItems: [
      { label: 'Gate', quantity: 2, materials: 2500, labor: 250, amount: 5500 },
    ] });
    expect(result).toContain('Description Gate Qty 2 Unit — Unit Price ₱2,750.00 Amount ₱5,500.00');
    expect(result).toContain('Other fees ₱200.00');
    expect(result).toContain('Subtotal ₱5,700.00');
    expect(result).toContain('Discount -₱300.00');
    expect(result).toContain('Grand Total VAT inclusive ₱5,400.00');
  });

  it('shows legacy categories including fees without duplicating delivery or aggregate costs', () => {
    const result = text({ total: 7000, subtotal: 7000, materials: 4000, fees: 500, internalCosts: {
      estimatedMaterials: 4000, fabricationWork: 2000, finishingPolishing: 0,
      installation: 0, deliveryMobilization: 500, overheadMisc: 0, markupProfit: 500,
    } });
    expect(result).toContain('Description Materials Qty 1 Unit — Unit Price ₱4,000.00 Amount ₱4,000.00');
    expect(result).toContain('Description Fabrication Work Qty 1');
    expect(result).toContain('Description Markup / Profit Qty 1');
    expect(result.match(/Delivery \/ Mobilization/g)).toHaveLength(1);
    expect(result).not.toContain('Other fees');
    expect(result).toContain('Subtotal ₱7,000.00');
  });

  it('prefers published line items over derived internal categories', () => {
    const result = text({ total: 1000, lineItems: [
      { label: 'Design Fee', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
    ], internalCosts: {
      estimatedMaterials: 1000, fabricationWork: 0, finishingPolishing: 0,
      installation: 0, deliveryMobilization: 0, overheadMisc: 0, markupProfit: 0,
    }, engineerNotes: 'Internal draft notes' });
    expect(result).toContain('Design Fee');
    expect(result).not.toContain('Description Materials');
    expect(result).not.toContain('Internal draft notes');
  });

  it('supports old material/labor totals and does not invent missing items', () => {
    expect(text({ total: 3500, materials: 2000, labor: 1000, fees: 500 })).toContain('Subtotal ₱3,500.00');
    expect(text({ total: 3500 })).toContain('An itemized breakdown was not provided');
    expect(text(undefined)).toBe('');
  });
});

describe('previewQuotationFromRows (Review & Send preview)', () => {
  it('builds the costing the customer will see from the engineer rows, skipping blank ones', () => {
    const preview = previewQuotationFromRows([
      { material: 'Tube', quantity: '3', amount: '1200', group: 'Materials', unit: 'length' },
      { material: '', quantity: '1', amount: '', group: 'Fabrication' },
      { material: 'Shop Drawing', amount: '1000' },
    ], { validityDays: '30', estimatedDuration: '2 weeks' });
    expect(preview).toEqual({
      lineItems: [
        { label: 'Tube', quantity: 3, materials: 1200, labor: 0, amount: 3600, group: 'Materials', unit: 'length' },
        { label: 'Shop Drawing', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
      ],
      subtotal: 4600, total: 4600, validityDays: 30, estimatedDuration: '2 weeks',
    });
    const result = text(preview);
    expect(result).toContain('A. Materials 1 ₱3,600.00');
    expect(result).toContain('B. Fabrication 0 ₱0.00 No items.');
    expect(result).toContain('D. Others 1 ₱1,000.00');
  });
});
