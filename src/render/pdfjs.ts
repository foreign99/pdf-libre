import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import './text-layer.css';

// pdf.js 6.x removed PDFDocumentProxy.destroy(); teardown moved to loadingTask.destroy().
// openPdfForRender restores destroy() on the proxy so callers keep a single teardown call.
declare module 'pdfjs-dist/types/src/display/api' {
  interface PDFDocumentProxy {
    destroy(): Promise<void>;
  }
}

let workerConfigured = false;

function ensureWorker(): void {
  if (workerConfigured) return;
  if (typeof window !== 'undefined') {
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  }
  workerConfigured = true;
}

/**
 * Pinned pdf.js document loader (per locked v1 security spec):
 * - no string-eval path: pdf.js 6.x removed `isEvalSupported`; the PostScript function
 *   evaluator is interpreter-only (CVE-2024-4367 class), verified absent from the worker build
 * - enableXfa: false (prevents XFA runtime surface)
 * - Canvas-only page.render (AnnotationLayer / PDFScriptingManager are never mounted)
 * - self-hosted CMaps, standard fonts, and wasm under /pdfjs/
 */
export async function openPdfForRender(
  bytes: Uint8Array,
  password: string,
): Promise<PDFDocumentProxy> {
  ensureWorker();
  // Clone bytes so pdf.js transferring the buffer to its worker never detaches our Source.bytes
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  const loadingTask = pdfjs.getDocument({
    data: copy,
    password,
    enableXfa: false,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    // No rendererSrc is configured, so pages already render on the main thread; keep it explicit.
    disableWorkerRendering: true,
  });

  const doc = await loadingTask.promise;
  Object.defineProperty(doc, 'destroy', {
    value: () => loadingTask.destroy(),
    configurable: true,
  });
  return doc;
}

export const RENDER_ANNOTATION_MODE = pdfjs.AnnotationMode.ENABLE;
export const PdfTextLayer = pdfjs.TextLayer;
