import {
  PDFDocument,
  PDFPage,
  PDFFont,
  PDFArray,
  PDFDict,
  PDFName,
  PDFRef,
  PDFStream,
  PDFTextField,
  PDFCheckBox,
  PDFRadioGroup,
  PDFDropdown,
  degrees,
  rgb,
  LineCapStyle,
} from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import {
  canKeepFillable,
  type DocState,
  type ExportOptions,
  type FieldValue,
  type Overlay,
  type PageRef,
  type SignatureAsset,
  type SourceId,
} from '../state/doc-state';
import { normalizeQuarterTurn } from '../geometry';
import type { FontBundle } from './fonts';

function hexToRgb(hex: string) {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return rgb(0.09, 0.09, 0.11);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return rgb(0.09, 0.09, 0.11);
  }
  return rgb(r, g, b);
}

function deleteDictKeyAndRef(doc: PDFDocument, dict: PDFDict, keyName: string): void {
  const key = PDFName.of(keyName);
  const val = dict.get(key);
  dict.delete(key);
  if (val instanceof PDFRef) {
    doc.context.delete(val);
  }
}

function removeXfaStreams(doc: PDFDocument): void {
  const acroForm = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (!acroForm) return;
  const xfaKey = PDFName.of('XFA');
  const xfaVal = acroForm.get(xfaKey);
  if (!xfaVal) return;
  if (xfaVal instanceof PDFRef) {
    doc.context.delete(xfaVal);
  } else {
    const arr = doc.context.lookup(xfaVal);
    if (arr instanceof PDFArray) {
      for (let i = 0; i < arr.size(); i++) {
        const entry = arr.get(i);
        if (entry instanceof PDFRef) doc.context.delete(entry);
      }
    }
  }
  acroForm.delete(xfaKey);
}

function applyFieldValues(
  doc: PDFDocument,
  values: Record<string, FieldValue> | undefined,
  unicodeFont: PDFFont,
  deleteXfa: boolean,
): void {
  if (deleteXfa) {
    removeXfaStreams(doc);
  }
  const form = doc.getForm();
  if (deleteXfa && form.hasXFA()) {
    form.deleteXFA();
  }
  const fields = form.getFields();
  if (fields.length === 0) return;

  if (values) {
    for (const field of fields) {
      const name = field.getName();
      if (!Object.hasOwn(values, name)) continue;
      const val = values[name];

      if (field instanceof PDFTextField && typeof val === 'string') {
        field.setText(val);
      } else if (field instanceof PDFCheckBox && typeof val === 'boolean') {
        if (val) field.check();
        else field.uncheck();
      } else if (field instanceof PDFRadioGroup && typeof val === 'string') {
        if (val) {
          try {
            field.select(val);
          } catch {
            // Ignore option missing from group
          }
        } else {
          field.clear();
        }
      } else if (field instanceof PDFDropdown) {
        if (typeof val === 'string' && val) {
          try {
            field.select(val);
          } catch {
            // Ignore invalid option
          }
        } else if (Array.isArray(val) && val.length > 0) {
          try {
            field.select(val);
          } catch {
            // Ignore invalid options
          }
        } else {
          field.clear();
        }
      }
    }
  }

  form.updateFieldAppearances(unicodeFont);
}

function rotatePoint(
  originX: number,
  originY: number,
  dx: number,
  dy: number,
  deg: number,
): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: originX + dx * cos - dy * sin,
    y: originY + dx * sin + dy * cos,
  };
}

