import {
  PDFDocument,
  PDFDict,
  PDFTextField,
  PDFCheckBox,
  PDFRadioGroup,
  PDFDropdown,
  PDFName,
  PDFRef,
  EncryptedPDFError,
} from '@cantoo/pdf-lib';
import {
  asSourceId,
  type FieldInfo,
  type FieldWidget,
  type QuarterTurn,
  type Source,
} from '../state/doc-state';
import { normalizeQuarterTurn } from '../geometry';

export type InspectResult =
  | { ok: true; source: Source }
  | { ok: false; needsPassword: true; error: string }
  | { ok: false; needsPassword: false; error: string };

export async function inspectPdf(
  name: string,
  bytes: Uint8Array,
  password = '',
): Promise<InspectResult> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, {
      password,
      updateMetadata: false,
      preserveXFA: true,
    });
  } catch (err) {
    if (
      err instanceof EncryptedPDFError ||
      (err instanceof Error && /encrypted|password/i.test(err.message))
    ) {
      return {
        ok: false,
        needsPassword: true,
        error: password ? 'Incorrect password. Please try again.' : 'This PDF requires a password to open.',
      };
    }
    return {
      ok: false,
      needsPassword: false,
      error: err instanceof Error ? err.message : 'Unable to parse PDF file.',
    };
  }

  try {
    const pages = doc.getPages();
    const pageRefToIndex = new Map<PDFRef, number>();
    const pageRotations: QuarterTurn[] = pages.map((page, index) => {
      pageRefToIndex.set(page.ref, index);
      return normalizeQuarterTurn(page.getRotation().angle);
    });

    // Check /XFA before calling getForm(), since getForm() strips XFA unless preserveXFA is set
    const acroDict = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
    const hasXfa = Boolean(acroDict?.has(PDFName.of('XFA')));
    const form = doc.getForm();
    const rawFields = form.getFields();
    const isDynamicXfa = hasXfa && rawFields.length === 0;

    const fields: FieldInfo[] = [];

    for (const field of rawFields) {
      const nameStr = field.getName();
      const rawWidgets = field.acroField.getWidgets();
      const widgets: FieldWidget[] = [];

      for (const w of rawWidgets) {
        const pRef = w.P();
        let pageIndex = pRef ? pageRefToIndex.get(pRef) : undefined;
        if (pageIndex === undefined) {
          pageIndex = findWidgetPageIndex(doc, w.dict);
        }
        if (pageIndex === undefined) continue;

        let r: { x: number; y: number; width: number; height: number };
        try {
          r = w.getRectangle();
        } catch {
          continue;
        }
        const onValue = w.getOnValue();
        const exportValue =
          onValue instanceof PDFName ? onValue.decodeText() : undefined;

        widgets.push({
          pageIndex,
          rect: { x: r.x, y: r.y, w: r.width, h: r.height },
          exportValue,
        });
      }

      if (widgets.length === 0) continue;

      if (field instanceof PDFTextField) {
        let initialText = '';
        try {
          initialText = field.getText() ?? '';
        } catch {
          // RichText fields can throw RichTextFieldReadError; treat as empty editable text
        }
        fields.push({
          name: nameStr,
          kind: 'text',
          multiline: field.isMultiline(),
          initialValue: initialText,
          widgets,
        });
      } else if (field instanceof PDFCheckBox) {
        fields.push({
          name: nameStr,
          kind: 'checkbox',
          initialValue: field.isChecked(),
          widgets,
        });
      } else if (field instanceof PDFRadioGroup) {
        fields.push({
          name: nameStr,
          kind: 'radio',
          options: field.getOptions(),
          initialValue: field.getSelected() ?? '',
          widgets,
        });
      } else if (field instanceof PDFDropdown) {
        fields.push({
          name: nameStr,
          kind: 'dropdown',
          options: field.getOptions(),
          initialValue: field.getSelected()[0] ?? '',
          widgets,
        });
      }
    }

    const ownedBytes = new Uint8Array(bytes.byteLength);
    ownedBytes.set(bytes);

    return {
      ok: true,
      source: {
        id: asSourceId(`src_${crypto.randomUUID().slice(0, 8)}`),
        name,
        bytes: ownedBytes,
        password,
        wasPasswordProtected: password.length > 0,
        pageCount: pages.length,
        pageRotations,
        fields,
        hasXfa,
        isDynamicXfa,
      },
    };
  } catch (err) {
    return {
      ok: false,
      needsPassword: false,
      error: err instanceof Error ? err.message : 'Unable to inspect PDF structure.',
    };
  }
}

function findWidgetPageIndex(doc: PDFDocument, widgetDict: unknown): number | undefined {
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const annots = pages[i].node.Annots();
    if (!annots) continue;
    for (let j = 0; j < annots.size(); j++) {
      const item = annots.lookup(j);
      if (item === widgetDict) return i;
    }
  }
  return undefined;
}
