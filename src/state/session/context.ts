import type { HistoryAction, HistoryState } from '../history';
import type { ToolMode, SourceId } from '../doc-state';
import type { ExportPipeline, ExportProgress } from '../../export/export-pipeline';
import type { ImageFileLike, SanitizedImage } from '../../media/image-sanitizer';
import type { ExportVisualState, ToastItem } from '../session-types';
import type {
  PendingEncryptedPdf,
  RenderProxyLike,
  SessionPdfEngine,
  SignatureVaultAdapter,
} from './types';

/** Mutable session state. The façade owns it; collaborators read and write through `ctx.state`. */
export interface SessionState<TProxy extends RenderProxyLike> {
  history: HistoryState;
  pdfDocs: Record<SourceId, TProxy>;
  loadingCount: number;
  loadError: string | null;
  warningBanner: string | null;
  exporting: boolean;
  exportStatus: ExportVisualState;
  exportError: string | null;
  exportProgress: ExportProgress | null;
  /** Controller of the in-flight export; null when idle or already cancelled. */
  exportAbort: AbortController | null;
  exportResetTimer: ReturnType<typeof setTimeout> | null;
  activeTool: ToolMode;
  activeSignatureId: string | null;
  selectedPageKeys: Set<string>;
  selectedOverlayId: string | null;
  activePageKey: string | null;
  encryptedQueue: PendingEncryptedPdf[];
  toasts: ToastItem[];
  savedSignatureIds: Set<string>;
  pendingSaveIds: Set<string>;
  cancelledSaveIds: Set<string>;
  disposed: boolean;
  unlocking: boolean;
  /** Bumped by dispose/closeDocument; stale async ingest/export results compare against it. */
  sessionEpoch: number;
  /** Bumped by wipeSavedSignatures; stale vault loads/saves compare against it. */
  vaultEpoch: number;
  vaultQueue: Promise<void>;
}

/** Dependencies with defaults already applied. */
export interface ResolvedDeps<TProxy extends RenderProxyLike> {
  engine: SessionPdfEngine;
  openRenderProxy: (bytes: Uint8Array, password: string) => Promise<TProxy>;
  signatureVault: SignatureVaultAdapter;
  sanitizeImage: (file: File) => Promise<SanitizedImage>;
  isSupportedImage: (file: ImageFileLike) => boolean;
  exportPipeline: ExportPipeline;
  downloadFile: (bytes: Uint8Array, filename: string, mimeType: string) => void;
}

/** Internal context handed to every collaborator. */
export interface SessionContext<TProxy extends RenderProxyLike> {
  state: SessionState<TProxy>;
  deps: ResolvedDeps<TProxy>;
  emit(): void;
  dispatchHistory(action: HistoryAction): boolean;
  appendToast(toast: Omit<ToastItem, 'id'>): void;
  reconcilePdfDocs(): void;
  beginLoading(): void;
  endLoading(): void;
}
