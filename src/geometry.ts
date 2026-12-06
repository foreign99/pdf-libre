import type { PdfRect, Pt, QuarterTurn } from './state/doc-state';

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
  convertToViewportRectangle(rect: [number, number, number, number]): number[];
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

export function normalizeQuarterTurn(deg: number): QuarterTurn {
  const n = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (n === 90 || n === 180 || n === 270) return n;
  return 0;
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
  const [x1, y1, x2, y2] = viewport.convertToViewportRectangle([
    rect.x,
    rect.y,
    rect.x + rect.w,
    rect.y + rect.h,
  ]);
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
  // Visual bottom-left corner in viewport space becomes the PDF draw anchor (x, y)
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
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // 4 corners in PDF user space of a rectangle anchored at (x, y) rotated CCW by `rotation`
  const corners: Array<[Pt, Pt]> = [
    [rect.x, rect.y],
    [rect.x + rect.w * cos, rect.y + rect.w * sin],
    [rect.x - rect.h * sin, rect.y + rect.h * cos],
    [rect.x + rect.w * cos - rect.h * sin, rect.y + rect.w * sin + rect.h * cos],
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
