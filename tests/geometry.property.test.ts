import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { inspectPdf } from '../src/compile/inspect';
import { compileDocument, type FontBundle } from '../src/compile/compile';
import {
  createEmptyDocState,
  type QuarterTurn,
  type SignatureAsset,
} from '../src/state/doc-state';
import { docReducer } from '../src/state/reducer';
import {
  MARK_GLYPHS,
  TEXT_LINE_HEIGHT_RATIO,
  TEXT_SIGNATURE_METRICS,
  anchoredPdfRectToViewport,
  computeTextSignatureFontSize,
  createOverlayAtViewportPoint,
  normalizeQuarterTurn,
  pdfPointToViewport,
  pdfRectToViewport,
  placementRotation,
  resizeSignatureOverlayByViewportDelta,
  rotatePoint,
  screenRotationDelta,
  translateOverlayByViewportDelta,
  viewportPointToPdf,
  viewportRectToPdfAnchored,
} from '../src/geometry';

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

async function makeTestPdf(
  rot: QuarterTurn,
  crop: [number, number, number, number] | null,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  if (crop) {
    page.setCropBox(...crop);
  }
  page.setRotation(degrees(rot));
  return doc.save();
}

describe('Geometry contract: P5/P6 rotation × CropBox property tests', () => {
  for (const rot of ROTATIONS) {
    for (const cropCase of CROP_CASES) {
      it(`places upright text accurately at /Rotate ${rot} with ${cropCase.name}`, async () => {
        const srcBytes = await makeTestPdf(rot, cropCase.crop);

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
        await pdfJsDoc.loadingTask.destroy();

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

        await outJs.loadingTask.destroy();
      });
    }
  }
});

describe('Geometry primitives: rotation, glyphs, and text-signature metrics', () => {
  it('normalizeQuarterTurn and placementRotation wrap negative and >360 angles cleanly', () => {
    expect(normalizeQuarterTurn(0)).toBe(0);
    expect(normalizeQuarterTurn(90)).toBe(90);
    expect(normalizeQuarterTurn(180)).toBe(180);
    expect(normalizeQuarterTurn(270)).toBe(270);
    expect(normalizeQuarterTurn(360)).toBe(0);
    expect(normalizeQuarterTurn(-90)).toBe(270);
    expect(normalizeQuarterTurn(-180)).toBe(180);
    expect(normalizeQuarterTurn(450)).toBe(90);

    for (const s of ROTATIONS) {
      for (const e of ROTATIONS) {
        expect(placementRotation(s, e)).toBe((s + e) % 360);
      }
    }
  });

  it('screenRotationDelta computes CW CSS delta across all 16 quarter-turn pairs', () => {
    for (const current of ROTATIONS) {
      for (const overlayRot of ROTATIONS) {
        expect(screenRotationDelta(current, overlayRot)).toBe(
          ((current - overlayRot) % 360 + 360) % 360,
        );
      }
    }
  });

  it('rotatePoint matches exact CCW PDF rotation and round-trips with inverse angle', () => {
    expect(rotatePoint(10, 4, 0)).toEqual({ x: 10, y: 4 });
    expect(rotatePoint(10, 4, 90)).toEqual({ x: -4, y: 10 });
    expect(rotatePoint(10, 4, 180)).toEqual({ x: -10, y: -4 });
    expect(rotatePoint(10, 4, 270)).toEqual({ x: 4, y: -10 });
    expect(rotatePoint(10, 4, -90)).toEqual({ x: 4, y: -10 });
    expect(rotatePoint(0, 5, 90)).toEqual({ x: -5, y: 0 });
    expect(Object.is(rotatePoint(0, 5, 90).y, -0)).toBe(false);

    const r45 = rotatePoint(10, 0, 45);
    expect(r45.x).toBeCloseTo(Math.SQRT1_2 * 10, 6);
    expect(r45.y).toBeCloseTo(Math.SQRT1_2 * 10, 6);
    const back = rotatePoint(r45.x, r45.y, -45);
    expect(back.x).toBeCloseTo(10, 6);
    expect(back.y).toBeCloseTo(0, 6);
  });

  it('MARK_GLYPHS uses normalized [0..1] upright coordinates and computeTextSignatureFontSize clamps cleanly', () => {
    for (const glyph of ['check', 'cross', 'dot'] as const) {
      const desc = MARK_GLYPHS[glyph];
      if (desc.kind === 'polylines') {
        expect(desc.polylines.length).toBeGreaterThan(0);
        expect(desc.strokeWidthRatio).toBeGreaterThan(0);
        expect(desc.minStrokePt).toBeGreaterThan(0);
        for (const poly of desc.polylines) {
          expect(poly.length).toBeGreaterThanOrEqual(2);
          for (const [x, y] of poly) {
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThanOrEqual(1);
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y).toBeLessThanOrEqual(1);
          }
        }
      } else {
        expect(desc.cx).toBeGreaterThanOrEqual(0);
        expect(desc.cx).toBeLessThanOrEqual(1);
        expect(desc.cy).toBeGreaterThanOrEqual(0);
        expect(desc.cy).toBeLessThanOrEqual(1);
        expect(desc.r).toBeGreaterThan(0);
        expect(desc.r).toBeLessThanOrEqual(0.5);
      }
    }

    expect(TEXT_LINE_HEIGHT_RATIO).toBe(1.25);
    expect(computeTextSignatureFontSize(0)).toBe(TEXT_SIGNATURE_METRICS.minFontSizePt);
    expect(computeTextSignatureFontSize(10)).toBe(TEXT_SIGNATURE_METRICS.minFontSizePt);
    expect(computeTextSignatureFontSize(50)).toBeCloseTo(50 * TEXT_SIGNATURE_METRICS.heightRatio, 6);
  });
});

