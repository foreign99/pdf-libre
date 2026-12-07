import type { SourceId } from '../doc-state';
import { createInitialHistory } from '../history';
import type { SessionState } from './context';
import type { RenderProxyLike } from './types';

export function createInitialState<TProxy extends RenderProxyLike>(): SessionState<TProxy> {
  return {
    history: createInitialHistory(),
    pdfDocs: {} as Record<SourceId, TProxy>,
    loadingCount: 0,
    loadError: null,
    warningBanner: null,
    exporting: false,
    exportStatus: 'idle',
    exportError: null,
    exportProgress: null,
    exportAbort: null,
    exportResetTimer: null,
    activeTool: 'select',
    activeSignatureId: null,
    selectedPageKeys: new Set<string>(),
    selectedOverlayId: null,
    activePageKey: null,
    encryptedQueue: [],
    toasts: [],
    savedSignatureIds: new Set<string>(),
    pendingSaveIds: new Set<string>(),
    cancelledSaveIds: new Set<string>(),
    disposed: false,
    unlocking: false,
    sessionEpoch: 0,
    vaultEpoch: 0,
    vaultQueue: Promise.resolve(),
  };
}
