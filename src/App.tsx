import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { AlertTriangle, PenTool } from 'lucide-react';
import {
  type SignatureAsset,
  type SourceId,
  type ToolMode,
} from './state/doc-state';
import { createInitialHistory, historyReducer } from './state/history';
import {
  deleteSignatureLocally,
  loadSavedSignatures,
  saveSignatureLocally,
  wipeAllLocalSignatures,
} from './state/signature-store';
import {
  buildPdfFromImagesInWorker,
  compileInWorker,
  inspectPdfInWorker,
} from './compile/worker-client';
import { createSampleFormPdf } from './compile/sample-pdf';
import { openPdfForRender } from './render/pdfjs';
import { PageCanvas } from './render/PageCanvas';
import {
  compressCompiledPdf,
  encodeImageFileToRaster,
  exportCompiledPdfToImages,
  formatByteSize,
  isSupportedImageFile,
  type CompressionPreset,
  type ExportFormat,
} from './render/raster-export';
import { Dropzone, type QuickIntent } from './ui/Dropzone';
import { Toolbar } from './ui/Toolbar';
import { ThumbnailSidebar } from './ui/ThumbnailSidebar';
import { SignatureModal } from './ui/SignatureModal';
import { ExportModal, type ExportRequest } from './ui/ExportModal';
import { PasswordModal } from './ui/PasswordModal';
import { CommandPalette, type CommandAction } from './ui/CommandPalette';
import { ToastDeck, type ToastItem } from './ui/ToastDeck';
import { SPRING_SNAP, type ExportVisualState } from './ui/motion';

const LARGE_FILE_BYTES = 100 * 1024 * 1024;

const INK_SWATCHES = [
  { hex: '#111111', label: 'Black ink' },
  { hex: '#1d4ed8', label: 'Blue ink' },
  { hex: '#b91c1c', label: 'Red ink' },
];

