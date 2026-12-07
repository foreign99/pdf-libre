import {
  canKeepFillable,
  countRedactions,
  hasPasswordProtectedSource,
  type DocState,
  type ExportOptions,
  type PageRef,
  type SourceId,
} from '../state/doc-state';
import type { PageRasterReplacement, RasterPageInput } from '../compile/image-to-pdf';
import { workerPdfEngine, type PdfEngine } from '../compile/worker-client';
import { buildImageZip } from './zip';

export type CompressionPreset = 'standard' | 'balanced' | 'compact';
export type ImageExportFormat = 'png' | 'jpeg';
export type ExportFormat = 'pdf' | ImageExportFormat;
export type ImageExportDpi = 150 | 220;

export interface CompressionStop {
  readonly id: CompressionPreset;
  readonly shortLabel: string;
  readonly label: string;
  readonly detail: string;
  readonly note: string;
  readonly fillScale: number;
  readonly dpi?: number;
  readonly quality?: number;
}

export const COMPRESSION_STOPS: readonly CompressionStop[] = [
  {
    id: 'compact',
    shortLabel: 'Compact',
    label: 'Compact, 110 DPI',
    detail: 'Smallest size for strict upload limits',
    note: 'Rasterizes pages to compressed JPEG (text will not be selectable).',
    fillScale: 0.04,
    dpi: 110,
    quality: 0.62,
  },
  {
    id: 'balanced',
    shortLabel: 'Balanced',
    label: 'Balanced, 150 DPI',
    detail: 'Good clarity, smaller scan size',
    note: 'Rasterizes pages to compressed JPEG for email and portal limits.',
    fillScale: 0.5,
    dpi: 150,
    quality: 0.78,
  },
  {
    id: 'standard',
    shortLabel: 'Standard',
    label: 'Standard, lossless vector',
    detail: 'Crisp selectable text and forms',
    note: 'Preserves selectable text with lossless object-stream optimization.',
    fillScale: 1,
  },
] as const;

export type ExportRequest =
  | {
      format: 'pdf';
      filename: string;
      compression: CompressionPreset;
      opts: ExportOptions;
    }
  | {
      format: ImageExportFormat;
      filename: string;
      dpi: ImageExportDpi;
      pageKeys?: string[];
    };

export interface ExportPlan {
  format: ExportFormat;
  pageKeys: string[];
  pageCount: number;
  baseName: string;
  filename: string;
  mimeType: string;
  canKeepFillable: boolean;
  effectiveKeepFillable: boolean;
  effectiveStripMetadata: boolean;
  redactionCount: number;
  redactedPageIndices: number[];
  hasPasswordProtection: boolean;
  unlockingEncryptedSource: boolean;
  baselineBytes: number;
}

export interface ExportToastMessage {
  title: string;
  detail: string;
}

export interface ExportResult {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
  baselineBytes: number;
  savedPercent: number;
  toastMessage: ExportToastMessage;
}

export interface RasterizePdfOptions {
  dpi: number;
  mime: 'image/png' | 'image/jpeg';
  quality?: number;
  /** Optional 0-based page indices into the compiled PDF; defaults to all pages. */
  pageIndices?: number[];
}

export type ExportPhase = 'compile' | 'render' | 'assemble';

export interface ExportProgress {
  phase: ExportPhase;
  done: number;
  total: number;
}

export interface ExportRunOptions {
  onProgress?: (progress: ExportProgress) => void;
  /** Aborting makes the run reject with an `AbortError` at the next safe point. */
  signal?: AbortSignal;
}

/** Optional extras for a rasterizer; omitted when the caller has nothing to add. */
export interface RasterizeHooks {
  onProgress?: (progress: ExportProgress) => void;
  signal?: AbortSignal;
  /** Hand `pdfBytes` to pdf.js without cloning; the caller must not use them afterwards. */
  transferInput?: boolean;
}

export type RasterizePdfPagesFn = (
  pdfBytes: Uint8Array,
  opts: RasterizePdfOptions,
  hooks?: RasterizeHooks,
) => Promise<RasterPageInput[]>;

