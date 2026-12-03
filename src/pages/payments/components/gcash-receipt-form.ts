/**
 * State of the customer's GCash receipt + reference number fields (2026-12-01): the uploaded
 * screenshot, the OCR run on it, and the reference number the customer submits.
 * Pure, so the async rules can be tested without a browser:
 * - an OCR result is used only for the image (run) it was started for;
 * - OCR never overwrites a number the customer typed or corrected;
 * - replacing or removing the image drops a number that was read from the old image,
 *   but keeps a number the customer typed.
 */
import { isValidGcashReference, normalizeGcashReference } from '@/lib/gcash-reference';
import type { ReceiptOcrOutcome } from '@/lib/gcash-receipt-ocr';

export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;
export const RECEIPT_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const RECEIPT_FILE_ERROR = 'Use a PNG, JPEG, or WebP screenshot up to 5 MB';
// A GCash reference is 13 digits: the field takes digits only, at most 13 (QA #9, 2026-12-03).
export const GCASH_REFERENCE_INPUT_MAX_LENGTH = 13;

/** Digits only, at most 13: spaces, letters and symbols typed or pasted are dropped. */
export function gcashReferenceInput(value: string) {
  return normalizeGcashReference(value).replace(/\D/g, '').slice(0, GCASH_REFERENCE_INPUT_MAX_LENGTH);
}

export type ReceiptOcrStatus = 'idle' | 'processing' | 'found' | 'not_found' | 'failed';
export type ReferenceSource = 'empty' | 'manual' | 'ocr';
export type ReferenceCheckStatus = 'idle' | 'checking' | 'available' | 'duplicate' | 'error';

export const OCR_STATUS_MESSAGES: Record<Exclude<ReceiptOcrStatus, 'idle'>, string> = {
  processing: 'Reading reference number…',
  found: 'Reference number detected. Please check before submitting.',
  not_found: 'Reference number could not be detected. Please enter it manually.',
  failed: 'Unable to read the screenshot. Please enter the reference number manually.',
};

export const REFERENCE_CHECK_MESSAGES: Record<Exclude<ReferenceCheckStatus, 'idle'>, string> = {
  checking: 'Checking reference number…',
  duplicate: 'This reference number has already been used. Please check your receipt.',
  available: 'This reference number has not been used. Please review before submitting.',
  error: 'Unable to check the reference number. Please try again.',
};

export const REFERENCE_REVIEW_REMINDER = 'Please make sure this matches the reference number on your GCash receipt. Automatic scanning may read some digits incorrectly. You can edit this field before submitting.';
// OCR reads app screenshots only; a phone photo of a screen is not read (2026-12-03).
export const RECEIPT_SCREENSHOT_TIP = 'Tip: Upload a screenshot from your GCash app, not a photo of your screen. Photos can\'t be read.';

export interface ReceiptFormState {
  file: File | null;
  fileError: string | null;
  previewFailed: boolean;
  ocrStatus: ReceiptOcrStatus;
  /** Grows with every new image, removal or reset; a result from an older run is ignored. */
  ocrRun: number;
  /** The number OCR read on the current image (also when the customer's own number was kept). */
  detected: string | null;
  /** Digits only: spaces are dropped as the customer types or pastes ("9046 938 268510"). */
  reference: string;
  referenceSource: ReferenceSource;
  /** The OCR run during which the customer last edited the field; OCR then leaves the field alone. */
  editedDuringRun: number | null;
  /** Grows whenever OCR fills the field, so the duplicate check runs at once (no typing debounce). */
  autoFillCount: number;
}

export const initialReceiptFormState: ReceiptFormState = {
  file: null,
  fileError: null,
  previewFailed: false,
  ocrStatus: 'idle',
  ocrRun: 0,
  detected: null,
  reference: '',
  referenceSource: 'empty',
  editedDuringRun: null,
  autoFillCount: 0,
};

export type ReceiptFormAction =
  | { type: 'file_selected'; file: File }
  | { type: 'file_removed' }
  | { type: 'preview_failed' }
  | { type: 'ocr_resolved'; run: number; outcome: ReceiptOcrOutcome }
  | { type: 'reference_edited'; value: string }
  | { type: 'use_detected' }
  | { type: 'reset' };

