import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Blueprint } from '@/lib/types';
import { QuotationCostBreakdown } from './QuotationCostBreakdown';

type Quotation = NonNullable<Blueprint['quotation']>;
const text = (quotation?: Quotation) => renderToStaticMarkup(
  <QuotationCostBreakdown quotation={quotation} isDark />,
).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('saved quotation breakdown', () => {
  it('shows item quantities and saved row totals, with the design fee once', () => {
    const result = text({ total: 5500, subtotal: 5500, lineItems: [
      { label: 'Stainless tubes', quantity: 3, materials: 1000, labor: 500, amount: 4500 },
      { label: 'Design Fee (Layout & Blueprint)', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
    ] });
    expect(result).toContain('Stainless tubes 3 ₱4,500.00');
    expect(result).toContain('Design Fee (Layout &amp; Blueprint) 1 ₱1,000.00');
    expect(result.match(/Design Fee/g)).toHaveLength(1);
    expect(result).toContain('Subtotal ₱5,500.00');
  });

  it('shows extra fees and discount without multiplying stored amounts again', () => {
    const result = text({ total: 5400, subtotal: 5700, fees: 200, discount: 300, lineItems: [
      { label: 'Gate', quantity: 2, materials: 2500, labor: 250, amount: 5500 },
    ] });
    expect(result).toContain('Gate 2 ₱5,500.00');
    expect(result).toContain('Other fees 1 ₱200.00');
    expect(result).toContain('Subtotal ₱5,700.00');
    expect(result).toContain('Discount -₱300.00');
  });

  it('shows legacy categories including fees without duplicating delivery or aggregate costs', () => {
    const result = text({ total: 7000, subtotal: 7000, materials: 4000, fees: 500, internalCosts: {
      estimatedMaterials: 4000, fabricationWork: 2000, finishingPolishing: 0,
      installation: 0, deliveryMobilization: 500, overheadMisc: 0, markupProfit: 500,
    } });
    expect(result).toContain('Materials 1 ₱4,000.00');
    expect(result).toContain('Fabrication Work 1 ₱2,000.00');
    expect(result).toContain('Markup / Profit 1 ₱500.00');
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
    expect(result).not.toContain('Materials 1');
    expect(result).not.toContain('Internal draft notes');
  });

  it('supports old material/labor totals and does not invent missing items', () => {
    expect(text({ total: 3500, materials: 2000, labor: 1000, fees: 500 })).toContain('Subtotal ₱3,500.00');
    expect(text({ total: 3500 })).toContain('An itemized breakdown was not provided');
    expect(text(undefined)).toBe('');
  });
});
