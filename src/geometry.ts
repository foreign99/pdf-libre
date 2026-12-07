import type {
  MarkGlyph,
  Overlay,
  PdfRect,
  Pt,
  QuarterTurn,
  SignatureAsset,
  ToolMode,
} from './state/doc-state';

/**
 * Minimal subset of pdfjs-dist PageViewport used by geometry conversions.
 * All viewport <-> PDF user-space math MUST go through this module.
 * Never use pdf-lib `page.getSize()` for screen layout (breaks on CropBox & /Rotate).
 */
export interface ViewportLike {
  width: number;
  height: number;
  scale: number;
  rotation: number;
  convertToPdfPoint(x: number, y: number): number[];
  convertToViewportPoint(x: number, y: number): number[];
}

export interface ViewportPoint {
  x: number;
  y: number;
}

export interface ViewportRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type PlacementTool = Exclude<ToolMode, 'select'>;

export interface CreateOverlayParams {
  id: string;
  tool: PlacementTool;
  point: ViewportPoint;
  viewport: ViewportLike;
  sourceRotation: QuarterTurn;
  extraRotation: QuarterTurn;
  inkColor: string;
  textSize: number;
  signatureAsset?: SignatureAsset;
}

export type MarkGlyphDescriptor =
  | {
      kind: 'polylines';
      /** Normalized [0..1] vertices in upright PDF space (origin bottom-left, +y up). */
      polylines: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
      strokeWidthRatio: number;
      minStrokePt: number;
    }
  | {
      kind: 'circle';
      /** Normalized [0..1] center and radius in upright PDF space. */
      cx: number;
      cy: number;
      r: number;
    };

/** Placeholder text of a newly placed text overlay; the editor selects it so typing replaces it. */
export const DEFAULT_OVERLAY_TEXT = 'Type here';

export const MARK_GLYPHS: Record<MarkGlyph, MarkGlyphDescriptor> = {
  check: {
    kind: 'polylines',
    polylines: [
      [
        [0.1, 0.45],
        [0.38, 0.15],
        [0.92, 0.85],
      ],
    ],
    strokeWidthRatio: 0.14,
    minStrokePt: 1.5,
  },
  cross: {
    kind: 'polylines',
    polylines: [
      [
        [0.15, 0.15],
        [0.85, 0.85],
      ],
      [
        [0.15, 0.85],
        [0.85, 0.15],
      ],
    ],
    strokeWidthRatio: 0.14,
    minStrokePt: 1.5,
  },
  dot: {
    kind: 'circle',
    cx: 0.5,
    cy: 0.5,
    r: 0.28,
  },
};

export const TEXT_LINE_HEIGHT_RATIO = 1.25;

export const TEXT_SIGNATURE_METRICS = {
  minFontSizePt: 10,
  heightRatio: 0.72,
  baselineXRatio: 0.04,
  baselineYRatio: 0.22,
} as const;

const DEFAULT_SIGNATURE_WIDTH_PT = 180;
const MIN_SIGNATURE_CREATE_HEIGHT_PT = 36;
const MIN_SIGNATURE_WIDTH_PT = 48;
const DEFAULT_REDACT_WIDTH_PT = 140;
const DEFAULT_REDACT_HEIGHT_PT = 22;
const MIN_REDACT_WIDTH_PT = 12;
const MIN_REDACT_HEIGHT_PT = 10;
const DEFAULT_TEXT_SIGNATURE_ASPECT = 3.2;
const MIN_SIGNATURE_ASPECT = 1.2;
const MAX_SIGNATURE_ASPECT = 5;

export function computeTextSignatureFontSize(heightPt: Pt): Pt {
  return Math.max(
    TEXT_SIGNATURE_METRICS.minFontSizePt,
    heightPt * TEXT_SIGNATURE_METRICS.heightRatio,
  );
}

export function normalizeQuarterTurn(deg: number): QuarterTurn {
  const n = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (n === 90 || n === 180 || n === 270) return n;
  return 0;
}

/**
 * Pure counter-clockwise 2D vector rotation matching PDF user-space coordinates (+x right, +y up).
 */
