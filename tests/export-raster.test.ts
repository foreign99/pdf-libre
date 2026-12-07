import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPdfPagesToRaster, type ExportProgress } from '../src/export/export-pipeline';

const mocks = vi.hoisted(() => ({
  openPdfForRender: vi.fn(),
}));

vi.mock('../src/render/pdfjs', () => ({
  openPdfForRender: mocks.openPdfForRender,
  RENDER_ANNOTATION_MODE: 1,
}));

interface FakeProxy {
  numPages: number;
  getPage: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

function makeProxy(numPages: number, onRender: (pageNumber: number) => void = () => {}): FakeProxy {
  return {
    numPages,
    destroy: vi.fn(async () => {}),
    getPage: vi.fn(async (pageNumber: number) => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 200 * scale }),
      render: () => {
        onRender(pageNumber);
        return { promise: Promise.resolve(), cancel: vi.fn() };
      },
      cleanup: vi.fn(),
    })),
  };
}

const PDF = new Uint8Array([37, 80, 68, 70]);
const OPTS = { dpi: 72, mime: 'image/jpeg' as const, quality: 0.8 };

describe('renderPdfPagesToRaster', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ fillStyle: '', fillRect: () => {} }),
        toBlob: (cb: (blob: Blob | null) => void) => cb(new Blob([new Uint8Array([1, 2, 3])])),
      }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    mocks.openPdfForRender.mockReset();
  });

  it('reports progress once per rendered page with done/total', async () => {
    const proxy = makeProxy(3);
    mocks.openPdfForRender.mockResolvedValue(proxy);
    const seen: ExportProgress[] = [];

    const pages = await renderPdfPagesToRaster(PDF, OPTS, { onProgress: (p) => seen.push(p) });

    expect(pages).toHaveLength(3);
    expect(seen).toEqual([
      { phase: 'render', done: 1, total: 3 },
      { phase: 'render', done: 2, total: 3 },
      { phase: 'render', done: 3, total: 3 },
    ]);
    expect(proxy.destroy).toHaveBeenCalledTimes(1);
  });

  it('uses the selected page count as the total', async () => {
    mocks.openPdfForRender.mockResolvedValue(makeProxy(10));
    const seen: ExportProgress[] = [];

    await renderPdfPagesToRaster(PDF, { ...OPTS, pageIndices: [2, 5] }, { onProgress: (p) => seen.push(p) });

    expect(seen.map((p) => `${p.done}/${p.total}`)).toEqual(['1/2', '2/2']);
  });

  it('rejects with AbortError mid-loop and renders no further pages', async () => {
    const controller = new AbortController();
    const rendered: number[] = [];
    const proxy = makeProxy(5, (pageNumber) => {
      rendered.push(pageNumber);
      if (pageNumber === 2) controller.abort();
    });
    mocks.openPdfForRender.mockResolvedValue(proxy);

    await expect(
      renderPdfPagesToRaster(PDF, OPTS, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(rendered).toEqual([1, 2]);
    expect(proxy.getPage).toHaveBeenCalledTimes(2);
    expect(proxy.destroy).toHaveBeenCalledTimes(1);
  });

  it('rejects before opening the document when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      renderPdfPagesToRaster(PDF, OPTS, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(mocks.openPdfForRender).not.toHaveBeenCalled();
  });
});
