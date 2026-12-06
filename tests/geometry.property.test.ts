import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { inspectPdf } from '../src/compile/inspect';
import { compileDocument } from '../src/compile/compile';
import { createEmptyDocState, type QuarterTurn } from '../src/state/doc-state';
import { docReducer } from '../src/state/reducer';
import { placementRotation, viewportPointToPdf } from '../src/geometry';
import type { FontBundle } from '../src/compile/fonts';

const fonts: FontBundle = {
  unicode: new Uint8Array(
    readFileSync(
      resolve(process.cwd(), 'node_modules/@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'),
    ),
  ),
  signature: new Uint8Array(
    readFileSync(
      resolve(process.cwd(), 'node_modules/@expo-google-fonts/caveat/600SemiBold/Caveat_600SemiBold.ttf'),
    ),
  ),
};

const ROTATIONS: QuarterTurn[] = [0, 90, 180, 270];
const CROP_CASES = [
  { name: 'origin CropBox', crop: null as [number, number, number, number] | null },
  { name: 'offset CropBox', crop: [100, 100, 412, 592] as [number, number, number, number] },
];

describe('Geometry contract: P5/P6 rotation × CropBox property tests', () => {
  for (const rot of ROTATIONS) {
    for (const cropCase of CROP_CASES) {
      it(`places upright text accurately at /Rotate ${rot} with ${cropCase.name}`, async () => {
        const doc = await PDFDocument.create();
        const page = doc.addPage([612, 792]);
        if (cropCase.crop) {
          page.setCropBox(...cropCase.crop);
        }
        page.setRotation(degrees(rot));
        const srcBytes = await doc.save();

        // Open in pdf.js to get the authoritative viewport
        const pdfJsDoc = await pdfjs.getDocument({
          data: new Uint8Array(srcBytes),
          isEvalSupported: false,
        }).promise;
        const pdfJsPage = await pdfJsDoc.getPage(1);
        const vp = pdfJsPage.getViewport({ scale: 1 });

        const targetVx = 120;
        const targetVy = 160;
        const pdfPt = viewportPointToPdf(vp, { x: targetVx, y: targetVy });
        await pdfJsDoc.destroy();

        const inspected = await inspectPdf('geo.pdf', srcBytes);
        expect(inspected.ok).toBe(true);
        if (!inspected.ok) return;

        let state = createEmptyDocState();
        state = docReducer(state, { type: 'ADD_SOURCE', source: inspected.source });
        state = docReducer(state, {
          type: 'ADD_OVERLAY',
          pageKey: state.pages[0].key,
          overlay: {
            id: 'geo_text',
            kind: 'text',
            at: pdfPt,
            rotation: placementRotation(inspected.source.pageRotations[0], 0),
            text: 'ANCHOR',
            size: 14,
            color: '#18181b',
          },
        });

        const outBytes = await compileDocument(
          state,
          { keepFillable: false, stripMetadata: true },
          fonts,
        );

        // Re-open compiled output in pdf.js and verify on-screen angle & coordinates
        const outJs = await pdfjs.getDocument({
          data: new Uint8Array(outBytes),
          isEvalSupported: false,
        }).promise;
        const outPage = await outJs.getPage(1);
        const outVp = outPage.getViewport({ scale: 1 });
        const tc = await outPage.getTextContent();
        const item = tc.items.find((it) => 'str' in it && it.str.includes('ANCHOR'));
        expect(item).toBeDefined();

        if (item && 'transform' in item) {
          const [a, b, , , tx, ty] = pdfjs.Util.transform(outVp.transform, item.transform);
          const angle = Math.round((Math.atan2(b, a) * 180) / Math.PI);
          expect(angle).toBe(0);
          expect(Math.abs(tx - targetVx)).toBeLessThanOrEqual(1.5);
          expect(Math.abs(ty - targetVy)).toBeLessThanOrEqual(1.5);
        }

        await outJs.destroy();
      });
    }
  }
});
