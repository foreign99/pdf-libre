import { describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import {
  asSourceId,
  createEmptyDocState,
  type DocState,
  type PageRef,
  type Source,
} from '../src/state/doc-state';
import type { WorkerRequest, WorkerResponse } from '../src/compile/compile.worker';
import type { RasterPageInput } from '../src/compile/image-to-pdf';
import { createWorkerPdfEngine, type WorkerLike } from '../src/compile/worker-client';
import {
  COMPRESSION_STOPS,
  computeExportBaselineBytes,
  createExportPipeline,
  deriveExportPlan,
  formatByteSize,
  normalizeExportBaseName,
  resolveExportPageKeys,
  triggerFileDownload,
} from '../src/export/export-pipeline';

interface PostedMessage {
  message: WorkerRequest;
  transfer?: Transferable[];
}

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  posted: PostedMessage[] = [];
  terminated = false;

  postMessage(message: WorkerRequest, transfer?: Transferable[]): void {
    this.posted.push({ message, transfer });
  }

  terminate(): void {
    this.terminated = true;
  }

  emitResponse(data: WorkerResponse): void {
    this.onmessage?.({ data } as MessageEvent<WorkerResponse>);
  }

  emitError(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  emitMessageError(): void {
    this.onmessageerror?.({} as MessageEvent);
  }
}

function makeSource(id: string, name: string, pageCount: number, byteLength: number): Source {
  return {
    id: asSourceId(id),
    name,
    bytes: new Uint8Array(byteLength),
    password: '',
    pageCount,
    pageRotations: Array.from({ length: pageCount }, () => 0 as const),
    fields: [],
    hasXfa: false,
    isDynamicXfa: false,
  };
}

function makeDocState(sources: Source[], pages?: PageRef[]): DocState {
  const state = createEmptyDocState();
  for (const src of sources) {
    state.sources[src.id] = src;
    state.fieldValues[src.id] = {};
  }
  state.pages =
    pages ??
    sources.flatMap((src) =>
      Array.from({ length: src.pageCount }, (_, idx) => ({
        key: `${src.id}_p${idx + 1}`,
        sourceId: src.id,
        sourcePageIndex: idx,
        extraRotation: 0 as const,
        overlays: [],
      })),
    );
  return state;
}

describe('createWorkerPdfEngine', () => {
  it('round-trips inspect, compile, buildPdfFromImages, and createSamplePdf with proper transfers', async () => {
    const worker = new FakeWorker();
    const engine = createWorkerPdfEngine(() => worker);

    // 1. inspectPdf clones bytes before transferring
    const rawPdf = new Uint8Array([1, 2, 3, 4]);
    const inspectPromise = engine.inspectPdf('form.pdf', rawPdf, 'secret');
    expect(worker.posted).toHaveLength(1);
    const inspectReq = worker.posted[0].message;
    expect(inspectReq.type).toBe('INSPECT');
    if (inspectReq.type === 'INSPECT') {
      expect(inspectReq.name).toBe('form.pdf');
      expect(inspectReq.password).toBe('secret');
      expect(inspectReq.bytes.buffer).not.toBe(rawPdf.buffer);
      expect(worker.posted[0].transfer).toEqual([inspectReq.bytes.buffer]);
    }
    const inspectedSource = makeSource('src_1', 'form.pdf', 1, 4);
    worker.emitResponse({
      id: inspectReq.id,
      type: 'INSPECT_RESULT',
      result: { ok: true, source: inspectedSource },
    });
    expect(await inspectPromise).toEqual({ ok: true, source: inspectedSource });

    // 2. compileDocument resolves bytes on ok: true and rejects on ok: false
    const state = makeDocState([inspectedSource]);
    const compilePromise = engine.compileDocument(state, {
      keepFillable: true,
      stripMetadata: true,
    });
    const compileReq = worker.posted[1].message;
    expect(compileReq.type).toBe('COMPILE');
    expect(worker.posted[1].transfer).toBeUndefined();
    const compiledBytes = new Uint8Array([9, 8, 7]);
    worker.emitResponse({
      id: compileReq.id,
      type: 'COMPILE_RESULT',
      ok: true,
      bytes: compiledBytes,
    });
    expect(await compilePromise).toBe(compiledBytes);

    const compileFailPromise = engine.compileDocument(state, {
      keepFillable: false,
      stripMetadata: true,
    });
    const compileFailReq = worker.posted[2].message;
    worker.emitResponse({
      id: compileFailReq.id,
      type: 'COMPILE_RESULT',
      ok: false,
      error: 'Broken cross-reference table',
    });
    await expect(compileFailPromise).rejects.toThrow('Broken cross-reference table');

    // 3. buildPdfFromImages clones and transfers every raster page buffer
    const pageBytes = new Uint8Array([0xff, 0xd8, 0xff]);
    const imgPromise = engine.buildPdfFromImages(
      [{ bytes: pageBytes, kind: 'jpeg', width: 800, height: 600 }],
      true,
    );
    const imgReq = worker.posted[3].message;
    expect(imgReq.type).toBe('BUILD_IMAGE_PDF');
    if (imgReq.type === 'BUILD_IMAGE_PDF') {
      expect(imgReq.pages[0].bytes.buffer).not.toBe(pageBytes.buffer);
      expect(worker.posted[3].transfer).toEqual([imgReq.pages[0].bytes.buffer]);
    }
    const builtBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    worker.emitResponse({
      id: imgReq.id,
      type: 'BUILD_IMAGE_PDF_RESULT',
      ok: true,
      bytes: builtBytes,
    });
    expect(await imgPromise).toBe(builtBytes);

    // 4. createSamplePdf sends CREATE_SAMPLE and returns bytes
    const samplePromise = engine.createSamplePdf();
    const sampleReq = worker.posted[4].message;
    expect(sampleReq.type).toBe('CREATE_SAMPLE');
    const sampleBytes = new Uint8Array([37, 80, 68, 70]);
    worker.emitResponse({
      id: sampleReq.id,
      type: 'CREATE_SAMPLE_RESULT',
      ok: true,
      bytes: sampleBytes,
    });
    expect(await samplePromise).toBe(sampleBytes);
  });

  it('rejects all pending calls on worker onerror and respawns cleanly', async () => {
    const workers: FakeWorker[] = [];
    const engine = createWorkerPdfEngine(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });

    const p1 = engine.createSamplePdf();
    const p2 = engine.createSamplePdf();
    workers[0].emitError('Out of memory');

    await expect(p1).rejects.toThrow('Out of memory');
    await expect(p2).rejects.toThrow('Out of memory');
    expect(workers[0].terminated).toBe(true);

    // Subsequent request creates a fresh worker
    const p3 = engine.createSamplePdf();
    expect(workers).toHaveLength(2);
    const req = workers[1].posted[0].message;
    const bytes = new Uint8Array([1, 2]);
    workers[1].emitResponse({
      id: req.id,
      type: 'CREATE_SAMPLE_RESULT',
      ok: true,
      bytes,
    });
    expect(await p3).toBe(bytes);
  });

  it('rejects all pending calls on worker onmessageerror without hanging', async () => {
    const workers: FakeWorker[] = [];
    const engine = createWorkerPdfEngine(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });

    const pending = engine.createSamplePdf();
    workers[0].emitMessageError();

    await expect(pending).rejects.toThrow(/deserialized/i);
    expect(workers[0].terminated).toBe(true);

    const recovered = engine.createSamplePdf();
    expect(workers).toHaveLength(2);
    const req = workers[1].posted[0].message;
    const bytes = new Uint8Array([5, 6]);
    workers[1].emitResponse({
      id: req.id,
      type: 'CREATE_SAMPLE_RESULT',
      ok: true,
      bytes,
    });
    expect(await recovered).toBe(bytes);
  });
});

