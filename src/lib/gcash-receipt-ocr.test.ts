import { afterEach, describe, expect, it, vi } from 'vitest';
import { ocrLinesFromPage, readGcashReceiptReference, type ReceiptOcrDeps } from './gcash-receipt-ocr';

const assets = {
  workerPath: 'https://rmv.test/assets/worker.min-abc.js',
  corePath: 'https://rmv.test/assets/tesseract-core-simd-lstm.wasm-abc.js',
  langPath: 'https://rmv.test/ocr/abc',
  cachePath: 'rmv-ocr-eng-4.0.0_best_int',
  gzip: true as const,
  workerBlobURL: false as const,
};

const page = (lineTexts: string[]) => ({
  text: lineTexts.join('\n'),
  blocks: [{ paragraphs: [{ lines: lineTexts.map((text) => ({ text, confidence: 92, words: text.split(' ').map((word) => ({ text: word, confidence: 92 })) })) }] }],
});

function fakeTesseract(recognize: () => Promise<{ data: ReturnType<typeof page> }>) {
  const worker = { recognize: vi.fn(recognize), terminate: vi.fn(async () => undefined) };
  const createWorker = vi.fn(async () => worker);
  const deps: ReceiptOcrDeps = {
    loadTesseract: vi.fn(async () => ({ createWorker, OEM: { LSTM_ONLY: 1 } })),
    loadAssets: vi.fn(async () => assets),
    preflight: vi.fn(async () => undefined),
  };
  return { worker, createWorker, deps };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const receipt = new Blob(['fake image'], { type: 'image/png' });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('readGcashReceiptReference', () => {
  it('reads the labeled reference, with self-hosted files, and always terminates the worker', async () => {
    const { worker, createWorker, deps } = fakeTesseract(async () => ({ data: page(['+63 917 555 0123', 'Amount 500.00', 'Ref No. 1234 567 890123 Nov 06, 2026']) }));
    await expect(readGcashReceiptReference(receipt, {}, deps)).resolves.toEqual({ status: 'found', reference: '1234567890123' });
    expect(createWorker).toHaveBeenCalledWith('eng', 1, expect.objectContaining({ ...assets, logger: expect.any(Function), errorHandler: expect.any(Function) }));
    expect(worker.recognize).toHaveBeenCalledWith(receipt, {}, { text: true, blocks: true });
    await flush();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('reports "not found" for a receipt without a readable reference', async () => {
    const { worker, deps } = fakeTesseract(async () => ({ data: page(['Some unrelated photo text', '12345']) }));
    await expect(readGcashReceiptReference(receipt, {}, deps)).resolves.toEqual({ status: 'not_found' });
    await flush();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('reports "failed" when recognition fails, the OCR files cannot load, or the worker file is missing', async () => {
    const broken = fakeTesseract(async () => { throw new Error('decode failed'); });
    await expect(readGcashReceiptReference(receipt, {}, broken.deps)).resolves.toEqual({ status: 'failed' });
    await flush();
    expect(broken.worker.terminate).toHaveBeenCalledOnce();

    const offline = fakeTesseract(async () => ({ data: page([]) }));
    offline.deps.loadTesseract = vi.fn(async () => { throw new Error('chunk load failed'); });
    await expect(readGcashReceiptReference(receipt, {}, offline.deps)).resolves.toEqual({ status: 'failed' });

    const missingWorker = fakeTesseract(async () => ({ data: page([]) }));
    missingWorker.deps.preflight = vi.fn(async () => { throw new Error('404'); });
    await expect(readGcashReceiptReference(receipt, {}, missingWorker.deps)).resolves.toEqual({ status: 'failed' });
    expect(missingWorker.createWorker).not.toHaveBeenCalled();
  });

  it('is cancelled at once when the image is replaced or removed, and a late result is dropped', async () => {
    let finishRecognize: (value: { data: ReturnType<typeof page> }) => void = () => undefined;
    const { worker, deps } = fakeTesseract(() => new Promise((resolve) => { finishRecognize = resolve; }));
    const controller = new AbortController();
    const outcome = readGcashReceiptReference(receipt, { signal: controller.signal }, deps);
    await flush();
    expect(worker.recognize).toHaveBeenCalled();
    controller.abort();
    await expect(outcome).resolves.toEqual({ status: 'cancelled' });
    await flush();
    expect(worker.terminate).toHaveBeenCalledOnce();
    finishRecognize({ data: page(['Ref No. 1234 567 890123']) });
    await flush();
    await expect(outcome).resolves.toEqual({ status: 'cancelled' });
  });

  it('terminates a worker that finishes starting after the run was cancelled', async () => {
    let finishCreate: (worker: unknown) => void = () => undefined;
    const lateWorker = { recognize: vi.fn(), terminate: vi.fn(async () => undefined) };
    const deps: ReceiptOcrDeps = {
      loadTesseract: async () => ({ createWorker: () => new Promise((resolve) => { finishCreate = resolve as (worker: unknown) => void; }), OEM: { LSTM_ONLY: 1 } }) as never,
      loadAssets: async () => assets,
      preflight: async () => undefined,
    };
    const controller = new AbortController();
    const outcome = readGcashReceiptReference(receipt, { signal: controller.signal }, deps);
    await flush();
    controller.abort();
    await expect(outcome).resolves.toEqual({ status: 'cancelled' });
    finishCreate(lateWorker);
    await flush();
    await flush();
    expect(lateWorker.recognize).not.toHaveBeenCalled();
    expect(lateWorker.terminate).toHaveBeenCalledOnce();
  });

  it('stops the starting Web Worker at once when cancelled during startup (Replace / Remove / close)', async () => {
    const terminated: string[] = [];
    class FakeWorker {
      constructor(public path: string) {}
      terminate() { terminated.push(this.path); }
    }
    const original = (globalThis as { Worker?: unknown }).Worker;
    (globalThis as { Worker?: unknown }).Worker = FakeWorker;
    try {
      const deps: ReceiptOcrDeps = {
        // Like Tesseract: the Worker is constructed synchronously, the promise settles only after startup.
        loadTesseract: async () => ({
          createWorker: () => {
            new (globalThis as unknown as { Worker: new (path: string) => unknown }).Worker('tesseract-worker.js');
            return new Promise(() => undefined);
          },
          OEM: { LSTM_ONLY: 1 },
        }) as never,
        loadAssets: async () => assets,
        preflight: async () => undefined,
      };
      const controller = new AbortController();
      const outcome = readGcashReceiptReference(receipt, { signal: controller.signal }, deps);
      await flush();
      controller.abort();
      await expect(outcome).resolves.toEqual({ status: 'cancelled' });
      expect(terminated).toEqual(['tesseract-worker.js']);
      expect((globalThis as { Worker?: unknown }).Worker).toBe(FakeWorker);
    } finally {
      (globalThis as { Worker?: unknown }).Worker = original;
    }
  });

  it('fails fast when a Tesseract step reports an error (e.g. the language file did not download)', async () => {
    let reportError: (error: unknown) => void = () => undefined;
    const deps: ReceiptOcrDeps = {
      loadTesseract: async () => ({
        createWorker: (_langs: string, _oem: number, options: { errorHandler: (error: unknown) => void }) => {
          reportError = options.errorHandler;
          return new Promise(() => undefined); // Tesseract never settles startup after a language error
        },
        OEM: { LSTM_ONLY: 1 },
      }) as never,
      loadAssets: async () => assets,
      preflight: async () => undefined,
    };
    const outcome = readGcashReceiptReference(receipt, {}, deps);
    await flush();
    reportError('TypeError: Failed to fetch');
    await expect(outcome).resolves.toEqual({ status: 'failed' });
  });

  it('does nothing for an already-cancelled run', async () => {
    const { deps } = fakeTesseract(async () => ({ data: page([]) }));
    const controller = new AbortController();
    controller.abort();
    await expect(readGcashReceiptReference(receipt, { signal: controller.signal }, deps)).resolves.toEqual({ status: 'cancelled' });
    expect(deps.loadTesseract).not.toHaveBeenCalled();
  });

  it('gives up after the timeout so the customer can type the number', async () => {
    vi.useFakeTimers();
    const { worker, deps } = fakeTesseract(() => new Promise(() => undefined));
    const outcome = readGcashReceiptReference(receipt, { timeoutMs: 1_000 }, deps);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(outcome).resolves.toEqual({ status: 'failed' });
    await vi.runAllTimersAsync();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('logs nothing (no receipt text, no reference number)', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    const { createWorker, deps } = fakeTesseract(async () => ({ data: page(['Ref No. 1234 567 890123']) }));
    await readGcashReceiptReference(receipt, {}, deps);
    const options = (createWorker.mock.calls[0] as unknown[] | undefined)?.[2] as { logger: (message: unknown) => void; errorHandler: (error: unknown) => void };
    options.logger({ status: 'recognizing text', progress: 0.5 });
    options.errorHandler('Ref No. 1234 567 890123');
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('ocrLinesFromPage', () => {
  it('flattens Tesseract blocks into lines with word confidence, or splits plain text', () => {
    expect(ocrLinesFromPage(page(['Ref No. 1234', 'Amount 500.00']))[0]).toEqual({
      text: 'Ref No. 1234', confidence: 92,
      words: [{ text: 'Ref', confidence: 92 }, { text: 'No.', confidence: 92 }, { text: '1234', confidence: 92 }],
    });
    expect(ocrLinesFromPage({ text: 'Ref No. 1234\n\n Amount 500.00 ', blocks: null })).toEqual([{ text: 'Ref No. 1234' }, { text: 'Amount 500.00' }]);
  });
});
