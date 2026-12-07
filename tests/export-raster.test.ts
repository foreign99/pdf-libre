import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createExportPipeline,
  renderPdfPagesToRaster,
  type ExportProgress,
  type ExportRequest,
} from '../src/export/export-pipeline';
import { createWorkerPdfEngine, type WorkerLike } from '../src/compile/worker-client';
import type { WorkerRequest, WorkerResponse } from '../src/compile/compile.worker';
import {
  asSourceId,
  createEmptyDocState,
  type DocState,
  type Source,
} from '../src/state/doc-state';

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

/** Worker stand-in that really detaches transferred buffers, like a browser would. */
class DetachingWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  terminate(): void {}

  postMessage(message: WorkerRequest, transfer: Transferable[] = []): void {
    const received = structuredClone(message, { transfer });
    const data = this.respond(received);
    queueMicrotask(() => this.onmessage?.({ data } as MessageEvent<WorkerResponse>));
  }

  private respond(req: WorkerRequest): WorkerResponse {
    switch (req.type) {
      case 'COMPILE': {
        const first = Object.values(req.state.sources)[0];
        return { id: req.id, type: 'COMPILE_RESULT', ok: true, bytes: new Uint8Array(first.bytes) };
      }
      case 'BUILD_IMAGE_PDF':
        return { id: req.id, type: 'BUILD_IMAGE_PDF_RESULT', ok: true, bytes: new Uint8Array(8) };
      case 'REPLACE_PAGES_WITH_RASTERS':
        return {
          id: req.id,
          type: 'REPLACE_PAGES_WITH_RASTERS_RESULT',
          ok: true,
          bytes: new Uint8Array(req.pdfBytes),
        };
      default:
        throw new Error(`unexpected ${req.type}`);
    }
  }
}

function makeSourceDoc(withRedaction: boolean): { state: DocState; source: Source } {
  const source: Source = {
    id: asSourceId('s1'),
    name: 'doc.pdf',
    bytes: new Uint8Array([37, 80, 68, 70, 1, 2, 3, 4]),
    password: '',
    pageCount: 2,
    pageRotations: [0, 0],
    fields: [],
    hasXfa: false,
    isDynamicXfa: false,
  };
  const state = createEmptyDocState();
  state.sources[source.id] = source;
  state.fieldValues[source.id] = {};
  state.pages = [0, 1].map((idx) => ({
    key: `s1_p${idx + 1}`,
    sourceId: source.id,
    sourcePageIndex: idx,
    extraRotation: 0 as const,
    overlays:
      withRedaction && idx === 0
        ? [{ id: 'r1', kind: 'redact' as const, rect: { x: 0, y: 0, width: 10, height: 10 }, rotation: 0 as const }]
        : [],
  }));
  return { state, source };
}

describe('export buffer ownership', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mocks.openPdfForRender.mockReset();
  });

  /** pdf.js stand-in: refuses detached input and detaches the buffer when asked to transfer. */
  function installDetachingPdfjs(): { opened: Array<{ transfer: boolean }> } {
    const opened: Array<{ transfer: boolean }> = [];
    mocks.openPdfForRender.mockImplementation(
      async (bytes: Uint8Array, _password: string, opts?: { transfer?: boolean }) => {
        if (bytes.byteLength === 0) throw new Error('detached input buffer reached pdf.js');
        const transfer = Boolean(opts?.transfer);
        opened.push({ transfer });
        if (transfer) structuredClone(bytes.buffer, { transfer: [bytes.buffer] });
        return makeProxy(2);
      },
    );
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ fillStyle: '', fillRect: () => {} }),
        toBlob: (cb: (blob: Blob | null) => void) => cb(new Blob([new Uint8Array([1, 2, 3])])),
      }),
    });
    return { opened };
  }

  const MODES: Array<[string, ExportRequest, boolean]> = [
    [
      'standard',
      { format: 'pdf', filename: 'a.pdf', compression: 'standard', opts: { keepFillable: false, stripMetadata: true } },
      false,
    ],
    [
      'balanced',
      { format: 'pdf', filename: 'a.pdf', compression: 'balanced', opts: { keepFillable: false, stripMetadata: true } },
      false,
    ],
    ['png', { format: 'png', filename: 'a', dpi: 150 }, false],
    [
      'redacted',
      { format: 'pdf', filename: 'a.pdf', compression: 'standard', opts: { keepFillable: false, stripMetadata: true } },
      true,
    ],
    [
      'encrypted',
      {
        format: 'pdf',
        filename: 'a.pdf',
        compression: 'balanced',
        opts: { keepFillable: false, stripMetadata: true, encryption: { userPassword: 'pw' } },
      },
      false,
    ],
  ];

  it.each(MODES)(
    'exports the same document twice in %s mode without touching detached buffers',
    async (_label, request, withRedaction) => {
      installDetachingPdfjs();
      const { state, source } = makeSourceDoc(withRedaction);
      const pipeline = createExportPipeline({ engine: createWorkerPdfEngine(() => new DetachingWorker()) });

      const first = await pipeline.run(state, request);
      const second = await pipeline.run(state, request);

      expect(first.bytes.byteLength).toBeGreaterThan(0);
      expect(second.bytes.byteLength).toBeGreaterThan(0);
      expect(source.bytes.byteLength).toBe(8);
    },
  );

  it('lets pdf.js take the compiled buffer when it is not reused', async () => {
    const { opened } = installDetachingPdfjs();
    const { state } = makeSourceDoc(false);
    const pipeline = createExportPipeline({ engine: createWorkerPdfEngine(() => new DetachingWorker()) });

    await pipeline.run(state, MODES[1][1]);
    await pipeline.run(state, MODES[2][1]);

    expect(opened).toEqual([{ transfer: true }, { transfer: true }]);
  });

  it('keeps a private copy for pdf.js in the selective-redaction path', async () => {
    const { opened } = installDetachingPdfjs();
    const { state } = makeSourceDoc(true);
    const pipeline = createExportPipeline({ engine: createWorkerPdfEngine(() => new DetachingWorker()) });

    await pipeline.run(state, MODES[3][1]);

    expect(opened).toEqual([{ transfer: false }]);
  });

  it('passes transfer through renderPdfPagesToRaster only when asked', async () => {
    mocks.openPdfForRender.mockResolvedValue(makeProxy(1));
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ fillStyle: '', fillRect: () => {} }),
        toBlob: (cb: (blob: Blob | null) => void) => cb(new Blob([new Uint8Array([1])])),
      }),
    });
    const bytes = new Uint8Array([1, 2, 3]);
    const opts = { dpi: 72, mime: 'image/jpeg' as const };

    await renderPdfPagesToRaster(bytes, opts);
    await renderPdfPagesToRaster(bytes, opts, { transferInput: true });

    expect(mocks.openPdfForRender.mock.calls.map((c) => c[2])).toEqual([
      { transfer: false },
      { transfer: true },
    ]);
  });
});
