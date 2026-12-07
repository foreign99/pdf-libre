import { useEffect } from 'react';
import type { DocumentSession } from '../state/document-session';
import { hasOpenDialog } from './dialog-scope';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

export interface GlobalShortcutOptions {
  session: DocumentSession;
  hasPages: boolean;
  cmdkOpen: boolean;
  setCmdkOpen: (open: boolean) => void;
  searchOpen: boolean;
  openSearchBar: () => void;
  signatureModalOpen: boolean;
  exportModalOpen: boolean;
  passwordPromptOpen: boolean;
}

/** Cmd+K, Ctrl+F, Undo/Redo, Escape, Delete selected overlay (gated by the dialog stack). */
export function useGlobalShortcuts({
  session,
  hasPages,
  cmdkOpen,
  setCmdkOpen,
  searchOpen,
  openSearchBar,
  signatureModalOpen,
  exportModalOpen,
  passwordPromptOpen,
}: GlobalShortcutOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === 'k') {
        e.preventDefault();
        if (cmdkOpen) setCmdkOpen(false);
        else if (!hasOpenDialog()) setCmdkOpen(true);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && key === 'f' && hasPages) {
        const modalBlocking = cmdkOpen || signatureModalOpen || exportModalOpen || passwordPromptOpen;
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
    setCmdkOpen,
    hasPages,
    exportModalOpen,
    openSearchBar,
    searchOpen,
    session,
    signatureModalOpen,
    passwordPromptOpen,
  ]);
}
