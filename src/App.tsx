import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, PenTool, ShieldAlert } from 'lucide-react';
import { hasPasswordProtectedSource, type ToolMode } from './state/doc-state';
import { useActivePageObserver, useDocumentSession } from './state/document-session';
import type { ExportRequest } from './export/export-pipeline';
import {
  extractSearchTextItems,
  findSearchMatches,
  type PageTextRecord,
  type SearchMatch,
  type SearchTextItem,
} from './render/pdf-search';
import { hasOpenDialog } from './ui/dialog-scope';
import { PageCanvas } from './render/PageCanvas';
import { Dropzone, type QuickIntent } from './ui/Dropzone';
import { Toolbar } from './ui/Toolbar';
import { ThumbnailSidebar } from './ui/ThumbnailSidebar';
import { SignatureModal } from './ui/SignatureModal';
import { ExportModal, type ExportInitialMode } from './ui/ExportModal';
import { PasswordModal } from './ui/PasswordModal';
import { CommandPalette, type CommandAction } from './ui/CommandPalette';
import { SearchBar } from './ui/SearchBar';
import { ToastDeck } from './ui/ToastDeck';
import { SPRING_SNAP } from './ui/motion';

const INK_SWATCHES = [
  { hex: '#111111', label: 'Black ink' },
  { hex: '#1d4ed8', label: 'Blue ink' },
  { hex: '#b91c1c', label: 'Red ink' },
];

const TOOL_LABELS: Record<Exclude<ToolMode, 'select'>, string> = {
  text: 'Text',
  check: 'Check',
  cross: 'Cross',
  dot: 'Dot',
  signature: 'Signature',
  redact: 'Redact',
};

