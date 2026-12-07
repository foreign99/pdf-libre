import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  asSourceId,
  type DocState,
  type FieldValue,
  type Overlay,
  type QuarterTurn,
  type SignatureAsset,
  type Source,
  type SourceId,
  type ToolMode,
} from './doc-state';
import {
  createInitialHistory,
  historyReducer,
  type HistoryAction,
  type HistoryState,
} from './history';
import {
  deleteSignatureLocally,
  isValidSignatureAsset,
  loadSavedSignatures,
  saveSignatureLocally,
  wipeAllLocalSignatures,
} from './signature-store';
import { workerPdfEngine, type PdfEngine } from '../compile/worker-client';
import {
  defaultExportPipeline,
  triggerFileDownload,
  type ExportPipeline,
  type ExportRequest,
} from '../export/export-pipeline';
import {
  isSupportedImageFile,
  sanitizeImageFile,
  type ImageFileLike,
  type SanitizedImage,
} from '../media/image-sanitizer';
import type { ExportVisualState } from '../ui/motion';
import type { ToastItem } from '../ui/ToastDeck';

const LARGE_FILE_BYTES = 100 * 1024 * 1024;
const MAX_TOASTS = 5;

export interface RenderProxyLike {
  destroy(): Promise<void> | void;
}

export interface SignatureVaultAdapter {
  load(): Promise<SignatureAsset[]>;
  save(asset: SignatureAsset): Promise<void>;
  remove(id: string): Promise<void>;
  wipeAll(): Promise<void>;
}

export interface PendingEncryptedPdf {
  name: string;
  bytes: Uint8Array;
  error: string | null;
}

export interface IngestFilesResult {
  loadedCount: number;
  queuedEncrypted: number;
  errors: string[];
}

export interface SignaturePersistResult {
  ok: boolean;
  persisted: boolean;
  error?: string;
}

export interface VaultActionResult {
  ok: boolean;
  error?: string;
}

export type SessionPdfEngine = Pick<
  PdfEngine,
  'inspectPdf' | 'buildPdfFromImages' | 'createSamplePdf'
>;

export interface DocumentSessionDeps<TProxy extends RenderProxyLike = PDFDocumentProxy> {
  engine?: SessionPdfEngine;
  openRenderProxy?: (bytes: Uint8Array, password: string) => Promise<TProxy>;
  signatureVault?: SignatureVaultAdapter;
  sanitizeImage?: (file: File) => Promise<SanitizedImage>;
  isSupportedImage?: (file: ImageFileLike) => boolean;
  exportPipeline?: ExportPipeline;
  downloadFile?: (bytes: Uint8Array, filename: string, mimeType: string) => void;
}

export interface DocumentSessionSnapshot<TProxy extends RenderProxyLike = PDFDocumentProxy> {
  docState: DocState;
  pdfDocs: Record<SourceId, TProxy>;
  loading: boolean;
  loadError: string | null;
  warningBanner: string | null;
  exporting: boolean;
  exportStatus: ExportVisualState;
  exportError: string | null;
  activeTool: ToolMode;
  activeSignatureId: string | null;
  hasActiveSignature: boolean;
  selectedPageKeys: Set<string>;
  selectedOverlayId: string | null;
  activePageKey: string | null;
  pendingEncrypted: PendingEncryptedPdf | null;
  encryptedQueueLength: number;
  canUndo: boolean;
  canRedo: boolean;
  docTitle: string;
  defaultExportName: string;
  toasts: ToastItem[];
}

