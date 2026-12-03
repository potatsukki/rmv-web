import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Blueprint, Project, QuotationDeliveryFee } from '@/lib/types';
import { QuotationDocument, quotationDocumentDetails, type QuotationDocumentDetails } from './QuotationDocument';
import { previewQuotationFromRows } from './ReviewSendQuotationDialog';

type Quotation = NonNullable<Blueprint['quotation']>;
const text = (quotation: Quotation | undefined, details: QuotationDocumentDetails = {}) => renderToStaticMarkup(
  <QuotationDocument quotation={quotation} details={details} isDark />,
).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const deliveryFee: QuotationDeliveryFee = {
  haulingTrips: 0, haulingTripCost: 0, hauling: 0, crewDays: 0, crewTripCost: 0, crew: 0, amount: 1500, ratesSnapshot: [],
};

const project = {
  title: 'Stair Railing', projectNumber: 'PRJ-2026-00120', siteAddress: '123 Project Street, Quezon City',
  customerId: { _id: 'c1', firstName: 'Juan', lastName: 'Dela Cruz', phone: '09171234567' },
} as Pick<Project, 'title' | 'projectNumber' | 'siteAddress' | 'customerId'>;
const sent = {
  version: 2, quotationSentAt: '2026-12-03T02:00:00Z', createdAt: '2026-12-01T02:00:00Z',
  uploadedBy: { _id: 'e1', firstName: 'Ana', lastName: 'Reyes' },
} as Pick<Blueprint, 'version' | 'quotationSentAt' | 'quotationReviewedAt' | 'createdAt' | 'uploadedBy'>;

describe('QuotationDocument (rmvcos.xlsx layout, QA #8 2026-12-03)', () => {
  it('lays out the header like the official receipt, with the client and quotation details', () => {
    const result = text({ total: 1000, lineItems: [{ label: 'Gate', quantity: 1, materials: 1000, labor: 0, amount: 1000 }], validityDays: 15 },
      quotationDocumentDetails(project, sent, { itemLabel: 'Main stairs' }));
    expect(result).toContain('RMV STAINLESS STEEL FABRICATION BIR Village, Novaliches, Quezon City, Metro Manila 1118');
    expect(result).toContain('QUOTATION');
    expect(result).toContain('Client: Juan Dela Cruz Project: Stair Railing — Main stairs Location: 123 Project Street, Quezon City Contact No.: 09171234567');
    expect(result).toContain('Quote No.: PRJ-2026-00120-V2 Date: Dec 3, 2026 Valid until: Dec 18, 2026');
    expect(result).toContain('Terms: Full payment or installment (chosen after approval)');
    expect(result).toContain('Prepared, reviewed &amp; approved by: Ana Reyes Engineer / Estimator · Dec 3, 2026');
    expect(result).toContain('Conforme: Juan Dela Cruz Client');
  });

  it('letters each costing row, numbers the items straight through, and puts Shop Drawing and delivery under OTHERS', () => {
    const result = text({ total: 9600, subtotal: 9600, fees: 1500, deliveryFee, lineItems: [
      { label: 'Tube 1x2 SS304', quantity: 3, materials: 1200, labor: 0, amount: 3600, group: 'Materials', unit: 'length' },
      { label: 'Base plate', quantity: 4, materials: 250, labor: 0, amount: 1000, group: 'Materials', unit: 'pcs' },
      { label: 'Welding and assembly', quantity: 1, materials: 2500, labor: 0, amount: 2500, group: 'Fabrication Works', unit: 'lot' },
      { label: 'Design Fee (Layout & Blueprint)', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
    ] });
    expect(result).toContain('No. Description Qty Unit Unit Price Amount');
    expect(result).toContain('A. MATERIALS 1 Tube 1x2 SS304 3 length ₱1,200.00 ₱3,600.00 2 Base plate 4 pcs ₱250.00 ₱1,000.00');
    expect(result).toContain('B. FABRICATION WORKS 3 Welding and assembly 1 lot ₱2,500.00 ₱2,500.00');
    expect(result).toContain('C. OTHERS 4 Shop Drawing 1 lot ₱1,000.00 ₱1,000.00 5 Transport / Delivery 1 trip ₱1,500.00 ₱1,500.00');
    expect(result).not.toContain('Design Fee');
  });

  it('shows VAT as included (never added), and the discount when there is one', () => {
    const result = text({ total: 5300, subtotal: 5600, discount: 300, lineItems: [
      { label: 'Gate', quantity: 2, materials: 2800, labor: 0, amount: 5600 },
    ] });
    expect(result).toContain('Subtotal ₱5,600.00 Discount -₱300.00 VAT 12% (included) ₱567.86 TOTAL ₱5,300.00 VAT inclusive');
  });

  it('numbers the preview one version up and fills the date with today', () => {
    const details = quotationDocumentDetails(project, sent, { preview: true, preparedBy: 'Ana Reyes' });
    expect(details.quoteNo).toBe('PRJ-2026-00120-V3');
    expect(details.date).toBeInstanceOf(Date);
    expect(quotationDocumentDetails(project, null, { preview: true }).quoteNo).toBe('PRJ-2026-00120-V1');
  });

  it('shows the customer when the payment plan was chosen, and nothing without a quotation', () => {
    expect(text({ total: 100, lineItems: [{ label: 'Gate', quantity: 1, materials: 100, labor: 0, amount: 100 }] },
      quotationDocumentDetails(project, sent, { conformeNote: 'Payment plan chosen Dec 4, 2026' })))
      .toContain('Conforme: Juan Dela Cruz Payment plan chosen Dec 4, 2026');
    expect(text(undefined)).toBe('');
    expect(text({ total: 3500 })).toContain('An itemized breakdown was not provided for this quotation.');
  });
});

describe('previewQuotationFromRows (Review & Send preview)', () => {
  it('builds the quotation the customer will see from the engineer rows, skipping blank ones', () => {
    const preview = previewQuotationFromRows([
      { material: 'Tube', quantity: '3', amount: '1200', group: 'Materials', unit: 'length', groupId: 'g-1' },
      { material: '', quantity: '1', amount: '', group: 'Materials' },
      { material: 'Shop Drawing', amount: '1000' },
    ], { validityDays: '30', estimatedDuration: '2 weeks' });
    expect(preview).toEqual({
      lineItems: [
        { label: 'Tube', quantity: 3, materials: 1200, labor: 0, amount: 3600, group: 'Materials', unit: 'length' },
        { label: 'Shop Drawing', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
      ],
      subtotal: 4600, total: 4600, validityDays: 30, estimatedDuration: '2 weeks',
    });
    expect(text(preview)).toContain('A. MATERIALS 1 Tube 3 length ₱1,200.00 ₱3,600.00 B. OTHERS 2 Shop Drawing 1 lot ₱1,000.00 ₱1,000.00');
  });
});
