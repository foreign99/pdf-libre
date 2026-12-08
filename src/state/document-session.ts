import type { RenderDocument } from '../render/pdfjs';
import type { FieldValue, Overlay, SourceId, ToolMode } from './doc-state';
import { historyReducer, type HistoryAction } from './history';
import { workerPdfEngine } from '../compile/worker-client';
import {
  defaultExportPipeline,
  triggerFileDownload,
  type ExportRequest,
} from '../export/export-pipeline';
import { isSupportedImageFile, sanitizeImageFile } from '../media/image-sanitizer';
import type { ToastItem } from './session-types';
import type { SessionContext } from './session/context';
import { createExportRunner } from './session/export-runner';
import { createIngest } from './session/ingest';
import { createSignatureVault } from './session/signature-vault';
import type {
  DocumentSession,
  DocumentSessionDeps,
  DocumentSessionSnapshot,
  RenderProxyLike,
} from './session/types';
import { defaultOpenRenderProxy, defaultSignatureVault } from './session/defaults';
import { collectReferencedSourceIds, deriveDocMetadata } from './session/derive';
import { createInitialState } from './session/initial-state';
import { safeDestroy } from './session/util';

export type {
  DocumentSession,
  DocumentSessionDeps,
  DocumentSessionSnapshot,
  IngestFilesResult,
  PendingEncryptedPdf,
  RenderProxyLike,
  SessionPdfEngine,
  SignaturePersistResult,
  SignatureVaultAdapter,
  VaultActionResult,
} from './session/types';
export {
  useActivePageObserver,
  useDocumentSession,
  usePngSignatureUrls,
  type UseDocumentSessionResult,
} from './session/hooks';

const MAX_TOASTS = 5;

