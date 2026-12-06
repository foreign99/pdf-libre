/// <reference lib="webworker" />
import { inspectPdf, type InspectResult } from './inspect';
import { compileDocument } from './compile';
import { loadBrowserFonts } from './fonts';
import { buildPdfFromImages, type RasterPageInput } from './image-to-pdf';
import type { DocState, ExportOptions } from '../state/doc-state';

export type WorkerRequest =
  | { id: number; type: 'INSPECT'; name: string; bytes: Uint8Array; password: string }
  | { id: number; type: 'COMPILE'; state: DocState; opts: ExportOptions }
  | { id: number; type: 'BUILD_IMAGE_PDF'; pages: RasterPageInput[]; stripMetadata: boolean };

export type WorkerResponse =
  | { id: number; type: 'INSPECT_RESULT'; result: InspectResult }
  | { id: number; type: 'COMPILE_RESULT'; ok: true; bytes: Uint8Array }
  | { id: number; type: 'COMPILE_RESULT'; ok: false; error: string }
  | { id: number; type: 'BUILD_IMAGE_PDF_RESULT'; ok: true; bytes: Uint8Array }
  | { id: number; type: 'BUILD_IMAGE_PDF_RESULT'; ok: false; error: string };

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  if (msg.type === 'INSPECT') {
    try {
      const result = await inspectPdf(msg.name, msg.bytes, msg.password);
      const response: WorkerResponse = { id: msg.id, type: 'INSPECT_RESULT', result };
      if (result.ok) {
        self.postMessage(response, [result.source.bytes.buffer]);
      } else {
        self.postMessage(response);
      }
    } catch (err) {
      const response: WorkerResponse = {
        id: msg.id,
        type: 'INSPECT_RESULT',
        result: {
          ok: false,
          needsPassword: false,
          error: err instanceof Error ? err.message : 'Inspection failed.',
        },
      };
      self.postMessage(response);
    }
    return;
  }

  if (msg.type === 'COMPILE') {
    try {
      const fonts = await loadBrowserFonts(self.location.origin);
      const bytes = await compileDocument(msg.state, msg.opts, fonts);
      const response: WorkerResponse = { id: msg.id, type: 'COMPILE_RESULT', ok: true, bytes };
      self.postMessage(response, [bytes.buffer]);
    } catch (err) {
      const response: WorkerResponse = {
        id: msg.id,
        type: 'COMPILE_RESULT',
        ok: false,
        error: err instanceof Error ? err.message : 'Export failed.',
      };
      self.postMessage(response);
    }
    return;
  }

  if (msg.type === 'BUILD_IMAGE_PDF') {
    try {
      const bytes = await buildPdfFromImages(msg.pages, { stripMetadata: msg.stripMetadata });
      const response: WorkerResponse = {
        id: msg.id,
        type: 'BUILD_IMAGE_PDF_RESULT',
        ok: true,
        bytes,
      };
      self.postMessage(response, [bytes.buffer]);
    } catch (err) {
      const response: WorkerResponse = {
        id: msg.id,
        type: 'BUILD_IMAGE_PDF_RESULT',
        ok: false,
        error: err instanceof Error ? err.message : 'Image conversion failed.',
      };
      self.postMessage(response);
    }
  }
};