export interface DocumentSession<TProxy extends RenderProxyLike = PDFDocumentProxy> {
  getSnapshot(): DocumentSessionSnapshot<TProxy>;
  subscribe(listener: () => void): () => void;
  init(): Promise<void>;
  dispose(): void;
  ingestFiles(files: FileList | File[]): Promise<IngestFilesResult>;
  submitPassword(password: string): Promise<boolean>;
  cancelEncrypted(): void;
  loadSample(): Promise<boolean>;
  closeDocument(): void;
  saveSignature(asset: SignatureAsset, rememberOnDevice: boolean): Promise<SignaturePersistResult>;
  deleteSignature(id: string): Promise<VaultActionResult>;
  wipeSavedSignatures(): Promise<VaultActionResult>;
  selectSignature(id: string): void;
  setActiveTool(tool: ToolMode): void;
  setSelectedOverlayId(id: string | null): void;
  setActivePageKey(key: string | null): void;
  togglePageSelection(key: string): void;
  setFieldValue(sourceId: SourceId, fieldName: string, value: FieldValue): void;
  addOverlay(pageKey: string, overlay: Overlay): void;
  updateOverlay(pageKey: string, overlayId: string, updater: (o: Overlay) => Overlay): void;
  removeOverlay(pageKey: string, overlayId: string): void;
  deleteSelectedOverlay(): boolean;
  rotatePage(pageKey: string, delta?: 90 | 270): void;
  deletePage(pageKey: string): void;
  reorderPages(fromIndex: number, toIndex: number): void;
  undo(): void;
  redo(): void;
  dismissWarning(): void;
  clearLoadError(): void;
  runExport(req: ExportRequest): Promise<boolean>;
  clearExportError(): void;
  pushToast(toast: Omit<ToastItem, 'id'>): void;
  dismissToast(id: string): void;
}

const defaultSignatureVault: SignatureVaultAdapter = {
  load: loadSavedSignatures,
  save: saveSignatureLocally,
  remove: deleteSignatureLocally,
  wipeAll: wipeAllLocalSignatures,
};

async function defaultOpenRenderProxy(
  bytes: Uint8Array,
  password: string,
): Promise<PDFDocumentProxy> {
  // Lazy-import pdf.js so Node unit tests never evaluate browser DOM/worker globals.
  const { openPdfForRender } = await import('../render/pdfjs');
  return openPdfForRender(bytes, password);
}

function safeDestroy(proxy: RenderProxyLike): void {
  try {
    void Promise.resolve(proxy.destroy()).catch(() => {});
  } catch {
    // Ignore synchronous teardown errors from already-closed proxies
  }
}

function collectReferencedSourceIds(history: HistoryState): Set<SourceId> {
  const ids = new Set<SourceId>();
  for (const state of [...history.past, history.present, ...history.future]) {
    for (const page of state.pages) {
      ids.add(page.sourceId);
    }
  }
  return ids;
}

