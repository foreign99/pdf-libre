import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';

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
 * - isEvalSupported: false (blocks CVE-2024-4367 class PostScript eval)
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
    isEvalSupported: false,
    enableXfa: false,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
  });

  return loadingTask.promise;
}

export const RENDER_ANNOTATION_MODE = pdfjs.AnnotationMode.ENABLE;
export const PdfTextLayer = pdfjs.TextLayer;