export function rotatePoint(x: number, y: number, deg: number): { x: number; y: number } {
  const norm = ((deg % 360) + 360) % 360;
  if (norm === 0) return { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y };
  if (norm === 90) return { x: y === 0 ? 0 : -y, y: x === 0 ? 0 : x };
  if (norm === 180) return { x: x === 0 ? 0 : -x, y: y === 0 ? 0 : -y };
  if (norm === 270) return { x: y === 0 ? 0 : y, y: x === 0 ? 0 : -x };
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: x * cos - y * sin,
    y: x * sin + y * cos,
  };
}

/**
 * Computes the counter-rotation needed for an overlay placed upright on a page
 * whose total displayed rotation is `totalPageRotation = (sourceRotate + extraRotation) % 360`.
 *
 * In pdf-lib, `drawText(..., { rotate: degrees(r) })` rotates CCW in PDF user space.
 * PDF `/Rotate` rotates the page CW when viewed:
 *   /Rotate 0   -> overlay rotation 0   -> screen 0°
 *   /Rotate 90  -> overlay rotation 90  -> screen 0° (CW 90 + CCW 90 = 0°)
 *   /Rotate 180 -> overlay rotation 180 -> screen 0°
 *   /Rotate 270 -> overlay rotation 270 -> screen 0°
 */
export function placementRotation(
  sourceRotation: QuarterTurn,
  extraRotation: QuarterTurn,
): QuarterTurn {
  return normalizeQuarterTurn(sourceRotation + extraRotation);
}

/** Convert a viewport pixel point to PDF user-space point. */
export function viewportPointToPdf(
  viewport: ViewportLike,
  pt: ViewportPoint,
): { x: Pt; y: Pt } {
  const [x, y] = viewport.convertToPdfPoint(pt.x, pt.y);
  return { x, y };
}

/** Convert a PDF user-space point to viewport pixel point. */
export function pdfPointToViewport(
  viewport: ViewportLike,
  pt: { x: Pt; y: Pt },
): ViewportPoint {
  const [x, y] = viewport.convertToViewportPoint(pt.x, pt.y);
  return { x, y };
}

