import { PDFDocument } from '@cantoo/pdf-lib';
import { zipSync } from 'fflate';
import { stripDocMetadata } from './compile';

export interface RasterPageInput {
  bytes: Uint8Array;
  kind: 'png' | 'jpeg';
  width: number;
  height: number;
  pageWidthPt?: number;
  pageHeightPt?: number;
}

const DEFAULT_LONG_EDGE_PT = 792;
const MIN_EDGE_PT = 72;

export async function buildPdfFromImages(
  pages: RasterPageInput[],
  opts?: { stripMetadata?: boolean },
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('No images provided.');
  }

  const doc = await PDFDocument.create({ updateMetadata: false });

  for (const item of pages) {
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

  if (opts?.stripMetadata !== false) {
    stripDocMetadata(doc);
  }

  return doc.save({ useObjectStreams: true });
}

export function buildImageZip(
  entries: Array<{ filename: string; bytes: Uint8Array }>,
): Uint8Array {
  const archive: Record<string, Uint8Array> = Object.create(null);
  for (const entry of entries) {
    archive[entry.filename] = entry.bytes;
  }
  return zipSync(archive, { level: 0 });
}
