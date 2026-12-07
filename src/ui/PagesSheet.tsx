import React, { useCallback, useEffect } from 'react';
import { FilePlus2 } from 'lucide-react';
import { Modal } from './Modal';
import { PageThumbnailList } from './PageThumbnailList';
import type { PageManagerProps } from './ThumbnailSidebar';

interface PagesSheetProps extends PageManagerProps {
  open: boolean;
  docTitle: string;
  onClose: () => void;
}

const DESKTOP_QUERY = '(min-width: 768px)';

/** Bottom sheet with the page list for screens below `md`, where the sidebar is hidden. */
export const PagesSheet: React.FC<PagesSheetProps> = ({
  open,
  docTitle,
  onClose,
  onAddMorePdfs,
  ...listProps
}) => {
  // The sidebar takes over at md; do not leave a sheet open behind it.
  useEffect(() => {
    if (!open || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(DESKTOP_QUERY);
    if (mql.matches) onClose();
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) onClose();
    };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [open, onClose]);

  const addFiles = useCallback(() => {
    onClose();
    onAddMorePdfs();
  }, [onClose, onAddMorePdfs]);

  const count = listProps.pages.length;
  return (
    <Modal
      open={open}
      presentation="sheet"
      title="Pages"
      subtitle={`${docTitle} · ${count} ${count === 1 ? 'page' : 'pages'}`}
      titleId="pages-sheet-title"
      onClose={onClose}
      footer={
        <button
          type="button"
          onClick={addFiles}
          className="flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[4px] border border-dashed border-[var(--rule-strong)] bg-[var(--paper)] px-3 text-xs font-medium text-[var(--ink)]"
        >
          <FilePlus2 className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
          Add PDF or images
        </button>
      }
    >
      <PageThumbnailList {...listProps} onAfterActivate={onClose} className="space-y-1.5 p-2.5" />
    </Modal>
  );
};