export interface ExportPipelineDeps {
  engine?: Pick<
    PdfEngine,
    'compileDocument' | 'buildPdfFromImages' | 'replacePagesWithRasters'
  >;
  rasterizePdfPages?: RasterizePdfPagesFn;
}

export interface ExportPipeline {
  run(state: DocState, request: ExportRequest, options?: ExportRunOptions): Promise<ExportResult>;
}

const EXPORT_EXTENSION_RE = /\.(pdf|png|jpe?g|zip)$/i;
const UNSAFE_FILENAME_RE = /[\\/:*?"<>|\x00-\x1f\x7f]+/g;
const IMAGE_JPEG_QUALITY = 0.9;
const REDACTION_RASTER_DPI = 220;

export function createAbortError(): DOMException {
  return new DOMException('Export cancelled', 'AbortError');
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError();
}

export function getCompressionStop(preset: CompressionPreset): CompressionStop {
  return COMPRESSION_STOPS.find((stop) => stop.id === preset) ?? COMPRESSION_STOPS[2];
}

export function normalizeExportBaseName(name: string): string {
  const stripped = name
    .trim()
    .replace(EXPORT_EXTENSION_RE, '')
    .replace(UNSAFE_FILENAME_RE, '-')
    .replace(/^\.+/, '')
    .trim();
  return stripped || 'document';
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function selectTargetPages(state: DocState, requestedKeys?: Iterable<string>): PageRef[] {
  if (requestedKeys === undefined) return state.pages;
  const keySet = new Set(requestedKeys);
  return state.pages.filter((page) => keySet.has(page.key));
}

export function resolveExportPageKeys(
  state: DocState,
  requestedKeys?: Iterable<string>,
): string[] {
  return selectTargetPages(state, requestedKeys).map((page) => page.key);
}

export function computeExportBaselineBytes(
  state: DocState,
  pageKeys?: Iterable<string>,
): number {
  const targetPages = selectTargetPages(state, pageKeys);
  if (targetPages.length === 0) return 0;

  const countsBySource = new Map<SourceId, number>();
  for (const page of targetPages) {
    countsBySource.set(page.sourceId, (countsBySource.get(page.sourceId) ?? 0) + 1);
  }

  let total = 0;
  for (const [sourceId, selectedCount] of countsBySource) {
    const source = state.sources[sourceId];
    if (!source || source.pageCount <= 0) continue;
    if (selectedCount === source.pageCount) {
      total += source.bytes.byteLength;
    } else {
      total += Math.round((source.bytes.byteLength * selectedCount) / source.pageCount);
    }
  }
  return total;
}

export function deriveExportPlan(state: DocState, request: ExportRequest): ExportPlan {
  const requestedKeys = request.format === 'pdf' ? request.opts.pageKeys : request.pageKeys;
  const pageKeys = resolveExportPageKeys(state, requestedKeys);
  const pageCount = pageKeys.length;
  const baseName = normalizeExportBaseName(request.filename);
  const baselineBytes = computeExportBaselineBytes(state, pageKeys);
  const { redactionCount, redactedPageIndices } = countRedactions(state, pageKeys);
  const hasEncryptedSource = hasPasswordProtectedSource(state, pageKeys);

  if (request.format === 'pdf') {
    const fillableEligible =
      redactionCount === 0 &&
      request.compression === 'standard' &&
      canKeepFillable(state, requestedKeys);
    const enc = request.opts.encryption;
    const hasPasswordProtection = Boolean(enc && (enc.userPassword || enc.ownerPassword));
    return {
      format: 'pdf',
      pageKeys,
      pageCount,
      baseName,
      filename: `${baseName}.pdf`,
      mimeType: 'application/pdf',
      canKeepFillable: fillableEligible,
      effectiveKeepFillable: fillableEligible && request.opts.keepFillable,
      effectiveStripMetadata: redactionCount > 0 || request.opts.stripMetadata,
      redactionCount,
      redactedPageIndices,
      hasPasswordProtection,
      unlockingEncryptedSource: hasEncryptedSource && !hasPasswordProtection,
      baselineBytes,
    };
  }

  const ext = request.format === 'png' ? 'png' : 'jpg';
  const isZip = pageCount > 1;
  return {
    format: request.format,
    pageKeys,
    pageCount,
    baseName,
    filename: isZip ? `${baseName}-${ext}s.zip` : `${baseName}.${ext}`,
    mimeType: isZip ? 'application/zip' : request.format === 'png' ? 'image/png' : 'image/jpeg',
    canKeepFillable: false,
    effectiveKeepFillable: false,
    effectiveStripMetadata: true,
    redactionCount,
    redactedPageIndices,
    hasPasswordProtection: false,
    unlockingEncryptedSource: false,
    baselineBytes,
  };
}

function canvasToBytes(
  canvas: HTMLCanvasElement,
  mime: 'image/png' | 'image/jpeg',
  quality?: number,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode canvas image.'));
          return;
        }
        void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      },
      mime,
      quality,
    );
  });
}

