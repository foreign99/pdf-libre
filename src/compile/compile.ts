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
  countRedactions,
  type DocState,
  type ExportOptions,
  type FieldValue,
  type Overlay,
  type PageRef,
  type PdfEncryptionOptions,
  type SignatureAsset,
  type SourceId,
} from '../state/doc-state';
import {
  MARK_GLYPHS,
  TEXT_LINE_HEIGHT_RATIO,
  TEXT_SIGNATURE_METRICS,
  computeTextSignatureFontSize,
  normalizeQuarterTurn,
  rotatePoint,
} from '../geometry';

export interface FontBundle {
  unicode: Uint8Array;
  signature: Uint8Array;
}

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

function offsetRotated(
  originX: number,
  originY: number,
  dx: number,
  dy: number,
  deg: number,
): { x: number; y: number } {
  const r = rotatePoint(dx, dy, deg);
  return { x: originX + r.x, y: originY + r.y };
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
  // Draw non-redaction overlays first so redaction masks always burn cleanly on top.
  const orderedOverlays = [
    ...overlays.filter((o) => o.kind !== 'redact'),
    ...overlays.filter((o) => o.kind === 'redact'),
  ];

  for (const overlay of orderedOverlays) {
    if (overlay.kind === 'text') {
      if (!overlay.text) continue;
      const lines = overlay.text.split(/\r?\n/);
      const lineHeight = overlay.size * TEXT_LINE_HEIGHT_RATIO;
      const color = hexToRgb(overlay.color);
      for (let i = 0; i < lines.length; i++) {
        const pt = offsetRotated(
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
      const r = overlay.rotation;
      const ox = overlay.at.x;
      const oy = overlay.at.y;
      const desc = MARK_GLYPHS[overlay.glyph];

      if (desc.kind === 'polylines') {
        const thickness = Math.max(desc.minStrokePt, s * desc.strokeWidthRatio);
        for (const polyline of desc.polylines) {
          for (let i = 0; i < polyline.length - 1; i++) {
            const [x1, y1] = polyline[i];
            const [x2, y2] = polyline[i + 1];
            page.drawLine({
              start: offsetRotated(ox, oy, s * x1, s * y1, r),
              end: offsetRotated(ox, oy, s * x2, s * y2, r),
              thickness,
              color,
              lineCap: LineCapStyle.Round,
            });
          }
        }
      } else {
        const center = offsetRotated(ox, oy, s * desc.cx, s * desc.cy, r);
        page.drawCircle({ x: center.x, y: center.y, size: s * desc.r, color });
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
        const textSize = computeTextSignatureFontSize(overlay.rect.h);
        const baselineOffset = offsetRotated(
          overlay.rect.x,
          overlay.rect.y,
          overlay.rect.w * TEXT_SIGNATURE_METRICS.baselineXRatio,
          overlay.rect.h * TEXT_SIGNATURE_METRICS.baselineYRatio,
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
    } else if (overlay.kind === 'redact') {
      page.drawRectangle({
        x: overlay.rect.x,
        y: overlay.rect.y,
        width: overlay.rect.w,
        height: overlay.rect.h,
        color: rgb(0, 0, 0),
        opacity: 1,
        rotate: degrees(overlay.rotation),
      });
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

function generateRandomOwnerPassword(): string {
  const buf = new Uint8Array(32);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function applyPdfEncryption(
  doc: PDFDocument,
  encryption?: PdfEncryptionOptions,
): void {
  if (!encryption) return;
  const userPassword = encryption.userPassword ?? '';
  const rawOwner = encryption.ownerPassword ?? '';
  if (!userPassword && !rawOwner) return;

  const ownerPassword = rawOwner || generateRandomOwnerPassword();
  const perms = encryption.permissions;
  const printing = perms?.printing ?? 'highResolution';
  const copying = perms?.copying ?? true;
  const modifying = perms?.modifying ?? false;

  doc.encrypt({
    userPassword,
    ownerPassword,
    algorithm: 'AES-256',
    permissions: {
      printing,
      copying,
      modifying,
      annotating: modifying,
      fillingForms: modifying,
      documentAssembly: modifying,
      contentAccessibility: true,
    },
  });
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

  const hasRedactions = countRedactions(state, opts.pageKeys).redactionCount > 0;
  const effectiveStripMetadata = opts.stripMetadata || hasRedactions;

  // Only allow in-place fillable save when exporting all pages of one source in original order
  // and no redactions exist, so deleted/redacted indirect streams and AcroForm fields can never leak.
  const effectiveKeepFillable =
    !hasRedactions && opts.keepFillable && canKeepFillable(state, opts.pageKeys);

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

    if (effectiveStripMetadata) stripDocMetadata(doc);
    applyPdfEncryption(doc, opts.encryption);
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

  if (effectiveStripMetadata) {
    stripDocMetadata(outDoc);
  }

  applyPdfEncryption(outDoc, opts.encryption);

  return outDoc.save({ useObjectStreams: true });
}
