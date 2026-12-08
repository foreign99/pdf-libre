import { useMemo } from 'react';
import { hasPasswordProtectedSource, type DocState } from '../state/doc-state';
import type { DocumentSession } from '../state/document-session';
import type { CommandAction } from './CommandPalette';
import type { ExportInitialMode } from './ExportModal';
import type { Theme } from './use-theme';

export interface CommandActionsOptions {
  session: DocumentSession;
  docState: DocState;
  theme: Theme;
  toggleTheme: () => void;
  openExportModal: (mode?: ExportInitialMode) => void;
  openSearchBar: () => void;
  openSignatureModal: () => void;
  openFilePicker: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fitWidth: () => void;
}

export function useCommandActions({
  session,
  docState,
  theme,
  toggleTheme,
  openExportModal,
  openSearchBar,
  openSignatureModal,
  openFilePicker,
  zoomIn,
  zoomOut,
  fitWidth,
}: CommandActionsOptions): CommandAction[] {
  return useMemo<CommandAction[]>(() => {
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
      { id: 'sign-pad', title: 'Create or change signature', hint: 'Sign tool', keywords: 'draw type initials', run: openSignatureModal },
      { id: 'add-files', title: 'Add PDF or images to merge', hint: 'Append pages', keywords: 'combine jpg png', run: openFilePicker },
      { id: 'zoom-in', title: 'Zoom in', hint: 'Zoom', keywords: 'magnify larger bigger zoom', run: zoomIn },
      { id: 'zoom-out', title: 'Zoom out', hint: 'Zoom', keywords: 'shrink smaller zoom', run: zoomOut },
      { id: 'zoom-fit', title: 'Fit width', hint: 'Zoom', keywords: 'zoom fit page screen width', run: fitWidth },
      { id: 'tool-text', title: 'Switch to Text tool', hint: 'Place text', run: () => session.setActiveTool('text') },
      { id: 'tool-fill', title: 'Switch to Fill tool', hint: 'AcroForm', run: () => session.setActiveTool('select') },
      ...base,
      { id: 'wipe-sigs', title: 'Wipe saved signatures from device', hint: 'IndexedDB', keywords: 'clear delete privacy', run: () => void session.wipeSavedSignatures() },
      { id: 'close-doc', title: 'Close document and clear browser memory', hint: 'Reset RAM', keywords: 'exit clear', run: session.closeDocument },
    ];
  }, [docState, fitWidth, openExportModal, openFilePicker, openSearchBar, openSignatureModal, session, theme, toggleTheme, zoomIn, zoomOut]);
}
