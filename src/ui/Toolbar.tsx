import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Circle,
  MousePointer2,
  PenTool,
  Redo2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
  FolderX,
} from 'lucide-react';
import type { ToolMode } from '../state/doc-state';
import {
  MorphExportIcon,
  SPRING_FAST,
  SPRING_SNAP,
  type ExportVisualState,
} from './motion';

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
  onScaleChange: (scale: number) => void;
  exportStatus?: ExportVisualState;
  onOpenExport: () => void;
  onCloseDocument: () => void;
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
  onScaleChange,
  exportStatus = 'idle',
  onOpenExport,
  onCloseDocument,
}) => {
  const [showPrivacy, setShowPrivacy] = useState(false);
  const privacyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showPrivacy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPrivacy(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (privacyRef.current && !privacyRef.current.contains(e.target as Node)) {
        setShowPrivacy(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [showPrivacy]);

  const tools: Array<{ id: ToolMode; label: string; icon: React.ReactNode }> = [
    { id: 'select', label: 'Fill', icon: <MousePointer2 className="h-3.5 w-3.5" /> },
    { id: 'text', label: 'Text', icon: <Type className="h-3.5 w-3.5" /> },
    { id: 'check', label: 'Check', icon: <Check className="h-3.5 w-3.5" /> },
    { id: 'cross', label: 'Cross', icon: <X className="h-3.5 w-3.5" /> },
    { id: 'dot', label: 'Dot', icon: <Circle className="h-3 w-3 fill-current" /> },
    { id: 'signature', label: 'Sign', icon: <PenTool className="h-3.5 w-3.5" /> },
  ];

  return (
    <header className="sticky top-0 z-30 flex h-[52px] items-center justify-between gap-3 border-b border-[var(--rule)] bg-[oklch(97.8%_0_0_/_0.92)] px-4 backdrop-blur-md">
      {/* Left: Brand + Full Filename + Close */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] bg-[var(--ink)] font-mono-ui text-[10px] font-medium text-white">
            PL
          </div>
          <div className="hidden min-w-0 sm:flex sm:items-center sm:gap-2.5">
            <span
              title={docTitle}
              className="max-w-[240px] truncate text-xs font-medium text-[var(--ink)]"
            >
              {docTitle}
            </span>
            <span className="font-mono-label text-[10px] text-[var(--text-faint)]">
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
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] px-2 py-1 text-xs text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
        >
          <FolderX className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Close</span>
        </button>
      </div>

      {/* Center: Tactile Recessed Tool Track */}
      <div
        role="toolbar"
        aria-label="Editing tools"
        className="track-recess flex items-center gap-0.5 rounded-[6px] p-[3px]"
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
              className={`relative inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'text-[var(--ink)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="toolbar-active-cap"
                  transition={SPRING_SNAP}
                  aria-hidden="true"
                  className="cap-lift pointer-events-none absolute inset-0 rounded-[4px]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {active && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-[var(--patina)]"
                  />
                )}
                {t.icon}
                <span className="hidden md:inline">{t.label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Right: Undo/Redo, Zoom, Quiet Local Status, Export */}
      <div className="flex items-center gap-2">
        <div className="hidden items-center gap-0.5 sm:flex">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] text-[var(--ink)] transition hover:bg-[var(--paper-well)] disabled:cursor-not-allowed disabled:text-[var(--text-disabled)] disabled:hover:bg-transparent"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] text-[var(--ink)] transition hover:bg-[var(--paper-well)] disabled:cursor-not-allowed disabled:text-[var(--text-disabled)] disabled:hover:bg-transparent"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="hidden items-center rounded-[4px] border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-0.5 py-0.5 md:flex">
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => onScaleChange(Math.max(0.5, Number((scale - 0.15).toFixed(2))))}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[3px] text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center font-mono-ui text-[11px] text-[var(--ink)]">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => onScaleChange(Math.min(2.2, Number((scale + 0.15).toFixed(2))))}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[3px] text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Bare-paper Local Privacy Readout */}
        <div ref={privacyRef} className="relative hidden xl:block">
          <button
            type="button"
            aria-expanded={showPrivacy}
            onClick={() => setShowPrivacy((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] px-2 py-1 font-mono-label text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[var(--patina)]"
            />
            Local
          </button>
          <AnimatePresence>
            {showPrivacy && (
              <motion.div
                role="dialog"
                aria-label="Local privacy status"
                initial={{ opacity: 0, y: -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={SPRING_FAST}
                className="absolute right-0 top-9 z-40 w-72 rounded-[8px] border border-[var(--rule-strong)] bg-[var(--paper-raised)] p-4 text-xs shadow-[0_16px_40px_oklch(13%_0_0_/_0.14)]"
              >
                <div className="flex items-center gap-2 font-medium text-[var(--ink)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--patina)]" />
                  100% Local Processing
                </div>
                <p className="mt-1.5 leading-relaxed text-[var(--text-muted)]">
                  Your PDFs stay in browser RAM and compile inside a local Web Worker.
                  Disconnect Wi-Fi and export to verify nothing leaves your machine.
                </p>
                <button
                  type="button"
                  onClick={() => setShowPrivacy(false)}
                  className="mt-3 cursor-pointer font-mono-label text-[10px] text-[var(--ink)] underline underline-offset-4"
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
          className="btn-tactile-ink inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[4px] px-3.5 text-xs font-medium text-white"
        >
          <MorphExportIcon status={exportStatus} />
          <span>
            {exportStatus === 'exporting'
              ? 'Exporting…'
              : exportStatus === 'done'
                ? 'Exported'
                : 'Export PDF'}
          </span>
        </button>
      </div>
    </header>
  );
};
