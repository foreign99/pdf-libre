import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument, PDFName, StandardFonts, rgb } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { compileDocument, type FontBundle } from '../src/compile/compile';
import { inspectPdf } from '../src/compile/inspect';
import { buildPdfFromImages, replacePagesWithRasters } from '../src/compile/image-to-pdf';
import { createExportPipeline, deriveExportPlan } from '../src/export/export-pipeline';
import { buildImageZip } from '../src/export/zip';
import {
  createRedactOverlayFromViewportRect,
  resizeRedactOverlayByViewportDelta,
  anchoredPdfRectToViewport,
  type ViewportLike,
} from '../src/geometry';
import { createEmptyDocState, type DocState, type QuarterTurn } from '../src/state/doc-state';
import { docReducer } from '../src/state/reducer';
import { unzipSync } from 'fflate';

const FONTS: FontBundle = {
  unicode: readFileSync(resolve('public/fonts/Inter-Regular.ttf')),
  signature: readFileSync(resolve('public/fonts/Caveat-SemiBold.ttf')),
};

const MINIMAL_PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
    'base64',
  ),
);

async function makeTwoPageSecretPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Confidential Salary Memo');
  doc.setAuthor('Jane Doe');
  const font = await doc.embedFont(StandardFonts.Helvetica);

  const p1 = doc.addPage([612, 792]);
  p1.drawText('SECRET-SSN-123-45-6789', { x: 72, y: 700, size: 16, font, color: rgb(0, 0, 0) });

  const p2 = doc.addPage([612, 792]);
  p2.drawText('PUBLIC-APPENDIX-PAGE-2', { x: 72, y: 700, size: 16, font, color: rgb(0, 0, 0) });

  return doc.save();
}

async function extractPageText(bytes: Uint8Array, pageNum: number, password = ''): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const proxy = await pdfjs.getDocument({
    data: copy,
    password,
    isEvalSupported: false,
    enableXfa: false,
  }).promise;
  try {
    const page = await proxy.getPage(pageNum);
    const content = await page.getTextContent();
    return content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .trim();
  } finally {
    await proxy.loadingTask.destroy();
  }
}