function readInitialTheme(): 'light' | 'dark' {
  try {
    return window.localStorage.getItem('pdf-libre-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

export const App: React.FC = () => {
  const { snapshot, session, pngUrls } = useDocumentSession();
  const { docState } = snapshot;

  const [inkColor, setInkColor] = useState('#111111');
  const [textSize, setTextSize] = useState(12);
  const [scale, setScale] = useState(1.15);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [searchIndexing, setSearchIndexing] = useState(false);
  const [textCacheVersion, setTextCacheVersion] = useState(0);
  const [theme, setTheme] = useState<'light' | 'dark'>(readInitialTheme);
  const [exportInitialMode, setExportInitialMode] = useState<ExportInitialMode | undefined>(undefined);

  const mergeInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const pageTextCacheRef = useRef<Map<string, SearchTextItem[]>>(new Map());
  const pendingExportRef = useRef<ExportInitialMode | null>(null);
  const pendingSignRef = useRef(false);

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

  const openExportModal = useCallback(
    (mode?: ExportInitialMode) => {
      setExportInitialMode(mode);
      session.clearExportError();
      setExportModalOpen(true);
    },
    [session],
  );

  const openSearchBar = useCallback(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  }, []);

  const closeSearchBar = useCallback(() => {
    setSearchOpen(false);
    setSearchQuery('');
    setActiveMatchIndex(0);
  }, []);

  // Reset search state and cached text items when document closes.
  useEffect(() => {
    if (docState.pages.length === 0) {
      pageTextCacheRef.current.clear();
      setSearchOpen(false);
      setSearchQuery('');
      setActiveMatchIndex(0);
      setSearchIndexing(false);
    }
  }, [docState.pages.length]);

  const pageOrderKey = useMemo(
    () => docState.pages.map((p) => `${p.sourceId}:${p.sourcePageIndex}:${p.key}`).join('|'),
    [docState.pages],
  );

  // Lazily index PDF text content only when the Find bar is open.
  useEffect(() => {
    if (!searchOpen || docState.pages.length === 0) return;
    let cancelled = false;
    const cache = pageTextCacheRef.current;

    const missing = docState.pages.filter((page) => {
      const cacheKey = `${page.sourceId}:${page.sourcePageIndex}`;
      return !cache.has(cacheKey) && Boolean(snapshot.pdfDocs[page.sourceId]);
    });
    if (missing.length === 0) return;

    setSearchIndexing(true);
    (async () => {
      const seen = new Set<string>();
      for (const page of missing) {
        if (cancelled) return;
        const cacheKey = `${page.sourceId}:${page.sourcePageIndex}`;
        if (seen.has(cacheKey)) continue;
        seen.add(cacheKey);
        const pdfDoc = snapshot.pdfDocs[page.sourceId];
        if (!pdfDoc) continue;
        try {
          const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
          if (cancelled) return;
          const content = await pdfPage.getTextContent();
          if (cancelled) return;
          cache.set(cacheKey, extractSearchTextItems(content.items));
        } catch {
          cache.set(cacheKey, []);
        }
      }
      if (!cancelled) {
        setSearchIndexing(false);
        setTextCacheVersion((v) => v + 1);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [searchOpen, pageOrderKey, snapshot.pdfDocs, docState.pages]);

  const searchMatches = useMemo<SearchMatch[]>(() => {
    if (!searchOpen || !searchQuery.trim()) return [];
    const cache = pageTextCacheRef.current;
    const records: PageTextRecord[] = docState.pages.map((page, pageIndex) => ({
      pageKey: page.key,
      pageIndex,
      items: cache.get(`${page.sourceId}:${page.sourcePageIndex}`) ?? [],
    }));
    return findSearchMatches(records, searchQuery);
    // textCacheVersion triggers recalculation once lazy page text finishes indexing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchOpen, searchQuery, docState.pages, textCacheVersion]);

  const matchesByPage = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    for (const match of searchMatches) {
      const list = map.get(match.pageKey);
      if (list) list.push(match);
      else map.set(match.pageKey, [match]);
    }
    return map;
  }, [searchMatches]);

  useEffect(() => {
    setActiveMatchIndex(0);
  }, [searchQuery, searchMatches.length]);

  const activeSearchMatch =
    searchMatches.length > 0 ? searchMatches[activeMatchIndex % searchMatches.length] : null;

  useEffect(() => {
    if (!activeSearchMatch) return;
    requestAnimationFrame(() => {
      const activeEl = document.querySelector('[data-active-search-match="true"]');
      if (activeEl instanceof HTMLElement) {
        activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        document
          .getElementById(`page-${activeSearchMatch.pageKey}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }, [activeSearchMatch]);

  const stepSearchMatch = useCallback(
    (delta: 1 | -1) => {
      if (searchMatches.length === 0) return;
      setActiveMatchIndex((prev) => (prev + delta + searchMatches.length) % searchMatches.length);
    },
    [searchMatches.length],
  );

  useActivePageObserver(scrollContainerRef, docState.pages, session.setActivePageKey);

  // Global shortcuts: Cmd+K, Ctrl+F, Undo/Redo, Escape, Delete selected overlay (gated by dialogStack)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === 'k') {
        e.preventDefault();
        if (cmdkOpen) setCmdkOpen(false);
        else if (!hasOpenDialog()) setCmdkOpen(true);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && key === 'f' && docState.pages.length > 0) {
        const modalBlocking =
          cmdkOpen || signatureModalOpen || exportModalOpen || Boolean(snapshot.pendingEncrypted);
        if (!modalBlocking && (searchOpen || !hasOpenDialog())) {
          e.preventDefault();
          openSearchBar();
        }
        return;
      }
      if (hasOpenDialog()) return;

      const inInput = isEditableTarget(e.target);
      if ((e.metaKey || e.ctrlKey) && key === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) session.redo();
        else session.undo();
        return;
      }
      if (e.key === 'Escape') {
        session.setActiveTool('select');
        session.setSelectedOverlayId(null);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !inInput) {
        if (session.deleteSelectedOverlay()) e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cmdkOpen,
    docState.pages.length,
    exportModalOpen,
    openSearchBar,
    searchOpen,
    session,
    signatureModalOpen,
    snapshot.pendingEncrypted,
  ]);

  const handleQuickIntent = useCallback((intent: QuickIntent) => {
    pendingSignRef.current = intent === 'sign';
    pendingExportRef.current =
      intent === 'compress' ? { format: 'pdf', compression: 'balanced' } : null;
  }, []);

  const handleFilesSelected = useCallback(
    async (files: FileList | File[]) => {
      const result = await session.ingestFiles(files);
      const pendingExport = pendingExportRef.current;
      const pendingSign = pendingSignRef.current;
      pendingExportRef.current = null;
      pendingSignRef.current = false;

      if (result.loadedCount > 0 && pendingExport) openExportModal(pendingExport);
      else if (result.loadedCount > 0 && pendingSign) setSignatureModalOpen(true);
    },
    [openExportModal, session],
  );

  const handleExport = useCallback(
    async (req: ExportRequest) => {
      if (await session.runExport(req)) setExportModalOpen(false);
    },
    [session],
  );

  const commandActions = useMemo<CommandAction[]>(() => {
    const base: CommandAction[] = [
      { id: 'sample', title: 'Try sample waiver form', hint: '2 pages', keywords: 'demo test example', run: () => void session.loadSample() },
      {
        id: 'theme',
        title: theme === 'light' ? 'Switch to Obsidian dark theme' : 'Switch to Archival Paper light theme',
        hint: theme === 'light' ? 'Dark' : 'Light',
        keywords: 'appearance dark light color mode',
        run: toggleTheme,
      },
    ];
    if (docState.pages.length === 0) {
      return [
        ...base,
        { id: 'wipe-sigs-home', title: 'Wipe saved signatures from device', hint: 'IndexedDB', keywords: 'clear delete privacy', run: () => void session.wipeSavedSignatures() },
      ];
    }
    const hasEncryptedSource = hasPasswordProtectedSource(docState);
    return [
      { id: 'find-text', title: 'Find text in document', hint: 'Ctrl+F', keywords: 'search lookup ctrl f', run: openSearchBar },
      { id: 'tool-redact', title: 'Redact sensitive text permanently', hint: 'Burn-in', keywords: 'blackout hide ssn censor privacy', run: () => session.setActiveTool('redact') },
      { id: 'protect-pdf', title: 'Password protect PDF (AES-256)', hint: 'Encrypt', keywords: 'lock password security encrypt', run: () => openExportModal({ format: 'pdf', compression: 'standard', protect: true }) },
      ...(hasEncryptedSource
        ? [
            {
              id: 'unlock-pdf',
              title: 'Remove PDF password (export unlocked)',
              hint: 'Unlock',
              keywords: 'decrypt strip password',
              run: () => openExportModal({ format: 'pdf', compression: 'standard', protect: false }),
            },
          ]
        : []),
      { id: 'export-pdf', title: 'Export PDF (Standard)', hint: 'Lossless', keywords: 'download save flatten', run: () => openExportModal({ format: 'pdf', compression: 'standard' }) },
      { id: 'compress-balanced', title: 'Compress PDF (Balanced, 150 DPI)', hint: 'Shrink size', keywords: 'reduce optimize email upload limit', run: () => openExportModal({ format: 'pdf', compression: 'balanced' }) },
      { id: 'export-png', title: 'Export pages as PNG images', hint: docState.pages.length > 1 ? 'ZIP' : 'PNG', keywords: 'convert image picture jpg', run: () => openExportModal({ format: 'png' }) },
      { id: 'sign-pad', title: 'Create or change signature', hint: 'Sign tool', keywords: 'draw type initials', run: () => setSignatureModalOpen(true) },
      { id: 'add-files', title: 'Add PDF or images to merge', hint: 'Append pages', keywords: 'combine jpg png', run: () => mergeInputRef.current?.click() },
      { id: 'tool-text', title: 'Switch to Text tool', hint: 'Place text', run: () => session.setActiveTool('text') },
      { id: 'tool-fill', title: 'Switch to Fill tool', hint: 'AcroForm', run: () => session.setActiveTool('select') },
      ...base,
      { id: 'wipe-sigs', title: 'Wipe saved signatures from device', hint: 'IndexedDB', keywords: 'clear delete privacy', run: () => void session.wipeSavedSignatures() },
      { id: 'close-doc', title: 'Close document and clear browser memory', hint: 'Reset RAM', keywords: 'exit clear', run: session.closeDocument },
    ];
  }, [docState, openExportModal, openSearchBar, session, theme, toggleTheme]);

  if (docState.pages.length === 0) {
    return (
      <>
        <Dropzone
          onFilesSelected={(files) => void handleFilesSelected(files)}
          onLoadSample={() => void session.loadSample()}
          onQuickIntent={handleQuickIntent}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenCommandMenu={() => setCmdkOpen(true)}
          loading={snapshot.loading}
          error={snapshot.loadError}
        />
        <CommandPalette open={cmdkOpen} actions={commandActions} onClose={() => setCmdkOpen(false)} />
        <PasswordModal
          fileName={snapshot.pendingEncrypted?.name ?? null}
          error={snapshot.pendingEncrypted?.error ?? null}
          submitting={snapshot.loading}
          onCancel={session.cancelEncrypted}
          onSubmit={(pw) => void session.submitPassword(pw)}
        />
        <ToastDeck toasts={snapshot.toasts} onDismiss={session.dismissToast} />
      </>
    );
  }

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
        docTitle={snapshot.docTitle}
        pageCount={docState.pages.length}
        activeTool={snapshot.activeTool}
        hasActiveSignature={snapshot.hasActiveSignature}
        onSelectTool={session.setActiveTool}
        onClickSignTool={() =>
          snapshot.hasActiveSignature ? session.setActiveTool('signature') : setSignatureModalOpen(true)
        }
        canUndo={snapshot.canUndo}
        canRedo={snapshot.canRedo}
        onUndo={session.undo}
        onRedo={session.redo}
        scale={scale}
        onScaleChange={setScale}
        exportStatus={snapshot.exportStatus}
        onOpenExport={() => openExportModal(undefined)}
        onCloseDocument={session.closeDocument}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenCommandMenu={() => setCmdkOpen(true)}
        searchOpen={searchOpen}
        onOpenSearch={openSearchBar}
      />

      <SearchBar
        open={searchOpen}
        query={searchQuery}
        matchCount={searchMatches.length}
        activeMatchIndex={activeMatchIndex}
        indexing={searchIndexing}
        inputRef={searchInputRef}
        onQueryChange={setSearchQuery}
        onNext={() => stepSearchMatch(1)}
        onPrev={() => stepSearchMatch(-1)}
        onClose={closeSearchBar}
      />

      {snapshot.loadError && (
        <div
          role="alert"
          className="flex items-center justify-between border-b border-[var(--vermilion)]/30 bg-[var(--vermilion)]/8 px-4 py-2 text-xs text-[var(--vermilion)]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{snapshot.loadError}</span>
          </div>
          <button
            type="button"
            onClick={session.clearLoadError}
            className="cursor-pointer font-mono-label text-[10px] underline underline-offset-4 hover:opacity-80"
          >
            Dismiss
          </button>
        </div>
      )}

      {snapshot.warningBanner && (
        <div
          role="status"
          className="flex items-center justify-between border-b border-[var(--rule)] bg-[var(--paper-well)] px-4 py-2 text-xs text-[var(--ink)]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--vermilion)]" aria-hidden="true" />
            <span>{snapshot.warningBanner}</span>
          </div>
          <button
            type="button"
            onClick={session.dismissWarning}
            className="cursor-pointer font-mono-label text-[10px] text-[var(--text-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ThumbnailSidebar
          pages={docState.pages}
          sources={docState.sources}
          pdfDocs={snapshot.pdfDocs}
          activePageKey={snapshot.activePageKey}
          selectedPageKeys={snapshot.selectedPageKeys}
          onTogglePageSelect={session.togglePageSelection}
          onScrollToPage={(key) => {
            session.setActivePageKey(key);
            document.getElementById(`page-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          onRotatePage={(key) => session.rotatePage(key, 90)}
          onDeletePage={session.deletePage}
          onReorderPages={session.reorderPages}
          onAddMorePdfs={() => mergeInputRef.current?.click()}
        />

        <main
          ref={scrollContainerRef}
          className="flex-1 overflow-auto px-6 py-8 pb-24"
          onClick={(e) => {
            if (e.target === e.currentTarget) session.setSelectedOverlayId(null);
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
                pdfDoc={snapshot.pdfDocs[pageRef.sourceId]}
                sourceRotation={src.pageRotations[pageRef.sourcePageIndex] ?? 0}
                fields={src.fields}
                fieldValues={docState.fieldValues[pageRef.sourceId] ?? {}}
                signatures={docState.signatures}
                pngUrls={pngUrls}
                searchMatches={matchesByPage.get(pageRef.key)}
                activeSearchMatchId={activeSearchMatch?.id ?? null}
                scale={scale}
                activeTool={snapshot.activeTool}
                activeSignatureId={snapshot.activeSignatureId}
                inkColor={inkColor}
                textSize={textSize}
                selectedOverlayId={snapshot.selectedOverlayId}
                onSelectOverlay={session.setSelectedOverlayId}
                onFieldChange={(fieldName, value) => session.setFieldValue(pageRef.sourceId, fieldName, value)}
                onAddOverlay={(overlay) => session.addOverlay(pageRef.key, overlay)}
                onUpdateOverlay={(overlayId, updater) => session.updateOverlay(pageRef.key, overlayId, updater)}
                onRemoveOverlay={(overlayId) => session.removeOverlay(pageRef.key, overlayId)}
                onNeedSignature={() => setSignatureModalOpen(true)}
              />
            );
          })}
        </main>
      </div>

      <AnimatePresence>
        {snapshot.activeTool !== 'select' && (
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
                className={`h-1.5 w-1.5 rounded-full ${
                  snapshot.activeTool === 'redact' ? 'bg-[var(--vermilion)]' : 'bg-[var(--patina)]'
                }`}
              />
              <span className="font-mono-label text-[10px] text-white">{TOOL_LABELS[snapshot.activeTool]}</span>
              <span className="hidden text-[11px] text-[var(--instrument-muted)] sm:inline">
                {snapshot.activeTool === 'redact'
                  ? 'Drag over sensitive area to burn out on export'
                  : 'Click page to place'}
              </span>
            </div>
            <div className="h-4 w-px bg-[var(--instrument-rule)]" />
            {snapshot.activeTool === 'redact' ? (
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--instrument-muted)]">
                <ShieldAlert className="h-3.5 w-3.5 text-[var(--vermilion)]" aria-hidden="true" />
                <span>Irreversible raster burn-in</span>
              </div>
            ) : snapshot.activeTool === 'signature' ? (
              <button
                type="button"
                onClick={() => setSignatureModalOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] bg-[var(--instrument-raised)] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-white/20"
              >
                <PenTool className="h-3 w-3 text-[var(--gold)]" aria-hidden="true" />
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
                          className={`h-3.5 w-3.5 rounded-full border border-white/40 ${active ? 'ring-2 ring-[var(--gold)] ring-offset-1 ring-offset-[var(--instrument)]' : ''}`}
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
                    <option key={sz} value={sz} className="bg-zinc-900 text-white">{sz}pt</option>
                  ))}
                </select>
              </div>
            )}
            <div className="h-4 w-px bg-[var(--instrument-rule)]" />
            <button
              type="button"
              onClick={() => session.setActiveTool('select')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] px-1.5 py-0.5 text-[11px] text-[var(--instrument-muted)] transition hover:bg-white/10 hover:text-white"
            >
              <kbd className="rounded-[2px] border border-[var(--instrument-rule)] bg-[var(--instrument-raised)] px-1 py-0.5 font-mono-ui text-[10px] text-white">ESC</kbd>
              <span>Done</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <ToastDeck toasts={snapshot.toasts} onDismiss={session.dismissToast} />
      <CommandPalette open={cmdkOpen} actions={commandActions} onClose={() => setCmdkOpen(false)} />
      <SignatureModal
        open={signatureModalOpen}
        savedSignatures={Object.values(docState.signatures)}
        activeSignatureId={snapshot.activeSignatureId}
        onClose={() => setSignatureModalOpen(false)}
        onCreateSignature={(asset, remember) => void session.saveSignature(asset, remember)}
        onSelectSignature={session.selectSignature}
        onDeleteSignature={(id) => void session.deleteSignature(id)}
        onWipeSaved={() => void session.wipeSavedSignatures()}
      />
      <ExportModal
        open={exportModalOpen}
        docState={docState}
        defaultFilename={snapshot.defaultExportName}
        selectedPageKeys={snapshot.selectedPageKeys}
        initialMode={exportInitialMode}
        exporting={snapshot.exporting}
        error={snapshot.exportError}
        onClose={() => setExportModalOpen(false)}
        onExport={(req) => void handleExport(req)}
      />
      <PasswordModal
        fileName={snapshot.pendingEncrypted?.name ?? null}
        error={snapshot.pendingEncrypted?.error ?? null}
        submitting={snapshot.loading}
        onCancel={session.cancelEncrypted}
        onSubmit={(pw) => void session.submitPassword(pw)}
      />
    </div>
  );
};

export default App;