export function receiptFileError(file: Pick<File, 'type' | 'size'>) {
  return RECEIPT_TYPES.includes(file.type) && file.size <= RECEIPT_MAX_BYTES ? null : RECEIPT_FILE_ERROR;
}

/** A number read from the image that is about to be replaced or removed no longer belongs to the form. */
function dropReadNumber(state: ReceiptFormState): Partial<ReceiptFormState> {
  return state.referenceSource === 'ocr' ? { reference: '', referenceSource: 'empty' } : {};
}

export function receiptFormReducer(state: ReceiptFormState, action: ReceiptFormAction): ReceiptFormState {
  switch (action.type) {
    case 'file_selected': {
      const fileError = receiptFileError(action.file);
      // An invalid file is refused; the current receipt (if any) stays as it was.
      if (fileError) return { ...state, fileError };
      return {
        ...state,
        ...dropReadNumber(state),
        file: action.file,
        fileError: null,
        previewFailed: false,
        ocrStatus: 'processing',
        ocrRun: state.ocrRun + 1,
        detected: null,
      };
    }
    case 'file_removed':
      return {
        ...state,
        ...dropReadNumber(state),
        file: null,
        fileError: null,
        previewFailed: false,
        ocrStatus: 'idle',
        ocrRun: state.ocrRun + 1,
        detected: null,
      };
    case 'preview_failed': {
      if (!state.file) return state;
      const reading = state.ocrStatus === 'processing';
      // The browser cannot show this image, so OCR stops and the customer types the number.
      return { ...state, previewFailed: true, ...(reading ? { ocrStatus: 'failed', ocrRun: state.ocrRun + 1 } : {}) };
    }
    case 'ocr_resolved': {
      if (action.run !== state.ocrRun || state.ocrStatus !== 'processing' || action.outcome.status === 'cancelled') return state;
      if (action.outcome.status !== 'found') return { ...state, ocrStatus: action.outcome.status, detected: null };
      const detected = action.outcome.reference;
      const customerTyped = state.referenceSource === 'manual' || state.editedDuringRun === state.ocrRun;
      if (customerTyped) return { ...state, ocrStatus: 'found', detected };
      return { ...state, ocrStatus: 'found', detected, reference: detected, referenceSource: 'ocr', autoFillCount: state.autoFillCount + 1 };
    }
    case 'reference_edited': {
      const reference = gcashReferenceInput(action.value);
      return {
        ...state,
        reference,
        referenceSource: reference ? 'manual' : 'empty',
        editedDuringRun: state.ocrStatus === 'processing' ? state.ocrRun : state.editedDuringRun,
      };
    }
    case 'use_detected':
      if (!state.detected) return state;
      return { ...state, reference: state.detected, referenceSource: 'ocr', autoFillCount: state.autoFillCount + 1 };
    case 'reset':
      return { ...initialReceiptFormState, ocrRun: state.ocrRun + 1 };
    default:
      return state;
  }
}

/** OCR is still reading and may still fill the field (the customer has not typed meanwhile). */
export function ocrMayStillChangeReference(state: ReceiptFormState) {
  return state.ocrStatus === 'processing' && state.referenceSource !== 'manual' && state.editedDuringRun !== state.ocrRun;
}

/** The detected number differs from the one the customer kept: offer it, never apply it silently. */
export function detectedNumberToOffer(state: ReceiptFormState) {
  return state.ocrStatus === 'found' && state.detected && state.detected !== state.reference ? state.detected : null;
}

/**
 * Why "Submit Payment for Verification" is disabled right now, or null. A number that is not
 * 13 digits keeps the existing behavior: the submit shows "Enter the 13-digit GCash reference number".
 */
export function gcashSubmitBlockReason(state: ReceiptFormState, check: ReferenceCheckStatus): string | null {
  if (state.previewFailed) return 'Replace or remove the receipt image that could not be displayed.';
  if (ocrMayStillChangeReference(state)) return 'Please wait while the reference number is read from your screenshot, or type it yourself.';
  if (!isValidGcashReference(state.reference)) return null;
  if (check === 'checking') return REFERENCE_CHECK_MESSAGES.checking;
  if (check === 'duplicate') return REFERENCE_CHECK_MESSAGES.duplicate;
  if (check === 'error') return REFERENCE_CHECK_MESSAGES.error;
  return null;
}
