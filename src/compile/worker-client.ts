import type { DocState, ExportOptions, PdfEncryptionOptions } from '../state/doc-state';
import type { InspectResult } from './inspect';
import type { PageRasterReplacement, RasterPageInput } from './image-to-pdf';
import type { WorkerRequest, WorkerResponse } from './compile.worker';

/**
 * `consume: true` transfers the caller's buffers to the worker instead of cloning them.
 * The caller must never touch those buffers again; never pass Source.bytes or signature bytes.
 */
export interface ConsumeOption {
  consume?: boolean;
}

export interface PdfEngine {
  inspectPdf(name: string, bytes: Uint8Array, password?: string): Promise<InspectResult>;
  compileDocument(state: DocState, opts: ExportOptions): Promise<Uint8Array>;
  buildPdfFromImages(
    pages: RasterPageInput[],
    stripMetadata?: boolean,
    encryption?: PdfEncryptionOptions,
    opts?: ConsumeOption,
  ): Promise<Uint8Array>;
  replacePagesWithRasters(
    pdfBytes: Uint8Array,
    replacements: PageRasterReplacement[],
    opts?: { stripMetadata?: boolean; encryption?: PdfEncryptionOptions } & ConsumeOption,
  ): Promise<Uint8Array>;
  createSamplePdf(): Promise<Uint8Array>;
}

export interface WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  postMessage(message: WorkerRequest, transfer: Transferable[]): void;
  postMessage(message: WorkerRequest): void;
  terminate(): void;
}

type WorkerRequestPayload = WorkerRequest extends infer R
  ? R extends WorkerRequest
    ? Omit<R, 'id'>
    : never
  : never;

type BytesResponseType =
  | 'COMPILE_RESULT'
  | 'BUILD_IMAGE_PDF_RESULT'
  | 'REPLACE_PAGES_WITH_RASTERS_RESULT'
  | 'CREATE_SAMPLE_RESULT';

interface PendingCall {
  resolve: (res: WorkerResponse) => void;
  reject: (err: Error) => void;
}

function createDefaultWorker(): WorkerLike {
  return new Worker(new URL('./compile.worker.ts', import.meta.url), {
    type: 'module',
  });
}

