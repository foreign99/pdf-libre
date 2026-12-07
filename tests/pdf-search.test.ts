import { describe, expect, it } from 'vitest';
import {
  computeSegmentViewportRect,
  extractSearchTextItems,
  findSearchMatches,
  type PageTextRecord,
} from '../src/render/pdf-search';
import type { ViewportLike } from '../src/geometry';

function makeIdentityViewport(scale = 2, pageHeightPt = 792): ViewportLike {
  return {
    width: 612 * scale,
    height: pageHeightPt * scale,
    scale,
    rotation: 0,
    convertToPdfPoint: (vx, vy) => [vx / scale, pageHeightPt - vy / scale],
    convertToViewportPoint: (px, py) => [px * scale, (pageHeightPt - py) * scale],
    convertToViewportRectangle: ([x1, y1, x2, y2]) => [
      x1 * scale,
      (pageHeightPt - y1) * scale,
      x2 * scale,
      (pageHeightPt - y2) * scale,
    ],
  };
}

describe('pdf-search in-document matching and viewport projection', () => {
  it('filters invalid raw items cleanly via extractSearchTextItems', () => {
    const items = extractSearchTextItems([
      null,
      { type: 'beginMarkedContent' },
      { str: 'Hello', transform: [12, 0, 0, 12, 72, 700], width: 40, height: 12, hasEOL: true },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].str).toBe('Hello');
    expect(items[0].hasEOL).toBe(true);
  });

  it('finds case-insensitive matches within single runs, across kerning splits, and across pages', () => {
    const pages: PageTextRecord[] = [
      {
        pageKey: 'p1',
        pageIndex: 0,
        items: [
          { str: 'PDF ', transform: [12, 0, 0, 12, 72, 700], width: 30, height: 12 },
          { str: 'Libre', transform: [12, 0, 0, 12, 102, 700], width: 36, height: 12, hasEOL: true },
          { str: 'Privacy-first pdf libre studio', transform: [12, 0, 0, 12, 72, 680], width: 180, height: 12 },
        ],
      },
      {
        pageKey: 'p2',
        pageIndex: 1,
        items: [
          { str: 'Final page mentions PDF', transform: [12, 0, 0, 12, 72, 700], width: 140, height: 12, hasEOL: true },
          { str: 'Libre again.', transform: [12, 0, 0, 12, 72, 684], width: 80, height: 12 },
        ],
      },
    ];

    const matches = findSearchMatches(pages, 'pdf libre');
    expect(matches).toHaveLength(3);
    // Match 0 spans two kerning items on page 1
    expect(matches[0].pageKey).toBe('p1');
    expect(matches[0].segments).toHaveLength(2);
    expect(matches[0].segments[0]).toMatchObject({ itemIndex: 0, startChar: 0, endChar: 4 });
    expect(matches[0].segments[1]).toMatchObject({ itemIndex: 1, startChar: 0, endChar: 5 });

    // Match 1 is mid-string on page 1
    expect(matches[1].pageKey).toBe('p1');
    expect(matches[1].segments).toHaveLength(1);
    expect(matches[1].segments[0]).toMatchObject({ itemIndex: 2, startChar: 14, endChar: 23 });

    // Match 2 spans a soft line break (hasEOL) on page 2
    expect(matches[2].pageKey).toBe('p2');
    expect(matches[2].segments).toHaveLength(2);
    expect(matches[2].segments[0]).toMatchObject({ itemIndex: 0, startChar: 20, endChar: 23 });
    expect(matches[2].segments[1]).toMatchObject({ itemIndex: 1, startChar: 0, endChar: 5 });
  });

  it('returns empty matches for blank queries', () => {
    const pages: PageTextRecord[] = [
      {
        pageKey: 'p1',
        pageIndex: 0,
        items: [{ str: 'Sample text', transform: [12, 0, 0, 12, 72, 700], width: 60, height: 12 }],
      },
    ];
    expect(findSearchMatches(pages, '   ')).toEqual([]);
  });

  it('projects substring segments proportionally into viewport coordinates', () => {
    const vp = makeIdentityViewport(2, 792);
    const rect = computeSegmentViewportRect(
      {
        itemIndex: 0,
        item: {
          str: '0123456789',
          transform: [12, 0, 0, 12, 100, 700],
          width: 100,
          height: 12,
        },
        startChar: 2,
        endChar: 7,
      },
      vp,
    );

    expect(rect).not.toBeNull();
    // x starts at (100 + 20) * 2 = 240, spans 50 * 2 = 100px
    expect(rect!.left).toBeCloseTo(240, 2);
    expect(rect!.width).toBeCloseTo(100, 2);
    // height covers 1.25 * 12 * 2 = 30px
    expect(rect!.height).toBeCloseTo(30, 2);
  });
});
