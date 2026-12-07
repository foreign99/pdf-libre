import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { unzipSync } from 'fflate';
import { buildPdfFromImages } from '../src/compile/image-to-pdf';
import { buildImageZip } from '../src/export/zip';

// Valid 1x1 red PNG (IHDR + IDAT + IEND)
const MINIMAL_PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
    'base64',
  ),
);

// Valid 1x1 greyscale JPEG (SOI + APP0 + DQT + SOF0 + DHT + SOS + ECS + EOI)
const MINIMAL_JPEG = Uint8Array.from(
  Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
    'base64',
  ),
);

describe('PDF Libre v1.1 image & archive pipelines', () => {
  it('buildPdfFromImages creates multi-page PDF with proportional sizing, custom pt override, and stripped metadata', async () => {
    const pdfBytes = await buildPdfFromImages([
      { bytes: MINIMAL_PNG, kind: 'png', width: 1200, height: 600 },
      {
        bytes: MINIMAL_JPEG,
        kind: 'jpeg',
        width: 1000,
        height: 1500,
        pageWidthPt: 612,
        pageHeightPt: 792,
      },
    ]);

    const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(2);

    // Page 0 scales proportionally so long edge == 792pt (1200x600 -> 792x396)
    const p0 = doc.getPage(0).getSize();
    expect(p0.width).toBe(792);
    expect(p0.height).toBe(396);

    // Page 1 preserves explicit pageWidthPt/pageHeightPt (compression path)
    const p1 = doc.getPage(1).getSize();
    expect(p1.width).toBe(612);
    expect(p1.height).toBe(792);

    // F1 invariant: Info dict, trailer ID, and Catalog Metadata stripped
    expect(doc.context.trailerInfo.Info).toBeUndefined();
    expect(doc.context.trailerInfo.ID).toBeUndefined();
    expect(doc.catalog.get(PDFName.of('Metadata'))).toBeUndefined();
  });

  it('buildImageZip packages multiple images losslessly and round-trips exact bytes', () => {
    const zipBytes = buildImageZip([
      { filename: 'doc-page-01.png', bytes: MINIMAL_PNG },
      { filename: 'doc-page-02.jpg', bytes: MINIMAL_JPEG },
    ]);

    const extracted = unzipSync(zipBytes);
    expect(Object.keys(extracted).sort()).toEqual(['doc-page-01.png', 'doc-page-02.jpg']);
    expect(Buffer.from(extracted['doc-page-01.png']).equals(Buffer.from(MINIMAL_PNG))).toBe(true);
    expect(Buffer.from(extracted['doc-page-02.jpg']).equals(Buffer.from(MINIMAL_JPEG))).toBe(true);
  });
});
