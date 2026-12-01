/**
 * Self-hosted Tesseract.js files for reading GCash receipts in the browser (2026-12-01).
 * They are bundled by Vite and served by RMV itself: no CDN, no external OCR service, no API key.
 * This module is imported only from the lazy OCR code, so none of it loads with the page; the
 * files are fetched the first time a customer uploads a receipt screenshot.
 */
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import coreSimdUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
// Tesseract fetches `${langPath}/eng.traineddata.gz`, so vite.config.ts keeps this file's name.
import englishDataUrl from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';

/** IndexedDB cache key prefix for the language data; change it when the data version changes. */
export const OCR_LANGUAGE_CACHE = 'rmv-ocr-eng-4.0.0_best_int';

// A tiny WebAssembly module with one SIMD instruction (the same bytes wasm-feature-detect uses).
const WASM_SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

export function supportsWasmSimd() {
  try {
    return typeof WebAssembly === 'object' && WebAssembly.validate(WASM_SIMD_PROBE);
  } catch {
    return false;
  }
}

export interface OcrAssetPaths {
  workerPath: string;
  corePath: string;
  langPath: string;
  cachePath: string;
  gzip: true;
  workerBlobURL: false;
}

/** Absolute URLs: the OCR worker resolves them on its own, not against the page. */
export function ocrAssetPaths(base = window.location.href): OcrAssetPaths {
  const absolute = (url: string) => new URL(url, base).href;
  const englishData = absolute(englishDataUrl);
  return {
    workerPath: absolute(workerUrl),
    // The SIMD build is faster; older browsers (e.g. iOS before 16.4) get the plain build.
    corePath: absolute(supportsWasmSimd() ? coreSimdUrl : coreUrl),
    langPath: englishData.slice(0, englishData.lastIndexOf('/')),
    cachePath: OCR_LANGUAGE_CACHE,
    gzip: true,
    workerBlobURL: false,
  };
}
