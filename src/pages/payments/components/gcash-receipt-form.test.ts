import { describe, expect, it } from 'vitest';
import {
  detectedNumberToOffer,
  GCASH_REFERENCE_INPUT_MAX_LENGTH,
  gcashReferenceInput,
  gcashSubmitBlockReason,
  initialReceiptFormState,
  ocrMayStillChangeReference,
  RECEIPT_FILE_ERROR,
  RECEIPT_MAX_BYTES,
  receiptFormReducer,
  REFERENCE_CHECK_MESSAGES,
  type ReceiptFormAction,
  type ReceiptFormState,
} from './gcash-receipt-form';

const image = (name: string, type = 'image/png', size = 200_000) => ({ name, type, size }) as File;
const run = (actions: ReceiptFormAction[], from: ReceiptFormState = initialReceiptFormState) => actions.reduce(receiptFormReducer, from);
const found = (reference: string) => ({ status: 'found' as const, reference });

describe('GCash receipt form: uploads', () => {
  it('shows the preview and starts reading at once for a valid screenshot', () => {
    const state = run([{ type: 'file_selected', file: image('receipt.png') }]);
    expect(state).toMatchObject({ file: { name: 'receipt.png' }, fileError: null, ocrStatus: 'processing', ocrRun: 1 });
  });

  it('refuses a wrong type or an oversized file and keeps the current receipt', () => {
    const first = run([{ type: 'file_selected', file: image('receipt.png') }]);
    const gif = receiptFormReducer(first, { type: 'file_selected', file: image('anim.gif', 'image/gif') });
    expect(gif).toMatchObject({ fileError: RECEIPT_FILE_ERROR, file: { name: 'receipt.png' }, ocrRun: 1 });
    const big = receiptFormReducer(initialReceiptFormState, { type: 'file_selected', file: image('big.png', 'image/png', RECEIPT_MAX_BYTES + 1) });
    expect(big).toMatchObject({ fileError: RECEIPT_FILE_ERROR, file: null, ocrStatus: 'idle' });
  });
});

describe('GCash reference input (QA #9, 2026-12-03: 13 numbers only)', () => {
  it('keeps digits only and never more than 13, typed or pasted', () => {
    expect(GCASH_REFERENCE_INPUT_MAX_LENGTH).toBe(13);
    expect(gcashReferenceInput('1234 5678 90123 456789')).toBe('1234567890123');
    expect(gcashReferenceInput('Ref No. 98ab76-54 32 1098 7654 3210 9876 5432 1098 7654')).toBe('9876543210987');
    expect(gcashReferenceInput('12345')).toBe('12345');
  });

  it('caps the typed reference in the form at 13 digits', () => {
    const typed = receiptFormReducer(initialReceiptFormState, { type: 'reference_edited', value: '1'.repeat(40) });
    expect(typed.reference).toBe('1'.repeat(13));
    expect(receiptFormReducer(initialReceiptFormState, { type: 'reference_edited', value: 'abc12def' }).reference).toBe('12');
  });
});

describe('GCash receipt form: OCR results', () => {
  it('fills the empty field with the detected number (editable, checked at once)', () => {
    const state = run([{ type: 'file_selected', file: image('a.png') }, { type: 'ocr_resolved', run: 1, outcome: found('1234567890123') }]);
    expect(state).toMatchObject({ ocrStatus: 'found', reference: '1234567890123', referenceSource: 'ocr', autoFillCount: 1 });
    expect(receiptFormReducer(state, { type: 'reference_edited', value: '1234567890124' })).toMatchObject({ reference: '1234567890124', referenceSource: 'manual' });
  });

  it('never lets an older image put its number in the form (quick Replace)', () => {
    const state = run([
      { type: 'file_selected', file: image('a.png') },
      { type: 'file_selected', file: image('b.png') },
      { type: 'ocr_resolved', run: 1, outcome: found('1111111111111') },
    ]);
    expect(state).toMatchObject({ ocrStatus: 'processing', reference: '', ocrRun: 2 });
    expect(receiptFormReducer(state, { type: 'ocr_resolved', run: 2, outcome: found('2222222222222') })).toMatchObject({ reference: '2222222222222' });
  });

  it('does not overwrite what the customer typed while OCR was reading, and offers the detected number instead', () => {
    const typing = run([{ type: 'file_selected', file: image('a.png') }, { type: 'reference_edited', value: '9999 999 999999' }]);
    expect(typing.reference).toBe('9999999999999');
    expect(ocrMayStillChangeReference(typing)).toBe(false);
    const done = receiptFormReducer(typing, { type: 'ocr_resolved', run: 1, outcome: found('1234567890123') });
    expect(done).toMatchObject({ reference: '9999999999999', referenceSource: 'manual', detected: '1234567890123', ocrStatus: 'found' });
    expect(detectedNumberToOffer(done)).toBe('1234567890123');
    expect(receiptFormReducer(done, { type: 'use_detected' })).toMatchObject({ reference: '1234567890123', referenceSource: 'ocr', autoFillCount: 1 });
  });

  it('treats clearing the field during OCR as an edit too', () => {
    const cleared = run([
      { type: 'reference_edited', value: '1' },
      { type: 'file_selected', file: image('a.png') },
      { type: 'reference_edited', value: '' },
      { type: 'ocr_resolved', run: 1, outcome: found('1234567890123') },
    ]);
    expect(cleared).toMatchObject({ reference: '', detected: '1234567890123' });
  });

  it('keeps a number typed before the upload', () => {
    const state = run([
      { type: 'reference_edited', value: '5555555555555' },
      { type: 'file_selected', file: image('a.png') },
      { type: 'ocr_resolved', run: 1, outcome: found('1234567890123') },
    ]);
    expect(state.reference).toBe('5555555555555');
  });

  it('shows "not detected" / "unable to read" without touching the field', () => {
    const notFound = run([{ type: 'file_selected', file: image('a.png') }, { type: 'ocr_resolved', run: 1, outcome: { status: 'not_found' } }]);
    expect(notFound).toMatchObject({ ocrStatus: 'not_found', reference: '' });
    const failed = run([{ type: 'file_selected', file: image('a.png') }, { type: 'ocr_resolved', run: 1, outcome: { status: 'failed' } }]);
    expect(failed).toMatchObject({ ocrStatus: 'failed', reference: '' });
  });
});