export const App: React.FC = () => {
  const [history, dispatch] = useReducer(historyReducer, undefined, createInitialHistory);
  const docState = history.present;

  const [pdfDocs, setPdfDocs] = useState<Record<SourceId, PDFDocumentProxy>>(
    {} as Record<SourceId, PDFDocumentProxy>,
  );
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [warningBanner, setWarningBanner] = useState<string | null>(null);

  const [activeTool, setActiveTool] = useState<ToolMode>('select');
  const [inkColor, setInkColor] = useState('#111111');
  const [textSize, setTextSize] = useState(12);
  const [scale, setScale] = useState(1.15);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [selectedPageKeys, setSelectedPageKeys] = useState<Set<string>>(new Set());
  const [activePageKey, setActivePageKey] = useState<string | null>(null);

  const [activeSignatureId, setActiveSignatureId] = useState<string | null>(null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return window.localStorage.getItem('pdf-libre-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [exportInitialMode, setExportInitialMode] = useState<
    { format: ExportFormat; compression?: CompressionPreset } | undefined
  >(undefined);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<ExportVisualState>('idle');
  const [exportError, setExportError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [pendingEncrypted, setPendingEncrypted] = useState<{
    name: string;
    bytes: Uint8Array;
    error: string | null;
  } | null>(null);

  const mergeInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLElement>(null);
  const exportResetTimerRef = useRef<number | null>(null);
  const pendingExportIntentRef = useRef<
    { format: ExportFormat; compression?: CompressionPreset } | null
  >(null);
  const pendingSignIntentRef = useRef(false);
  const hasPagesRef = useRef(false);
  hasPagesRef.current = docState.pages.length > 0;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('pdf-libre-theme', theme);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [{ id, ...toast }, ...prev].slice(0, 5));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    return () => {
      if (exportResetTimerRef.current !== null) {
        window.clearTimeout(exportResetTimerRef.current);
      }
    };
  }, []);

  // Hydrate opt-in local signatures from IndexedDB on startup
  useEffect(() => {
    void loadSavedSignatures().then((assets) => {
      if (assets.length > 0) {
        dispatch({ type: 'HYDRATE_SIGNATURES', assets });
        setActiveSignatureId(assets[0].id);
      }
    });
  }, []);

  // Track active visible page in the left sidebar rail via IntersectionObserver
  useEffect(() => {
    if (docState.pages.length === 0) {
      setActivePageKey(null);
      return;
    }
    setActivePageKey((prev) =>
      prev && docState.pages.some((p) => p.key === prev)
        ? prev
        : docState.pages[0].key,
    );

    const root = scrollContainerRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;

    const ratios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset.pageKey;
          if (key) ratios.set(key, entry.intersectionRatio);
        }
        let bestKey: string | null = null;
        let bestRatio = 0;
        for (const [key, r] of ratios) {
          if (r > bestRatio) {
            bestRatio = r;
            bestKey = key;
          }
        }
        if (bestKey) setActivePageKey(bestKey);
      },
      { root, threshold: [0.1, 0.25, 0.5, 0.75] },
    );

    const els = root.querySelectorAll<HTMLElement>('[data-page-key]');
    els.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, [docState.pages]);

  // Keyboard shortcuts: Cmd+K Command Palette, Undo/Redo, Escape, Delete selected overlay
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!signatureModalOpen && !exportModalOpen && !pendingEncrypted) {
          setCmdkOpen((open) => !open);
        }
        return;
      }

      if (cmdkOpen || signatureModalOpen || exportModalOpen || pendingEncrypted) return;

      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) dispatch({ type: 'REDO' });
        else dispatch({ type: 'UNDO' });
        return;
      }

      if (e.key === 'Escape') {
        setActiveTool('select');
        setSelectedOverlayId(null);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedOverlayId && !inInput) {
        const ownerPage = docState.pages.find((p) =>
          p.overlays.some((o) => o.id === selectedOverlayId),
        );
        if (ownerPage) {
          e.preventDefault();
          dispatch({
            type: 'REMOVE_OVERLAY',
            pageKey: ownerPage.key,
            overlayId: selectedOverlayId,
          });
          setSelectedOverlayId(null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [docState.pages, selectedOverlayId, cmdkOpen, signatureModalOpen, exportModalOpen, pendingEncrypted]);

  const ingestPdfBytes = useCallback(
    async (name: string, bytes: Uint8Array, password = '') => {
      setLoading(true);
      setLoadError(null);
      try {
        if (bytes.byteLength > LARGE_FILE_BYTES) {
          setWarningBanner(
            `${name} is over 100 MB. Processing runs in browser RAM and may feel slow on low-memory devices.`,
          );
        }

        const result = await inspectPdfInWorker(name, bytes, password);
        if (!result.ok) {
          if (result.needsPassword) {
            setPendingEncrypted({ name, bytes, error: password ? result.error : null });
            return;
          }
          setLoadError(`Could not open ${name}: ${result.error}`);
          return;
        }

        const hadPages = hasPagesRef.current;
        const proxy = await openPdfForRender(result.source.bytes, result.source.password);
        setPdfDocs((prev) => ({ ...prev, [result.source.id]: proxy }));
        dispatch({ type: 'ADD_SOURCE', source: result.source });
        hasPagesRef.current = true;
        setPendingEncrypted(null);
        pushToast({
          title: hadPages ? 'Merged PDF' : 'Opened PDF',
          detail: name,
          tone: 'neutral',
        });

        if (result.source.isDynamicXfa) {
          setWarningBanner(
            `${name} uses Adobe LiveCycle dynamic XFA forms, which cannot be filled in browser-based editors. You can still place text, marks, and signatures on top.`,
          );
        }
        return true;
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : `Failed to load ${name}`);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [pushToast],
  );

  const handleQuickIntent = useCallback((intent: QuickIntent) => {
    pendingSignIntentRef.current = intent === 'sign';
    if (intent === 'compress') {
      pendingExportIntentRef.current = { format: 'pdf', compression: 'balanced' };
    } else if (intent === 'pdf-to-images') {
      pendingExportIntentRef.current = { format: 'png' };
    } else {
      pendingExportIntentRef.current = null;
    }
  }, []);

  const handleFilesSelected = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      const pdfs: File[] = [];
      const images: File[] = [];
      const unsupported: string[] = [];

      for (const file of list) {
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          pdfs.push(file);
        } else if (isSupportedImageFile(file)) {
          images.push(file);
        } else {
          unsupported.push(file.name);
        }
      }

      if (unsupported.length > 0) {
        setLoadError(
          `Unsupported file type (${unsupported.join(', ')}). Only PDF, PNG, and JPEG files are accepted (SVG is blocked for security).`,
        );
      }

      let anyLoaded = false;
      for (const file of pdfs) {
        const buf = await file.arrayBuffer();
        const ok = await ingestPdfBytes(file.name, new Uint8Array(buf));
        if (ok) anyLoaded = true;
      }

      if (images.length > 0) {
        setLoading(true);
        setLoadError(null);
        try {
          const rasterPages = [];
          for (const img of images) {
            rasterPages.push(await encodeImageFileToRaster(img));
          }
          const pdfBytes = await buildPdfFromImagesInWorker(rasterPages, true);
          const outName =
            images.length === 1
              ? `${images[0].name.replace(/\.[^.]+$/, '')}.pdf`
              : 'images-to-pdf.pdf';
          const ok = await ingestPdfBytes(outName, pdfBytes);
          if (ok) anyLoaded = true;
        } catch (err) {
          setLoadError(err instanceof Error ? err.message : 'Could not convert images to PDF.');
        } finally {
          setLoading(false);
        }
      }

      const pendingIntent = pendingExportIntentRef.current;
      const pendingSign = pendingSignIntentRef.current;
      pendingExportIntentRef.current = null;
      pendingSignIntentRef.current = false;
      if (anyLoaded && pendingIntent) {
        setExportInitialMode(pendingIntent);
        setExportError(null);
        setExportModalOpen(true);
      } else if (anyLoaded && pendingSign) {
        setSignatureModalOpen(true);
      }
    },
    [ingestPdfBytes],
  );

  const handleLoadSample = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const bytes = await createSampleFormPdf();
      await ingestPdfBytes('makerspace-waiver-sample.pdf', bytes);
    } finally {
      setLoading(false);
    }
  }, [ingestPdfBytes]);

  const handleCloseDocument = () => {
    for (const proxy of Object.values(pdfDocs)) {
      void proxy.destroy();
    }
    setPdfDocs({} as Record<SourceId, PDFDocumentProxy>);
    setSelectedPageKeys(new Set());
    setSelectedOverlayId(null);
    setActivePageKey(null);
    setActiveSignatureId(null);
    setPendingEncrypted(null);
    setWarningBanner(null);
    setLoadError(null);
    setActiveTool('select');
    dispatch({ type: 'CLEAR_DOCUMENT' });
    pushToast({
      title: 'Document closed',
      detail: 'Cleared from browser memory',
      tone: 'neutral',
    });
  };

  /**
   * Fixes the Sign -> Cancel stuck-mode bug:
   * - If no signature is selected yet, open the modal WITHOUT changing activeTool.
   *   Cancelling leaves the user cleanly in Fill / Select.
   * - If a signature is already ready, enter signature mode immediately.
   */
  const handleClickSignTool = () => {
    if (activeSignatureId && docState.signatures[activeSignatureId]) {
      setActiveTool('signature');
    } else {
      setSignatureModalOpen(true);
    }
  };

  const handleCreateSignature = (asset: SignatureAsset, rememberOnDevice: boolean) => {
    dispatch({ type: 'ADD_SIGNATURE', asset });
    setActiveSignatureId(asset.id);
    setActiveTool('signature');
    if (rememberOnDevice) {
      void saveSignatureLocally(asset);
    }
    pushToast({
      title: 'Signature ready',
      detail: rememberOnDevice ? 'Saved locally on this device' : 'Active for this session',
      tone: 'success',
    });
  };

  const handleDeleteSignature = async (id: string) => {
    await deleteSignatureLocally(id).catch(() => {});
    dispatch({ type: 'REMOVE_SIGNATURE', signatureId: id });
    if (activeSignatureId === id) {
      setActiveSignatureId(null);
      if (activeTool === 'signature') {
        setActiveTool('select');
      }
    }
  };

  const handleWipeSavedSignatures = async () => {
    await wipeAllLocalSignatures().catch(() => {});
    dispatch({ type: 'WIPE_SIGNATURES' });
    setActiveSignatureId(null);
    if (activeTool === 'signature') {
      setActiveTool('select');
    }
    pushToast({
      title: 'Saved signatures wiped',
      detail: 'Removed from device storage',
      tone: 'warning',
    });
  };

  const triggerDownload = (bytes: Uint8Array, mime: string, downloadName: string) => {
    const blobBytes = new Uint8Array(bytes.byteLength);
    blobBytes.set(bytes);
    const blob = new Blob([blobBytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = downloadName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExport = async (req: ExportRequest) => {
    setExporting(true);
    setExportStatus('exporting');
    setExportError(null);
    if (exportResetTimerRef.current !== null) {
      window.clearTimeout(exportResetTimerRef.current);
      exportResetTimerRef.current = null;
    }
    try {
      const sourceBytes = Object.values(docState.sources).reduce(
        (sum, s) => sum + s.bytes.byteLength,
        0,
      );

      if (req.format === 'pdf') {
        let outBytes = await compileInWorker(docState, req.opts);
        if (req.compression !== 'standard') {
          outBytes = await compressCompiledPdf(
            outBytes,
            req.compression,
            req.opts.stripMetadata,
          );
        }
        triggerDownload(outBytes, 'application/pdf', req.filename);

        const sizeStr = formatByteSize(outBytes.byteLength);
        const pct =
          req.compression !== 'standard' && sourceBytes > outBytes.byteLength
            ? Math.round(((sourceBytes - outBytes.byteLength) / sourceBytes) * 100)
            : 0;
        const detail = pct > 0 ? `${req.filename} · ${sizeStr} (${pct}% smaller)` : `${req.filename} · ${sizeStr}`;
        pushToast({
          title: req.compression === 'standard' ? 'PDF exported' : 'Compressed PDF exported',
          detail,
          tone: 'success',
        });
      } else {
        const compiled = await compileInWorker(docState, {
          keepFillable: false,
          stripMetadata: true,
          pageKeys: req.pageKeys,
        });
        const imgResult = await exportCompiledPdfToImages(
          compiled,
          req.format,
          req.dpi,
          req.filename,
        );
        triggerDownload(imgResult.bytes, imgResult.mime, imgResult.filename);
        const extLabel = req.format === 'png' ? 'PNG' : 'JPG';
        pushToast({
          title:
            imgResult.pageCount === 1
              ? `Exported ${extLabel}`
              : `Exported ${imgResult.pageCount} ${extLabel}s`,
          detail: `${imgResult.filename} · ${formatByteSize(imgResult.bytes.byteLength)}`,
          tone: 'success',
        });
      }

      setExportModalOpen(false);
      setExportStatus('done');
      exportResetTimerRef.current = window.setTimeout(() => {
        setExportStatus('idle');
        exportResetTimerRef.current = null;
      }, 2200);
    } catch (err) {
      setExportStatus('idle');
      setExportError(err instanceof Error ? err.message : 'Failed to export.');
    } finally {
      setExporting(false);
    }
  };

  const sourceList = Object.values(docState.sources);
  const docTitle =
    sourceList.length === 0
      ? 'PDF Libre'
      : sourceList.length === 1
        ? sourceList[0].name
        : `${sourceList[0].name} + ${sourceList.length - 1} more`;

  const defaultExportName =
    sourceList.length === 1
      ? sourceList[0].name.replace(/\.pdf$/i, '') + '-edited.pdf'
      : 'merged-document.pdf';

  const hasActiveSignature = Boolean(
    activeSignatureId && docState.signatures[activeSignatureId],
  );

  const commandActions = useMemo<CommandAction[]>(() => {
    const base: CommandAction[] = [
      {
        id: 'sample',
        title: 'Try sample waiver form',
        hint: '2 pages',
        keywords: 'demo test example',
        run: () => void handleLoadSample(),
      },
      {
        id: 'theme',
        title:
          theme === 'light'
            ? 'Switch to Obsidian dark theme'
            : 'Switch to Archival Paper light theme',
        hint: theme === 'light' ? 'Dark' : 'Light',
        keywords: 'appearance dark light color mode',
        run: toggleTheme,
      },
    ];

    if (docState.pages.length === 0) {
      return [
        ...base,
        {
          id: 'wipe-sigs-home',
          title: 'Wipe saved signatures from device',
          hint: 'IndexedDB',
          keywords: 'clear delete privacy',
          run: () => void handleWipeSavedSignatures(),
        },
      ];
    }

    return [
      {
        id: 'export-pdf',
        title: 'Export PDF (Standard)',
        hint: 'Lossless',
        keywords: 'download save flatten',
        run: () => {
          setExportInitialMode({ format: 'pdf', compression: 'standard' });
          setExportError(null);
          setExportModalOpen(true);
        },
      },
      {
        id: 'compress-balanced',
        title: 'Compress PDF (Balanced, 150 DPI)',
        hint: 'Shrink size',
        keywords: 'reduce optimize email upload limit',
        run: () => {
          setExportInitialMode({ format: 'pdf', compression: 'balanced' });
          setExportError(null);
          setExportModalOpen(true);
        },
      },
      {
        id: 'export-png',
        title: 'Export pages as PNG images',
        hint: docState.pages.length > 1 ? 'ZIP' : 'PNG',
        keywords: 'convert image picture jpg',
        run: () => {
          setExportInitialMode({ format: 'png' });
          setExportError(null);
          setExportModalOpen(true);
        },
      },
      {
        id: 'sign-pad',
        title: 'Create or change signature',
        hint: 'Sign tool',
        keywords: 'draw type initials',
        run: () => setSignatureModalOpen(true),
      },
      {
        id: 'add-files',
        title: 'Add PDF or images to merge',
        hint: 'Append pages',
        keywords: 'combine jpg png',
        run: () => mergeInputRef.current?.click(),
      },
      {
        id: 'tool-text',
        title: 'Switch to Text tool',
        hint: 'Place text',
        run: () => setActiveTool('text'),
      },
      {
        id: 'tool-fill',
        title: 'Switch to Fill tool',
        hint: 'AcroForm',
        run: () => setActiveTool('select'),
      },
      ...base,
      {
        id: 'wipe-sigs',
        title: 'Wipe saved signatures from device',
        hint: 'IndexedDB',
        keywords: 'clear delete privacy',
        run: () => void handleWipeSavedSignatures(),
      },
      {
        id: 'close-doc',
        title: 'Close document and clear browser memory',
        hint: 'Reset RAM',
        keywords: 'exit clear',
        run: handleCloseDocument,
      },
    ];
  }, [docState.pages.length, handleLoadSample, theme, toggleTheme]);

  if (docState.pages.length === 0) {
    return (
      <>
        <Dropzone
          onFilesSelected={handleFilesSelected}
          onLoadSample={handleLoadSample}
          onQuickIntent={handleQuickIntent}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenCommandMenu={() => setCmdkOpen(true)}
          loading={loading}
          error={loadError}
        />
        <CommandPalette
          open={cmdkOpen}
          actions={commandActions}
          onClose={() => setCmdkOpen(false)}
        />
        <PasswordModal
          fileName={pendingEncrypted?.name ?? null}
          error={pendingEncrypted?.error ?? null}
          onCancel={() => setPendingEncrypted(null)}
          onSubmit={(pw) => {
            if (pendingEncrypted) {
              void ingestPdfBytes(pendingEncrypted.name, pendingEncrypted.bytes, pw);
            }
          }}
        />
        <ToastDeck toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const toolLabel: Record<Exclude<ToolMode, 'select'>, string> = {
    text: 'Text',
    check: 'Check',
    cross: 'Cross',
    dot: 'Dot',
    signature: 'Signature',
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--paper)]">
      <input
        ref={mergeInputRef}
        type="file"
        accept="application/pdf,.pdf,image/png,image/jpeg,.png,.jpg,.jpeg"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <Toolbar
        docTitle={docTitle}
        pageCount={docState.pages.length}
        activeTool={activeTool}
        hasActiveSignature={hasActiveSignature}
        onSelectTool={setActiveTool}
        onClickSignTool={handleClickSignTool}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        onUndo={() => dispatch({ type: 'UNDO' })}
        onRedo={() => dispatch({ type: 'REDO' })}
        scale={scale}
        onScaleChange={setScale}
        exportStatus={exportStatus}
        onOpenExport={() => {
          setExportInitialMode(undefined);
          setExportError(null);
          setExportModalOpen(true);
        }}
        onCloseDocument={handleCloseDocument}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenCommandMenu={() => setCmdkOpen(true)}
      />

      {/* Warning banner only for genuine document warnings (large file / XFA) */}
      {warningBanner && (
        <div
          role="status"
          className="flex items-center justify-between border-b border-[var(--rule)] bg-[var(--paper-well)] px-4 py-2 text-xs text-[var(--ink)]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--vermilion)]" />
            <span>{warningBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setWarningBanner(null)}
            className="cursor-pointer font-mono-label text-[10px] text-[var(--text-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Studio Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ThumbnailSidebar
          pages={docState.pages}
          sources={docState.sources}
          pdfDocs={pdfDocs}
          activePageKey={activePageKey}
          selectedPageKeys={selectedPageKeys}
          onTogglePageSelect={(key) => {
            setSelectedPageKeys((prev) => {
              const next = new Set(prev);
              if (next.has(key)) next.delete(key);
              else next.add(key);
              return next;
            });
          }}
          onScrollToPage={(key) => {
            setActivePageKey(key);
            document.getElementById(`page-${key}`)?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            });
          }}
          onRotatePage={(key) => dispatch({ type: 'ROTATE_PAGE', pageKey: key, delta: 90 })}
          onDeletePage={(key) => {
            dispatch({ type: 'DELETE_PAGE', pageKey: key });
            setSelectedPageKeys((prev) => {
              const next = new Set(prev);
              next.delete(key);
              return next;
            });
            pushToast({
              title: 'Page removed',
              detail: 'Press Ctrl+Z to undo',
              tone: 'neutral',
            });
          }}
          onReorderPages={(fromIndex, toIndex) =>
            dispatch({ type: 'REORDER_PAGES', fromIndex, toIndex })
          }
          onAddMorePdfs={() => mergeInputRef.current?.click()}
        />

        {/* Scrollable Document Canvas */}
        <main
          ref={scrollContainerRef}
          className="flex-1 overflow-auto px-6 py-8 pb-24"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedOverlayId(null);
            }
          }}
        >
          {docState.pages.map((pageRef, index) => {
            const src = docState.sources[pageRef.sourceId];
            if (!src) return null;
            return (
              <PageCanvas
                key={pageRef.key}
                pageRef={pageRef}
                pageNumber={index + 1}
                pdfDoc={pdfDocs[pageRef.sourceId]}
                sourceRotation={src.pageRotations[pageRef.sourcePageIndex] ?? 0}
                fields={src.fields}
                fieldValues={docState.fieldValues[pageRef.sourceId] ?? {}}
                signatures={docState.signatures}
                scale={scale}
                activeTool={activeTool}
                activeSignatureId={activeSignatureId}
                inkColor={inkColor}
                textSize={textSize}
                selectedOverlayId={selectedOverlayId}
                onSelectOverlay={setSelectedOverlayId}
                onFieldChange={(fieldName, value) =>
                  dispatch({
                    type: 'SET_FIELD_VALUE',
                    sourceId: pageRef.sourceId,
                    fieldName,
                    value,
                  })
                }
                onAddOverlay={(overlay) =>
                  dispatch({ type: 'ADD_OVERLAY', pageKey: pageRef.key, overlay })
                }
                onUpdateOverlay={(overlayId, updater) =>
                  dispatch({
                    type: 'UPDATE_OVERLAY',
                    pageKey: pageRef.key,
                    overlayId,
                    updater,
                  })
                }
                onRemoveOverlay={(overlayId) => {
                  dispatch({
                    type: 'REMOVE_OVERLAY',
                    pageKey: pageRef.key,
                    overlayId,
                  });
                  if (selectedOverlayId === overlayId) setSelectedOverlayId(null);
                }}
                onNeedSignature={() => setSignatureModalOpen(true)}
              />
            );
          })}
        </main>
      </div>

      {/* Zero-Layout-Shift Dark Instrument Floating Pill (active placement tools only) */}
      <AnimatePresence>
        {activeTool !== 'select' && (
          <motion.div
            key="floating-tool-pill"
            role="region"
            aria-label="Active tool controls"
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={SPRING_SNAP}
            className="fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-[6px] border border-[var(--instrument-rule)] bg-[var(--instrument)] px-3.5 py-2 text-xs text-[var(--instrument-text)] shadow-[0_14px_36px_oklch(13%_0_0_/_0.30)]"
          >
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[var(--patina)]"
              />
              <span className="font-mono-label text-[10px] text-white">
                {toolLabel[activeTool]}
              </span>
              <span className="hidden text-[11px] text-[var(--instrument-muted)] sm:inline">
                Click page to place
              </span>
            </div>

            <div className="h-4 w-px bg-[var(--instrument-rule)]" />

            {activeTool === 'signature' ? (
              <button
                type="button"
                onClick={() => setSignatureModalOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] bg-[var(--instrument-raised)] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-white/20"
              >
                <PenTool className="h-3 w-3 text-[var(--gold)]" />
                Change signature
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <div role="radiogroup" aria-label="Ink color" className="flex items-center gap-1">
                  {INK_SWATCHES.map((c) => {
                    const active = inkColor === c.hex;
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={c.label}
                        title={c.label}
                        onClick={() => setInkColor(c.hex)}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[3px] hover:bg-white/10"
                      >
                        <span
                          className={`h-3.5 w-3.5 rounded-full border border-white/40 ${
                            active ? 'ring-2 ring-[var(--gold)] ring-offset-1 ring-offset-[var(--instrument)]' : ''
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      </button>
                    );
                  })}
                </div>

                <select
                  aria-label="Font size"
                  value={textSize}
                  onChange={(e) => setTextSize(Number(e.target.value))}
                  className="cursor-pointer rounded-[3px] bg-[var(--instrument-raised)] px-1.5 py-1 font-mono-ui text-[11px] text-white outline-none"
                >
                  {[10, 12, 14, 16, 20, 24].map((sz) => (
                    <option key={sz} value={sz} className="bg-zinc-900 text-white">
                      {sz}pt
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="h-4 w-px bg-[var(--instrument-rule)]" />

            <button
              type="button"
              onClick={() => setActiveTool('select')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] px-1.5 py-0.5 text-[11px] text-[var(--instrument-muted)] transition hover:bg-white/10 hover:text-white"
            >
              <kbd className="rounded-[2px] border border-[var(--instrument-rule)] bg-[var(--instrument-raised)] px-1 py-0.5 font-mono-ui text-[10px] text-white">
                ESC
              </kbd>
              <span>Done</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <ToastDeck toasts={toasts} onDismiss={dismissToast} />

      <CommandPalette
        open={cmdkOpen}
        actions={commandActions}
        onClose={() => setCmdkOpen(false)}
      />

      <SignatureModal
        open={signatureModalOpen}
        savedSignatures={Object.values(docState.signatures)}
        activeSignatureId={activeSignatureId}
        onClose={() => setSignatureModalOpen(false)}
        onCreateSignature={handleCreateSignature}
        onSelectSignature={(id) => {
          setActiveSignatureId(id);
          setActiveTool('signature');
        }}
        onDeleteSignature={handleDeleteSignature}
        onWipeSaved={handleWipeSavedSignatures}
      />

      <ExportModal
        open={exportModalOpen}
        docState={docState}
        defaultFilename={defaultExportName}
        selectedPageKeys={selectedPageKeys}
        initialMode={exportInitialMode}
        exporting={exporting}
        error={exportError}
        onClose={() => setExportModalOpen(false)}
        onExport={(req) => void handleExport(req)}
      />

      <PasswordModal
        fileName={pendingEncrypted?.name ?? null}
        error={pendingEncrypted?.error ?? null}
        onCancel={() => setPendingEncrypted(null)}
        onSubmit={(pw) => {
          if (pendingEncrypted) {
            void ingestPdfBytes(pendingEncrypted.name, pendingEncrypted.bytes, pw);
          }
        }}
      />
    </div>
  );
};

export default App;
