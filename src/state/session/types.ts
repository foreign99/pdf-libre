import type { RenderDocument } from '../../render/pdfjs';
import type {
  DocState,
  FieldValue,
  Overlay,
  SignatureAsset,
  SourceId,
  ToolMode,
} from '../doc-state';
import type { PdfEngine } from '../../compile/worker-client';
import type {
  ExportPipeline,
  ExportProgress,
  ExportRequest,
} from '../../export/export-pipeline';
import type { ImageFileLike, SanitizedImage } from '../../media/image-sanitizer';
import type { ExportVisualState, ToastItem } from '../session-types';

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

export interface DocumentSessionDeps<TProxy extends RenderProxyLike = RenderDocument> {
  engine?: SessionPdfEngine;
  openRenderProxy?: (bytes: Uint8Array, password: string) => Promise<TProxy>;
  signatureVault?: SignatureVaultAdapter;
  sanitizeImage?: (file: File) => Promise<SanitizedImage>;
  isSupportedImage?: (file: ImageFileLike) => boolean;
  exportPipeline?: ExportPipeline;
  downloadFile?: (bytes: Uint8Array, filename: string, mimeType: string) => void;
}

export interface DocumentSessionSnapshot<TProxy extends RenderProxyLike = RenderDocument> {
  docState: DocState;
  pdfDocs: Record<SourceId, TProxy>;
  loading: boolean;
  loadError: string | null;
  warningBanner: string | null;
  exporting: boolean;
  exportStatus: ExportVisualState;
  exportError: string | null;
  exportProgress: ExportProgress | null;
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

export interface DocumentSession<TProxy extends RenderProxyLike = RenderDocument> {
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
  /** Cancels a running export: no error, no download, neutral toast. No-op when idle. */
  cancelExport(): void;
  pushToast(toast: Omit<ToastItem, 'id'>): void;
  dismissToast(id: string): void;
}
