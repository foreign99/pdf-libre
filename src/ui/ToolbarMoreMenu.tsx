import React, { useRef, useState } from 'react';
import { Ellipsis, FolderX, MoveHorizontal, Moon, Search, Sun, ZoomIn, ZoomOut } from 'lucide-react';
import { useDialogScope } from './dialog-scope';

interface ToolbarMoreMenuProps {
  scale: number;
  fitMode: boolean;
  searchOpen: boolean;
  theme: 'light' | 'dark';
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitWidth: () => void;
  onOpenSearch: () => void;
  onToggleTheme: () => void;
  onCloseDocument: () => void;
}

const ITEM =
  'flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-xs font-medium text-[var(--ink)] transition hover:bg-[var(--paper-well)] [@media(pointer:coarse)]:min-h-11';

/** Overflow menu for the controls that do not fit the header below `md`. */
export const ToolbarMoreMenu: React.FC<ToolbarMoreMenuProps> = ({
  scale,
  fitMode,
  searchOpen,
  theme,
  onZoomIn,
  onZoomOut,
  onFitWidth,
  onOpenSearch,
  onToggleTheme,
  onCloseDocument,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useDialogScope({
    open,
    containerRef: rootRef,
    onClose: () => setOpen(false),
    trapFocus: false,
    closeOnOutsideClick: true,
  });

  // Zoom stays open so it can be repeated; everything else closes the menu first.
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div ref={rootRef} className="relative md:hidden">
      <button
        type="button"
        aria-label="More actions"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex size-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)] [@media(pointer:coarse)]:size-10"
      >
        <Ellipsis className="size-4" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="group"
          aria-label="More actions"
          className="absolute right-0 top-full z-40 mt-2 w-56 rounded-xl border border-[var(--rule-strong)] bg-[var(--paper-raised)] p-1.5 shadow-[0_16px_40px_rgba(17,24,39,0.18)]"
        >
          <button type="button" aria-label="Zoom out" onClick={onZoomOut} className={ITEM}>
            <ZoomOut className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
            Zoom out
          </button>
          <button type="button" aria-label="Zoom in" onClick={onZoomIn} className={ITEM}>
            <ZoomIn className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
            <span className="flex-1">Zoom in</span>
            <span className="font-mono-ui text-xs text-[var(--text-muted)]">
              {Math.round(scale * 100)}%
            </span>
          </button>
          <button
            type="button"
            aria-label="Fit width"
            aria-pressed={fitMode}
            onClick={onFitWidth}
            className={ITEM}
          >
            <MoveHorizontal className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
            Fit width
          </button>
          <button
            type="button"
            aria-label="Find in document"
            aria-pressed={searchOpen}
            onClick={run(onOpenSearch)}
            className={ITEM}
          >
            <Search className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
            Find in document
          </button>
          <button
            type="button"
            onClick={run(onToggleTheme)}
            className={ITEM}
          >
            {theme === 'dark' ? (
              <Sun className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
            ) : (
              <Moon className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
            )}
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
          <div className="my-1 h-px bg-[var(--rule)]" />
          <button
            type="button"
            aria-label="Close document and clear memory"
            onClick={run(onCloseDocument)}
            className={ITEM}
          >
            <FolderX className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
            Close document
          </button>
        </div>
      )}
    </div>
  );
};