function deriveDocMetadata(docState: DocState): {
  docTitle: string;
  defaultExportName: string;
} {
  const sourceList = Object.values(docState.sources);
  const docTitle =
    sourceList.length === 0
      ? 'PDF Libre'
      : sourceList.length === 1
        ? sourceList[0].name
        : `${sourceList[0].name} + ${sourceList.length - 1} more`;

  const defaultExportName =
    sourceList.length === 1
      ? `${sourceList[0].name.replace(/\.pdf$/i, '')}-edited.pdf`
      : 'merged-document.pdf';

  return { docTitle, defaultExportName };
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export function createDocumentSession<TProxy extends RenderProxyLike = PDFDocumentProxy>(
  deps: DocumentSessionDeps<TProxy> = {},
): DocumentSession<TProxy> {
  const engine = deps.engine ?? workerPdfEngine;
  const openRenderProxy =
    deps.openRenderProxy ??
    (defaultOpenRenderProxy as unknown as (bytes: Uint8Array, password: string) => Promise<TProxy>);
  const signatureVault = deps.signatureVault ?? defaultSignatureVault;
  const sanitizeImage = deps.sanitizeImage ?? sanitizeImageFile;
  const isSupportedImage = deps.isSupportedImage ?? isSupportedImageFile;
  const exportPipeline = deps.exportPipeline ?? defaultExportPipeline;
  const downloadFile = deps.downloadFile ?? triggerFileDownload;

  let history: HistoryState = createInitialHistory();
  let pdfDocs: Record<SourceId, TProxy> = {} as Record<SourceId, TProxy>;
  let loadingCount = 0;
  let loadError: string | null = null;
  let warningBanner: string | null = null;
  let exporting = false;
  let exportStatus: ExportVisualState = 'idle';
  let exportError: string | null = null;
  let exportResetTimer: ReturnType<typeof setTimeout> | null = null;
  let activeTool: ToolMode = 'select';
  let activeSignatureId: string | null = null;
  let selectedPageKeys = new Set<string>();
  let selectedOverlayId: string | null = null;
  let activePageKey: string | null = null;
  let encryptedQueue: PendingEncryptedPdf[] = [];
  let toasts: ToastItem[] = [];

  const savedSignatureIds = new Set<string>();
  const pendingSaveIds = new Set<string>();
  const cancelledSaveIds = new Set<string>();
  const listeners = new Set<() => void>();
  let disposed = false;
  let unlocking = false;
  let sessionEpoch = 0;
  let vaultEpoch = 0;
  let vaultQueue: Promise<void> = Promise.resolve();

  function enqueueVaultOp<T>(op: () => Promise<T>): Promise<T> {
    const next = vaultQueue.then(op, op);
    vaultQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function buildSnapshot(): DocumentSessionSnapshot<TProxy> {
    const docState = history.present;
    const { docTitle, defaultExportName } = deriveDocMetadata(docState);
    const hasActiveSignature = Boolean(
      activeSignatureId && Object.hasOwn(docState.signatures, activeSignatureId),
    );
    return {
      docState,
      pdfDocs,
      loading: loadingCount > 0,
      loadError,
      warningBanner,
      exporting,
      exportStatus,
      exportError,
      activeTool,
      activeSignatureId,
      hasActiveSignature,
      selectedPageKeys,
      selectedOverlayId,
      activePageKey,
      pendingEncrypted: encryptedQueue[0] ?? null,
      encryptedQueueLength: encryptedQueue.length,
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
      docTitle,
      defaultExportName,
      toasts,
    };
  }

  let snapshot = buildSnapshot();

  function emit(): void {
    snapshot = buildSnapshot();
    for (const listener of listeners) {
      listener();
    }
  }

  function reconcilePdfDocs(): void {
    const referenced = collectReferencedSourceIds(history);
    let changed = false;
    const nextDocs: Record<SourceId, TProxy> = {} as Record<SourceId, TProxy>;

    for (const [id, proxy] of Object.entries(pdfDocs) as Array<[SourceId, TProxy]>) {
      if (referenced.has(id)) {
        nextDocs[id] = proxy;
      } else {
        safeDestroy(proxy);
        changed = true;
      }
    }

    if (changed) {
      pdfDocs = nextDocs;
    }
  }

  function enforceInvariants(): void {
    const { pages, signatures } = history.present;
    const validPageKeys = new Set(pages.map((p) => p.key));

    if (selectedPageKeys.size > 0) {
      let pruned = false;
      const nextSelected = new Set<string>();
      for (const key of selectedPageKeys) {
        if (validPageKeys.has(key)) nextSelected.add(key);
        else pruned = true;
      }
      if (pruned) selectedPageKeys = nextSelected;
    }

    if (selectedOverlayId !== null) {
      const exists = pages.some((p) => p.overlays.some((o) => o.id === selectedOverlayId));
      if (!exists) selectedOverlayId = null;
    }

    if (pages.length === 0) {
      activePageKey = null;
    } else if (!activePageKey || !validPageKeys.has(activePageKey)) {
      activePageKey = pages[0].key;
    }

    if (activeSignatureId !== null && !Object.hasOwn(signatures, activeSignatureId)) {
      activeSignatureId = null;
    }
    if (activeTool === 'signature' && !activeSignatureId) {
      activeTool = 'select';
    }

    reconcilePdfDocs();
  }

  function dispatchHistory(action: HistoryAction): boolean {
    const next = historyReducer(history, action);
    if (next === history) return false;
    history = next;
    enforceInvariants();
    return true;
  }

  function appendToast(toast: Omit<ToastItem, 'id'>): void {
    const item: ToastItem = { id: crypto.randomUUID(), ...toast };
    toasts = [item, ...toasts].slice(0, MAX_TOASTS);
  }

  function beginLoading(): void {
    loadingCount += 1;
    emit();
  }

  function endLoading(): void {
    loadingCount = Math.max(0, loadingCount - 1);
    if (!disposed) emit();
  }

  async function attachSource(
    source: Source,
    epoch: number,
    canCommit?: () => boolean,
  ): Promise<boolean> {
    const proxy = await openRenderProxy(source.bytes, source.password);
    if (disposed || epoch !== sessionEpoch || (canCommit && !canCommit())) {
      safeDestroy(proxy);
      return false;
    }

    const hadPages = history.present.pages.length > 0;
    pdfDocs = { ...pdfDocs, [source.id]: proxy };
    dispatchHistory({ type: 'ADD_SOURCE', source });
    appendToast({
      title: hadPages ? 'Merged PDF' : 'Opened PDF',
      detail: source.name,
      tone: 'neutral',
    });

    if (source.isDynamicXfa) {
      warningBanner = `${source.name} uses Adobe LiveCycle dynamic XFA forms, which cannot be filled in browser-based editors. You can still place text, marks, and signatures on top.`;
    }
    emit();
    return true;
  }

  async function ingestPdfBytes(
    name: string,
    bytes: Uint8Array,
    password: string,
    epoch: number,
  ): Promise<{ ok: true } | { ok: false; queuedEncrypted: boolean; error?: string }> {
    if (disposed || epoch !== sessionEpoch) {
      return { ok: false, queuedEncrypted: false };
    }
    if (bytes.byteLength > LARGE_FILE_BYTES) {
      warningBanner = `${name} is over 100 MB. Processing runs in browser RAM and may feel slow on low-memory devices.`;
      emit();
    }

    const result = await engine.inspectPdf(name, bytes, password);
    if (disposed || epoch !== sessionEpoch) {
      return { ok: false, queuedEncrypted: false };
    }
    if (!result.ok) {
      if (result.needsPassword) {
        encryptedQueue = [
          ...encryptedQueue,
          { name, bytes, error: password ? result.error : null },
        ];
        emit();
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
      if (disposed || epoch !== sessionEpoch) return { ok: false };
    }

    const pdfBytes = await engine.buildPdfFromImages(rasters, true);
    if (disposed || epoch !== sessionEpoch) return { ok: false };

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

  const session: DocumentSession<TProxy> = {
    getSnapshot: () => snapshot,

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async init(): Promise<void> {
      disposed = false;
      const startVaultEpoch = vaultEpoch;
      try {
        const loaded = await signatureVault.load();
        if (disposed || startVaultEpoch !== vaultEpoch) return;
        const valid = loaded.filter(isValidSignatureAsset);
        if (valid.length === 0) return;

        for (const asset of valid) {
          savedSignatureIds.add(asset.id);
        }
        dispatchHistory({ type: 'HYDRATE_SIGNATURES', assets: valid });
        if (!activeSignatureId) {
          activeSignatureId = valid[0].id;
        }
        emit();
      } catch {
        // Ignore startup vault read failure; user can still create session signatures
      }
    },

    dispose(): void {
      disposed = true;
      sessionEpoch += 1;
      if (exportResetTimer !== null) {
        clearTimeout(exportResetTimer);
        exportResetTimer = null;
      }
      for (const proxy of Object.values(pdfDocs) as TProxy[]) {
        safeDestroy(proxy);
      }
      pdfDocs = {} as Record<SourceId, TProxy>;
    },

    async ingestFiles(files: FileList | File[]): Promise<IngestFilesResult> {
      const epoch = sessionEpoch;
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

      loadError = errors.length > 0 ? errors.join(' ') : null;
      beginLoading();
      try {
        for (const file of pdfs) {
          if (disposed || epoch !== sessionEpoch) break;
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

        if (images.length > 0 && !disposed && epoch === sessionEpoch) {
          try {
            const res = await ingestImagesBatch(images, epoch);
            if (res.ok) loadedCount += 1;
            else if (res.error) errors.push(res.error);
          } catch (err) {
            errors.push(errorMessage(err, 'Could not convert images to PDF.'));
          }
        }

        if (!disposed && epoch === sessionEpoch) {
          loadError = errors.length > 0 ? errors.join(' ') : null;
        }
      } finally {
        endLoading();
      }

      return { loadedCount, queuedEncrypted, errors };
    },

    async submitPassword(password: string): Promise<boolean> {
      if (unlocking || disposed) return false;
      const current = encryptedQueue[0];
      if (!current) return false;
      const epoch = sessionEpoch;
      const isStillCurrent = (): boolean =>
        !disposed && epoch === sessionEpoch && encryptedQueue[0] === current;

      unlocking = true;
      beginLoading();
      try {
        const result = await engine.inspectPdf(current.name, current.bytes, password);
        if (!isStillCurrent()) return false;

        if (!result.ok) {
          if (result.needsPassword) {
            encryptedQueue = [
              { ...current, error: result.error },
              ...encryptedQueue.slice(1),
            ];
            emit();
            return false;
          }
          encryptedQueue = encryptedQueue.slice(1);
          loadError = `Could not open ${current.name}: ${result.error}`;
          emit();
          return false;
        }

        const attached = await attachSource(result.source, epoch, isStillCurrent);
        if (!attached || !isStillCurrent()) return false;

        encryptedQueue = encryptedQueue.slice(1);
        emit();
        return true;
      } catch (err) {
        if (isStillCurrent()) {
          encryptedQueue = encryptedQueue.slice(1);
          loadError = errorMessage(err, `Failed to load ${current.name}`);
          emit();
        }
        return false;
      } finally {
        unlocking = false;
        endLoading();
      }
    },

    cancelEncrypted(): void {
      if (encryptedQueue.length === 0) return;
      encryptedQueue = encryptedQueue.slice(1);
      emit();
    },

    async loadSample(): Promise<boolean> {
      const epoch = sessionEpoch;
      loadError = null;
      beginLoading();
      try {
        const bytes = await engine.createSamplePdf();
        if (disposed || epoch !== sessionEpoch) return false;
        const res = await ingestPdfBytes('makerspace-waiver-sample.pdf', bytes, '', epoch);
        if (!res.ok && res.error) {
          loadError = res.error;
          emit();
          return false;
        }
        return res.ok;
      } catch (err) {
        if (!disposed && epoch === sessionEpoch) {
          loadError = errorMessage(err, 'Could not generate sample PDF.');
          emit();
        }
        return false;
      } finally {
        endLoading();
      }
    },

    closeDocument(): void {
      sessionEpoch += 1;
      if (exportResetTimer !== null) {
        clearTimeout(exportResetTimer);
        exportResetTimer = null;
      }
      exportStatus = 'idle';
      exportError = null;

      const savedAssets = Object.values(history.present.signatures).filter((asset) =>
        savedSignatureIds.has(asset.id),
      );
      const previousActiveSig = activeSignatureId;

      history = historyReducer(history, { type: 'CLEAR_DOCUMENT' });
      if (savedAssets.length > 0) {
        history = historyReducer(history, {
          type: 'HYDRATE_SIGNATURES',
          assets: savedAssets,
        });
      }

      selectedPageKeys = new Set();
      selectedOverlayId = null;
      activePageKey = null;
      encryptedQueue = [];
      warningBanner = null;
      loadError = null;
      activeTool = 'select';
      activeSignatureId =
        previousActiveSig && savedAssets.some((a) => a.id === previousActiveSig)
          ? previousActiveSig
          : (savedAssets[0]?.id ?? null);

      reconcilePdfDocs();
      appendToast({
        title: 'Document closed',
        detail: 'Cleared from browser memory',
        tone: 'neutral',
      });
      emit();
    },

    async saveSignature(
      asset: SignatureAsset,
      rememberOnDevice: boolean,
    ): Promise<SignaturePersistResult> {
      dispatchHistory({ type: 'ADD_SIGNATURE', asset });
      activeSignatureId = asset.id;
      activeTool = 'signature';

      if (!rememberOnDevice) {
        appendToast({
          title: 'Signature ready',
          detail: 'Active for this session',
          tone: 'success',
        });
        emit();
        return { ok: true, persisted: false };
      }

      const startVaultEpoch = vaultEpoch;
      cancelledSaveIds.delete(asset.id);
      pendingSaveIds.add(asset.id);
      emit();

      return enqueueVaultOp(async (): Promise<SignaturePersistResult> => {
        const isStale = (): boolean =>
          disposed || startVaultEpoch !== vaultEpoch || cancelledSaveIds.has(asset.id);

        if (isStale()) {
          pendingSaveIds.delete(asset.id);
          return { ok: false, persisted: false };
        }

        try {
          await signatureVault.save(asset);
          pendingSaveIds.delete(asset.id);
          if (isStale()) {
            // A wipe or delete raced with this save; delete/wipe queued next will remove it from IDB.
            return { ok: false, persisted: false };
          }
          savedSignatureIds.add(asset.id);
          appendToast({
            title: 'Signature ready',
            detail: 'Saved locally on this device',
            tone: 'success',
          });
          emit();
          return { ok: true, persisted: true };
        } catch (err) {
          pendingSaveIds.delete(asset.id);
          const message = errorMessage(err, 'Could not save signature to device storage.');
          if (isStale()) {
            return { ok: false, persisted: false, error: message };
          }
          appendToast({
            title: 'Signature active for session only',
            detail: 'Could not save to device storage',
            tone: 'warning',
          });
          emit();
          return { ok: false, persisted: false, error: message };
        }
      });
    },

    async deleteSignature(id: string): Promise<VaultActionResult> {
      const needsVaultRemove = savedSignatureIds.has(id) || pendingSaveIds.has(id);
      cancelledSaveIds.add(id);
      savedSignatureIds.delete(id);
      dispatchHistory({ type: 'REMOVE_SIGNATURE', signatureId: id });
      emit();

      if (!needsVaultRemove) {
        return { ok: true };
      }

      return enqueueVaultOp(async (): Promise<VaultActionResult> => {
        try {
          await signatureVault.remove(id);
          pendingSaveIds.delete(id);
          return { ok: true };
        } catch (err) {
          const message = errorMessage(err, 'Could not delete signature from device storage.');
          if (!disposed) {
            appendToast({
              title: 'Removed from session only',
              detail: 'Could not delete from device storage',
              tone: 'warning',
            });
            emit();
          }
          return { ok: false, error: message };
        }
      });
    },

    async wipeSavedSignatures(): Promise<VaultActionResult> {
      vaultEpoch += 1;
      savedSignatureIds.clear();
      dispatchHistory({ type: 'WIPE_SIGNATURES' });
      activeSignatureId = null;
      if (activeTool === 'signature') {
        activeTool = 'select';
      }
      emit();

      return enqueueVaultOp(async (): Promise<VaultActionResult> => {
        try {
          await signatureVault.wipeAll();
          pendingSaveIds.clear();
          cancelledSaveIds.clear();
          if (!disposed) {
            appendToast({
              title: 'Saved signatures wiped',
              detail: 'Removed from device storage',
              tone: 'warning',
            });
            emit();
          }
          return { ok: true };
        } catch (err) {
          const message = errorMessage(err, 'Could not wipe saved signatures from device storage.');
          if (!disposed) {
            appendToast({
              title: 'Cleared from memory only',
              detail: 'Could not wipe device storage',
              tone: 'warning',
            });
            emit();
          }
          return { ok: false, error: message };
        }
      });
    },

    selectSignature(id: string): void {
      if (!Object.hasOwn(history.present.signatures, id)) return;
      activeSignatureId = id;
      activeTool = 'signature';
      emit();
    },

    setActiveTool(tool: ToolMode): void {
      if (tool === activeTool) return;
      activeTool = tool;
      emit();
    },

    setSelectedOverlayId(id: string | null): void {
      if (id === selectedOverlayId) return;
      selectedOverlayId = id;
      emit();
    },

    setActivePageKey(key: string | null): void {
      if (key === activePageKey) return;
      activePageKey = key;
      emit();
    },

    togglePageSelection(key: string): void {
      if (!history.present.pages.some((p) => p.key === key)) return;
      const next = new Set(selectedPageKeys);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      selectedPageKeys = next;
      emit();
    },

    setFieldValue(sourceId: SourceId, fieldName: string, value: FieldValue): void {
      if (dispatchHistory({ type: 'SET_FIELD_VALUE', sourceId, fieldName, value })) {
        emit();
      }
    },

    addOverlay(pageKey: string, overlay: Overlay): void {
      if (dispatchHistory({ type: 'ADD_OVERLAY', pageKey, overlay })) {
        emit();
      }
    },

    updateOverlay(pageKey: string, overlayId: string, updater: (o: Overlay) => Overlay): void {
      if (dispatchHistory({ type: 'UPDATE_OVERLAY', pageKey, overlayId, updater })) {
        emit();
      }
    },

    removeOverlay(pageKey: string, overlayId: string): void {
      if (dispatchHistory({ type: 'REMOVE_OVERLAY', pageKey, overlayId })) {
        emit();
      }
    },

    deleteSelectedOverlay(): boolean {
      if (!selectedOverlayId) return false;
      const owner = history.present.pages.find((p) =>
        p.overlays.some((o) => o.id === selectedOverlayId),
      );
      if (!owner) return false;
      dispatchHistory({
        type: 'REMOVE_OVERLAY',
        pageKey: owner.key,
        overlayId: selectedOverlayId,
      });
      emit();
      return true;
    },

    rotatePage(pageKey: string, delta: 90 | 270 = 90): void {
      if (dispatchHistory({ type: 'ROTATE_PAGE', pageKey, delta })) {
        emit();
      }
    },

    deletePage(pageKey: string): void {
      const before = history.present.pages.length;
      if (dispatchHistory({ type: 'DELETE_PAGE', pageKey }) && history.present.pages.length < before) {
        appendToast({
          title: 'Page removed',
          detail: 'Press Ctrl+Z to undo',
          tone: 'neutral',
        });
        emit();
      }
    },

    reorderPages(fromIndex: number, toIndex: number): void {
      if (dispatchHistory({ type: 'REORDER_PAGES', fromIndex, toIndex })) {
        emit();
      }
    },

    undo(): void {
      if (dispatchHistory({ type: 'UNDO' })) {
        emit();
      }
    },

    redo(): void {
      if (dispatchHistory({ type: 'REDO' })) {
        emit();
      }
    },

    dismissWarning(): void {
      if (warningBanner === null) return;
      warningBanner = null;
      emit();
    },

    clearLoadError(): void {
      if (loadError === null) return;
      loadError = null;
      emit();
    },

    async runExport(req: ExportRequest): Promise<boolean> {
      if (exporting || disposed) return false;
      const epoch = sessionEpoch;
      exporting = true;
      exportStatus = 'exporting';
      exportError = null;
      if (exportResetTimer !== null) {
        clearTimeout(exportResetTimer);
        exportResetTimer = null;
      }
      emit();

      try {
        const result = await exportPipeline.run(history.present, req);
        if (disposed || epoch !== sessionEpoch) return false;
        downloadFile(result.bytes, result.filename, result.mimeType);
        appendToast({ ...result.toastMessage, tone: 'success' });
        exportStatus = 'done';
        exportResetTimer = setTimeout(() => {
          exportResetTimer = null;
          if (!disposed && epoch === sessionEpoch) {
            exportStatus = 'idle';
            emit();
          }
        }, 2200);
        emit();
        return true;
      } catch (err) {
        if (!disposed && epoch === sessionEpoch) {
          exportStatus = 'idle';
          exportError = errorMessage(err, 'Failed to export.');
          emit();
        }
        return false;
      } finally {
        exporting = false;
        if (!disposed) emit();
      }
    },

    clearExportError(): void {
      if (exportError === null) return;
      exportError = null;
      emit();
    },

    pushToast(toast: Omit<ToastItem, 'id'>): void {
      appendToast(toast);
      emit();
    },

    dismissToast(id: string): void {
      const next = toasts.filter((t) => t.id !== id);
      if (next.length === toasts.length) return;
      toasts = next;
      emit();
    },
  };

  return session;
}

function toBlobPart(bytes: Uint8Array): ArrayBuffer {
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

/**
 * Shared document-level PNG signature Blob URL cache (1 URL per PNG signature across all pages).
 */
export function usePngSignatureUrls(
  signatures: Record<string, SignatureAsset>,
): Record<string, string> {
  const cacheRef = useRef<Map<string, { bytes: Uint8Array; url: string }>>(new Map());
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    const cache = cacheRef.current;
    let changed = false;

    for (const [id, entry] of cache.entries()) {
      const asset = Object.hasOwn(signatures, id) ? signatures[id] : undefined;
      if (asset?.kind !== 'png' || asset.bytes !== entry.bytes) {
        URL.revokeObjectURL(entry.url);
        cache.delete(id);
        changed = true;
      }
    }

    for (const asset of Object.values(signatures)) {
      if (asset.kind !== 'png' || cache.has(asset.id)) continue;
      const url = URL.createObjectURL(new Blob([toBlobPart(asset.bytes)], { type: 'image/png' }));
      cache.set(asset.id, { bytes: asset.bytes, url });
      changed = true;
    }

    if (changed) {
      const next: Record<string, string> = {};
      for (const [id, entry] of cache.entries()) {
        next[id] = entry.url;
      }
      setUrls(next);
    }
  }, [signatures]);

  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      for (const entry of cache.values()) {
        URL.revokeObjectURL(entry.url);
      }
      cache.clear();
    };
  }, []);

  return urls;
}

export function useActivePageObserver(
  containerRef: { readonly current: HTMLElement | null },
  pages: readonly { key: string }[],
  onActivePageChange: (key: string) => void,
): void {
  const pageKeysSignature = pages.map((p) => p.key).join('|');

  useEffect(() => {
    const root = containerRef.current;
    if (!pageKeysSignature || !root || typeof IntersectionObserver === 'undefined') return;

    const ratios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset.pageKey;
          if (key) ratios.set(key, entry.intersectionRatio);
        }
        let bestKey: string | null = null;
        let bestRatio = 0;
        for (const [key, ratio] of ratios) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestKey = key;
          }
        }
        if (bestKey) onActivePageChange(bestKey);
      },
      { root, threshold: [0.1, 0.25, 0.5, 0.75] },
    );

    root.querySelectorAll<HTMLElement>('[data-page-key]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [containerRef, pageKeysSignature, onActivePageChange]);
}

export interface UseDocumentSessionResult {
  snapshot: DocumentSessionSnapshot<PDFDocumentProxy>;
  session: DocumentSession<PDFDocumentProxy>;
  pngUrls: Record<string, string>;
}

export function useDocumentSession(): UseDocumentSessionResult {
  const sessionRef = useRef<DocumentSession<PDFDocumentProxy> | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = createDocumentSession<PDFDocumentProxy>();
  }
  const session = sessionRef.current;
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const pngUrls = usePngSignatureUrls(snapshot.docState.signatures);

  useEffect(() => {
    void session.init();
    return () => {
      session.dispose();
    };
  }, [session]);

  return { snapshot, session, pngUrls };
}