describe('export planner helpers', () => {
  it('normalizeExportBaseName strips known extensions, trims, and falls back to document', () => {
    expect(normalizeExportBaseName('waiver.pdf')).toBe('waiver');
    expect(normalizeExportBaseName('  report.v2.PDF  ')).toBe('report.v2');
    expect(normalizeExportBaseName('scan.jpeg')).toBe('scan');
    expect(normalizeExportBaseName('pages.zip')).toBe('pages');
    expect(normalizeExportBaseName('image.png')).toBe('image');
    expect(normalizeExportBaseName('   .pdf  ')).toBe('document');
    expect(normalizeExportBaseName('')).toBe('document');
    expect(normalizeExportBaseName('../folder/waiver.pdf')).not.toMatch(/[\\/]/);
  });

  it('computeExportBaselineBytes scales partial page subsets proportionally and ignores unreferenced sources', () => {
    const srcA = makeSource('a', 'big.pdf', 10, 1_000_000);
    const srcB = makeSource('b', 'extra.pdf', 2, 200_000);
    const state = makeDocState([srcA, srcB]);

    // Full merged document
    expect(computeExportBaselineBytes(state)).toBe(1_200_000);

    // 1-page subset of 10-page source A: 100 KB (NOT 1.2 MB)
    expect(computeExportBaselineBytes(state, ['a_p1'])).toBe(100_000);

    // 3 pages of A + 1 page of B: 300 KB + 100 KB = 400 KB
    expect(computeExportBaselineBytes(state, ['a_p1', 'a_p2', 'a_p5', 'b_p2'])).toBe(400_000);

    // Deleted pages in state.pages (only 4 pages of srcA kept)
    const trimmedState = makeDocState([srcA], state.pages.slice(0, 4));
    expect(computeExportBaselineBytes(trimmedState)).toBe(400_000);
  });

  it('resolveExportPageKeys preserves document order', () => {
    const state = makeDocState([makeSource('a', 'doc.pdf', 3, 30_000)]);
    expect(resolveExportPageKeys(state)).toEqual(['a_p1', 'a_p2', 'a_p3']);
    expect(resolveExportPageKeys(state, ['a_p3', 'a_p1'])).toEqual(['a_p1', 'a_p3']);
  });

  it('deriveExportPlan computes canonical fillability, filenames, mime types, and baseline', () => {
    const src = makeSource('a', 'waiver.pdf', 2, 200_000);
    const state = makeDocState([src]);

    const fillablePlan = deriveExportPlan(state, {
      format: 'pdf',
      filename: 'waiver-edited.pdf',
      compression: 'standard',
      opts: { keepFillable: true, stripMetadata: true },
    });
    expect(fillablePlan).toMatchObject({
      pageCount: 2,
      baseName: 'waiver-edited',
      filename: 'waiver-edited.pdf',
      mimeType: 'application/pdf',
      canKeepFillable: true,
      effectiveKeepFillable: true,
      baselineBytes: 200_000,
    });

    const compressedPlan = deriveExportPlan(state, {
      format: 'pdf',
      filename: 'waiver',
      compression: 'balanced',
      opts: { keepFillable: true, stripMetadata: true },
    });
    expect(compressedPlan.canKeepFillable).toBe(false);
    expect(compressedPlan.effectiveKeepFillable).toBe(false);

    const subsetPlan = deriveExportPlan(state, {
      format: 'pdf',
      filename: 'waiver-p1',
      compression: 'standard',
      opts: { keepFillable: true, stripMetadata: true, pageKeys: ['a_p1'] },
    });
    expect(subsetPlan.canKeepFillable).toBe(false);
    expect(subsetPlan.effectiveKeepFillable).toBe(false);
    expect(subsetPlan.baselineBytes).toBe(100_000);

    const singlePngPlan = deriveExportPlan(state, {
      format: 'png',
      filename: 'waiver.pdf',
      dpi: 220,
      pageKeys: ['a_p1'],
    });
    expect(singlePngPlan).toMatchObject({
      filename: 'waiver.png',
      mimeType: 'image/png',
      pageCount: 1,
    });

    const multiJpgPlan = deriveExportPlan(state, {
      format: 'jpeg',
      filename: 'waiver.pdf',
      dpi: 150,
    });
    expect(multiJpgPlan).toMatchObject({
      filename: 'waiver-jpgs.zip',
      mimeType: 'application/zip',
      pageCount: 2,
    });
  });

  it('formatByteSize formats bytes, KB, and MB consistently', () => {
    expect(formatByteSize(512)).toBe('512 B');
    expect(formatByteSize(2048)).toBe('2 KB');
    expect(formatByteSize(1_572_864)).toBe('1.5 MB');
  });
});

