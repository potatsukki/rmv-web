import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ImageOff, Loader2, Minus, Plus, RotateCcw, ZoomIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { forgetSignedUrl, useAuthenticatedUrl } from '@/hooks/useUploads';

export const RECEIPT_ZOOM_LEVELS = [1, 1.5, 2, 3, 4] as const;
export const NO_RECEIPT_IMAGE_TEXT = 'No receipt image attached.';

/** Rendered width for a zoom level: level 1 fits the whole image in the frame (no cropping). */
export function receiptImageWidth(natural: { width: number; height: number }, frame: { width: number; height: number }, zoom: number) {
  if (!natural.width || !natural.height || !frame.width || !frame.height) return null;
  const fit = Math.min(frame.width, natural.width * (frame.height / natural.height));
  return Math.max(1, Math.round(fit * zoom));
}

/**
 * Full-size viewer for a GCash receipt (the customer's preview or a saved receipt), 2026-12-01.
 * Keyboard: Tab to the buttons, + / − / 0 to zoom, arrow keys scroll the image, Esc closes.
 * On phones the zoomed image scrolls with a finger.
 */
export function ReceiptImageViewer({ open, onOpenChange, src, alt, title, returnFocusRef }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  src: string | null;
  alt: string;
  title: string;
  /** The button that opened the viewer; focus goes back to it on close (keyboard users). */
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const [zoomIndex, setZoomIndex] = useState(0);
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [failed, setFailed] = useState(false);
  const observer = useRef<ResizeObserver | null>(null);

  useEffect(() => {
    if (open) {
      setZoomIndex(0);
      setFailed(false);
    }
  }, [open, src]);

  const frameRef = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element) return;
    const measure = () => setFrame({ width: element.clientWidth, height: element.clientHeight });
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      observer.current = new ResizeObserver(measure);
      observer.current.observe(element);
    }
  }, []);

  const lastZoom = RECEIPT_ZOOM_LEVELS.length - 1;
  const zoom = RECEIPT_ZOOM_LEVELS[zoomIndex] ?? 1;
  const zoomIn = () => setZoomIndex((index) => Math.min(index + 1, lastZoom));
  const zoomOut = () => setZoomIndex((index) => Math.max(index - 1, 0));
  const resetZoom = () => setZoomIndex(0);
  const width = receiptImageWidth(natural, frame, zoom);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="metal-panel-strong w-[min(96vw,60rem)] max-w-[min(96vw,60rem)] gap-3 p-4 sm:p-6"
        // Opened from our own button (not a DialogTrigger), so return focus to it explicitly.
        onCloseAutoFocus={(event) => {
          if (!returnFocusRef?.current) return;
          event.preventDefault();
          returnFocusRef.current.focus();
        }}
        onKeyDown={(event) => {
          if (event.target instanceof HTMLInputElement) return;
          if (event.key === '+' || event.key === '=') { event.preventDefault(); zoomIn(); }
          if (event.key === '-' || event.key === '_') { event.preventDefault(); zoomOut(); }
          if (event.key === '0') { event.preventDefault(); resetZoom(); }
        }}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Zoom in to read the reference number. Scroll (or swipe on a phone) to move around the image.</DialogDescription>
        </DialogHeader>
        <div role="toolbar" aria-label="Zoom controls" className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={zoomOut} disabled={zoomIndex === 0} aria-label="Zoom out">
            <Minus className="h-4 w-4" />
          </Button>
          <span aria-live="polite" className="min-w-[3.5rem] text-center text-sm font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button type="button" variant="outline" size="sm" onClick={zoomIn} disabled={zoomIndex === lastZoom} aria-label="Zoom in">
            <Plus className="h-4 w-4" />
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={resetZoom} disabled={zoomIndex === 0}>
            <RotateCcw className="mr-1.5 h-4 w-4" /> Fit to screen
          </Button>
        </div>
        <div
          ref={frameRef}
          tabIndex={0}
          aria-label={`${title}, scroll to move around the image`}
          className="h-[min(70vh,48rem)] overflow-auto rounded-xl border border-slate-300 bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 dark:border-slate-700 dark:bg-slate-950"
        >
          {src && !failed ? (
            <img
              src={src}
              alt={alt}
              draggable={false}
              onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
              onError={() => setFailed(true)}
              style={width ? { width, maxWidth: 'none', height: 'auto' } : undefined}
              className={width ? 'mx-auto block select-none' : 'mx-auto block h-full w-auto max-w-full object-contain'}
            />
          ) : (
            <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-slate-600 dark:text-slate-300">
              <ImageOff className="h-6 w-6" aria-hidden="true" />
              The receipt image could not be displayed. Close this window and try again.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A saved GCash receipt (uploaded with the payment) as a thumbnail that opens the zoom viewer.
 * Loaded through the authenticated signed-URL endpoint, so the server decides who may see it:
 * the paying customer, the Cashier and the Admin (backup cashier). Never a temporary preview URL.
 */
export function SavedReceipt({ fileKey, label, compact = false }: { fileKey?: string | null; label: string; compact?: boolean }) {
  const [retryToken, setRetryToken] = useState(0);
  const [imageFailed, setImageFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { url, isLoading, error } = useAuthenticatedUrl(fileKey, retryToken);

  useEffect(() => { setImageFailed(false); }, [fileKey]);

  if (!fileKey) return <p className="text-sm text-muted-foreground">{NO_RECEIPT_IMAGE_TEXT}</p>;
  const retry = () => {
    forgetSignedUrl(fileKey);
    setImageFailed(false);
    setRetryToken((token) => token + 1);
  };
  if (isLoading || (!url && !error)) {
    return (
      <p role="status" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading receipt image…
      </p>
    );
  }
  if (error || !url || imageFailed) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">
        <span>The receipt image could not be loaded.</span>
        <Button type="button" size="sm" variant="outline" onClick={retry}>Retry</Button>
      </div>
    );
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Enlarge ${label}`}
        className={`group relative block overflow-hidden rounded-xl border border-slate-300 bg-slate-100 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 dark:border-slate-700 dark:bg-slate-950 ${compact ? 'w-28' : 'w-full max-w-[16rem]'}`}
      >
        <img
          src={url}
          alt={label}
          onError={() => setImageFailed(true)}
          className={`mx-auto block h-auto w-auto max-w-full object-contain ${compact ? 'max-h-40' : 'max-h-80'}`}
        />
        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-1 text-xs font-medium text-white">
          <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" /> Enlarge
        </span>
      </button>
      <ReceiptImageViewer open={open} onOpenChange={setOpen} src={url} alt={label} title={label} returnFocusRef={trigger} />
    </>
  );
}
