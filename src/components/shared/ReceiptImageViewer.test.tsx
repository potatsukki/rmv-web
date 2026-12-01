import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { signed } = vi.hoisted(() => ({ signed: { url: null as string | null, isLoading: false, error: false } }));
vi.mock('@/hooks/useUploads', () => ({
  useAuthenticatedUrl: () => signed,
  forgetSignedUrl: vi.fn(),
}));

import { NO_RECEIPT_IMAGE_TEXT, receiptImageWidth, SavedReceipt } from './ReceiptImageViewer';

beforeEach(() => {
  signed.url = null;
  signed.isLoading = false;
  signed.error = false;
});

describe('SavedReceipt (customer history, Payment Details, Cashier and Admin GCash details)', () => {
  it('says "No receipt image attached." for a GCash payment without a screenshot', () => {
    expect(renderToStaticMarkup(<SavedReceipt fileKey={undefined} label="Customer's GCash receipt" />)).toContain(NO_RECEIPT_IMAGE_TEXT);
    expect(NO_RECEIPT_IMAGE_TEXT).toBe('No receipt image attached.');
  });

  it('shows the saved receipt image as a button that enlarges it', () => {
    signed.url = 'https://r2.example.test/signed/receipt.jpg';
    const html = renderToStaticMarkup(<SavedReceipt fileKey="payment-proofs/111111111111111111111111/receipt.jpg" label="Customer's GCash receipt" />);
    expect(html).toContain('src="https://r2.example.test/signed/receipt.jpg"');
    expect(html).toContain('alt="Customer&#x27;s GCash receipt"');
    expect(html).toContain('aria-label="Enlarge Customer&#x27;s GCash receipt"');
    expect(html).toContain('object-contain');
  });

  it('shows loading, then a clear error with Retry (not "close and reopen")', () => {
    signed.isLoading = true;
    expect(renderToStaticMarkup(<SavedReceipt fileKey="payment-proofs/x/receipt.jpg" label="Your GCash receipt" />)).toContain('Loading receipt image…');
    signed.isLoading = false;
    signed.error = true;
    const html = renderToStaticMarkup(<SavedReceipt fileKey="payment-proofs/x/receipt.jpg" label="Your GCash receipt" />);
    expect(html).toContain('The receipt image could not be loaded.');
    expect(html).toContain('>Retry</button>');
  });
});

describe('receiptImageWidth (zoom viewer)', () => {
  it('fits the whole receipt at 100% (no cropping) and scales from there', () => {
    const phone = { width: 720, height: 1600 };
    const frame = { width: 900, height: 600 };
    expect(receiptImageWidth(phone, frame, 1)).toBe(270); // height-limited: 720 × 600/1600
    expect(receiptImageWidth(phone, frame, 2)).toBe(540);
    expect(receiptImageWidth({ width: 2000, height: 500 }, frame, 1)).toBe(900); // width-limited
    expect(receiptImageWidth({ width: 0, height: 0 }, frame, 1)).toBeNull();
  });
});