describe('createExportPipeline', () => {
  it('Route 1: lossless standard PDF compiles directly without rasterizing', async () => {
    const state = makeDocState([makeSource('a', 'form.pdf', 2, 120_000)]);
    const compiledBytes = new Uint8Array(80_000);
    const compileDocument = vi.fn().mockResolvedValue(compiledBytes);
    const buildPdfFromImages = vi.fn();
    const rasterizePdfPages = vi.fn();

    const pipeline = createExportPipeline({
      engine: { compileDocument, buildPdfFromImages },
      rasterizePdfPages,
    });

    const result = await pipeline.run(state, {
      format: 'pdf',
      filename: 'form-filled.pdf',
      compression: 'standard',
      opts: { keepFillable: true, stripMetadata: false },
    });

    expect(compileDocument).toHaveBeenCalledWith(state, {
      keepFillable: true,
      stripMetadata: false,
      pageKeys: undefined,
    });
    expect(rasterizePdfPages).not.toHaveBeenCalled();
    expect(buildPdfFromImages).not.toHaveBeenCalled();
    expect(result.bytes).toBe(compiledBytes);
    expect(result.filename).toBe('form-filled.pdf');
    expect(result.mimeType).toBe('application/pdf');
    expect(result.baselineBytes).toBe(120_000);
    expect(result.savedPercent).toBe(0);
    expect(result.toastMessage).toEqual({
      title: 'PDF exported',
      detail: 'form-filled.pdf · 78 KB',
    });
  });

  it('Route 2: compressed PDF uses authoritative DPI/quality and accurate subset savings', async () => {
    const state = makeDocState([makeSource('a', 'scan.pdf', 10, 1_000_000)]);
    const compiledStub = new Uint8Array(150_000);
    const rasterStub: RasterPageInput[] = [
      { bytes: new Uint8Array(40_000), kind: 'jpeg', width: 1200, height: 1600 },
    ];

    const compileDocument = vi.fn().mockResolvedValue(compiledStub);
    const rasterizePdfPages = vi.fn().mockResolvedValue(rasterStub);
    const buildPdfFromImages = vi
      .fn()
      .mockResolvedValueOnce(new Uint8Array(120_000)) // larger than 100 KB 1-page baseline
      .mockResolvedValueOnce(new Uint8Array(60_000)); // 40% smaller than 100 KB 1-page baseline

    const pipeline = createExportPipeline({
      engine: { compileDocument, buildPdfFromImages },
      rasterizePdfPages,
    });

    // Balanced (150 DPI, q=0.78) on 1-page subset: output 120 KB > 100 KB baseline -> 0% smaller (no inflated 88% bug!)
    const balancedStop = COMPRESSION_STOPS.find((s) => s.id === 'balanced')!;
    const subsetLarger = await pipeline.run(state, {
      format: 'pdf',
      filename: 'scan-p1.pdf',
      compression: 'balanced',
      opts: { keepFillable: true, stripMetadata: true, pageKeys: ['a_p1'] },
    });

    expect(compileDocument).toHaveBeenCalledWith(state, {
      keepFillable: false,
      stripMetadata: true,
      pageKeys: ['a_p1'],
    });
    expect(rasterizePdfPages).toHaveBeenCalledWith(compiledStub, {
      dpi: balancedStop.dpi,
      mime: 'image/jpeg',
      quality: balancedStop.quality,
    });
    expect(buildPdfFromImages).toHaveBeenCalledWith(rasterStub, true, undefined, { consume: true });
    expect(subsetLarger.baselineBytes).toBe(100_000);
    expect(subsetLarger.savedPercent).toBe(0);
    expect(subsetLarger.toastMessage.detail).not.toContain('smaller');

    // Compact (110 DPI, q=0.62) on 1-page subset: output 60 KB vs 100 KB baseline -> 40% smaller
    const compactStop = COMPRESSION_STOPS.find((s) => s.id === 'compact')!;
    const subsetSmaller = await pipeline.run(state, {
      format: 'pdf',
      filename: 'scan-p1',
      compression: 'compact',
      opts: { keepFillable: false, stripMetadata: false, pageKeys: ['a_p1'] },
    });

    expect(rasterizePdfPages).toHaveBeenLastCalledWith(compiledStub, {
      dpi: compactStop.dpi,
      mime: 'image/jpeg',
      quality: compactStop.quality,
    });
    expect(buildPdfFromImages).toHaveBeenLastCalledWith(rasterStub, false, undefined, { consume: true });
    expect(subsetSmaller.savedPercent).toBe(40);
    expect(subsetSmaller.toastMessage).toEqual({
      title: 'Compressed PDF exported',
      detail: 'scan-p1.pdf · 59 KB (40% smaller)',
    });
  });

  it('Route 3: exports single-page PNG directly and multi-page JPG as a lossless ZIP archive', async () => {
    const state = makeDocState([makeSource('a', 'waiver.pdf', 2, 50_000)]);
    const compiledStub = new Uint8Array([1, 2, 3]);
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]);
    const jpg1 = new Uint8Array([0xff, 0xd8, 1, 2, 3]);
    const jpg2 = new Uint8Array([0xff, 0xd8, 4, 5, 6]);

    const compileDocument = vi.fn().mockResolvedValue(compiledStub);
    const buildPdfFromImages = vi.fn();
    const rasterizePdfPages = vi
      .fn()
      .mockResolvedValueOnce([{ bytes: pngBytes, kind: 'png', width: 100, height: 100 }])
      .mockResolvedValueOnce([
        { bytes: jpg1, kind: 'jpeg', width: 100, height: 100 },
        { bytes: jpg2, kind: 'jpeg', width: 100, height: 100 },
      ]);

    const pipeline = createExportPipeline({
      engine: { compileDocument, buildPdfFromImages },
      rasterizePdfPages,
    });

    // Single-page PNG
    const pngResult = await pipeline.run(state, {
      format: 'png',
      filename: 'waiver.pdf',
      dpi: 220,
      pageKeys: ['a_p1'],
    });
    expect(rasterizePdfPages).toHaveBeenNthCalledWith(1, compiledStub, {
      dpi: 220,
      mime: 'image/png',
      quality: undefined,
    });
    expect(pngResult.filename).toBe('waiver.png');
    expect(pngResult.mimeType).toBe('image/png');
    expect(pngResult.bytes).toBe(pngBytes);
    expect(pngResult.toastMessage.title).toBe('Exported PNG');

    // Multi-page JPG ZIP
    const zipResult = await pipeline.run(state, {
      format: 'jpeg',
      filename: 'waiver.pdf',
      dpi: 150,
    });
    expect(rasterizePdfPages).toHaveBeenNthCalledWith(2, compiledStub, {
      dpi: 150,
      mime: 'image/jpeg',
      quality: 0.9,
    });
    expect(zipResult.filename).toBe('waiver-jpgs.zip');
    expect(zipResult.mimeType).toBe('application/zip');
    expect(zipResult.toastMessage.title).toBe('Exported 2 JPGs');

    const extracted = unzipSync(zipResult.bytes);
    expect(Object.keys(extracted).sort()).toEqual(['waiver-page-01.jpg', 'waiver-page-02.jpg']);
    expect(Array.from(extracted['waiver-page-01.jpg'])).toEqual(Array.from(jpg1));
    expect(Array.from(extracted['waiver-page-02.jpg'])).toEqual(Array.from(jpg2));
  });
});

