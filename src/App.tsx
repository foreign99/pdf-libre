import React, { useCallback, useRef, useState } from 'react';
import { useActivePageObserver, useDocumentSession } from './state/document-session';
import type { ExportRequest } from './export/export-pipeline';
import { useDocumentSearch } from './render/use-document-search';
import { PageList } from './render/PageList';
import { Dropzone, type QuickIntent } from './ui/Dropzone';
import { Toolbar } from './ui/Toolbar';
import { ThumbnailSidebar, type PageManagerProps } from './ui/ThumbnailSidebar';
import { PagesSheet } from './ui/PagesSheet';
import { SignatureModal } from './ui/SignatureModal';
import { ExportModal, type ExportInitialMode } from './ui/ExportModal';
import { PasswordModal } from './ui/PasswordModal';
import { CommandPalette } from './ui/CommandPalette';
import { SearchBar } from './ui/SearchBar';
import { StatusBanners } from './ui/StatusBanners';
import { ToastDeck } from './ui/ToastDeck';
import { ToolPill } from './ui/ToolPill';
import { useTheme } from './ui/use-theme';
import { useViewerZoom } from './ui/use-viewer-zoom';
import { useGlobalShortcuts } from './ui/use-global-shortcuts';
import { useCommandActions } from './ui/use-command-actions';

export const App: React.FC = () => {
  const { snapshot, session, pngUrls } = useDocumentSession();
  const { docState } = snapshot;

  const [inkColor, setInkColor] = useState('#111111');
  const [textSize, setTextSize] = useState(12);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [exportInitialMode, setExportInitialMode] = useState<ExportInitialMode | undefined>(undefined);

  const { theme, toggleTheme } = useTheme();
  const search = useDocumentSearch(docState.pages, snapshot.pdfDocs);

  const mergeInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLElement>(null);
  const { scale, mode: zoomMode, zoomIn, zoomOut, fitWidth } = useViewerZoom({
    containerRef: scrollContainerRef,
    activePageKey: snapshot.activePageKey,
    hasDocument: docState.pages.length > 0,
  });
  const pendingExportRef = useRef<ExportInitialMode | null>(null);
  const pendingSignRef = useRef(false);

  const openExportModal = useCallback(
    (mode?: ExportInitialMode) => {
      setExportInitialMode(mode);
      session.clearExportError();
      setExportModalOpen(true);
    },
    [session],
  );
  const openSignatureModal = useCallback(() => setSignatureModalOpen(true), []);
  const openFilePicker = useCallback(() => mergeInputRef.current?.click(), []);
  const closePages = useCallback(() => setPagesOpen(false), []);

  useActivePageObserver(scrollContainerRef, docState.pages, session.setActivePageKey);

  useGlobalShortcuts({
    session,
    hasPages: docState.pages.length > 0,
    cmdkOpen,
    setCmdkOpen,
    searchOpen: search.open,
    openSearchBar: search.openBar,
    signatureModalOpen,
    exportModalOpen,
    passwordPromptOpen: Boolean(snapshot.pendingEncrypted),
  });

  const commandActions = useCommandActions({
    session,
    docState,
    theme,
    toggleTheme,
    openExportModal,
    openSearchBar: search.openBar,
    openSignatureModal,
    openFilePicker,
    zoomIn,
    zoomOut,
    fitWidth,
  });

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

  const hasDocument = docState.pages.length > 0;
  const pageManager: PageManagerProps = {
    pages: docState.pages,
    sources: docState.sources,
    pdfDocs: snapshot.pdfDocs,
    activePageKey: snapshot.activePageKey,
    selectedPageKeys: snapshot.selectedPageKeys,
    onTogglePageSelect: session.togglePageSelection,
    onActivatePage: session.setActivePageKey,
    onRotatePage: session.rotatePage,
    onDeletePage: session.deletePage,
    onReorderPages: session.reorderPages,
    onAddMorePdfs: openFilePicker,
  };

  return (
    <>
      {hasDocument ? (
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
            onZoomIn={zoomIn}
            onZoomOut={zoomOut}
            fitMode={zoomMode === 'fit'}
            onFitWidth={fitWidth}
            exportStatus={snapshot.exportStatus}
            onOpenExport={() => openExportModal(undefined)}
            onCloseDocument={session.closeDocument}
            theme={theme}
            onToggleTheme={toggleTheme}
            onOpenCommandMenu={() => setCmdkOpen(true)}
            searchOpen={search.open}
            onOpenSearch={search.openBar}
            onOpenPages={() => setPagesOpen(true)}
          />

          <SearchBar
            open={search.open}
            query={search.query}
            matchCount={search.matches.length}
            activeMatchIndex={search.activeMatchIndex}
            indexing={search.indexing}
            inputRef={search.inputRef}
            onQueryChange={search.setQuery}
            onNext={() => search.step(1)}
            onPrev={() => search.step(-1)}
            onClose={search.closeBar}
          />

          <StatusBanners
            loadError={snapshot.loadError}
            warning={snapshot.warningBanner}
            onDismissError={session.clearLoadError}
            onDismissWarning={session.dismissWarning}
          />

          <div className="flex min-h-0 flex-1 overflow-hidden">
            <ThumbnailSidebar {...pageManager} />

            <PageList
              scrollContainerRef={scrollContainerRef}
              docState={docState}
              pdfDocs={snapshot.pdfDocs}
              pngUrls={pngUrls}
              matchesByPage={search.matchesByPage}
              activeSearchMatchId={search.activeMatch?.id ?? null}
              scale={scale}
              activeTool={snapshot.activeTool}
              activeSignatureId={snapshot.activeSignatureId}
              inkColor={inkColor}
              textSize={textSize}
              selectedOverlayId={snapshot.selectedOverlayId}
              session={session}
              onNeedSignature={openSignatureModal}
            />
          </div>

          <ToolPill
            activeTool={snapshot.activeTool}
            inkColor={inkColor}
            onInkColorChange={setInkColor}
            textSize={textSize}
            onTextSizeChange={setTextSize}
            onChangeSignature={openSignatureModal}
            onDone={() => session.setActiveTool('select')}
          />

          <PagesSheet
            {...pageManager}
            open={pagesOpen}
            docTitle={snapshot.docTitle}
            onClose={closePages}
          />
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
            progress={snapshot.exportProgress}
            onClose={() => setExportModalOpen(false)}
            onExport={(req) => void handleExport(req)}
            onCancelExport={session.cancelExport}
          />
        </div>
      ) : (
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
      )}

      <ToastDeck toasts={snapshot.toasts} onDismiss={session.dismissToast} />
      <CommandPalette open={cmdkOpen} actions={commandActions} onClose={() => setCmdkOpen(false)} />
      <PasswordModal
        fileName={snapshot.pendingEncrypted?.name ?? null}
        error={snapshot.pendingEncrypted?.error ?? null}
        submitting={snapshot.loading}
        onCancel={session.cancelEncrypted}
        onSubmit={(pw) => void session.submitPassword(pw)}
      />
    </>
  );
};

export default App;
