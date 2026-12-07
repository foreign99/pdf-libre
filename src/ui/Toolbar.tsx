import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Circle,
  EyeOff,
  FolderX,
  Moon,
  MousePointer2,
  PenTool,
  Redo2,
  Search,
  Sun,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
  MoveHorizontal,
} from 'lucide-react';
import type { ToolMode } from '../state/doc-state';
import { useDialogScope } from './dialog-scope';
import {
  MorphExportIcon,
  SPRING_FAST,
  SPRING_SNAP,
  type ExportVisualState,
} from './motion';

function detectCommandKeyLabel(): string {
  if (typeof navigator === 'undefined') return 'Ctrl K';
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform ?? nav.platform ?? '';
  return /mac|iphone|ipad/i.test(platform) ? '⌘K' : 'Ctrl K';
}

const COMMAND_KEY_LABEL = detectCommandKeyLabel();

interface ToolbarProps {
  docTitle: string;
  pageCount: number;
  activeTool: ToolMode;
  hasActiveSignature: boolean;
  onSelectTool: (tool: ToolMode) => void;
  onClickSignTool: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  scale: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  fitMode: boolean;
  onFitWidth: () => void;
  exportStatus?: ExportVisualState;
  onOpenExport: () => void;
  onCloseDocument: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenCommandMenu: () => void;
  searchOpen?: boolean;
  onOpenSearch: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  docTitle,
  pageCount,
  activeTool,
  hasActiveSignature,
  onSelectTool,
  onClickSignTool,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  scale,
  onZoomIn,
  onZoomOut,
  fitMode,
  onFitWidth,
  exportStatus = 'idle',
  onOpenExport,
  onCloseDocument,
  theme,
  onToggleTheme,
  onOpenCommandMenu,
  searchOpen = false,
  onOpenSearch,
}) => {
  const [showPrivacy, setShowPrivacy] = useState(false);
  const privacyRef = useRef<HTMLDivElement>(null);

  useDialogScope({
    open: showPrivacy,
    containerRef: privacyRef,
    onClose: () => setShowPrivacy(false),
    trapFocus: false,
    closeOnOutsideClick: true,
  });

  // Close privacy popover if viewport shrinks below xl (1280px) where its container is hidden.
  useEffect(() => {
    if (!showPrivacy || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia('(min-width: 1280px)');
    if (!mql.matches) {
      setShowPrivacy(false);
      return;
    }
    const onChange = (e: MediaQueryListEvent) => {
      if (!e.matches) setShowPrivacy(false);
    };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [showPrivacy]);

  const tools: Array<{ id: ToolMode; label: string; icon: React.ReactNode }> = [
    { id: 'select', label: 'Fill', icon: <MousePointer2 className="size-3.5" aria-hidden="true" /> },
    { id: 'text', label: 'Text', icon: <Type className="size-3.5" aria-hidden="true" /> },
    { id: 'check', label: 'Check', icon: <Check className="size-3.5" aria-hidden="true" /> },
    { id: 'cross', label: 'Cross', icon: <X className="size-3.5" aria-hidden="true" /> },
    { id: 'dot', label: 'Dot', icon: <Circle className="size-3 fill-current" aria-hidden="true" /> },
    { id: 'signature', label: 'Sign', icon: <PenTool className="size-3.5" aria-hidden="true" /> },
    { id: 'redact', label: 'Redact', icon: <EyeOff className="size-3.5" aria-hidden="true" /> },
  ];

  return (
    <header
      className="sticky top-0 z-30 flex h-[52px] items-center justify-between gap-3 border-b border-[var(--rule)] px-4 backdrop-blur-md"
      style={{ backgroundColor: 'var(--header-bg)' }}
    >
      {/* Left: Cobalt Brand + Filename + Close */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-6 shrink-0 items-center justify-center rounded-[4px] bg-[var(--cobalt)] font-mono-ui text-xs font-medium text-[var(--cobalt-fg)]">
            PL
          </div>
          <div className="hidden min-w-0 sm:flex sm:items-center sm:gap-2">
            <span
              title={docTitle}
              className="max-w-[210px] truncate text-xs font-semibold text-[var(--ink)]"
            >
              {docTitle}
            </span>
            <span className="font-mono-ui text-xs text-[var(--text-faint)]">
              {pageCount} {pageCount === 1 ? 'pg' : 'pgs'}
            </span>
          </div>
        </div>

        <div className="hidden h-4 w-px bg-[var(--rule)] sm:block" />

        <button
          type="button"
          onClick={onCloseDocument}
          aria-label="Close document and clear memory"
          title="Close document and clear RAM"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
        >
          <FolderX className="size-3.5" aria-hidden="true" />
          <span className="hidden lg:inline">Close</span>
        </button>
      </div>

      {/* Center: Tactile Recessed Tool Track */}
      <div
        role="toolbar"
        aria-label="Editing tools"
        className="track-recess flex items-center gap-0.5 rounded-lg p-[3px]"
      >
        {tools.map((t) => {
          const active = activeTool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={active}
              title={
                t.id === 'signature' && !hasActiveSignature
                  ? 'Create or select a signature'
                  : t.label
              }
              onClick={() => {
                if (t.id === 'signature') {
                  onClickSignTool();
                } else {
                  onSelectTool(t.id);
                }
              }}
              className={`relative inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                active
                  ? 'font-semibold text-[var(--ink)]'
                  : 'font-medium text-[var(--text-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="toolbar-active-cap"
                  transition={SPRING_SNAP}
                  aria-hidden="true"
                  className="cap-lift pointer-events-none absolute inset-0 rounded-md"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {active && (
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rounded-full ${
                      t.id === 'redact' ? 'bg-[var(--vermilion)]' : 'bg-[var(--cobalt-ink)]'
                    }`}
                  />
                )}
                {t.icon}
                <span className="hidden md:inline">{t.label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Right: Undo/Redo, Zoom, Theme, Cmd+K, Local Privacy, Export */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <div className="hidden items-center gap-0.5 sm:flex">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            className="flex size-7 cursor-pointer items-center justify-center rounded-md text-[var(--ink)] transition hover:bg-[var(--paper-well)] disabled:cursor-not-allowed disabled:text-[var(--text-disabled)] disabled:hover:bg-transparent"
          >
            <Undo2 className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            className="flex size-7 cursor-pointer items-center justify-center rounded-md text-[var(--ink)] transition hover:bg-[var(--paper-well)] disabled:cursor-not-allowed disabled:text-[var(--text-disabled)] disabled:hover:bg-transparent"
          >
            <Redo2 className="size-3.5" aria-hidden="true" />
          </button>
        </div>

        <div role="group"
          aria-label="Zoom"
          className="flex items-center rounded-md border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-0.5 py-0.5">
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={onZoomOut}
            className="flex size-6 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
          >
            <ZoomOut className="size-3.5" aria-hidden="true" />
          </button>
          <span className="hidden w-11 text-center font-mono-ui text-xs text-[var(--ink)] sm:inline-block">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={onZoomIn}
            className="flex size-6 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
          >
            <ZoomIn className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Fit width"
            aria-pressed={fitMode}
            title="Fit width"
            onClick={onFitWidth}
            className={`flex size-6 cursor-pointer items-center justify-center rounded transition ${
              fitMode
                ? 'bg-[var(--cobalt-tint)] text-[var(--cobalt-ink)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--paper-well)] hover:text-[var(--ink)]'
            }`}
          >
            <MoveHorizontal className="size-3.5" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenSearch}
          aria-pressed={searchOpen}
          aria-label="Find in document"
          title="Find in document (Ctrl+F)"
          className={`flex size-7 cursor-pointer items-center justify-center rounded-md transition ${
            searchOpen
              ? 'bg-[var(--cobalt-tint)] text-[var(--cobalt-ink)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--paper-well)] hover:text-[var(--ink)]'
          }`}
        >
          <Search className="size-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onOpenCommandMenu}
          aria-label="Open command menu"
          title={`Command menu (${COMMAND_KEY_LABEL === '⌘K' ? 'Cmd+K' : 'Ctrl+K'})`}
          className="hidden h-7 cursor-pointer items-center rounded-md border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-2 font-mono-ui text-[11px] text-[var(--text-muted)] transition hover:border-[var(--edge)] hover:text-[var(--ink)] lg:inline-flex"
        >
          {COMMAND_KEY_LABEL}
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-pressed={theme === 'dark'}
          aria-label={theme === 'dark' ? 'Switch to light archival paper theme' : 'Switch to obsidian dark theme'}
          title={theme === 'dark' ? 'Archival Paper' : 'Obsidian Dark'}
          className="flex size-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
        >
          {theme === 'dark' ? <Sun className="size-3.5" aria-hidden="true" /> : <Moon className="size-3.5" aria-hidden="true" />}
        </button>

        {/* Local Privacy Readout */}
        <div ref={privacyRef} className="relative hidden xl:block">
          <button
            type="button"
            aria-expanded={showPrivacy}
            onClick={() => setShowPrivacy((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[var(--forest)] transition hover:bg-[var(--forest-tint)]"
          >
            <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--forest)]" />
            Private
          </button>
          <AnimatePresence>
            {showPrivacy && (
              <motion.div
                role="dialog"
                aria-label="Local privacy status"
                tabIndex={-1}
                initial={{ opacity: 0, y: -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={SPRING_FAST}
                className="absolute right-0 top-9 z-40 w-72 rounded-xl border border-[var(--rule-strong)] bg-[var(--paper-raised)] p-4 text-xs shadow-[0_16px_40px_rgba(17,24,39,0.18)] outline-none"
              >
                <div className="flex items-center gap-2 font-semibold text-[var(--ink)]">
                  <span className="size-1.5 rounded-full bg-[var(--forest)]" />
                  100% browser processing
                </div>
                <p className="body-pretty mt-1.5 leading-relaxed text-[var(--text-muted)]">
                  Your files stay inside your browser tab — nothing is ever uploaded to a
                  server. Even works if your connection drops.
                </p>
                <button
                  type="button"
                  onClick={() => setShowPrivacy(false)}
                  className="mt-3 cursor-pointer text-xs font-medium text-[var(--cobalt-ink)] underline underline-offset-4"
                >
                  Dismiss
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <button
          type="button"
          onClick={onOpenExport}
          className="btn-tactile-ink inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white"
        >
          <MorphExportIcon status={exportStatus} />
          <span>
            {exportStatus === 'exporting'
              ? 'Exporting…'
              : exportStatus === 'done'
                ? 'Exported'
                : 'Export'}
          </span>
        </button>
      </div>
    </header>
  );
};