describe('GCash receipt form: Replace and Remove', () => {
  it('Replace drops the number read from the old image and reads the new one', () => {
    const state = run([
      { type: 'file_selected', file: image('a.png') },
      { type: 'ocr_resolved', run: 1, outcome: found('1111111111111') },
      { type: 'file_selected', file: image('b.png') },
    ]);
    expect(state).toMatchObject({ file: { name: 'b.png' }, reference: '', referenceSource: 'empty', ocrStatus: 'processing', ocrRun: 2 });
  });

  it('Remove clears the preview, the OCR status and a read number, and ignores a late result', () => {
    const removed = run([
      { type: 'file_selected', file: image('a.png') },
      { type: 'ocr_resolved', run: 1, outcome: found('1111111111111') },
      { type: 'file_removed' },
    ]);
    expect(removed).toMatchObject({ file: null, ocrStatus: 'idle', detected: null, reference: '', referenceSource: 'empty' });
    const removedWhileReading = run([{ type: 'file_selected', file: image('a.png') }, { type: 'file_removed' }]);
    expect(receiptFormReducer(removedWhileReading, { type: 'ocr_resolved', run: 1, outcome: found('1111111111111') })).toBe(removedWhileReading);
  });

  it('Remove keeps a number the customer typed or corrected', () => {
    const corrected = run([
      { type: 'file_selected', file: image('a.png') },
      { type: 'ocr_resolved', run: 1, outcome: found('1111111111111') },
      { type: 'reference_edited', value: '1111111111112' },
      { type: 'file_removed' },
    ]);
    expect(corrected).toMatchObject({ file: null, reference: '1111111111112', referenceSource: 'manual' });
  });

  it('an image the browser cannot show stops OCR and blocks Submit until replaced or removed', () => {
    const broken = run([{ type: 'file_selected', file: image('a.png') }, { type: 'preview_failed' }]);
    expect(broken).toMatchObject({ previewFailed: true, ocrStatus: 'failed', ocrRun: 2 });
    expect(receiptFormReducer(broken, { type: 'ocr_resolved', run: 1, outcome: found('1111111111111') })).toBe(broken);
    expect(gcashSubmitBlockReason({ ...broken, reference: '1234567890123' }, 'available')).toMatch(/Replace or remove/);
    expect(receiptFormReducer(broken, { type: 'file_removed' }).previewFailed).toBe(false);
  });

  it('reset clears everything after a successful submission and ignores a late result', () => {
    const before = run([{ type: 'file_selected', file: image('a.png') }]);
    const reset = receiptFormReducer(before, { type: 'reset' });
    expect(reset).toMatchObject({ file: null, reference: '', ocrStatus: 'idle', ocrRun: 2 });
  });
});

describe('gcashSubmitBlockReason', () => {
  const valid = { ...initialReceiptFormState, reference: '1234567890123', referenceSource: 'manual' as const };

  it('waits while OCR may still fill the field', () => {
    const reading = run([{ type: 'file_selected', file: image('a.png') }]);
    expect(gcashSubmitBlockReason(reading, 'idle')).toMatch(/Please wait/);
  });

  it('waits for the duplicate check and blocks a duplicate or an unresolved check error', () => {
    expect(gcashSubmitBlockReason(valid, 'checking')).toBe(REFERENCE_CHECK_MESSAGES.checking);
    expect(gcashSubmitBlockReason(valid, 'duplicate')).toBe(REFERENCE_CHECK_MESSAGES.duplicate);
    expect(gcashSubmitBlockReason(valid, 'error')).toBe(REFERENCE_CHECK_MESSAGES.error);
    expect(gcashSubmitBlockReason(valid, 'available')).toBeNull();
  });

  it('leaves an incomplete number to the existing "Enter the 13-digit…" message on submit', () => {
    expect(gcashSubmitBlockReason({ ...valid, reference: '123' }, 'idle')).toBeNull();
  });
});