export async function renderPdfPagesToRaster(
  pdfBytes: Uint8Array,
  opts: RasterizePdfOptions,
  hooks: RasterizeHooks = {},
): Promise<RasterPageInput[]> {
  const { onProgress, signal } = hooks;
  throwIfAborted(signal);
  // Lazy-import pdf.js so pure export planning and Node tests don't evaluate browser DOM globals.
  const { openPdfForRender, RENDER_ANNOTATION_MODE } = await import('../render/pdfjs');
  const proxy = await openPdfForRender(pdfBytes, '', { transfer: Boolean(hooks.transferInput) });
  const scale = opts.dpi / 72;
  const kind: 'png' | 'jpeg' = opts.mime === 'image/png' ? 'png' : 'jpeg';
  const pages: RasterPageInput[] = [];

  try {
    const targetIndices =
      opts.pageIndices !== undefined
        ? opts.pageIndices.filter((idx) => idx >= 0 && idx < proxy.numPages)
        : Array.from({ length: proxy.numPages }, (_, idx) => idx);

    for (const pageIdx of targetIndices) {
      throwIfAborted(signal);
      const page = await proxy.getPage(pageIdx + 1);
      const canvas = document.createElement('canvas');
      try {
        const baseVp = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale });
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));

        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable.');

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport: vp,
          annotationMode: RENDER_ANNOTATION_MODE,
        });
        const cancelRender = (): void => renderTask.cancel();
        signal?.addEventListener('abort', cancelRender, { once: true });
        try {
          await renderTask.promise;
        } catch (err) {
          throwIfAborted(signal);
          throw err;
        } finally {
          signal?.removeEventListener('abort', cancelRender);
        }
        throwIfAborted(signal);

        const bytes = await canvasToBytes(canvas, opts.mime, opts.quality);
        pages.push({
          bytes,
          kind,
          width: canvas.width,
          height: canvas.height,
          pageWidthPt: baseVp.width,
          pageHeightPt: baseVp.height,
        });
        onProgress?.({ phase: 'render', done: pages.length, total: targetIndices.length });
      } finally {
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    return pages;
  } finally {
    await proxy.destroy();
  }
}

function computeSavedPercent(baselineBytes: number, outputBytes: number): number {
  if (baselineBytes <= 0 || outputBytes >= baselineBytes) return 0;
  return Math.round(((baselineBytes - outputBytes) / baselineBytes) * 100);
}

interface RunControl {
  /** Throws an AbortError when the caller cancelled; call between phases. */
  check(): void;
  report(phase: ExportPhase, done: number, total: number): void;
  /** `consume` means the caller never uses `pdfBytes` again, so pdf.js may take the buffer. */
  rasterize(
    pdfBytes: Uint8Array,
    opts: RasterizePdfOptions,
    consume: boolean,
  ): Promise<RasterPageInput[]>;
}