/** Convert a PDF user-space rect { x, y, w, h } to CSS viewport rect { left, top, width, height }. */
export function pdfRectToViewport(
  viewport: ViewportLike,
  rect: PdfRect,
): ViewportRect {
  // PageViewport.convertToViewportRectangle was removed in pdf.js 6.x; convert two corners instead.
  const [x1, y1] = viewport.convertToViewportPoint(rect.x, rect.y);
  const [x2, y2] = viewport.convertToViewportPoint(rect.x + rect.w, rect.y + rect.h);
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  return {
    left,
    top,
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

/**
 * Convert a viewport CSS rect (top-left + width/height in pixels) into a PDF user-space
 * rect { x, y, w, h } oriented so that when drawn with `rotate: degrees(rotation)`,
 * its bottom-left anchor sits at the visual bottom-left of the viewport box.
 */
export function viewportRectToPdfAnchored(
  viewport: ViewportLike,
  vRect: ViewportRect,
): PdfRect {
  const anchor = viewportPointToPdf(viewport, {
    x: vRect.left,
    y: vRect.top + vRect.height,
  });
  const w = vRect.width / viewport.scale;
  const h = vRect.height / viewport.scale;
  return { x: anchor.x, y: anchor.y, w, h };
}

/**
 * Given a signature overlay's PDF anchor (x, y), unrotated width/height (w, h), and its
 * stored `rotation`, compute its axis-aligned bounding box in viewport CSS pixels.
 */
export function anchoredPdfRectToViewport(
  viewport: ViewportLike,
  rect: PdfRect,
  rotation: QuarterTurn,
): ViewportRect {
  const wVec = rotatePoint(rect.w, 0, rotation);
  const hVec = rotatePoint(0, rect.h, rotation);

  const corners: Array<[Pt, Pt]> = [
    [rect.x, rect.y],
    [rect.x + wVec.x, rect.y + wVec.y],
    [rect.x + hVec.x, rect.y + hVec.y],
    [rect.x + wVec.x + hVec.x, rect.y + wVec.y + hVec.y],
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const [px, py] of corners) {
    const [vx, vy] = viewport.convertToViewportPoint(px, py);
    if (vx < minX) minX = vx;
    if (vy < minY) minY = vy;
    if (vx > maxX) maxX = vx;
    if (vy > maxY) maxY = vy;
  }

  return {
    left: minX,
    top: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Relative CSS rotation (in degrees, CW) needed to display an overlay whose stored PDF
 * rotation is `overlayRotation` on a page currently displayed at `currentPageRotation`.
 */
export function screenRotationDelta(
  currentPageRotation: QuarterTurn,
  overlayRotation: QuarterTurn,
): QuarterTurn {
  return normalizeQuarterTurn(currentPageRotation - overlayRotation);
}

/**
 * Create a new upright overlay anchored at a viewport click point.
 * Returns null if `tool === 'signature'` and no signature asset is provided.
 */
export function createOverlayAtViewportPoint(params: CreateOverlayParams): Overlay | null {
  const {
    id,
    tool,
    point,
    viewport,
    sourceRotation,
    extraRotation,
    inkColor,
    textSize,
    signatureAsset,
  } = params;
  const rotation = placementRotation(sourceRotation, extraRotation);

  if (tool === 'text') {
    const at = viewportPointToPdf(viewport, {
      x: point.x,
      y: point.y + textSize * viewport.scale * 0.4,
    });
    return {
      id,
      kind: 'text',
      at,
      rotation,
      text: DEFAULT_OVERLAY_TEXT,
      size: textSize,
      color: inkColor,
    };
  }

  if (tool === 'check' || tool === 'cross' || tool === 'dot') {
    const size = Math.max(14, textSize + 2);
    const halfPx = (size * viewport.scale) / 2;
    const at = viewportPointToPdf(viewport, {
      x: point.x - halfPx,
      y: point.y + halfPx,
    });
    return {
      id,
      kind: 'mark',
      at,
      rotation,
      glyph: tool,
      size,
      color: inkColor,
    };
  }

  if (tool === 'redact') {
    const wPx = DEFAULT_REDACT_WIDTH_PT * viewport.scale;
    const hPx = DEFAULT_REDACT_HEIGHT_PT * viewport.scale;
    const rect = viewportRectToPdfAnchored(viewport, {
      left: point.x - wPx / 2,
      top: point.y - hPx / 2,
      width: wPx,
      height: hPx,
    });
    return {
      id,
      kind: 'redact',
      rect,
      rotation,
    };
  }

  if (!signatureAsset) return null;

  const rawAspect =
    signatureAsset.kind === 'png' && signatureAsset.height > 0
      ? signatureAsset.width / signatureAsset.height
      : DEFAULT_TEXT_SIGNATURE_ASPECT;
  const clampedAspect = Math.max(MIN_SIGNATURE_ASPECT, Math.min(MAX_SIGNATURE_ASPECT, rawAspect));
  const wPx = DEFAULT_SIGNATURE_WIDTH_PT * viewport.scale;
  const hPx = Math.max(MIN_SIGNATURE_CREATE_HEIGHT_PT * viewport.scale, wPx / clampedAspect);
  const rect = viewportRectToPdfAnchored(viewport, {
    left: point.x - wPx / 2,
    top: point.y - hPx / 2,
    width: wPx,
    height: hPx,
  });

  return {
    id,
    kind: 'signature',
    rect,
    rotation,
    signatureId: signatureAsset.id,
  };
}

/**
 * Create a new upright redaction box from a viewport-space drag rectangle.
 */
export function createRedactOverlayFromViewportRect(params: {
  id: string;
  rect: ViewportRect;
  viewport: ViewportLike;
  sourceRotation: QuarterTurn;
  extraRotation: QuarterTurn;
}): Extract<Overlay, { kind: 'redact' }> {
  const { id, rect: vRect, viewport, sourceRotation, extraRotation } = params;
  const scale = viewport.scale || 1;
  const width = Math.max(MIN_REDACT_WIDTH_PT * scale, vRect.width);
  const height = Math.max(MIN_REDACT_HEIGHT_PT * scale, vRect.height);
  const pdfRect = viewportRectToPdfAnchored(viewport, {
    left: vRect.left,
    top: vRect.top,
    width,
    height,
  });
  return {
    id,
    kind: 'redact',
    rect: pdfRect,
    rotation: placementRotation(sourceRotation, extraRotation),
  };
}

/**
 * Translate any overlay by a screen-space pixel delta (dx, dy) on the active viewport.
 */
export function translateOverlayByViewportDelta<T extends Overlay>(
  overlay: T,
  dx: number,
  dy: number,
  viewport: ViewportLike,
): T {
  if (overlay.kind === 'text' || overlay.kind === 'mark') {
    const origVp = pdfPointToViewport(viewport, overlay.at);
    const nextPdf = viewportPointToPdf(viewport, {
      x: origVp.x + dx,
      y: origVp.y + dy,
    });
    return { ...overlay, at: nextPdf };
  }

  const origVp = pdfPointToViewport(viewport, {
    x: overlay.rect.x,
    y: overlay.rect.y,
  });
  const nextAnchor = viewportPointToPdf(viewport, {
    x: origVp.x + dx,
    y: origVp.y + dy,
  });
  return {
    ...overlay,
    rect: { ...overlay.rect, x: nextAnchor.x, y: nextAnchor.y },
  };
}

/**
 * Resize a signature overlay by projecting screen-space drag (dx, dy) onto the
 * overlay's local upright width axis so resizing behaves naturally on rotated pages.
 */
export function resizeSignatureOverlayByViewportDelta(
  overlay: Extract<Overlay, { kind: 'signature' }>,
  dx: number,
  dy: number,
  viewport: ViewportLike,
  currentPageRotation: QuarterTurn,
  aspectRatio?: number,
): Extract<Overlay, { kind: 'signature' }> {
  const safeAspect =
    aspectRatio !== undefined && Number.isFinite(aspectRatio) && aspectRatio > 0
      ? aspectRatio
      : overlay.rect.w / Math.max(1, overlay.rect.h);

  // Local +w unit axis rotated CW by `delta` in screen coords (+x right, +y down)
  const delta = screenRotationDelta(currentPageRotation, overlay.rotation);
  let projectedPx: number;
  if (delta === 0) projectedPx = dx;
  else if (delta === 90) projectedPx = dy;
  else if (delta === 180) projectedPx = -dx;
  else projectedPx = -dy;

  const scale = viewport.scale || 1;
  const nextW = Math.max(MIN_SIGNATURE_WIDTH_PT, overlay.rect.w + projectedPx / scale);
  const nextH = nextW / safeAspect;

  return {
    ...overlay,
    rect: { ...overlay.rect, w: nextW, h: nextH },
  };
}

/**
 * Resize a redaction box independently in width and height across arbitrary page rotations,
 * keeping the opposite (visual top-left when unrotated) corner pinned.
 */
export function resizeRedactOverlayByViewportDelta(
  overlay: Extract<Overlay, { kind: 'redact' }>,
  dx: number,
  dy: number,
  viewport: ViewportLike,
  currentPageRotation: QuarterTurn,
): Extract<Overlay, { kind: 'redact' }> {
  const delta = screenRotationDelta(currentPageRotation, overlay.rotation);
  let projW: number;
  let projDownH: number;
  if (delta === 0) {
    projW = dx;
    projDownH = dy;
  } else if (delta === 90) {
    projW = dy;
    projDownH = -dx;
  } else if (delta === 180) {
    projW = -dx;
    projDownH = -dy;
  } else {
    projW = -dy;
    projDownH = dx;
  }

  const scale = viewport.scale || 1;
  const nextW = Math.max(MIN_REDACT_WIDTH_PT, overlay.rect.w + projW / scale);
  const nextH = Math.max(MIN_REDACT_HEIGHT_PT, overlay.rect.h + projDownH / scale);
  const actualDeltaH = nextH - overlay.rect.h;
  const anchorShift = rotatePoint(0, -actualDeltaH, overlay.rotation);

  return {
    ...overlay,
    rect: {
      x: overlay.rect.x + anchorShift.x,
      y: overlay.rect.y + anchorShift.y,
      w: nextW,
      h: nextH,
    },
  };
}
