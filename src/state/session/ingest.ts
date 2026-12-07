import { asSourceId, type QuarterTurn, type Source } from '../doc-state';
import type { SanitizedImage } from '../../media/image-sanitizer';
import type { SessionContext } from './context';
import type { IngestFilesResult, RenderProxyLike } from './types';
import { errorMessage, safeDestroy } from './util';

const MB = 1024 * 1024;
const LARGE_FILE_BYTES = 100 * MB;
const MAX_OPEN_BYTES = 500 * MB;
const MAX_OPEN_BYTES_LOW_MEMORY = 200 * MB;
const LOW_MEMORY_DEVICE_GB = 4;

/** Per-file and total-session ceiling; lower on devices reporting <= 4 GB of RAM. */
function openBytesLimit(): number {
  const memoryGb =
    typeof navigator === 'undefined'
      ? undefined
      : (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return memoryGb !== undefined && memoryGb <= LOW_MEMORY_DEVICE_GB
    ? MAX_OPEN_BYTES_LOW_MEMORY
    : MAX_OPEN_BYTES;
}

function formatMb(bytes: number): string {
  return `${Math.round(bytes / MB)} MB`;
}

export interface Ingest {
  ingestFiles(files: FileList | File[]): Promise<IngestFilesResult>;
  submitPassword(password: string): Promise<boolean>;
  cancelEncrypted(): void;
  loadSample(): Promise<boolean>;
}

export function createIngest<TProxy extends RenderProxyLike>(
  ctx: SessionContext<TProxy>,
): Ingest {
  const { state, deps } = ctx;
  const { engine, openRenderProxy, sanitizeImage, isSupportedImage } = deps;

  function heldBytes(): number {
    // Undo/redo snapshots keep removed sources alive, so count every distinct source held.
    const { past, present, future } = state.history;
    const distinct = new Map<string, number>();
    for (const snapshot of [...past, present, ...future]) {
      for (const source of Object.values(snapshot.sources)) {
        distinct.set(source.id, source.bytes.byteLength);
      }
    }
    let total = 0;
    for (const size of distinct.values()) total += size;
    for (const queued of state.encryptedQueue) total += queued.bytes.byteLength;
    return total;
  }

  /** Returns a load error when accepting `file` would exceed the memory ceiling, else null. */
  function sizeLimitError(file: File, acceptedBytes: number): string | null {
    const limit = openBytesLimit();
    if (file.size > limit) {
      return `${file.name} is ${formatMb(file.size)}, over the ${formatMb(limit)} per-file limit for this device. Nothing was loaded from it.`;
    }
    if (acceptedBytes + file.size > limit) {
      return `${file.name} (${formatMb(file.size)}) would take the open documents past the ${formatMb(limit)} total limit for this device. Close the document to free space (deleting pages does not), or open this file separately.`;
    }
    return null;
  }

  async function attachSource(
    source: Source,
    epoch: number,
    canCommit?: () => boolean,
  ): Promise<boolean> {
    const proxy = await openRenderProxy(source.bytes, source.password);
    if (state.disposed || epoch !== state.sessionEpoch || (canCommit && !canCommit())) {
      safeDestroy(proxy);
      return false;
    }

    const hadPages = state.history.present.pages.length > 0;
    state.pdfDocs = { ...state.pdfDocs, [source.id]: proxy };
    ctx.dispatchHistory({ type: 'ADD_SOURCE', source });
    ctx.appendToast({
      title: hadPages ? 'Merged PDF' : 'Opened PDF',
      detail: source.name,
      tone: 'neutral',
    });

    if (source.isDynamicXfa) {
      state.warningBanner = `${source.name} uses Adobe LiveCycle dynamic XFA forms, which cannot be filled in browser-based editors. You can still place text, marks, and signatures on top.`;
    }
    ctx.emit();
    return true;
  }

  async function ingestPdfBytes(
    name: string,
    bytes: Uint8Array,
    password: string,
    epoch: number,
  ): Promise<{ ok: true } | { ok: false; queuedEncrypted: boolean; error?: string }> {
    if (state.disposed || epoch !== state.sessionEpoch) {
      return { ok: false, queuedEncrypted: false };
    }
    if (bytes.byteLength > LARGE_FILE_BYTES) {
      state.warningBanner = `${name} is over 100 MB. Processing runs in browser RAM and may feel slow on low-memory devices.`;
      ctx.emit();
    }

    const result = await engine.inspectPdf(name, bytes, password);
    if (state.disposed || epoch !== state.sessionEpoch) {
      return { ok: false, queuedEncrypted: false };
    }
    if (!result.ok) {
      if (result.needsPassword) {
        state.encryptedQueue = [
          ...state.encryptedQueue,
          { name, bytes, error: password ? result.error : null },
        ];
        ctx.emit();
        return { ok: false, queuedEncrypted: true };
      }
      return {
        ok: false,
        queuedEncrypted: false,
        error: `Could not open ${name}: ${result.error}`,
      };
    }

    const attached = await attachSource(result.source, epoch);
    return attached ? { ok: true } : { ok: false, queuedEncrypted: false };
  }

  async function ingestImagesBatch(
    images: File[],
    epoch: number,
  ): Promise<{ ok: true } | { ok: false; error?: string }> {
    const rasters: SanitizedImage[] = [];
    for (const img of images) {
      rasters.push(await sanitizeImage(img));
      if (state.disposed || epoch !== state.sessionEpoch) return { ok: false };
    }

    const pdfBytes = await engine.buildPdfFromImages(rasters, true);
    if (state.disposed || epoch !== state.sessionEpoch) return { ok: false };

    const outName =
      images.length === 1
        ? `${images[0].name.replace(/\.[^.]+$/, '')}.pdf`
        : 'images-to-pdf.pdf';

    // Build Source directly from known raster metadata — skip redundant worker inspectPdf.
    const source: Source = {
      id: asSourceId(`src_${crypto.randomUUID().slice(0, 8)}`),
      name: outName,
      bytes: pdfBytes,
      password: '',
      pageCount: rasters.length,
      pageRotations: Array<QuarterTurn>(rasters.length).fill(0),
      fields: [],
      hasXfa: false,
      isDynamicXfa: false,
    };

    const attached = await attachSource(source, epoch);
    return attached ? { ok: true } : { ok: false };
  }

  return {
    async ingestFiles(files: FileList | File[]): Promise<IngestFilesResult> {
      const epoch = state.sessionEpoch;
      const list = Array.from(files);
      const pdfs: File[] = [];
      const images: File[] = [];
      const unsupported: string[] = [];

      for (const file of list) {
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          pdfs.push(file);
        } else if (isSupportedImage(file)) {
          images.push(file);
        } else {
          unsupported.push(file.name);
        }
      }

      const errors: string[] = [];
      if (unsupported.length > 0) {
        errors.push(
          `Unsupported file type (${unsupported.join(', ')}). Only PDF, PNG, and JPEG files are accepted (SVG is blocked for security).`,
        );
      }

      let loadedCount = 0;
      let queuedEncrypted = 0;
      let acceptedBytes = heldBytes();
      const accept = (file: File): boolean => {
        const problem = sizeLimitError(file, acceptedBytes);
        if (problem) {
          errors.push(problem);
          return false;
        }
        acceptedBytes += file.size;
        return true;
      };

      state.loadError = errors.length > 0 ? errors.join(' ') : null;
      ctx.beginLoading();
      try {
        for (const file of pdfs) {
          if (state.disposed || epoch !== state.sessionEpoch) break;
          if (!accept(file)) continue;
          try {
            const buf = await file.arrayBuffer();
            const res = await ingestPdfBytes(file.name, new Uint8Array(buf), '', epoch);
            if (res.ok) {
              loadedCount += 1;
            } else if (res.queuedEncrypted) {
              queuedEncrypted += 1;
            } else if (res.error) {
              errors.push(res.error);
            }
          } catch (err) {
            errors.push(errorMessage(err, `Failed to load ${file.name}`));
          }
        }

        const withinLimit = images.filter(accept);
        if (withinLimit.length > 0 && !state.disposed && epoch === state.sessionEpoch) {
          try {
            const res = await ingestImagesBatch(withinLimit, epoch);
            if (res.ok) loadedCount += 1;
            else if (res.error) errors.push(res.error);
          } catch (err) {
            errors.push(errorMessage(err, 'Could not convert images to PDF.'));
          }
        }

        if (!state.disposed && epoch === state.sessionEpoch) {
          state.loadError = errors.length > 0 ? errors.join(' ') : null;
        }
      } finally {
        ctx.endLoading();
      }

      return { loadedCount, queuedEncrypted, errors };
    },

    async submitPassword(password: string): Promise<boolean> {
      if (state.unlocking || state.disposed) return false;
      const current = state.encryptedQueue[0];
      if (!current) return false;
      const epoch = state.sessionEpoch;
      const isStillCurrent = (): boolean =>
        !state.disposed && epoch === state.sessionEpoch && state.encryptedQueue[0] === current;

      state.unlocking = true;
      ctx.beginLoading();
      try {
        const result = await engine.inspectPdf(current.name, current.bytes, password);
        if (!isStillCurrent()) return false;

        if (!result.ok) {
          if (result.needsPassword) {
            state.encryptedQueue = [
              { ...current, error: result.error },
              ...state.encryptedQueue.slice(1),
            ];
            ctx.emit();
            return false;
          }
          state.encryptedQueue = state.encryptedQueue.slice(1);
          state.loadError = `Could not open ${current.name}: ${result.error}`;
          ctx.emit();
          return false;
        }

        const attached = await attachSource(result.source, epoch, isStillCurrent);
        if (!attached || !isStillCurrent()) return false;

        state.encryptedQueue = state.encryptedQueue.slice(1);
        ctx.emit();
        return true;
      } catch (err) {
        if (isStillCurrent()) {
          state.encryptedQueue = state.encryptedQueue.slice(1);
          state.loadError = errorMessage(err, `Failed to load ${current.name}`);
          ctx.emit();
        }
        return false;
      } finally {
        state.unlocking = false;
        ctx.endLoading();
      }
    },

    cancelEncrypted(): void {
      if (state.encryptedQueue.length === 0) return;
      state.encryptedQueue = state.encryptedQueue.slice(1);
      ctx.emit();
    },

    async loadSample(): Promise<boolean> {
      const epoch = state.sessionEpoch;
      state.loadError = null;
      ctx.beginLoading();
      try {
        const bytes = await engine.createSamplePdf();
        if (state.disposed || epoch !== state.sessionEpoch) return false;
        const res = await ingestPdfBytes('makerspace-waiver-sample.pdf', bytes, '', epoch);
        if (!res.ok && res.error) {
          state.loadError = res.error;
          ctx.emit();
          return false;
        }
        return res.ok;
      } catch (err) {
        if (!state.disposed && epoch === state.sessionEpoch) {
          state.loadError = errorMessage(err, 'Could not generate sample PDF.');
          ctx.emit();
        }
        return false;
      } finally {
        ctx.endLoading();
      }
    },
  };
}
