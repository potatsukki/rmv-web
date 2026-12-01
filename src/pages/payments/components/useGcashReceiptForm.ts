import { useCallback, useEffect, useReducer, useState } from 'react';
import { readGcashReceiptReference } from '@/lib/gcash-receipt-ocr';
import { useGcashReferenceCheck } from '@/hooks/useGcash';
import {
  gcashSubmitBlockReason,
  initialReceiptFormState,
  receiptFormReducer,
} from './gcash-receipt-form';

/**
 * A temporary browser URL for previewing the chosen screenshot. It is created and revoked inside
 * one effect, so it is cleaned up on Replace, Remove, closing the payment window and unmount
 * (also under React StrictMode). Saved receipts never use it.
 */
function usePreviewUrl(file: File | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return undefined;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url;
}

/**
 * The customer's GCash receipt screenshot, its OCR run, the reference number, and the live
 * duplicate check, together with whether Submit must wait (2026-12-01).
 */
export function useGcashReceiptForm({ enabled }: { enabled: boolean }) {
  const [state, dispatch] = useReducer(receiptFormReducer, initialReceiptFormState);
  const previewUrl = usePreviewUrl(state.file);
  const reading = enabled && state.ocrStatus === 'processing';

  // One OCR run per image. Replace, Remove, switching to QR Ph, closing the window or unmounting
  // aborts it (the OCR worker is terminated) and its result is never applied.
  useEffect(() => {
    if (!reading || !state.file) return undefined;
    const controller = new AbortController();
    const run = state.ocrRun;
    void readGcashReceiptReference(state.file, { signal: controller.signal }).then((outcome) => {
      if (!controller.signal.aborted) dispatch({ type: 'ocr_resolved', run, outcome });
    });
    return () => controller.abort();
  }, [reading, state.file, state.ocrRun]);

  const check = useGcashReferenceCheck(state.reference, { enabled, autoFillCount: state.autoFillCount });

  return {
    state,
    previewUrl,
    check,
    blockReason: enabled ? gcashSubmitBlockReason(state, check.status) : null,
    selectFile: useCallback((file: File) => dispatch({ type: 'file_selected', file }), []),
    removeFile: useCallback(() => dispatch({ type: 'file_removed' }), []),
    previewFailed: useCallback(() => dispatch({ type: 'preview_failed' }), []),
    editReference: useCallback((value: string) => dispatch({ type: 'reference_edited', value }), []),
    applyDetectedNumber: useCallback(() => dispatch({ type: 'use_detected' }), []),
    reset: useCallback(() => dispatch({ type: 'reset' }), []),
  };
}

export type GcashReceiptForm = ReturnType<typeof useGcashReceiptForm>;
