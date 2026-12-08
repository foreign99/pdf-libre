/// <reference lib="webworker" />
import { inspectPdf, type InspectResult } from './inspect';
import { compileDocument } from './compile';
import {
  buildPdfFromImages,
  replacePagesWithRasters,
  type PageRasterReplacement,
  type RasterPageInput,
} from './image-to-pdf';
import { createSampleFormPdf } from './sample-pdf';
import type { DocState, ExportOptions, PdfEncryptionOptions } from '../state/doc-state';

export type WorkerRequest =
  | { id: number; type: 'INSPECT'; name: string; bytes: Uint8Array; password: string }
  | { id: number; type: 'COMPILE'; state: DocState; opts: ExportOptions }
  | {
      id: number;
      type: 'BUILD_IMAGE_PDF';
      pages: RasterPageInput[];
      stripMetadata: boolean;
      encryption?: PdfEncryptionOptions;
    }
  | {
      id: number;
      type: 'REPLACE_PAGES_WITH_RASTERS';
      pdfBytes: Uint8Array;
      replacements: PageRasterReplacement[];
      stripMetadata: boolean;
      encryption?: PdfEncryptionOptions;
    }
  | { id: number; type: 'CREATE_SAMPLE' };

export type WorkerResponse =
  | { id: number; type: 'INSPECT_RESULT'; result: InspectResult }
  | { id: number; type: 'COMPILE_RESULT'; ok: true; bytes: Uint8Array }
  | { id: number; type: 'COMPILE_RESULT'; ok: false; error: string }
  | { id: number; type: 'BUILD_IMAGE_PDF_RESULT'; ok: true; bytes: Uint8Array }
  | { id: number; type: 'BUILD_IMAGE_PDF_RESULT'; ok: false; error: string }
  | { id: number; type: 'REPLACE_PAGES_WITH_RASTERS_RESULT'; ok: true; bytes: Uint8Array }
  | { id: number; type: 'REPLACE_PAGES_WITH_RASTERS_RESULT'; ok: false; error: string }
  | { id: number; type: 'CREATE_SAMPLE_RESULT'; ok: true; bytes: Uint8Array }
  | { id: number; type: 'CREATE_SAMPLE_RESULT'; ok: false; error: string };

interface WorkerFontBundle {
  unicode: Uint8Array;
  signature: Uint8Array;
}

type BytesResponseType =
  | 'COMPILE_RESULT'
  | 'BUILD_IMAGE_PDF_RESULT'
  | 'REPLACE_PAGES_WITH_RASTERS_RESULT'
  | 'CREATE_SAMPLE_RESULT';

let cachedFonts: Promise<WorkerFontBundle> | null = null;

function loadBrowserFonts(): Promise<WorkerFontBundle> {
  if (!cachedFonts) {
    cachedFonts = (async () => {
      const [unicodeRes, sigRes] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}fonts/Inter-Regular.ttf`),
        fetch(`${import.meta.env.BASE_URL}fonts/Caveat-SemiBold.ttf`),
      ]);
      if (!unicodeRes.ok || !sigRes.ok) {
        throw new Error('Failed to load bundled local fonts.');
      }
      const [unicodeBuf, sigBuf] = await Promise.all([
        unicodeRes.arrayBuffer(),
        sigRes.arrayBuffer(),
      ]);
      return {
        unicode: new Uint8Array(unicodeBuf),
        signature: new Uint8Array(sigBuf),
      };
    })().catch((err) => {
      cachedFonts = null;
      throw err;
    });
  }
  return cachedFonts;
}

function toTransferableBytes(bytes: Uint8Array): Uint8Array {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes;
  }
  return bytes.slice();
}

function toErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

async function handleBytesOperation(
  id: number,
  type: BytesResponseType,
  fallbackError: string,
  run: () => Promise<Uint8Array>,
): Promise<void> {
  try {
    const owned = toTransferableBytes(await run());
    const response: WorkerResponse = { id, type, ok: true, bytes: owned };
    self.postMessage(response, [owned.buffer]);
  } catch (err) {
    const response: WorkerResponse = {
      id,
      type,
      ok: false,
      error: toErrorMessage(err, fallbackError),
    };
    self.postMessage(response);
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  switch (msg.type) {
    case 'INSPECT': {
      try {
        const result = await inspectPdf(msg.name, msg.bytes, msg.password);
        const response: WorkerResponse = { id: msg.id, type: 'INSPECT_RESULT', result };
        if (result.ok) {
          const owned = toTransferableBytes(result.source.bytes);
          result.source.bytes = owned;
          self.postMessage(response, [owned.buffer]);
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
            error: toErrorMessage(err, 'Inspection failed.'),
          },
        };
        self.postMessage(response);
      }
      return;
    }

    case 'COMPILE': {
      await handleBytesOperation(msg.id, 'COMPILE_RESULT', 'Export failed.', async () => {
        const fonts = await loadBrowserFonts();
        return compileDocument(msg.state, msg.opts, fonts);
      });
      return;
    }

    case 'BUILD_IMAGE_PDF': {
      await handleBytesOperation(
        msg.id,
        'BUILD_IMAGE_PDF_RESULT',
        'Image conversion failed.',
        () =>
          buildPdfFromImages(msg.pages, {
            stripMetadata: msg.stripMetadata,
            encryption: msg.encryption,
          }),
      );
      return;
    }

    case 'REPLACE_PAGES_WITH_RASTERS': {
      await handleBytesOperation(
        msg.id,
        'REPLACE_PAGES_WITH_RASTERS_RESULT',
        'Redaction export failed.',
        () =>
          replacePagesWithRasters(msg.pdfBytes, msg.replacements, {
            stripMetadata: msg.stripMetadata,
            encryption: msg.encryption,
          }),
      );
      return;
    }

    case 'CREATE_SAMPLE': {
      await handleBytesOperation(
        msg.id,
        'CREATE_SAMPLE_RESULT',
        'Sample PDF generation failed.',
        () => createSampleFormPdf(),
      );
      return;
    }
  }
};
