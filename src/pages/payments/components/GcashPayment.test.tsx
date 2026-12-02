import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GcashContext } from '@/hooks/useGcash';

const { context } = vi.hoisted(() => ({ context: { data: null as unknown } }));

vi.mock('@/hooks/useGcash', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/useGcash')>(),
  useGcashContext: () => ({ data: context.data, isLoading: false, isError: false, refetch: vi.fn() }),
  useGcashSubmission: () => ({ mutateAsync: vi.fn() }),
  useGcashReferenceCheck: () => ({ status: 'idle', retry: vi.fn() }),
}));
vi.mock('@/hooks/useUploads', () => ({
  useAuthenticatedUrl: (key?: string | null) => ({ url: key ? `https://r2.example.test/${key}` : null, isLoading: false, error: false }),
  useGetUploadUrl: () => ({ mutateAsync: vi.fn() }),
  uploadFileToR2: vi.fn(),
  forgetSignedUrl: vi.fn(),
}));

import { GcashPayment } from './GcashPayment';
import { REFERENCE_REVIEW_REMINDER } from './gcash-receipt-form';

function gcashContext(overrides: Partial<GcashContext> = {}): GcashContext {
  return {
    reference: 'PRJ-2026-00125',
    amountRequired: 66000,
    paymentStatus: 'unpaid',
    merchant: 'RMV Stainless Steel Fabrication and Construction Services',
    settings: { accountName: 'RMV Stainless Steel', accountNumber: '09171234567', qrCodeKey: 'gcash-qr/rmv.png' },
    attempts: [],
    ...overrides,
  };
}

function render() {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <GcashPayment target={{ stageId: 'stage-1' }} />
    </QueryClientProvider>,
  );
}

const order = (html: string, markers: string[]) => markers.map((marker) => html.indexOf(marker));

beforeEach(() => {
  context.data = gcashContext();
});

describe('GcashPayment form (2026-12-01: receipt preview, OCR, live duplicate check)', () => {
  it('keeps upload, reference, reminder, duplicate status and Submit in task order', () => {
    const html = render();
    const positions = order(html, [
      'Your GCash receipt screenshot',
      'Upload receipt screenshot',
      'GCash Reference Number',
      REFERENCE_REVIEW_REMINDER,
      'id="gcash-reference-check"',
      '>Submit Payment for Verification</button>',
    ]);
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('labels the RMV QR code (where to pay) apart from the customer\'s own receipt', () => {
    const html = render();
    expect(html).toContain('RMV payment QR code (scan this to pay)');
    expect(html).toContain('Your GCash receipt screenshot');
    expect(html).toContain('(optional, up to 5 MB)');
    expect(html).toContain('accept="image/png,image/jpeg,image/webp"');
  });

  it('always shows the review reminder under the reference field, and keeps the field editable', () => {
    const html = render();
    expect(html).toContain(REFERENCE_REVIEW_REMINDER);
    expect(html).toMatch(/<input[^>]*id="gcash-reference"[^>]*>/);
    expect(html).not.toMatch(/<input[^>]*id="gcash-reference"[^>]*readonly/i);
    expect(html).toContain('aria-describedby="gcash-reference-reminder gcash-reference-check gcash-reference-help"');
  });

  it('explains the new steps (screenshot → read → check → submit → cashier verifies)', () => {
    const html = render();
    expect(html).toContain('take a screenshot of your GCash receipt');
    expect(html).toContain('We read the reference number for you');
    expect(html).toContain('Check that the reference number matches your receipt, or type it yourself');
    expect(html).toContain('The cashier verifies your payment before it counts as paid');
    expect(html).not.toContain('Copy your GCash reference number');
  });

  it('shows the saved receipt in the history, or "No receipt image attached." for a GCash attempt without one', () => {
    context.data = gcashContext({
      paymentStatus: 'rejected',
      attempts: [
        { _id: 'p2', method: 'gcash', amountPaid: 66000, paymentStatus: 'rejected', status: 'declined', createdAt: '2026-12-01T01:00:00.000Z', referenceNumber: '1234567890124', rejectionReason: 'Payment not found' },
        { _id: 'p1', method: 'gcash', amountPaid: 66000, paymentStatus: 'rejected', status: 'declined', createdAt: '2026-11-30T01:00:00.000Z', referenceNumber: '1234567890123', proofKey: 'payment-proofs/111111111111111111111111/receipt.jpg', rejectionReason: 'Incorrect amount' },
      ] as GcashContext['attempts'],
    });
    const html = render();
    expect(html).toContain('No receipt image attached.');
    // QA 2026-12-03: status beside the title; the QR starts level with the reference (before the
    // rejection on phones, on the right on wide screens); the rejection and retry on the left; history below.
    const sections = order(html, ['>Payment</h3>', 'Booking / Project Reference', 'Official RMV GCash payment QR code', 'Payment Verification Failed', 'Payment Verification History']);
    expect(sections.every((position) => position >= 0)).toBe(true);
    expect([...sections].sort((a, b) => a - b)).toEqual(sections);
    expect(html).toContain('Submit Payment Again');
    expect(html).not.toContain('id="gcash-reference"');
    expect(html).toContain('src="https://r2.example.test/payment-proofs/111111111111111111111111/receipt.jpg"');
    expect(html).toContain('aria-label="Enlarge Your GCash receipt"');
    expect(html).not.toContain('View Proof of Payment');
  });
});