describe('Geometry matrix: /Rotate × CropBox × extraRotation viewport round-trips and gestures', () => {
  const pngNormal: SignatureAsset = {
    id: 'sig_png',
    label: 'Drawn',
    kind: 'png',
    bytes: new Uint8Array([1, 2, 3]),
    width: 400,
    height: 200,
    createdAt: 1,
  };
  const pngWide: SignatureAsset = {
    ...pngNormal,
    id: 'sig_wide',
    width: 1000,
    height: 100, // aspect 10 -> clamped to 5
  };
  const pngTall: SignatureAsset = {
    ...pngNormal,
    id: 'sig_tall',
    width: 100,
    height: 200, // aspect 0.5 -> clamped to 1.2
  };
  const textSig: SignatureAsset = {
    id: 'sig_text',
    label: 'Typed',
    kind: 'text',
    text: 'Ada Lovelace',
    color: '#111111',
    createdAt: 2,
  };

  for (const sourceRot of ROTATIONS) {
    for (const cropCase of CROP_CASES) {
      it(`preserves point/rect round-trips, creation, translation, and rotated resize at /Rotate ${sourceRot} with ${cropCase.name}`, async () => {
        const srcBytes = await makeTestPdf(sourceRot, cropCase.crop);
        const pdfJsDoc = await pdfjs.getDocument({
          data: new Uint8Array(srcBytes),
          isEvalSupported: false,
        }).promise;
        const page = await pdfJsDoc.getPage(1);
        const scale = 1.25;

        for (const extraRot of ROTATIONS) {
          const totalRot = placementRotation(sourceRot, extraRot);
          const vp = page.getViewport({ scale, rotation: totalRot });

          // 1. Point round-trip
          const click = { x: 185, y: 210 };
          const pdfPt = viewportPointToPdf(vp, click);
          const backPt = pdfPointToViewport(vp, pdfPt);
          expect(backPt.x).toBeCloseTo(click.x, 4);
          expect(backPt.y).toBeCloseTo(click.y, 4);

          // 2. pdfRectToViewport dimensions match scaled PDF extents
          const samplePdfRect = { x: 140, y: 180, w: 120, h: 40 };
          const vBox = pdfRectToViewport(vp, samplePdfRect);
          const swapped = totalRot === 90 || totalRot === 270;
          expect(vBox.width).toBeCloseTo((swapped ? samplePdfRect.h : samplePdfRect.w) * scale, 4);
          expect(vBox.height).toBeCloseTo((swapped ? samplePdfRect.w : samplePdfRect.h) * scale, 4);

          // 3. viewportRectToPdfAnchored <-> anchoredPdfRectToViewport round-trip
          const targetBox = { left: 90, top: 110, width: 150, height: 60 };
          const anchored = viewportRectToPdfAnchored(vp, targetBox);
          const roundTripBox = anchoredPdfRectToViewport(vp, anchored, totalRot);
          expect(roundTripBox.left).toBeCloseTo(targetBox.left, 4);
          expect(roundTripBox.top).toBeCloseTo(targetBox.top, 4);
          expect(roundTripBox.width).toBeCloseTo(targetBox.width, 4);
          expect(roundTripBox.height).toBeCloseTo(targetBox.height, 4);

          // 4. createOverlayAtViewportPoint for text, marks, and signatures
          const textOv = createOverlayAtViewportPoint({
            id: 't1',
            tool: 'text',
            point: click,
            viewport: vp,
            sourceRotation: sourceRot,
            extraRotation: extraRot,
            inkColor: '#111111',
            textSize: 14,
          });
          expect(textOv?.kind).toBe('text');
          if (textOv?.kind === 'text') {
            expect(textOv.rotation).toBe(totalRot);
            const textVp = pdfPointToViewport(vp, textOv.at);
            expect(textVp.x).toBeCloseTo(click.x, 4);
            expect(textVp.y).toBeCloseTo(click.y + 14 * scale * 0.4, 4);

            // Translate text by (dx, dy)
            const movedText = translateOverlayByViewportDelta(textOv, 35, -22, vp);
            const movedVp = pdfPointToViewport(vp, movedText.at);
            expect(movedVp.x).toBeCloseTo(textVp.x + 35, 4);
            expect(movedVp.y).toBeCloseTo(textVp.y - 22, 4);
          }

          for (const glyph of ['check', 'cross', 'dot'] as const) {
            const markOv = createOverlayAtViewportPoint({
              id: `m_${glyph}`,
              tool: glyph,
              point: click,
              viewport: vp,
              sourceRotation: sourceRot,
              extraRotation: extraRot,
              inkColor: '#1d4ed8',
              textSize: 10,
            });
            expect(markOv?.kind).toBe('mark');
            if (markOv?.kind === 'mark') {
              expect(markOv.size).toBe(14); // Math.max(14, 10 + 2)
              expect(markOv.glyph).toBe(glyph);
              expect(markOv.rotation).toBe(totalRot);
              const markVp = pdfPointToViewport(vp, markOv.at);
              const halfPx = (14 * scale) / 2;
              expect(markVp.x).toBeCloseTo(click.x - halfPx, 4);
              expect(markVp.y).toBeCloseTo(click.y + halfPx, 4);

              const movedMark = translateOverlayByViewportDelta(markOv, -18, 27, vp);
              const movedMarkVp = pdfPointToViewport(vp, movedMark.at);
              expect(movedMarkVp.x).toBeCloseTo(markVp.x - 18, 4);
              expect(movedMarkVp.y).toBeCloseTo(markVp.y + 27, 4);
            }
          }

          // Signature without asset returns null
          expect(
            createOverlayAtViewportPoint({
              id: 's_missing',
              tool: 'signature',
              point: click,
              viewport: vp,
              sourceRotation: sourceRot,
              extraRotation: extraRot,
              inkColor: '#111111',
              textSize: 12,
            }),
          ).toBeNull();

          // Signature aspect clamping & centering
          for (const [asset, expectedAspect] of [
            [pngNormal, 2],
            [pngWide, 5],
            [pngTall, 1.2],
            [textSig, 3.2],
          ] as const) {
            const sigOv = createOverlayAtViewportPoint({
              id: `s_${asset.id}`,
              tool: 'signature',
              point: click,
              viewport: vp,
              sourceRotation: sourceRot,
              extraRotation: extraRot,
              inkColor: '#111111',
              textSize: 12,
              signatureAsset: asset,
            });
            expect(sigOv?.kind).toBe('signature');
            if (sigOv?.kind === 'signature') {
              expect(sigOv.rotation).toBe(totalRot);
              expect(sigOv.rect.w).toBeCloseTo(180, 4);
              expect(sigOv.rect.h).toBeCloseTo(180 / expectedAspect, 4);
              const sigBox = anchoredPdfRectToViewport(vp, sigOv.rect, sigOv.rotation);
              expect(sigBox.left + sigBox.width / 2).toBeCloseTo(click.x, 4);
              expect(sigBox.top + sigBox.height / 2).toBeCloseTo(click.y, 4);

              // Translate signature by (dx, dy)
              const movedSig = translateOverlayByViewportDelta(sigOv, 42, -19, vp);
              const movedBox = anchoredPdfRectToViewport(vp, movedSig.rect, movedSig.rotation);
              expect(movedBox.left).toBeCloseTo(sigBox.left + 42, 4);
              expect(movedBox.top).toBeCloseTo(sigBox.top - 19, 4);
              expect(movedBox.width).toBeCloseTo(sigBox.width, 4);
              expect(movedBox.height).toBeCloseTo(sigBox.height, 4);
            }
          }

          // 5. Resize signature across ALL 4 screenRotationDelta values (overlay placed at extra=0, viewed at extra=extraRot)
          const baseVp = page.getViewport({ scale, rotation: sourceRot });
          const placedSig = createOverlayAtViewportPoint({
            id: 's_resize',
            tool: 'signature',
            point: { x: 200, y: 200 },
            viewport: baseVp,
            sourceRotation: sourceRot,
            extraRotation: 0,
            inkColor: '#111111',
            textSize: 12,
            signatureAsset: pngNormal,
          });
          expect(placedSig?.kind).toBe('signature');
          if (placedSig?.kind === 'signature') {
            const aspect = placedSig.rect.w / placedSig.rect.h;
            const delta = screenRotationDelta(totalRot, placedSig.rotation);
            const deltaRad = (delta * Math.PI) / 180;
            const ux = Math.round(Math.cos(deltaRad));
            const uy = Math.round(Math.sin(deltaRad));

            // Drag +50px along the overlay's local width axis on screen
            const grown = resizeSignatureOverlayByViewportDelta(
              placedSig,
              ux * 50,
              uy * 50,
              vp,
              totalRot,
              aspect,
            );
            expect(grown.rect.w).toBeCloseTo(placedSig.rect.w + 50 / scale, 4);
            expect(grown.rect.w / grown.rect.h).toBeCloseTo(aspect, 4);

            // Drag +50px perpendicular to the overlay's local width axis -> no width change
            const perp = resizeSignatureOverlayByViewportDelta(
              placedSig,
              -uy * 50,
              ux * 50,
              vp,
              totalRot,
              aspect,
            );
            expect(perp.rect.w).toBeCloseTo(placedSig.rect.w, 4);
            expect(perp.rect.h).toBeCloseTo(placedSig.rect.h, 4);

            // Shrink aggressively -> clamped to min width 48 pt while preserving aspect ratio
            const shrunk = resizeSignatureOverlayByViewportDelta(
              placedSig,
              -ux * 500,
              -uy * 500,
              vp,
              totalRot,
              aspect,
            );
            expect(shrunk.rect.w).toBe(48);
            expect(shrunk.rect.h).toBeCloseTo(48 / aspect, 4);
          }
        }

        await pdfJsDoc.loadingTask.destroy();
      });
    }
  }
});