async function drawOverlaysOnPage(
  outDoc: PDFDocument,
  page: PDFPage,
  overlays: Overlay[],
  signatures: Record<string, SignatureAsset>,
  unicodeFont: PDFFont,
  signatureFont: PDFFont,
  embeddedPngCache: Map<string, Awaited<ReturnType<PDFDocument['embedPng']>>>,
): Promise<void> {
  for (const overlay of overlays) {
    if (overlay.kind === 'text') {
      if (!overlay.text) continue;
      const lines = overlay.text.split(/\r?\n/);
      const lineHeight = overlay.size * 1.25;
      const color = hexToRgb(overlay.color);
      for (let i = 0; i < lines.length; i++) {
        const pt = rotatePoint(
          overlay.at.x,
          overlay.at.y,
          0,
          -i * lineHeight,
          overlay.rotation,
        );
        page.drawText(lines[i], {
          x: pt.x,
          y: pt.y,
          size: overlay.size,
          font: unicodeFont,
          color,
          rotate: degrees(overlay.rotation),
        });
      }
    } else if (overlay.kind === 'mark') {
      const s = overlay.size;
      const color = hexToRgb(overlay.color);
      const thickness = Math.max(1.5, s * 0.14);
      const r = overlay.rotation;
      const ox = overlay.at.x;
      const oy = overlay.at.y;

      if (overlay.glyph === 'check') {
        const p1 = rotatePoint(ox, oy, s * 0.1, s * 0.45, r);
        const p2 = rotatePoint(ox, oy, s * 0.38, s * 0.15, r);
        const p3 = rotatePoint(ox, oy, s * 0.92, s * 0.85, r);
        page.drawLine({ start: p1, end: p2, thickness, color, lineCap: LineCapStyle.Round });
        page.drawLine({ start: p2, end: p3, thickness, color, lineCap: LineCapStyle.Round });
      } else if (overlay.glyph === 'cross') {
        const a1 = rotatePoint(ox, oy, s * 0.15, s * 0.15, r);
        const a2 = rotatePoint(ox, oy, s * 0.85, s * 0.85, r);
        const b1 = rotatePoint(ox, oy, s * 0.15, s * 0.85, r);
        const b2 = rotatePoint(ox, oy, s * 0.85, s * 0.15, r);
        page.drawLine({ start: a1, end: a2, thickness, color, lineCap: LineCapStyle.Round });
        page.drawLine({ start: b1, end: b2, thickness, color, lineCap: LineCapStyle.Round });
      } else if (overlay.glyph === 'dot') {
        const center = rotatePoint(ox, oy, s * 0.5, s * 0.5, r);
        page.drawCircle({ x: center.x, y: center.y, size: s * 0.28, color });
      }
    } else if (overlay.kind === 'signature') {
      const asset = Object.hasOwn(signatures, overlay.signatureId)
        ? signatures[overlay.signatureId]
        : undefined;
      if (!asset) continue;

      if (asset.kind === 'png') {
        let img = embeddedPngCache.get(asset.id);
        if (!img) {
          img = await outDoc.embedPng(asset.bytes);
          embeddedPngCache.set(asset.id, img);
        }
        page.drawImage(img, {
          x: overlay.rect.x,
          y: overlay.rect.y,
          width: overlay.rect.w,
          height: overlay.rect.h,
          rotate: degrees(overlay.rotation),
        });
      } else if (asset.kind === 'text') {
        const textSize = Math.max(10, overlay.rect.h * 0.72);
        const baselineOffset = rotatePoint(
          overlay.rect.x,
          overlay.rect.y,
          overlay.rect.w * 0.04,
          overlay.rect.h * 0.22,
          overlay.rotation,
        );
        page.drawText(asset.text, {
          x: baselineOffset.x,
          y: baselineOffset.y,
          size: textSize,
          font: signatureFont,
          color: hexToRgb(asset.color),
          rotate: degrees(overlay.rotation),
        });
      }
    }
  }
}

function stripResourceMetadata(
  doc: PDFDocument,
  dict: PDFDict,
  visited: Set<PDFDict>,
): void {
  if (visited.has(dict)) return;
  visited.add(dict);
  deleteDictKeyAndRef(doc, dict, 'Metadata');
  deleteDictKeyAndRef(doc, dict, 'PieceInfo');
  for (const [, v] of dict.entries()) {
    const resolved = doc.context.lookup(v);
    if (resolved instanceof PDFDict) {
      stripResourceMetadata(doc, resolved, visited);
    } else if (resolved instanceof PDFStream) {
      stripResourceMetadata(doc, resolved.dict, visited);
    }
  }
}

export function stripDocMetadata(doc: PDFDocument): void {
  // Remove legacy /Info dict (including custom keys) and trailer /ID
  const infoRef = doc.context.trailerInfo.Info;
  if (infoRef instanceof PDFRef) {
    doc.context.delete(infoRef);
  }
  delete doc.context.trailerInfo.Info;
  delete doc.context.trailerInfo.ID;

  // Remove Catalog-level XMP /Metadata and /PieceInfo
  deleteDictKeyAndRef(doc, doc.catalog, 'Metadata');
  deleteDictKeyAndRef(doc, doc.catalog, 'PieceInfo');

  // Walk every page, its /Resources XObjects/fonts, and non-widget annotations
  const visited = new Set<PDFDict>();
  for (const page of doc.getPages()) {
    deleteDictKeyAndRef(doc, page.node, 'Metadata');
    deleteDictKeyAndRef(doc, page.node, 'PieceInfo');

    const res = page.node.Resources();
    if (res) stripResourceMetadata(doc, res, visited);

    const annots = page.node.Annots();
    if (annots) {
      for (let i = 0; i < annots.size(); i++) {
        const annot = annots.lookup(i);
        if (
          annot instanceof PDFDict &&
          annot.lookup(PDFName.of('Subtype')) !== PDFName.of('Widget')
        ) {
          annot.delete(PDFName.of('T'));
          annot.delete(PDFName.of('M'));
          annot.delete(PDFName.of('CreationDate'));
        }
      }
    }
  }
}