export function createExportPipeline(deps: ExportPipelineDeps = {}): ExportPipeline {
  const engine = deps.engine ?? workerPdfEngine;
  const injectedRasterizer = deps.rasterizePdfPages;
  // Only the built-in rasterizer understands `transferInput`; injected ones keep the 2-3 arg form.
  const rasterizePdfPages: RasterizePdfPagesFn = injectedRasterizer ?? renderPdfPagesToRaster;

  function makeControl(options: ExportRunOptions = {}): RunControl {
    const { onProgress, signal } = options;
    const hooks: RasterizeHooks | undefined =
      onProgress || signal ? { onProgress, signal } : undefined;
    return {
      check: () => throwIfAborted(signal),
      report: (phase, done, total) => onProgress?.({ phase, done, total }),
      rasterize: (pdfBytes, opts, consume) => {
        if (!injectedRasterizer && consume) {
          return rasterizePdfPages(pdfBytes, opts, { ...hooks, transferInput: true });
        }
        return hooks
          ? rasterizePdfPages(pdfBytes, opts, hooks)
          : rasterizePdfPages(pdfBytes, opts);
      },
    };
  }

  async function runPdfExport(
    state: DocState,
    request: Extract<ExportRequest, { format: 'pdf' }>,
    plan: ExportPlan,
    ctl: RunControl,
  ): Promise<ExportResult> {
    const encryption = plan.hasPasswordProtection ? request.opts.encryption : undefined;
    const needsSelectiveRedaction =
      request.compression === 'standard' && plan.redactedPageIndices.length > 0;
    const needsPostRaster = request.compression !== 'standard' || needsSelectiveRedaction;

    ctl.report('compile', 0, 1);
    const compiled = await engine.compileDocument(state, {
      keepFillable: plan.effectiveKeepFillable,
      stripMetadata: plan.effectiveStripMetadata,
      pageKeys: request.opts.pageKeys,
      // Encrypt in the final step so intermediate PDFs can be rasterized without a password round-trip.
      encryption: needsPostRaster ? undefined : encryption,
    });
    ctl.check();

    if (request.compression === 'standard') {
      let finalBytes = compiled;

      if (needsSelectiveRedaction) {
        // `compiled` is reused below, so pdf.js must get a copy, not the buffer.
        const rasterPages = await ctl.rasterize(
          compiled,
          {
            dpi: REDACTION_RASTER_DPI,
            mime: 'image/png',
            pageIndices: plan.redactedPageIndices,
          },
          false,
        );
        if (rasterPages.length !== plan.redactedPageIndices.length) {
          throw new Error('Failed to rasterize all redacted pages.');
        }
        const replacements: PageRasterReplacement[] = plan.redactedPageIndices.map(
          (pageIndex, idx) => ({
            pageIndex,
            raster: rasterPages[idx],
          }),
        );
        ctl.check();
        ctl.report('assemble', 0, 1);
        finalBytes = await engine.replacePagesWithRasters(compiled, replacements, {
          stripMetadata: true,
          encryption,
          consume: true,
        });
        ctl.check();
      }

      const tags: string[] = [];
      if (needsSelectiveRedaction) {
        tags.push(
          `${plan.redactedPageIndices.length} redacted ${plan.redactedPageIndices.length === 1 ? 'pg' : 'pgs'}`,
        );
      }
      if (plan.hasPasswordProtection) tags.push('AES-256');
      else if (plan.unlockingEncryptedSource) tags.push('unlocked');

      const title = needsSelectiveRedaction
        ? plan.hasPasswordProtection
          ? 'Redacted & protected PDF exported'
          : 'Redacted PDF exported'
        : plan.hasPasswordProtection
          ? 'Protected PDF exported'
          : plan.unlockingEncryptedSource
            ? 'Unlocked PDF exported'
            : 'PDF exported';

      const detailParts = [plan.filename, formatByteSize(finalBytes.byteLength), ...tags];
      return {
        bytes: finalBytes,
        filename: plan.filename,
        mimeType: 'application/pdf',
        baselineBytes: plan.baselineBytes,
        savedPercent: 0,
        toastMessage: {
          title,
          detail: detailParts.join(' · '),
        },
      };
    }

    const stop = getCompressionStop(request.compression);
    const rasterPages = await ctl.rasterize(
      compiled,
      { dpi: stop.dpi ?? 150, mime: 'image/jpeg', quality: stop.quality ?? 0.78 },
      true,
    );
    ctl.check();
    ctl.report('assemble', 0, 1);
    // Raster page bytes are pipeline-owned intermediates, so the worker may take them.
    const compressed = await engine.buildPdfFromImages(
      rasterPages,
      plan.effectiveStripMetadata,
      encryption,
      { consume: true },
    );
    ctl.check();
    const savedPercent = computeSavedPercent(plan.baselineBytes, compressed.byteLength);
    const sizeStr = formatByteSize(compressed.byteLength);
    const suffix = plan.hasPasswordProtection ? ' · AES-256' : '';
    const detail =
      savedPercent > 0
        ? `${plan.filename} · ${sizeStr} (${savedPercent}% smaller)${suffix}`
        : `${plan.filename} · ${sizeStr}${suffix}`;

    return {
      bytes: compressed,
      filename: plan.filename,
      mimeType: 'application/pdf',
      baselineBytes: plan.baselineBytes,
      savedPercent,
      toastMessage: {
        title: plan.hasPasswordProtection
          ? 'Compressed & protected PDF exported'
          : 'Compressed PDF exported',
        detail,
      },
    };
  }

  async function runImageExport(
    state: DocState,
    request: Extract<ExportRequest, { format: ImageExportFormat }>,
    plan: ExportPlan,
    ctl: RunControl,
  ): Promise<ExportResult> {
    ctl.report('compile', 0, 1);
    const compiled = await engine.compileDocument(state, {
      keepFillable: false,
      stripMetadata: true,
      pageKeys: request.pageKeys,
    });
    ctl.check();
    const mime: 'image/png' | 'image/jpeg' =
      request.format === 'png' ? 'image/png' : 'image/jpeg';
    const rasterPages = await ctl.rasterize(
      compiled,
      { dpi: request.dpi, mime, quality: request.format === 'jpeg' ? IMAGE_JPEG_QUALITY : undefined },
      true,
    );
    ctl.check();
    if (rasterPages.length === 0) {
      throw new Error('No pages rendered for export.');
    }

    const ext = request.format === 'png' ? 'png' : 'jpg';
    const extLabel = request.format === 'png' ? 'PNG' : 'JPG';

    if (rasterPages.length === 1) {
      const bytes = rasterPages[0].bytes;
      const filename = `${plan.baseName}.${ext}`;
      return {
        bytes,
        filename,
        mimeType: mime,
        baselineBytes: plan.baselineBytes,
        savedPercent: 0,
        toastMessage: {
          title: `Exported ${extLabel}`,
          detail: `${filename} · ${formatByteSize(bytes.byteLength)}`,
        },
      };
    }

    const entries = rasterPages.map((page, idx) => ({
      filename: `${plan.baseName}-page-${String(idx + 1).padStart(2, '0')}.${ext}`,
      bytes: page.bytes,
    }));
    const bytes = buildImageZip(entries);
    const filename = `${plan.baseName}-${ext}s.zip`;
    return {
      bytes,
      filename,
      mimeType: 'application/zip',
      baselineBytes: plan.baselineBytes,
      savedPercent: 0,
      toastMessage: {
        title: `Exported ${rasterPages.length} ${extLabel}s`,
        detail: `${filename} · ${formatByteSize(bytes.byteLength)}`,
      },
    };
  }

  return {
    async run(
      state: DocState,
      request: ExportRequest,
      options?: ExportRunOptions,
    ): Promise<ExportResult> {
      const plan = deriveExportPlan(state, request);
      if (plan.pageCount === 0) {
        throw new Error('No pages selected for export.');
      }
      const ctl = makeControl(options);
      ctl.check();
      if (request.format === 'pdf') {
        return runPdfExport(state, request, plan, ctl);
      }
      return runImageExport(state, request, plan, ctl);
    },
  };
}

export const defaultExportPipeline: ExportPipeline = createExportPipeline();

function toBlobBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.buffer instanceof ArrayBuffer) {
    if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
      return bytes.buffer;
    }
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function triggerFileDownload(
  bytes: Uint8Array,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([toBlobBuffer(bytes)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
