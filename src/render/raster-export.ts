import type { PDFDocumentProxy } from 'pdfjs-dist';
import { buildImageZip, type RasterPageInput } from '../compile/image-to-pdf';
import { buildPdfFromImagesInWorker } from '../compile/worker-client';
import { openPdfForRender, RENDER_ANNOTATION_MODE } from './pdfjs';

export type CompressionPreset = 'standard' | 'balanced' | 'compact';
export type ExportFormat = 'pdf' | 'png' | 'jpeg';

const MAX_IMPORT_IMAGE_DIM = 2400;

export function isSupportedImageFile(file: File): boolean {
  return file.type === 'image/png' || file.type === 'image/jpeg';
}

function canvasToBytes(
  canvas: HTMLCanvasElement,
  mime: 'image/png' | 'image/jpeg',
  quality?: number,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode canvas image.'));
          return;
        }
        void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      },
      mime,
      quality,
    );
  });
}

/**
 * Re-encodes user PNG/JPEG via an offscreen canvas to clamp size and strip
 * EXIF/camera metadata. SVG is explicitly rejected.
 */
export async function encodeImageFileToRaster(file: File): Promise<RasterPageInput> {
  if (!isSupportedImageFile(file)) {
    throw new Error('Only PNG and JPEG images are supported (SVG is blocked for security).');
  }

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_IMPORT_IMAGE_DIM / Math.max(bitmap.width, bitmap.height, 1));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const kind: 'png' | 'jpeg' = file.type === 'image/png' ? 'png' : 'jpeg';

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    if (kind === 'jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, 0, 0, width, height);

    const bytes = await canvasToBytes(
      canvas,
      kind === 'png' ? 'image/png' : 'image/jpeg',
      kind === 'jpeg' ? 0.9 : undefined,
    );
    return { bytes, kind, width, height };
  } finally {
    bitmap.close();
  }
}

async function renderPdfPagesToRaster(
  proxy: PDFDocumentProxy,
  dpi: number,
  mime: 'image/png' | 'image/jpeg',
  quality?: number,
): Promise<RasterPageInput[]> {
  const pages: RasterPageInput[] = [];
  const scale = dpi / 72;
  const kind: 'png' | 'jpeg' = mime === 'image/png' ? 'png' : 'jpeg';

  for (let i = 1; i <= proxy.numPages; i++) {
    const page = await proxy.getPage(i);
    const baseVp = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvas,
      canvasContext: ctx,
      viewport: vp,
      annotationMode: RENDER_ANNOTATION_MODE,
    }).promise;

    const bytes = await canvasToBytes(canvas, mime, quality);
    pages.push({
      bytes,
      kind,
      width: canvas.width,
      height: canvas.height,
      pageWidthPt: baseVp.width,
      pageHeightPt: baseVp.height,
    });
  }

  return pages;
}

export async function compressCompiledPdf(
  compiledPdfBytes: Uint8Array,
  preset: 'balanced' | 'compact',
  stripMetadata: boolean,
): Promise<Uint8Array> {
  const dpi = preset === 'balanced' ? 150 : 110;
  const quality = preset === 'balanced' ? 0.78 : 0.62;
  const proxy = await openPdfForRender(compiledPdfBytes, '');
  try {
    const rasterPages = await renderPdfPagesToRaster(proxy, dpi, 'image/jpeg', quality);
    return await buildPdfFromImagesInWorker(rasterPages, stripMetadata);
  } finally {
    await proxy.destroy();
  }
}

export async function exportCompiledPdfToImages(
  compiledPdfBytes: Uint8Array,
  format: 'png' | 'jpeg',
  dpi: 150 | 220,
  baseFilename: string,
): Promise<{ filename: string; mime: string; bytes: Uint8Array; pageCount: number }> {
  const cleanBase = baseFilename.replace(/\.(pdf|png|jpe?g|zip)$/i, '').trim() || 'document';
  const ext = format === 'png' ? 'png' : 'jpg';
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';

  const proxy = await openPdfForRender(compiledPdfBytes, '');
  try {
    const pages = await renderPdfPagesToRaster(
      proxy,
      dpi,
      mime,
      format === 'jpeg' ? 0.9 : undefined,
    );

    if (pages.length === 1) {
      return {
        filename: `${cleanBase}.${ext}`,
        mime,
        bytes: pages[0].bytes,
        pageCount: 1,
      };
    }

    const entries = pages.map((page, idx) => ({
      filename: `${cleanBase}-page-${String(idx + 1).padStart(2, '0')}.${ext}`,
      bytes: page.bytes,
    }));
    return {
      filename: `${cleanBase}-${ext}s.zip`,
      mime: 'application/zip',
      bytes: buildImageZip(entries),
      pageCount: pages.length,
    };
  } finally {
    await proxy.destroy();
  }
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
