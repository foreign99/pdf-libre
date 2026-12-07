import { PDFDocument } from '@cantoo/pdf-lib';
import type { PdfEncryptionOptions } from '../state/doc-state';
import { applyPdfEncryption, stripDocMetadata } from './compile';

export interface RasterPageInput {
  bytes: Uint8Array;
  kind: 'png' | 'jpeg';
  width: number;
  height: number;
  pageWidthPt?: number;
  pageHeightPt?: number;
}

export interface PageRasterReplacement {
  pageIndex: number;
  raster: RasterPageInput;
}

const DEFAULT_LONG_EDGE_PT = 792;
const MIN_EDGE_PT = 72;

async function appendRasterPage(doc: PDFDocument, item: RasterPageInput): Promise<void> {
  const embedded =
    item.kind === 'png'
      ? await doc.embedPng(item.bytes)
      : await doc.embedJpg(item.bytes);

  let pageW: number;
  let pageH: number;
  if (
    item.pageWidthPt &&
    item.pageHeightPt &&
    item.pageWidthPt > 0 &&
    item.pageHeightPt > 0
  ) {
    pageW = item.pageWidthPt;
    pageH = item.pageHeightPt;
  } else {
    const longSide = Math.max(1, item.width, item.height);
    const scale = DEFAULT_LONG_EDGE_PT / longSide;
    pageW = Math.max(MIN_EDGE_PT, Math.round(item.width * scale));
    pageH = Math.max(MIN_EDGE_PT, Math.round(item.height * scale));
  }

  const page = doc.addPage([pageW, pageH]);
  page.drawImage(embedded, {
    x: 0,
    y: 0,
    width: pageW,
    height: pageH,
  });
}

export async function buildPdfFromImages(
  pages: RasterPageInput[],
  opts?: { stripMetadata?: boolean; encryption?: PdfEncryptionOptions },
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('No images provided.');
  }

  const doc = await PDFDocument.create({ updateMetadata: false });

  for (const item of pages) {
    await appendRasterPage(doc, item);
  }

  if (opts?.stripMetadata !== false) {
    stripDocMetadata(doc);
  }

  applyPdfEncryption(doc, opts?.encryption);

  return doc.save({ useObjectStreams: true });
}

/**
 * Rebuilds a fresh PDF keeping unredacted pages as lossless vector pages while replacing
 * redacted pages with raster images so original text/content streams cannot survive in context.
 */
export async function replacePagesWithRasters(
  compiledPdfBytes: Uint8Array,
  replacements: PageRasterReplacement[],
  opts?: { stripMetadata?: boolean; encryption?: PdfEncryptionOptions },
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(compiledPdfBytes, { updateMetadata: false });
  const totalPages = srcDoc.getPageCount();
  const replacementMap = new Map<number, RasterPageInput>();
  for (const entry of replacements) {
    replacementMap.set(entry.pageIndex, entry.raster);
  }

  const outDoc = await PDFDocument.create({ updateMetadata: false });

  for (let i = 0; i < totalPages; i++) {
    const raster = replacementMap.get(i);
    if (raster) {
      await appendRasterPage(outDoc, raster);
    } else {
      const [copied] = await outDoc.copyPages(srcDoc, [i]);
      outDoc.addPage(copied);
    }
  }

  if (opts?.stripMetadata !== false) {
    stripDocMetadata(outDoc);
  }

  applyPdfEncryption(outDoc, opts?.encryption);

  return outDoc.save({ useObjectStreams: true });
}