describe('AES-256 encryption, unlock, and true permanent redaction', () => {
  it('encrypts compiled PDF with AES-256, rejects wrong password, and unlocks back cleanly', async () => {
    const rawBytes = await makeTwoPageSecretPdf();
    const inspected = await inspectPdf('memo.pdf', rawBytes, '');
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) return;
    expect(inspected.source.wasPasswordProtected).toBe(false);

    const state = docReducer(createEmptyDocState(), { type: 'ADD_SOURCE', source: inspected.source });

    const encrypted = await compileDocument(
      state,
      {
        keepFillable: false,
        stripMetadata: true,
        encryption: {
          userPassword: 'top-secret-pass',
          permissions: { printing: false, copying: false, modifying: false },
        },
      },
      FONTS,
    );

    // Must fail without password and with wrong password
    const noPw = await inspectPdf('protected.pdf', encrypted, '');
    expect(noPw.ok).toBe(false);
    if (!noPw.ok) expect(noPw.needsPassword).toBe(true);

    const wrongPw = await inspectPdf('protected.pdf', encrypted, 'wrong');
    expect(wrongPw.ok).toBe(false);
    if (!wrongPw.ok) expect(wrongPw.needsPassword).toBe(true);

    // Must open with correct password and mark wasPasswordProtected = true
    const reopened = await inspectPdf('protected.pdf', encrypted, 'top-secret-pass');
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) return;
    expect(reopened.source.wasPasswordProtected).toBe(true);
    expect(reopened.source.pageCount).toBe(2);

    // Re-exporting without encryption unlocks cleanly (plan reflects unlockingEncryptedSource)
    const unlockedState = docReducer(createEmptyDocState(), {
      type: 'ADD_SOURCE',
      source: reopened.source,
    });
    const plan = deriveExportPlan(unlockedState, {
      format: 'pdf',
      filename: 'unlocked.pdf',
      compression: 'standard',
      opts: { keepFillable: false, stripMetadata: true },
    });
    expect(plan.unlockingEncryptedSource).toBe(true);

    const unlockedBytes = await compileDocument(
      unlockedState,
      { keepFillable: false, stripMetadata: true },
      FONTS,
    );
    const reopenUnlocked = await inspectPdf('unlocked.pdf', unlockedBytes, '');
    expect(reopenUnlocked.ok).toBe(true);
    if (reopenUnlocked.ok) {
      expect(reopenUnlocked.source.wasPasswordProtected).toBe(false);
    }
  });

  it('permanently destroys underlying text on redacted pages while keeping unredacted pages vector', async () => {
    const rawBytes = await makeTwoPageSecretPdf();
    const inspected = await inspectPdf('memo.pdf', rawBytes, '');
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) return;

    let state: DocState = docReducer(createEmptyDocState(), {
      type: 'ADD_SOURCE',
      source: inspected.source,
    });
    const page1Key = state.pages[0].key;
    state = docReducer(state, {
      type: 'ADD_OVERLAY',
      pageKey: page1Key,
      overlay: {
        id: 'rd_1',
        kind: 'redact',
        rect: { x: 60, y: 690, w: 260, h: 30 },
        rotation: 0,
      },
    });

    // Plan must forbid keepFillable and force stripMetadata when any redaction exists
    const plan = deriveExportPlan(state, {
      format: 'pdf',
      filename: 'redacted.pdf',
      compression: 'standard',
      opts: { keepFillable: true, stripMetadata: false },
    });
    expect(plan.redactionCount).toBe(1);
    expect(plan.redactedPageIndices).toEqual([0]);
    expect(plan.canKeepFillable).toBe(false);
    expect(plan.effectiveKeepFillable).toBe(false);
    expect(plan.effectiveStripMetadata).toBe(true);

    const rasterizedIndices: number[] = [];
    const pipeline = createExportPipeline({
      engine: {
        compileDocument: (s, o) => compileDocument(s, o, FONTS),
        buildPdfFromImages: (pages, strip, encryption) =>
          buildPdfFromImages(pages, { stripMetadata: strip, encryption }),
        replacePagesWithRasters: (pdfBytes, replacements, opts) =>
          replacePagesWithRasters(pdfBytes, replacements, opts),
      },
      rasterizePdfPages: async (_bytes, opts) => {
        rasterizedIndices.push(...(opts.pageIndices ?? []));
        return (opts.pageIndices ?? []).map(() => ({
          bytes: MINIMAL_PNG,
          kind: 'png' as const,
          width: 1,
          height: 1,
          pageWidthPt: 612,
          pageHeightPt: 792,
        }));
      },
    });

    const result = await pipeline.run(state, {
      format: 'pdf',
      filename: 'redacted.pdf',
      compression: 'standard',
      opts: {
        keepFillable: true,
        stripMetadata: false,
        encryption: { userPassword: 'redact-lock' },
      },
    });

    // Only page 0 was rasterized; page 1 stayed lossless vector
    expect(rasterizedIndices).toEqual([0]);
    expect(result.toastMessage.title).toContain('Redacted');

    // Verify encrypted output unlocks with password, page 1 has ZERO extractable text,
    // page 2 still preserves crisp selectable vector text, and metadata was scrubbed
    const p1Text = await extractPageText(result.bytes, 1, 'redact-lock');
    const p2Text = await extractPageText(result.bytes, 2, 'redact-lock');
    expect(p1Text).toBe('');
    expect(p2Text).toContain('PUBLIC-APPENDIX-PAGE-2');

    const loaded = await PDFDocument.load(result.bytes, {
      password: 'redact-lock',
      updateMetadata: false,
    });
    expect(loaded.getPageCount()).toBe(2);
    expect(loaded.context.trailerInfo.Info).toBeUndefined();
    expect(loaded.catalog.get(PDFName.of('Metadata'))).toBeUndefined();
  });

  it('sanitizes Zip Slip and Windows-illegal entry names inside buildImageZip', () => {
    const zipBytes = buildImageZip([
      { filename: '../../evil:file?.png', bytes: MINIMAL_PNG },
    ]);
    const extracted = unzipSync(zipBytes);
    const names = Object.keys(extracted);
    expect(names).toHaveLength(1);
    expect(names[0]).not.toContain('/');
    expect(names[0]).not.toContain('\\');
    expect(names[0]).not.toContain(':');
    expect(names[0]).not.toContain('?');
    expect(names[0].startsWith('.')).toBe(false);
  });

  it('keeps top-left visual corner pinned when resizing a redaction box across all rotations', async () => {
    const rawBytes = await makeTwoPageSecretPdf();
    const copy = new Uint8Array(rawBytes.byteLength);
    copy.set(rawBytes);
    const proxy = await pdfjs.getDocument({
      data: copy,
      isEvalSupported: false,
      enableXfa: false,
    }).promise;

    try {
      const page = await proxy.getPage(1);
      const turns: QuarterTurn[] = [0, 90, 180, 270];
      for (const rot of turns) {
        const vp = page.getViewport({ scale: 1.5, rotation: rot }) as unknown as ViewportLike;
        const created = createRedactOverlayFromViewportRect({
          id: `r_${rot}`,
          rect: { left: 100, top: 120, width: 150, height: 30 },
          viewport: vp,
          sourceRotation: rot,
          extraRotation: 0,
        });
        const before = anchoredPdfRectToViewport(vp, created.rect, created.rotation);
        const resized = resizeRedactOverlayByViewportDelta(created, 45, 18, vp, rot);
        const after = anchoredPdfRectToViewport(vp, resized.rect, resized.rotation);

        expect(after.left).toBeCloseTo(before.left, 1);
        expect(after.top).toBeCloseTo(before.top, 1);
        expect(after.width).toBeCloseTo(before.width + 45, 1);
        expect(after.height).toBeCloseTo(before.height + 18, 1);
      }
    } finally {
      await proxy.loadingTask.destroy();
    }
  });
});