describe('Compiled PDF screen-to-PDF parity after create + translate + resize with extraRotation', () => {
  for (const sourceRot of ROTATIONS) {
    it(`compiles translated text, marks, and resized text signature upright at /Rotate ${sourceRot} + extraRotation 90 with offset CropBox`, async () => {
      const crop: [number, number, number, number] = [100, 100, 412, 592];
      const extraRot: QuarterTurn = 90;
      const srcBytes = await makeTestPdf(sourceRot, crop);

      const inspected = await inspectPdf('gesture.pdf', srcBytes);
      expect(inspected.ok).toBe(true);
      if (!inspected.ok) return;

      const pdfJsDoc = await pdfjs.getDocument({
        data: new Uint8Array(srcBytes),
        isEvalSupported: false,
      }).promise;
      const pdfJsPage = await pdfJsDoc.getPage(1);
      const totalRot = placementRotation(sourceRot, extraRot);
      const scale = 1.5;
      const vp = pdfJsPage.getViewport({ scale, rotation: totalRot });

      const textClick = { x: 150, y: 180 };
      const createdText = createOverlayAtViewportPoint({
        id: 'tx_1',
        tool: 'text',
        point: textClick,
        viewport: vp,
        sourceRotation: sourceRot,
        extraRotation: extraRot,
        inkColor: '#18181b',
        textSize: 14,
      });
      expect(createdText?.kind).toBe('text');
      if (!createdText || createdText.kind !== 'text') return;
      const movedText = translateOverlayByViewportDelta(
        { ...createdText, text: 'MOVED_OK' },
        30,
        45,
        vp,
      );
      const expectedTextVp1x = pdfPointToViewport(
        pdfJsPage.getViewport({ scale: 1, rotation: totalRot }),
        movedText.at,
      );

      const textSigAsset: SignatureAsset = {
        id: 'sig_compiled',
        label: 'Signed',
        kind: 'text',
        text: 'SIG_PARITY',
        color: '#111111',
        createdAt: 1,
      };
      const createdSig = createOverlayAtViewportPoint({
        id: 'sg_1',
        tool: 'signature',
        point: { x: 240, y: 320 },
        viewport: vp,
        sourceRotation: sourceRot,
        extraRotation: extraRot,
        inkColor: '#111111',
        textSize: 12,
        signatureAsset: textSigAsset,
      });
      expect(createdSig?.kind).toBe('signature');
      if (!createdSig || createdSig.kind !== 'signature') return;
      const movedSig = translateOverlayByViewportDelta(createdSig, -24, 18, vp);
      const resizedSig = resizeSignatureOverlayByViewportDelta(
        movedSig,
        60,
        0,
        vp,
        totalRot,
        movedSig.rect.w / movedSig.rect.h,
      );

      const createdCheck = createOverlayAtViewportPoint({
        id: 'mk_check',
        tool: 'check',
        point: { x: 100, y: 100 },
        viewport: vp,
        sourceRotation: sourceRot,
        extraRotation: extraRot,
        inkColor: '#111111',
        textSize: 14,
      });
      const createdCross = createOverlayAtViewportPoint({
        id: 'mk_cross',
        tool: 'cross',
        point: { x: 130, y: 100 },
        viewport: vp,
        sourceRotation: sourceRot,
        extraRotation: extraRot,
        inkColor: '#111111',
        textSize: 14,
      });
      const createdDot = createOverlayAtViewportPoint({
        id: 'mk_dot',
        tool: 'dot',
        point: { x: 160, y: 100 },
        viewport: vp,
        sourceRotation: sourceRot,
        extraRotation: extraRot,
        inkColor: '#111111',
        textSize: 14,
      });
      await pdfJsDoc.loadingTask.destroy();

      let state = createEmptyDocState();
      state = docReducer(state, { type: 'ADD_SOURCE', source: inspected.source });
      state = docReducer(state, { type: 'ADD_SIGNATURE', asset: textSigAsset });
      state = docReducer(state, {
        type: 'ROTATE_PAGE',
        pageKey: state.pages[0].key,
        delta: extraRot,
      });
      for (const ov of [movedText, resizedSig, createdCheck, createdCross, createdDot]) {
        if (ov) {
          state = docReducer(state, {
            type: 'ADD_OVERLAY',
            pageKey: state.pages[0].key,
            overlay: ov,
          });
        }
      }

      const outBytes = await compileDocument(
        state,
        { keepFillable: false, stripMetadata: true },
        fonts,
      );

      const outJs = await pdfjs.getDocument({
        data: new Uint8Array(outBytes),
        isEvalSupported: false,
      }).promise;
      const outPage = await outJs.getPage(1);
      const outVp = outPage.getViewport({ scale: 1 });
      const tc = await outPage.getTextContent();

      const textItem = tc.items.find((it) => 'str' in it && it.str.includes('MOVED_OK'));
      expect(textItem).toBeDefined();
      if (textItem && 'transform' in textItem) {
        const [a, b, , , tx, ty] = pdfjs.Util.transform(outVp.transform, textItem.transform);
        expect(Math.round((Math.atan2(b, a) * 180) / Math.PI)).toBe(0);
        expect(Math.abs(tx - expectedTextVp1x.x)).toBeLessThanOrEqual(1.5);
        expect(Math.abs(ty - expectedTextVp1x.y)).toBeLessThanOrEqual(1.5);
      }

      const sigItem = tc.items.find((it) => 'str' in it && it.str.includes('SIG_PARITY'));
      expect(sigItem).toBeDefined();
      if (sigItem && 'transform' in sigItem) {
        const [a, b, , , tx, ty] = pdfjs.Util.transform(outVp.transform, sigItem.transform);
        expect(Math.round((Math.atan2(b, a) * 180) / Math.PI)).toBe(0);
        const offset = rotatePoint(
          resizedSig.rect.w * TEXT_SIGNATURE_METRICS.baselineXRatio,
          resizedSig.rect.h * TEXT_SIGNATURE_METRICS.baselineYRatio,
          resizedSig.rotation,
        );
        const expectedSigVp = pdfPointToViewport(outVp, {
          x: resizedSig.rect.x + offset.x,
          y: resizedSig.rect.y + offset.y,
        });
        expect(Math.abs(tx - expectedSigVp.x)).toBeLessThanOrEqual(1.5);
        expect(Math.abs(ty - expectedSigVp.y)).toBeLessThanOrEqual(1.5);
        expect(Math.hypot(a, b)).toBeCloseTo(computeTextSignatureFontSize(resizedSig.rect.h), 1);
      }

      await outJs.loadingTask.destroy();
    });
  }
});
