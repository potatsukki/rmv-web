/**
 * Reads the reference number from a GCash receipt screenshot in the browser with Tesseract.js
 * (2026-12-01). OCR is input help only: the customer reviews the number, the server re-checks it,
 * and the cashier still verifies the payment.
 *
 * - Lazy: Tesseract and its files load on the first upload, never with the page.
 * - One worker per run, always terminated (done, failed, cancelled or timed out). Tesseract's
 *   terminate() does not settle a running job, so this module settles the result itself.
 * - Nothing is logged: no receipt text, no reference number, no personal or payment details.
 */
import { extractGcashReference, type OcrLine } from './gcash-reference';
import type { OcrAssetPaths } from './gcash-ocr-assets';

export type ReceiptOcrOutcome =
  | { status: 'found'; reference: string }
  | { status: 'not_found' }
  | { status: 'failed' }
  | { status: 'cancelled' };

/** First use downloads the OCR files (about 7 MB), so slow mobile data gets time; typing never waits. */
export const RECEIPT_OCR_TIMEOUT_MS = 90_000;

interface OcrPageLike {
  text?: string | null;
  blocks?: Array<{
    paragraphs?: Array<{
      lines?: Array<{ text?: string; confidence?: number; words?: Array<{ text?: string; confidence?: number }> }>;
    }>;
  }> | null;
}

/** Tesseract's block → paragraph → line → word tree as plain lines; plain text when there are no blocks. */
export function ocrLinesFromPage(page: OcrPageLike): OcrLine[] {
  const lines: OcrLine[] = [];
  for (const block of page.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        lines.push({
          text: String(line.text ?? '').trim(),
          confidence: line.confidence,
          words: (line.words ?? []).map((word) => ({ text: String(word.text ?? ''), confidence: word.confidence })),
        });
      }
    }
  }
  if (lines.length) return lines;
  return String(page.text ?? '').split(/\r?\n/).map((text) => ({ text: text.trim() })).filter((line) => line.text);
}

interface OcrWorkerLike {
  recognize: (image: Blob, options: object, output: { text: boolean; blocks: boolean }) => Promise<{ data: OcrPageLike }>;
  terminate: () => unknown;
}
interface TesseractLike {
  createWorker: (langs: string, oem: number, options: object) => Promise<OcrWorkerLike>;
  OEM: { LSTM_ONLY: number };
}

export interface ReceiptOcrDeps {
  loadTesseract: () => Promise<TesseractLike>;
  loadAssets: () => Promise<OcrAssetPaths>;
  /** Fails fast when the OCR worker file cannot be downloaded (a failed Worker script never reports back). */
  preflight: (url: string) => Promise<void>;
}

const defaultDeps: ReceiptOcrDeps = {
  loadTesseract: async () => {
    const module = await import('tesseract.js');
    return ((module as { default?: unknown }).default ?? module) as TesseractLike;
  },
  loadAssets: async () => (await import('./gcash-ocr-assets')).ocrAssetPaths(),
  preflight: async (url) => {
    const response = await fetch(url, { cache: 'force-cache' });
    if (!response.ok) throw new Error('OCR worker unavailable');
  },
};

function stopWorker(worker: OcrWorkerLike | null) {
  if (!worker) return;
  void Promise.resolve().then(() => worker.terminate()).catch(() => undefined);
}

/**
 * Tesseract creates its Web Worker synchronously inside createWorker(), but hands it back only after
 * the OCR files have downloaded and compiled. Catching the Worker as it is constructed lets a
 * cancelled run (Replace, Remove, closing the window) stop it at once instead of after startup.
 * If Tesseract ever spawns it differently, nothing is caught and the worker is stopped when ready.
 */
function createWorkerCatchingSpawn(tesseract: TesseractLike, options: object, onSpawn: (worker: { terminate: () => void }) => void) {
  const NativeWorker = globalThis.Worker;
  if (typeof NativeWorker !== 'function') return tesseract.createWorker('eng', tesseract.OEM.LSTM_ONLY, options);
  function CatchingWorker(...args: ConstructorParameters<typeof Worker>) {
    const spawned = new NativeWorker(...args);
    onSpawn(spawned);
    return spawned;
  }
  globalThis.Worker = CatchingWorker as unknown as typeof Worker;
  try {
    return tesseract.createWorker('eng', tesseract.OEM.LSTM_ONLY, options);
  } finally {
    globalThis.Worker = NativeWorker;
  }
}

export function readGcashReceiptReference(
  image: Blob,
  { signal, timeoutMs = RECEIPT_OCR_TIMEOUT_MS }: { signal?: AbortSignal; timeoutMs?: number } = {},
  deps: ReceiptOcrDeps = defaultDeps,
): Promise<ReceiptOcrOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    let worker: OcrWorkerLike | null = null;
    let spawned: { terminate: () => void } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => finish({ status: 'cancelled' });
    function finish(outcome: ReceiptOcrOutcome) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (worker) stopWorker(worker);
      else if (spawned) {
        try { spawned.terminate(); } catch { /* already gone */ }
      }
      worker = null;
      spawned = null;
      resolve(outcome);
    }
    if (signal?.aborted) {
      finish({ status: 'cancelled' });
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => finish({ status: 'failed' }), timeoutMs);

    void (async () => {
      try {
        const [tesseract, assets] = await Promise.all([deps.loadTesseract(), deps.loadAssets()]);
        if (settled) return;
        await deps.preflight(assets.workerPath);
        if (settled) return;
        const created = await createWorkerCatchingSpawn(tesseract, {
          ...assets,
          logger: () => undefined,
          // Any failed OCR step (e.g. the language file did not download) ends the run at once.
          // Tesseract would otherwise keep waiting, because it swallows some startup errors.
          errorHandler: () => finish({ status: 'failed' }),
        }, (instance) => { spawned = instance; });
        if (settled) {
          stopWorker(created);
          return;
        }
        worker = created;
        const { data } = await created.recognize(image, {}, { text: true, blocks: true });
        if (settled) return;
        const extraction = extractGcashReference(ocrLinesFromPage(data));
        finish(extraction.status === 'found' ? { status: 'found', reference: extraction.reference } : { status: 'not_found' });
      } catch {
        finish({ status: 'failed' });
      }
    })();
  });
}