function cloneBytes(bytes: Uint8Array): Uint8Array {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function takeBytes(bytes: Uint8Array, consume: boolean | undefined): Uint8Array {
  // SharedArrayBuffer cannot be transferred, so those are still copied.
  return consume && bytes.buffer instanceof ArrayBuffer ? bytes : cloneBytes(bytes);
}

/** Distinct transferable buffers; the same buffer twice in a transfer list is a DataCloneError. */
function transferList(chunks: Uint8Array[]): Transferable[] {
  return [...new Set(chunks.map((chunk) => chunk.buffer as ArrayBuffer))];
}

function unwrapBytesResponse(
  res: WorkerResponse,
  expectedType: BytesResponseType,
): Uint8Array | undefined {
  if (res.type !== expectedType) return undefined;
  if (!res.ok) throw new Error(res.error);
  return res.bytes;
}

export function createWorkerPdfEngine(
  createWorker: () => WorkerLike = createDefaultWorker,
): PdfEngine {
  let worker: WorkerLike | null = null;
  let nextId = 1;
  const pending = new Map<number, PendingCall>();

  function resetWorkerWithError(message: string): void {
    const err = new Error(message);
    for (const call of pending.values()) {
      call.reject(err);
    }
    pending.clear();
    worker?.terminate();
    worker = null;
  }

  function getWorker(): WorkerLike {
    if (!worker) {
      worker = createWorker();
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const res = event.data;
        if (!res || typeof res.id !== 'number') return;
        const call = pending.get(res.id);
        if (call) {
          pending.delete(res.id);
          call.resolve(res);
        }
      };
      worker.onerror = (ev) => {
        resetWorkerWithError(ev?.message || 'PDF worker crashed unexpectedly.');
      };
      worker.onmessageerror = () => {
        resetWorkerWithError('PDF worker message could not be deserialized.');
      };
    }
    return worker;
  }

  function request<T>(
    payload: WorkerRequestPayload,
    extract: (res: WorkerResponse) => T | undefined,
    transfer?: Transferable[],
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = nextId++;
      pending.set(id, {
        resolve: (res) => {
          try {
            const value = extract(res);
            if (value === undefined) {
              reject(new Error(`Unexpected worker response type: ${res.type}`));
              return;
            }
            resolve(value);
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        },
        reject,
      });

      try {
        const req = { id, ...payload } as WorkerRequest;
        const activeWorker = getWorker();
        if (transfer && transfer.length > 0) {
          activeWorker.postMessage(req, transfer);
        } else {
          activeWorker.postMessage(req);
        }
      } catch (err) {
        pending.delete(id);
        reject(err instanceof Error ? err : new Error('Failed to post message to PDF worker.'));
      }
    });
  }

  return {
    inspectPdf(name: string, bytes: Uint8Array, password = ''): Promise<InspectResult> {
      const copy = cloneBytes(bytes);
      return request(
        { type: 'INSPECT', name, bytes: copy, password },
        (res) => (res.type === 'INSPECT_RESULT' ? res.result : undefined),
        [copy.buffer],
      );
    },

    compileDocument(state: DocState, opts: ExportOptions): Promise<Uint8Array> {
      return request({ type: 'COMPILE', state, opts }, (res) =>
        unwrapBytesResponse(res, 'COMPILE_RESULT'),
      );
    },

    buildPdfFromImages(
      pages: RasterPageInput[],
      stripMetadata = true,
      encryption?: PdfEncryptionOptions,
      opts?: ConsumeOption,
    ): Promise<Uint8Array> {
      const clonedPages = pages.map((page) => ({
        ...page,
        bytes: takeBytes(page.bytes, opts?.consume),
      }));
      const transfer = transferList(clonedPages.map((page) => page.bytes));
      return request(
        { type: 'BUILD_IMAGE_PDF', pages: clonedPages, stripMetadata, encryption },
        (res) => unwrapBytesResponse(res, 'BUILD_IMAGE_PDF_RESULT'),
        transfer,
      );
    },

    replacePagesWithRasters(
      pdfBytes: Uint8Array,
      replacements: PageRasterReplacement[],
      opts?: { stripMetadata?: boolean; encryption?: PdfEncryptionOptions } & ConsumeOption,
    ): Promise<Uint8Array> {
      const clonedPdf = takeBytes(pdfBytes, opts?.consume);
      const clonedReplacements = replacements.map((entry) => ({
        pageIndex: entry.pageIndex,
        raster: { ...entry.raster, bytes: takeBytes(entry.raster.bytes, opts?.consume) },
      }));
      const transfer = transferList([
        clonedPdf,
        ...clonedReplacements.map((entry) => entry.raster.bytes),
      ]);
      return request(
        {
          type: 'REPLACE_PAGES_WITH_RASTERS',
          pdfBytes: clonedPdf,
          replacements: clonedReplacements,
          stripMetadata: opts?.stripMetadata ?? true,
          encryption: opts?.encryption,
        },
        (res) => unwrapBytesResponse(res, 'REPLACE_PAGES_WITH_RASTERS_RESULT'),
        transfer,
      );
    },

    createSamplePdf(): Promise<Uint8Array> {
      return request({ type: 'CREATE_SAMPLE' }, (res) =>
        unwrapBytesResponse(res, 'CREATE_SAMPLE_RESULT'),
      );
    },
  };
}

export const workerPdfEngine: PdfEngine = createWorkerPdfEngine();

export function inspectPdfInWorker(
  name: string,
  bytes: Uint8Array,
  password = '',
): Promise<InspectResult> {
  return workerPdfEngine.inspectPdf(name, bytes, password);
}

export function compileInWorker(state: DocState, opts: ExportOptions): Promise<Uint8Array> {
  return workerPdfEngine.compileDocument(state, opts);
}

export function buildPdfFromImagesInWorker(
  pages: RasterPageInput[],
  stripMetadata = true,
): Promise<Uint8Array> {
  return workerPdfEngine.buildPdfFromImages(pages, stripMetadata);
}

export function createSamplePdfInWorker(): Promise<Uint8Array> {
  return workerPdfEngine.createSamplePdf();
}