export async function compileDocument(
  state: DocState,
  opts: ExportOptions,
  fonts: FontBundle,
): Promise<Uint8Array> {
  const targetPages: PageRef[] = opts.pageKeys
    ? state.pages.filter((p) => opts.pageKeys!.includes(p.key))
    : state.pages;

  if (targetPages.length === 0) {
    throw new Error('No pages selected for export.');
  }

  // Only allow in-place fillable save when exporting all pages of one source in original order
  // so deleted/excluded pages' indirect streams and AcroForm fields can never leak.
  const effectiveKeepFillable =
    opts.keepFillable && canKeepFillable(state, opts.pageKeys);

  if (effectiveKeepFillable) {
    const sourceId = targetPages[0].sourceId;
    const source = state.sources[sourceId];
    const doc = await PDFDocument.load(source.bytes, {
      password: source.password,
      updateMetadata: false,
      preserveXFA: true,
    });
    doc.registerFontkit(fontkit);
    const unicodeFont = await doc.embedFont(fonts.unicode, { subset: true });
    const signatureFont = await doc.embedFont(fonts.signature, { subset: true });

    applyFieldValues(
      doc,
      state.fieldValues[sourceId],
      unicodeFont,
      source.hasXfa && !source.isDynamicXfa,
    );

    const embeddedPngCache = new Map<string, Awaited<ReturnType<PDFDocument['embedPng']>>>();
    for (let i = 0; i < targetPages.length; i++) {
      const pageRef = targetPages[i];
      const page = doc.getPage(i);
      const totalRot = normalizeQuarterTurn(
        page.getRotation().angle + pageRef.extraRotation,
      );
      page.setRotation(degrees(totalRot));
      await drawOverlaysOnPage(
        doc,
        page,
        pageRef.overlays,
        state.signatures,
        unicodeFont,
        signatureFont,
        embeddedPngCache,
      );
    }

    if (opts.stripMetadata) stripDocMetadata(doc);
    return doc.save({ useObjectStreams: true });
  }

  // Standard path: flatten each source BEFORE copyPages so values survive merges
  // and excluded/deleted pages are never copied into the output PDF context.
  const referencedSourceIds = Array.from(new Set(targetPages.map((p) => p.sourceId)));
  const preparedSources = new Map<SourceId, PDFDocument>();

  for (const sourceId of referencedSourceIds) {
    const source = state.sources[sourceId];
    const srcDoc = await PDFDocument.load(source.bytes, {
      password: source.password,
      updateMetadata: false,
      preserveXFA: true,
    });
    srcDoc.registerFontkit(fontkit);
    const srcUnicodeFont = await srcDoc.embedFont(fonts.unicode, { subset: true });

    applyFieldValues(
      srcDoc,
      state.fieldValues[sourceId],
      srcUnicodeFont,
      source.hasXfa && !source.isDynamicXfa,
    );

    if (srcDoc.getForm().getFields().length > 0) {
      srcDoc.getForm().flatten();
    }

    preparedSources.set(sourceId, srcDoc);
  }

  const outDoc = await PDFDocument.create({ updateMetadata: false });
  outDoc.registerFontkit(fontkit);
  const outUnicodeFont = await outDoc.embedFont(fonts.unicode, { subset: true });
  const outSignatureFont = await outDoc.embedFont(fonts.signature, { subset: true });
  const embeddedPngCache = new Map<string, Awaited<ReturnType<PDFDocument['embedPng']>>>();

  for (const pageRef of targetPages) {
    const srcDoc = preparedSources.get(pageRef.sourceId)!;
    const [copiedPage] = await outDoc.copyPages(srcDoc, [pageRef.sourcePageIndex]);
    outDoc.addPage(copiedPage);

    const baseRot = copiedPage.getRotation().angle;
    const totalRot = normalizeQuarterTurn(baseRot + pageRef.extraRotation);
    copiedPage.setRotation(degrees(totalRot));

    await drawOverlaysOnPage(
      outDoc,
      copiedPage,
      pageRef.overlays,
      state.signatures,
      outUnicodeFont,
      outSignatureFont,
      embeddedPngCache,
    );
  }

  if (opts.stripMetadata) {
    stripDocMetadata(outDoc);
  }

  return outDoc.save({ useObjectStreams: true });
}
