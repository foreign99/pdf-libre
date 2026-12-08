import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import './text-layer.css';

// pdf.js 6.x removed PDFDocumentProxy.destroy(); teardown moved to loadingTask.destroy().
// Only documents opened through openPdfForRender carry destroy(), so the type says so.
export type RenderDocument = PDFDocumentProxy & { destroy(): Promise<void> };

// Versioned path: the build copies assets to public/pdfjs/v<version>/ and the SW precaches the same path.
const PDFJS_BASE = `${import.meta.env.BASE_URL}pdfjs/v${pdfjs.version}/`;

let workerConfigured = false;

function ensureWorker(): void {
  if (workerConfigured) return;
  if (typeof window !== 'undefined') {
    pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}pdf.worker.min.mjs`;
  }
  workerConfigured = true;
}

/**
 * Pinned pdf.js document loader (per locked v1 security spec):
 * - no string-eval path: pdf.js 6.x removed `isEvalSupported` and ships no `eval`/`new Function`
 *   (the CVE-2024-4367 class). With `useWasm` at its default, Type 4 PostScript functions are
 *   compiled from a parsed AST to WebAssembly in the worker, which the CSP's
 *   'wasm-unsafe-eval' permits; `useWasm: false` would force the JS interpreter and JS decoders.
 * - enableXfa: false (prevents XFA runtime surface)
 * - Canvas-only page.render (AnnotationLayer / PDFScriptingManager are never mounted)
 * - self-hosted CMaps, standard fonts, and wasm under /pdfjs/
 */
export async function openPdfForRender(
  bytes: Uint8Array,
  password: string,
  opts: { transfer?: boolean } = {},
): Promise<RenderDocument> {
  ensureWorker();
  // Clone by default so pdf.js transferring the buffer never detaches the caller's bytes
  // (Source.bytes). `transfer` is for single-use buffers the caller never touches again.
  let copy = bytes;
  if (!opts.transfer) {
    copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
  }

  const loadingTask = pdfjs.getDocument({
    data: copy,
    password,
    enableXfa: false,
    cMapUrl: `${PDFJS_BASE}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${PDFJS_BASE}standard_fonts/`,
    wasmUrl: `${PDFJS_BASE}wasm/`,
    // No rendererSrc is configured, so pages already render on the main thread; keep it explicit.
    disableWorkerRendering: true,
  });

  const doc = await loadingTask.promise;
  Object.defineProperty(doc, 'destroy', {
    value: () => loadingTask.destroy(),
    configurable: true,
  });
  return doc as RenderDocument;
}

export const RENDER_ANNOTATION_MODE = pdfjs.AnnotationMode.ENABLE;
export const PdfTextLayer = pdfjs.TextLayer;