export function createDocumentSession<TProxy extends RenderProxyLike = RenderDocument>(
  deps: DocumentSessionDeps<TProxy> = {},
): DocumentSession<TProxy> {
  const state = createInitialState<TProxy>();
  const listeners = new Set<() => void>();

  function buildSnapshot(): DocumentSessionSnapshot<TProxy> {
    const docState = state.history.present;
    const { docTitle, defaultExportName } = deriveDocMetadata(docState);
    const hasActiveSignature = Boolean(
      state.activeSignatureId && Object.hasOwn(docState.signatures, state.activeSignatureId),
    );
    return {
      docState,
      pdfDocs: state.pdfDocs,
      loading: state.loadingCount > 0,
      loadError: state.loadError,
      warningBanner: state.warningBanner,
      exporting: state.exporting,
      exportStatus: state.exportStatus,
      exportError: state.exportError,
      exportProgress: state.exportProgress,
      activeTool: state.activeTool,
      activeSignatureId: state.activeSignatureId,
      hasActiveSignature,
      selectedPageKeys: state.selectedPageKeys,
      selectedOverlayId: state.selectedOverlayId,
      activePageKey: state.activePageKey,
      pendingEncrypted: state.encryptedQueue[0] ?? null,
      encryptedQueueLength: state.encryptedQueue.length,
      canUndo: state.history.past.length > 0,
      canRedo: state.history.future.length > 0,
      docTitle,
      defaultExportName,
      toasts: state.toasts,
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
    const referenced = collectReferencedSourceIds(state.history);
    let changed = false;
    const nextDocs: Record<SourceId, TProxy> = {} as Record<SourceId, TProxy>;

    for (const [id, proxy] of Object.entries(state.pdfDocs) as Array<[SourceId, TProxy]>) {
      if (referenced.has(id)) {
        nextDocs[id] = proxy;
      } else {
        safeDestroy(proxy);
        changed = true;
      }
    }

    if (changed) {
      state.pdfDocs = nextDocs;
    }
  }

  function enforceInvariants(): void {
    const { pages, signatures } = state.history.present;
    const validPageKeys = new Set(pages.map((p) => p.key));

    if (state.selectedPageKeys.size > 0) {
      let pruned = false;
      const nextSelected = new Set<string>();
      for (const key of state.selectedPageKeys) {
        if (validPageKeys.has(key)) nextSelected.add(key);
        else pruned = true;
      }
      if (pruned) state.selectedPageKeys = nextSelected;
    }

    if (state.selectedOverlayId !== null) {
      const exists = pages.some((p) => p.overlays.some((o) => o.id === state.selectedOverlayId));
      if (!exists) state.selectedOverlayId = null;
    }

    if (pages.length === 0) {
      state.activePageKey = null;
    } else if (!state.activePageKey || !validPageKeys.has(state.activePageKey)) {
      state.activePageKey = pages[0].key;
    }

    if (state.activeSignatureId !== null && !Object.hasOwn(signatures, state.activeSignatureId)) {
      state.activeSignatureId = null;
    }
    if (state.activeTool === 'signature' && !state.activeSignatureId) {
      state.activeTool = 'select';
    }

    reconcilePdfDocs();
  }

  function dispatchHistory(action: HistoryAction): boolean {
    const next = historyReducer(state.history, action);
    if (next === state.history) return false;
    state.history = next;
    enforceInvariants();
    return true;
  }

  function appendToast(toast: Omit<ToastItem, 'id'>): void {
    const item: ToastItem = { id: crypto.randomUUID(), ...toast };
    state.toasts = [item, ...state.toasts].slice(0, MAX_TOASTS);
  }

  function beginLoading(): void {
    state.loadingCount += 1;
    emit();
  }

  function endLoading(): void {
    state.loadingCount = Math.max(0, state.loadingCount - 1);
    if (!state.disposed) emit();
  }

  const ctx: SessionContext<TProxy> = {
    state,
    deps: {
      engine: deps.engine ?? workerPdfEngine,
      openRenderProxy:
        deps.openRenderProxy ??
        (defaultOpenRenderProxy as unknown as (
          bytes: Uint8Array,
          password: string,
        ) => Promise<TProxy>),
      signatureVault: deps.signatureVault ?? defaultSignatureVault,
      sanitizeImage: deps.sanitizeImage ?? sanitizeImageFile,
      isSupportedImage: deps.isSupportedImage ?? isSupportedImageFile,
      exportPipeline: deps.exportPipeline ?? defaultExportPipeline,
      downloadFile: deps.downloadFile ?? triggerFileDownload,
    },
    emit,
    dispatchHistory,
    appendToast,
    reconcilePdfDocs,
    beginLoading,
    endLoading,
  };

  const ingest = createIngest(ctx);
  const vault = createSignatureVault(ctx);
  const exportRunner = createExportRunner(ctx);

  const session: DocumentSession<TProxy> = {
    getSnapshot: () => snapshot,

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async init(): Promise<void> {
      state.disposed = false;
      await vault.hydrate();
    },

    dispose(): void {
      state.disposed = true;
      state.sessionEpoch += 1;
      exportRunner.clearResetTimer();
      exportRunner.abortSilently();
      for (const proxy of Object.values(state.pdfDocs) as TProxy[]) {
        safeDestroy(proxy);
      }
      state.pdfDocs = {} as Record<SourceId, TProxy>;
    },

    ingestFiles: ingest.ingestFiles,
    submitPassword: ingest.submitPassword,
    cancelEncrypted: ingest.cancelEncrypted,
    loadSample: ingest.loadSample,

    closeDocument(): void {
      state.sessionEpoch += 1;
      exportRunner.clearResetTimer();
      exportRunner.abortSilently();
      state.exportStatus = 'idle';
      state.exportError = null;

      const savedAssets = Object.values(state.history.present.signatures).filter((asset) =>
        state.savedSignatureIds.has(asset.id),
      );
      const previousActiveSig = state.activeSignatureId;

      state.history = historyReducer(state.history, { type: 'CLEAR_DOCUMENT' });
      if (savedAssets.length > 0) {
        state.history = historyReducer(state.history, {
          type: 'HYDRATE_SIGNATURES',
          assets: savedAssets,
        });
      }

      state.selectedPageKeys = new Set();
      state.selectedOverlayId = null;
      state.activePageKey = null;
      state.encryptedQueue = [];
      state.warningBanner = null;
      state.loadError = null;
      state.activeTool = 'select';
      state.activeSignatureId =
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

    saveSignature: vault.saveSignature,
    deleteSignature: vault.deleteSignature,
    wipeSavedSignatures: vault.wipeSavedSignatures,
    selectSignature: vault.selectSignature,

    setActiveTool(tool: ToolMode): void {
      if (tool === state.activeTool) return;
      state.activeTool = tool;
      emit();
    },

    setSelectedOverlayId(id: string | null): void {
      if (id === state.selectedOverlayId) return;
      state.selectedOverlayId = id;
      emit();
    },

    setActivePageKey(key: string | null): void {
      if (key === state.activePageKey) return;
      state.activePageKey = key;
      emit();
    },

    togglePageSelection(key: string): void {
      if (!state.history.present.pages.some((p) => p.key === key)) return;
      const next = new Set(state.selectedPageKeys);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      state.selectedPageKeys = next;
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
      const overlayId = state.selectedOverlayId;
      if (!overlayId) return false;
      const owner = state.history.present.pages.find((p) =>
        p.overlays.some((o) => o.id === overlayId),
      );
      if (!owner) return false;
      dispatchHistory({ type: 'REMOVE_OVERLAY', pageKey: owner.key, overlayId });
      emit();
      return true;
    },

    rotatePage(pageKey: string, delta: 90 | 270 = 90): void {
      if (dispatchHistory({ type: 'ROTATE_PAGE', pageKey, delta })) {
        emit();
      }
    },

    deletePage(pageKey: string): void {
      const before = state.history.present.pages.length;
      if (
        dispatchHistory({ type: 'DELETE_PAGE', pageKey }) &&
        state.history.present.pages.length < before
      ) {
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
      if (state.warningBanner === null) return;
      state.warningBanner = null;
      emit();
    },

    clearLoadError(): void {
      if (state.loadError === null) return;
      state.loadError = null;
      emit();
    },

    runExport: (req: ExportRequest) => exportRunner.runExport(req),
    clearExportError: exportRunner.clearExportError,
    cancelExport: exportRunner.cancelExport,

    pushToast(toast: Omit<ToastItem, 'id'>): void {
      appendToast(toast);
      emit();
    },

    dismissToast(id: string): void {
      const next = state.toasts.filter((t) => t.id !== id);
      if (next.length === state.toasts.length) return;
      state.toasts = next;
      emit();
    },
  };

  return session;
}
