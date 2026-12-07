import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFStream, StandardFonts } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { inspectPdf } from '../src/compile/inspect';
import { compileDocument } from '../src/compile/compile';
import { canKeepFillable, createEmptyDocState } from '../src/state/doc-state';
import { docReducer } from '../src/state/reducer';
import { createInitialHistory, historyReducer } from '../src/state/history';
import type { FontBundle } from '../src/compile/compile';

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

async function extractText(bytes: Uint8Array): Promise<string> {
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    useSystemFonts: false,
  }).promise;
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    out += tc.items.map((it) => ('str' in it ? it.str : '')).join(' ') + '\n';
  }
  await doc.loadingTask.destroy();
  return out;
}

async function makeFillablePdf(fieldName: string, label: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(label, { x: 50, y: 720, size: 14, font });
  const tf = doc.getForm().createTextField(fieldName);
  tf.addToPage(page, { x: 50, y: 650, width: 300, height: 24 });
  return doc.save();
}

describe('Opus 5.5 adversarial probe regressions', () => {
  it('P1: merging two fillable PDFs with identical field names preserves both values', async () => {
    const resA = await inspectPdf('a.pdf', await makeFillablePdf('student_name', 'Form A'));
    const resB = await inspectPdf('b.pdf', await makeFillablePdf('student_name', 'Form B'));
    expect(resA.ok).toBe(true);
    expect(resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;

    let state = createEmptyDocState();
    state = docReducer(state, { type: 'ADD_SOURCE', source: resA.source });
    state = docReducer(state, { type: 'ADD_SOURCE', source: resB.source });
    state = docReducer(state, {
      type: 'SET_FIELD_VALUE',
      sourceId: resA.source.id,
      fieldName: 'student_name',
      value: 'Alice',
    });
    state = docReducer(state, {
      type: 'SET_FIELD_VALUE',
      sourceId: resB.source.id,
      fieldName: 'student_name',
      value: 'Bob',
    });

    const out = await compileDocument(
      state,
      { keepFillable: true, stripMetadata: true }, // multi-source must force flatten
      fonts,
    );
    const text = await extractText(out);
    expect(text).toContain('Alice');
    expect(text).toContain('Bob');
  });

  it('P2: non-WinAnsi Unicode names round-trip without "?" corruption', async () => {
    const res = await inspectPdf('unicode.pdf', await makeFillablePdf('name', 'Unicode'));
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const value = 'Zoë Ğülşen Łukasz Đorđe';
    let state = createEmptyDocState();
    state = docReducer(state, { type: 'ADD_SOURCE', source: res.source });
    state = docReducer(state, {
      type: 'SET_FIELD_VALUE',
      sourceId: res.source.id,
      fieldName: 'name',
      value,
    });

    const out = await compileDocument(
      state,
      { keepFillable: false, stripMetadata: true },
      fonts,
    );
    const text = await extractText(out);
    expect(text).toContain(value);
    expect(text).not.toContain('?');
  });

  it('P4: owner-restricted PDF opens with empty password, edits, and exports cleanly', async () => {
    const src = await PDFDocument.create();
    const font = await src.embedFont(StandardFonts.Helvetica);
    src.addPage([612, 792]).drawText('Restricted form', { x: 50, y: 700, size: 14, font });
    src.encrypt({ userPassword: '', ownerPassword: 'owner', permissions: { modifying: false } });
    const encBytes = await src.save();

    const res = await inspectPdf('restricted.pdf', encBytes);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    let state = createEmptyDocState();
    state = docReducer(state, { type: 'ADD_SOURCE', source: res.source });
    state = docReducer(state, {
      type: 'ADD_OVERLAY',
      pageKey: state.pages[0].key,
      overlay: {
        id: 'ov1',
        kind: 'text',
        at: { x: 50, y: 650 },
        rotation: 0,
        text: 'Filled Locally',
        size: 14,
        color: '#18181b',
      },
    });

    const out = await compileDocument(
      state,
      { keepFillable: false, stripMetadata: true },
      fonts,
    );
    const text = await extractText(out);
    expect(text).toContain('Restricted form');
    expect(text).toContain('Filled Locally');
  });

  it('Single-source keepFillable preserves interactive fields and strips metadata', async () => {
    const srcDoc = await PDFDocument.create();
    srcDoc.setAuthor('Secret Student');
    srcDoc.setCreator('Secret App');
    const page = srcDoc.addPage([612, 792]);
    const tf = srcDoc.getForm().createTextField('email');
    tf.addToPage(page, { x: 50, y: 650, width: 250, height: 24 });
    const bytes = await srcDoc.save();

    const res = await inspectPdf('single.pdf', bytes);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    let state = createEmptyDocState();
    state = docReducer(state, { type: 'ADD_SOURCE', source: res.source });
    state = docReducer(state, {
      type: 'SET_FIELD_VALUE',
      sourceId: res.source.id,
      fieldName: 'email',
      value: 'student@campus.edu',
    });

    const out = await compileDocument(
      state,
      { keepFillable: true, stripMetadata: true },
      fonts,
    );

    const reloaded = await PDFDocument.load(out, { updateMetadata: false });
    expect(reloaded.getForm().getTextField('email').getText()).toBe('student@campus.edu');
    expect(reloaded.getAuthor() ?? '').toBe('');
    expect(reloaded.getCreator() ?? '').toBe('');
  });

  it('History baseline: opening initial PDF leaves Undo disabled, edits & merges are undoable', async () => {
    const resA = await inspectPdf('a.pdf', await makeFillablePdf('f1', 'Doc A'));
    const resB = await inspectPdf('b.pdf', await makeFillablePdf('f2', 'Doc B'));
    expect(resA.ok && resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;

    let h = createInitialHistory();
    h = historyReducer(h, { type: 'ADD_SOURCE', source: resA.source });
    expect(h.past.length).toBe(0);

    h = historyReducer(h, {
      type: 'SET_FIELD_VALUE',
      sourceId: resA.source.id,
      fieldName: 'f1',
      value: 'Edited',
    });
    expect(h.past.length).toBe(1);

    h = historyReducer(h, { type: 'ADD_SOURCE', source: resB.source });
    expect(h.present.pages.length).toBe(2);
    expect(h.past.length).toBe(2);

    h = historyReducer(h, { type: 'UNDO' });
    expect(h.present.pages.length).toBe(1);
  });

  it('Security F1: stripDocMetadata removes Catalog & Page XMP /Metadata and /PieceInfo on both export paths', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText('Body', { x: 50, y: 700, size: 12, font });
    doc.catalog.set(
      PDFName.of('Metadata'),
      doc.context.register(doc.context.flateStream('<xmp>SECRET_CATALOG_AUTHOR</xmp>')),
    );
    page.node.set(
      PDFName.of('Metadata'),
      doc.context.register(doc.context.flateStream('<xmp>SECRET_PAGE_META</xmp>')),
    );
    const ins = await inspectPdf('xmp.pdf', await doc.save());
    expect(ins.ok).toBe(true);
    if (!ins.ok) return;

    const state = docReducer(createEmptyDocState(), { type: 'ADD_SOURCE', source: ins.source });
    for (const keepFillable of [true, false]) {
      const out = await compileDocument(state, { keepFillable, stripMetadata: true }, fonts);
      const re = await PDFDocument.load(out, { updateMetadata: false });
      expect(re.catalog.lookup(PDFName.of('Metadata')) instanceof PDFStream).toBe(false);
      expect(re.getPage(0).node.lookup(PDFName.of('Metadata')) instanceof PDFStream).toBe(false);
      expect(re.context.trailerInfo.Info).toBeUndefined();
    }
  });

  it('Security F2: deleting or subsetting pages disallows keepFillable and purges deleted-page fields/content', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p1 = doc.addPage([612, 792]);
    p1.drawText('PUBLIC_PAGE_1', { x: 50, y: 700, size: 12, font });
    const p2 = doc.addPage([612, 792]);
    p2.drawText('CONFIDENTIAL_DELETED_PAGE_2', { x: 50, y: 700, size: 12, font });
    doc.getForm().createTextField('secret_field').addToPage(p2, { x: 50, y: 600, width: 200, height: 24 });

    const ins = await inspectPdf('two-pages.pdf', await doc.save());
    expect(ins.ok).toBe(true);
    if (!ins.ok) return;

    let state = docReducer(createEmptyDocState(), { type: 'ADD_SOURCE', source: ins.source });
    state = docReducer(state, {
      type: 'SET_FIELD_VALUE',
      sourceId: ins.source.id,
      fieldName: 'secret_field',
      value: 'TOP_SECRET_VALUE',
    });
    state = docReducer(state, { type: 'DELETE_PAGE', pageKey: state.pages[1].key });

    expect(canKeepFillable(state)).toBe(false);
    const out = await compileDocument(state, { keepFillable: true, stripMetadata: true }, fonts);
    const re = await PDFDocument.load(out);
    expect(re.getPageCount()).toBe(1);
    expect(re.getForm().getFields()).toHaveLength(0);
    const text = await extractText(out);
    expect(text).toContain('PUBLIC_PAGE_1');
    expect(text).not.toContain('CONFIDENTIAL_DELETED_PAGE_2');
    expect(text).not.toContain('TOP_SECRET_VALUE');
  });

  it('Security F3: AcroForm field named __proto__ does not corrupt checkbox state or clear dropdown on export', async () => {
    const doc1 = await PDFDocument.create();
    const p1 = doc1.addPage([612, 792]);
    doc1.getForm().createCheckBox('__proto__').addToPage(p1, { x: 50, y: 700, width: 16, height: 16 });
    const ins1 = await inspectPdf('proto-cb.pdf', await doc1.save());
    expect(ins1.ok).toBe(true);
    if (!ins1.ok) return;
    const s1 = docReducer(createEmptyDocState(), { type: 'ADD_SOURCE', source: ins1.source });
    expect(Object.hasOwn(s1.fieldValues[ins1.source.id], '__proto__')).toBe(true);
    expect(s1.fieldValues[ins1.source.id]['__proto__']).toBe(false);

    const doc2 = await PDFDocument.create();
    const p2 = doc2.addPage([612, 792]);
    const dd = doc2.getForm().createDropdown('__proto__');
    dd.addOptions(['OptionA', 'OptionB']);
    dd.select('OptionA');
    dd.addToPage(p2, { x: 50, y: 650, width: 150, height: 24 });
    const ins2 = await inspectPdf('proto-dd.pdf', await doc2.save());
    expect(ins2.ok).toBe(true);
    if (!ins2.ok) return;
    const s2 = docReducer(createEmptyDocState(), { type: 'ADD_SOURCE', source: ins2.source });
    const out2 = await compileDocument(s2, { keepFillable: true, stripMetadata: false }, fonts);
    const re2 = await PDFDocument.load(out2);
    expect(re2.getForm().getDropdown('__proto__').getSelected()).toEqual(['OptionA']);
  });

  it('Security F4: wiping signatures scrubs Undo/Redo history and CLEAR_DOCUMENT clears RAM signatures', () => {
    const asset = {
      id: 'sig_1',
      label: 'My Sig',
      kind: 'text' as const,
      text: 'Jane Doe',
      color: '#111111',
      createdAt: 1,
    };
    let h = createInitialHistory();
    h = historyReducer(h, { type: 'ADD_SIGNATURE', asset });
    h = historyReducer(h, { type: 'WIPE_SIGNATURES' });
    expect(Object.keys(h.present.signatures)).toHaveLength(0);
    h = historyReducer(h, { type: 'UNDO' });
    expect(Object.keys(h.present.signatures)).toHaveLength(0);

    h = historyReducer(h, { type: 'ADD_SIGNATURE', asset });
    h = historyReducer(h, { type: 'CLEAR_DOCUMENT' });
    expect(Object.keys(h.present.signatures)).toHaveLength(0);
  });
});
