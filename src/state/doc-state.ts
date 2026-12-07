export type SourceId = string & { readonly __brand: 'SourceId' };
export type Pt = number; // PDF user-space units of the SOURCE page (absolute, includes CropBox origin)
export type QuarterTurn = 0 | 90 | 180 | 270;

export interface PdfRect {
  x: Pt;
  y: Pt;
  w: Pt;
  h: Pt;
}

export interface FieldWidget {
  pageIndex: number;
  rect: PdfRect;
  exportValue?: string; // for radio button options
}

export type FieldKind = 'text' | 'checkbox' | 'radio' | 'dropdown';

export interface FieldInfo {
  name: string;
  kind: FieldKind;
  multiline?: boolean;
  options?: string[];
  initialValue: string | boolean | string[];
  widgets: FieldWidget[];
}

export interface Source {
  id: SourceId;
  name: string;
  bytes: Uint8Array;
  password: string;
  wasPasswordProtected?: boolean;
  pageCount: number;
  pageRotations: QuarterTurn[];
  fields: FieldInfo[];
  hasXfa: boolean;
  isDynamicXfa: boolean;
}

export type MarkGlyph = 'check' | 'cross' | 'dot';

export type Overlay =
  | {
      id: string;
      kind: 'text';
      at: { x: Pt; y: Pt };
      rotation: QuarterTurn;
      text: string;
      size: Pt;
      color: string;
    }
  | {
      id: string;
      kind: 'mark';
      at: { x: Pt; y: Pt };
      rotation: QuarterTurn;
      glyph: MarkGlyph;
      size: Pt;
      color: string;
    }
  | {
      id: string;
      kind: 'signature';
      rect: PdfRect;
      rotation: QuarterTurn;
      signatureId: string;
    }
  | {
      id: string;
      kind: 'redact';
      rect: PdfRect;
      rotation: QuarterTurn;
    };

export interface PageRef {
  key: string;
  sourceId: SourceId;
  sourcePageIndex: number;
  extraRotation: QuarterTurn;
  overlays: Overlay[];
}

export type SignatureAsset =
  | {
      id: string;
      label: string;
      kind: 'png';
      bytes: Uint8Array;
      width: number;
      height: number;
      createdAt: number;
    }
  | {
      id: string;
      label: string;
      kind: 'text';
      text: string;
      color: string;
      createdAt: number;
    };

export type FieldValue = string | boolean | string[];

export interface DocState {
  sources: Record<SourceId, Source>;
  pages: PageRef[];
  fieldValues: Record<SourceId, Record<string, FieldValue>>;
  signatures: Record<string, SignatureAsset>;
}

export interface PdfEncryptionPermissions {
  printing?: 'highResolution' | 'lowResolution' | false;
  copying?: boolean;
  modifying?: boolean;
}

export interface PdfEncryptionOptions {
  userPassword?: string;
  ownerPassword?: string;
  permissions?: PdfEncryptionPermissions;
}

export interface ExportOptions {
  keepFillable: boolean;
  stripMetadata: boolean;
  pageKeys?: string[]; // optional subset for split/extract
  encryption?: PdfEncryptionOptions;
}

export type ToolMode =
  | 'select'
  | 'text'
  | 'check'
  | 'cross'
  | 'dot'
  | 'signature'
  | 'redact';

export function asSourceId(id: string): SourceId {
  return id as SourceId;
}

export function createEmptyDocState(): DocState {
  return {
    sources: {} as Record<SourceId, Source>,
    pages: [],
    fieldValues: {} as Record<SourceId, Record<string, FieldValue>>,
    signatures: {},
  };
}

export function countRedactions(
  state: DocState,
  pageKeys?: Iterable<string>,
): { redactionCount: number; redactedPageIndices: number[] } {
  const keySet = pageKeys ? new Set(pageKeys) : null;
  const targetPages = keySet ? state.pages.filter((p) => keySet.has(p.key)) : state.pages;
  let redactionCount = 0;
  const redactedPageIndices: number[] = [];

  for (let i = 0; i < targetPages.length; i++) {
    let pageRedactions = 0;
    for (const overlay of targetPages[i].overlays) {
      if (overlay.kind === 'redact') pageRedactions++;
    }
    if (pageRedactions > 0) {
      redactionCount += pageRedactions;
      redactedPageIndices.push(i);
    }
  }

  return { redactionCount, redactedPageIndices };
}

export function hasPasswordProtectedSource(
  state: DocState,
  pageKeys?: Iterable<string>,
): boolean {
  const keySet = pageKeys ? new Set(pageKeys) : null;
  const targetPages = keySet ? state.pages.filter((p) => keySet.has(p.key)) : state.pages;
  for (const page of targetPages) {
    const src = state.sources[page.sourceId];
    if (src?.wasPasswordProtected) return true;
  }
  return false;
}

export function canKeepFillable(state: DocState, pageKeys?: string[]): boolean {
  const targetPages = pageKeys
    ? state.pages.filter((p) => pageKeys.includes(p.key))
    : state.pages;
  if (targetPages.length === 0) return false;
  if (targetPages.some((p) => p.overlays.some((o) => o.kind === 'redact'))) {
    return false;
  }
  const uniqueSources = new Set(targetPages.map((p) => p.sourceId));
  if (uniqueSources.size !== 1) return false;
  const src = state.sources[targetPages[0].sourceId];
  if (!src || targetPages.length !== src.pageCount) return false;
  return targetPages.every((p, idx) => p.sourcePageIndex === idx);
}
