import type { DocState, ExportOptions } from '../state/doc-state';
import type { InspectResult } from './inspect';
import type { RasterPageInput } from './image-to-pdf';
import type { WorkerRequest, WorkerResponse } from './compile.worker';

interface PendingCall {
  resolve: (res: WorkerResponse) => void;
  reject: (err: Error) => void;
}

let worker: Worker | null = null;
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

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./compile.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const res = event.data;
      const call = pending.get(res.id);
      if (call) {
        pending.delete(res.id);
        call.resolve(res);
      }
    };
    worker.onerror = (ev) => {
      resetWorkerWithError(ev.message || 'PDF worker crashed unexpectedly.');
    };
  }
  return worker;
}

export function inspectPdfInWorker(
  name: string,
  bytes: Uint8Array,
  password = '',
): Promise<InspectResult> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, {
      resolve: (res) => {
        if (res.type === 'INSPECT_RESULT') resolve(res.result);
      },
      reject,
    });
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const req: WorkerRequest = { id, type: 'INSPECT', name, bytes: copy, password };
    getWorker().postMessage(req, [copy.buffer]);
  });
}

export function compileInWorker(
  state: DocState,
  opts: ExportOptions,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, {
      resolve: (res) => {
        if (res.type === 'COMPILE_RESULT') {
          if (res.ok) resolve(res.bytes);
          else reject(new Error(res.error));
        }
      },
      reject,
    });
    const req: WorkerRequest = { id, type: 'COMPILE', state, opts };
    getWorker().postMessage(req);
  });
}

export function buildPdfFromImagesInWorker(
  pages: RasterPageInput[],
  stripMetadata = true,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, {
      resolve: (res) => {
        if (res.type === 'BUILD_IMAGE_PDF_RESULT') {
          if (res.ok) resolve(res.bytes);
          else reject(new Error(res.error));
        }
      },
      reject,
    });
    const clonedPages = pages.map((p) => {
      const copy = new Uint8Array(p.bytes.byteLength);
      copy.set(p.bytes);
      return { ...p, bytes: copy };
    });
    const transfer = clonedPages.map((p) => p.bytes.buffer);
    const req: WorkerRequest = {
      id,
      type: 'BUILD_IMAGE_PDF',
      pages: clonedPages,
      stripMetadata,
    };
    getWorker().postMessage(req, transfer);
  });
}
