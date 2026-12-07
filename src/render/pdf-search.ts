import type { ViewportLike, ViewportRect } from '../geometry';

export interface SearchTextItem {
  str: string;
  /** PDF text matrix [a, b, c, d, tx, ty] from pdfjs-dist TextContent. */
  transform: number[];
  width: number;
  height: number;
  hasEOL?: boolean;
}

export interface SearchMatchSegment {
  itemIndex: number;
  item: SearchTextItem;
  startChar: number;
  endChar: number;
}

export interface SearchMatch {
  id: string;
  pageKey: string;
  pageIndex: number;
  segments: SearchMatchSegment[];
}

export interface PageTextRecord {
  pageKey: string;
  pageIndex: number;
  items: SearchTextItem[];
}

interface JoinedSpan {
  itemIndex: number;
  item: SearchTextItem;
  startInJoined: number;
  endInJoined: number;
}

/**
 * Filter raw pdfjs `getTextContent().items` down to valid SearchTextItems.
 */
export function extractSearchTextItems(rawItems: ReadonlyArray<unknown>): SearchTextItem[] {
  const result: SearchTextItem[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const candidate = raw as Partial<SearchTextItem>;
    if (
      typeof candidate.str !== 'string' ||
      !Array.isArray(candidate.transform) ||
      candidate.transform.length < 6
    ) {
      continue;
    }
    result.push({
      str: candidate.str,
      transform: candidate.transform,
      width: typeof candidate.width === 'number' ? candidate.width : 0,
      height: typeof candidate.height === 'number' ? candidate.height : 0,
      hasEOL: Boolean(candidate.hasEOL),
    });
  }
  return result;
}

function buildJoinedPageText(items: SearchTextItem[]): { text: string; spans: JoinedSpan[] } {
  let text = '';
  const spans: JoinedSpan[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.str.length === 0) {
      if (item.hasEOL && text.length > 0 && !text.endsWith(' ')) {
        text += ' ';
      }
      continue;
    }

    const startInJoined = text.length;
    text += item.str;
    const endInJoined = text.length;
    spans.push({ itemIndex: i, item, startInJoined, endInJoined });

    if (item.hasEOL && !item.str.endsWith(' ') && !item.str.endsWith('-')) {
      text += ' ';
    }
  }

  return { text, spans };
}

/**
 * Case-insensitive substring search across ordered page text records, supporting matches
 * that span multiple kerning runs or soft line breaks.
 */
export function findSearchMatches(
  pages: ReadonlyArray<PageTextRecord>,
  rawQuery: string,
): SearchMatch[] {
  const query = rawQuery.trim();
  if (!query) return [];
  const needle = query.toLowerCase();
  const matches: SearchMatch[] = [];

  for (const page of pages) {
    const { text, spans } = buildJoinedPageText(page.items);
    if (!text) continue;

    const haystack = text.toLowerCase();
    let cursor = 0;
    let matchOrdinal = 0;

    while (cursor <= haystack.length - needle.length) {
      const idx = haystack.indexOf(needle, cursor);
      if (idx === -1) break;
      const matchEnd = idx + needle.length;
      const segments: SearchMatchSegment[] = [];

      for (const span of spans) {
        if (span.endInJoined <= idx) continue;
        if (span.startInJoined >= matchEnd) break;
        const startChar = Math.max(0, idx - span.startInJoined);
        const endChar = Math.min(span.item.str.length, matchEnd - span.startInJoined);
        if (endChar > startChar) {
          segments.push({
            itemIndex: span.itemIndex,
            item: span.item,
            startChar,
            endChar,
          });
        }
      }

      if (segments.length > 0) {
        matches.push({
          id: `${page.pageKey}:m${matchOrdinal++}`,
          pageKey: page.pageKey,
          pageIndex: page.pageIndex,
          segments,
        });
      }

      cursor = idx + Math.max(1, needle.length);
    }
  }

  return matches;
}

/**
 * Project a matched substring segment in PDF user space onto axis-aligned CSS viewport pixels.
 * Handles /Rotate, extraRotation, CropBox offsets, zoom scale, and rotated text runs.
 */
export function computeSegmentViewportRect(
  segment: SearchMatchSegment,
  viewport: ViewportLike,
): ViewportRect | null {
  const { item, startChar, endChar } = segment;
  const len = item.str.length;
  if (len === 0 || endChar <= startChar) return null;

  const [a, b, c, d, tx, ty] = item.transform;
  const baseMag = Math.hypot(a, b);
  const upMag = Math.hypot(c, d);
  const height = item.height > 0 ? item.height : upMag > 0 ? upMag : baseMag;
  const width = item.width > 0 ? item.width : height * len * 0.5;
  if (height <= 0 || width <= 0) return null;

  const ux = baseMag > 1e-6 ? a / baseMag : 1;
  const uy = baseMag > 1e-6 ? b / baseMag : 0;
  const vx = upMag > 1e-6 ? c / upMag : -uy;
  const vy = upMag > 1e-6 ? d / upMag : ux;

  const startDist = (width * startChar) / len;
  const endDist = (width * endChar) / len;
  const descent = height * 0.2;
  const ascent = height * 1.05;

  const corners: Array<[number, number]> = [
    [tx + ux * startDist - vx * descent, ty + uy * startDist - vy * descent],
    [tx + ux * endDist - vx * descent, ty + uy * endDist - vy * descent],
    [tx + ux * startDist + vx * ascent, ty + uy * startDist + vy * ascent],
    [tx + ux * endDist + vx * ascent, ty + uy * endDist + vy * ascent],
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const [px, py] of corners) {
    const [vxPt, vyPt] = viewport.convertToViewportPoint(px, py);
    if (vxPt < minX) minX = vxPt;
    if (vyPt < minY) minY = vyPt;
    if (vxPt > maxX) maxX = vxPt;
    if (vyPt > maxY) maxY = vyPt;
  }

  return {
    left: minX,
    top: minY,
    width: Math.max(4, maxX - minX),
    height: Math.max(6, maxY - minY),
  };
}