describe('triggerFileDownload', () => {
  it('avoids copying full-buffer Uint8Arrays and slices only subviews', async () => {
    const capturedBlobs: Blob[] = [];
    const OriginalBlob = globalThis.Blob;
    const BlobSpy = vi.fn(function (parts?: BlobPart[], options?: BlobPropertyBag) {
      const blob = new OriginalBlob(parts, options);
      capturedBlobs.push(blob);
      return blob;
    });
    const fakeLink = { href: '', download: '', click: vi.fn() };
    const appendChild = vi.fn();
    const removeChild = vi.fn();
    const createObjectURL = vi.fn(() => 'blob:mock-url');
    const revokeObjectURL = vi.fn();

    vi.stubGlobal('Blob', BlobSpy);
    vi.stubGlobal('document', {
      createElement: vi.fn(() => fakeLink),
      body: { appendChild, removeChild },
    });
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    try {
      const full = new Uint8Array([10, 20, 30, 40]);
      triggerFileDownload(full, 'full.pdf', 'application/pdf');
      expect(BlobSpy.mock.calls[0]?.[0]?.[0]).toBe(full.buffer);
      expect(fakeLink.download).toBe('full.pdf');
      expect(fakeLink.click).toHaveBeenCalledTimes(1);

      const backing = new Uint8Array([1, 2, 3, 4, 5, 6]);
      const subview = backing.subarray(2, 5);
      triggerFileDownload(subview, 'slice.png', 'image/png');
      const slicePart = BlobSpy.mock.calls[1]?.[0]?.[0];
      expect(slicePart).not.toBe(backing.buffer);
      expect(slicePart).toBeInstanceOf(ArrayBuffer);
      expect(Array.from(new Uint8Array(slicePart as ArrayBuffer))).toEqual([3, 4, 5]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('createExportPipeline progress and cancel', () => {
  const balancedRequest = {
    format: 'pdf' as const,
    filename: 'doc.pdf',
    compression: 'balanced' as const,
    opts: { keepFillable: false, stripMetadata: true },
  };

  it('reports compile, then forwards hooks to the rasterizer, then assemble', async () => {
    const state = makeDocState([makeSource('a', 'doc.pdf', 2, 1000)]);
    const raster = [{ bytes: new Uint8Array(4), kind: 'jpeg' as const, width: 1, height: 1 }];
    const rasterizePdfPages = vi.fn().mockResolvedValue(raster);
    const pipeline = createExportPipeline({
      engine: {
        compileDocument: vi.fn().mockResolvedValue(new Uint8Array(10)),
        buildPdfFromImages: vi.fn().mockResolvedValue(new Uint8Array(5)),
      },
      rasterizePdfPages,
    });
    const onProgress = vi.fn();
    const signal = new AbortController().signal;

    await pipeline.run(state, balancedRequest, { onProgress, signal });

    expect(onProgress.mock.calls.map(([p]) => p.phase)).toEqual(['compile', 'assemble']);
    expect(rasterizePdfPages).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      onProgress,
      signal,
    });
  });

  it('rejects with AbortError after compile when cancelled, without rasterizing', async () => {
    const state = makeDocState([makeSource('a', 'doc.pdf', 2, 1000)]);
    const controller = new AbortController();
    const rasterizePdfPages = vi.fn();
    const buildPdfFromImages = vi.fn();
    const pipeline = createExportPipeline({
      engine: {
        compileDocument: vi.fn(async () => {
          controller.abort();
          return new Uint8Array(10);
        }),
        buildPdfFromImages,
      },
      rasterizePdfPages,
    });

    await expect(
      pipeline.run(state, balancedRequest, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(rasterizePdfPages).not.toHaveBeenCalled();
    expect(buildPdfFromImages).not.toHaveBeenCalled();
  });

  it('does not assemble when cancelled during rasterization', async () => {
    const state = makeDocState([makeSource('a', 'doc.pdf', 2, 1000)]);
    const controller = new AbortController();
    const buildPdfFromImages = vi.fn();
    const pipeline = createExportPipeline({
      engine: {
        compileDocument: vi.fn().mockResolvedValue(new Uint8Array(10)),
        buildPdfFromImages,
      },
      rasterizePdfPages: vi.fn(async () => {
        controller.abort();
        return [{ bytes: new Uint8Array(4), kind: 'jpeg' as const, width: 1, height: 1 }];
      }),
    });

    await expect(
      pipeline.run(state, balancedRequest, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(buildPdfFromImages).not.toHaveBeenCalled();
  });
});

describe('createWorkerPdfEngine buffer ownership', () => {
  function makeRaster(len: number): RasterPageInput {
    return { bytes: new Uint8Array(len).fill(7), kind: 'jpeg', width: 1, height: 1 };
  }

  it('clones caller buffers by default so they stay attached', async () => {
    const worker = new FakeWorker();
    const engine = createWorkerPdfEngine(() => worker);
    const raster = makeRaster(16);
    const pdf = new Uint8Array(32);

    void engine.buildPdfFromImages([raster], true);
    void engine.replacePagesWithRasters(pdf, [{ pageIndex: 0, raster }]);

    for (const { message, transfer } of worker.posted) {
      const sent =
        message.type === 'BUILD_IMAGE_PDF'
          ? [message.pages[0].bytes]
          : message.type === 'REPLACE_PAGES_WITH_RASTERS'
            ? [message.pdfBytes, message.replacements[0].raster.bytes]
            : [];
      for (const bytes of sent) {
        expect(bytes).not.toBe(raster.bytes);
        expect(bytes).not.toBe(pdf);
      }
      expect(transfer).not.toContain(raster.bytes.buffer);
      expect(transfer).not.toContain(pdf.buffer);
    }
  });

  it('consume transfers the caller buffers themselves, once each', async () => {
    const worker = new FakeWorker();
    const engine = createWorkerPdfEngine(() => worker);
    const shared = new Uint8Array(24).fill(1);
    const pages = [
      { ...makeRaster(0), bytes: shared.subarray(0, 12) },
      { ...makeRaster(0), bytes: shared.subarray(12) },
    ];
    const pdf = new Uint8Array(32);

    void engine.buildPdfFromImages(pages, true, undefined, { consume: true });
    void engine.replacePagesWithRasters(pdf, [{ pageIndex: 0, raster: makeRaster(8) }], {
      consume: true,
    });

    const [build, replace] = worker.posted;
    expect(build.transfer).toEqual([shared.buffer]);
    expect(build.message.type === 'BUILD_IMAGE_PDF' && build.message.pages[0].bytes).toBe(
      pages[0].bytes,
    );
    expect(replace.transfer).toContain(pdf.buffer);
    expect(replace.transfer).toHaveLength(2);
  });
});
