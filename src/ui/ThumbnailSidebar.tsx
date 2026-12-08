import React from 'react';
import { FilePlus2 } from 'lucide-react';
import { PageThumbnailList, type PageThumbnailListProps } from './PageThumbnailList';

export interface PageManagerProps
  extends Omit<PageThumbnailListProps, 'onAfterActivate' | 'className'> {
  onAddMorePdfs: () => void;
}

/** Desktop page sidebar (md and up); phones use `PagesSheet`. */
export const ThumbnailSidebar: React.FC<PageManagerProps> = ({ onAddMorePdfs, ...listProps }) => (
  <aside
    aria-label="Document pages"
    className="hidden w-52 shrink-0 flex-col border-r border-[var(--rule)] bg-[var(--paper-raised)]/85 md:flex"
  >
    <div className="flex items-center justify-between border-b border-[var(--rule)] px-3.5 py-2.5">
      <span className="text-xs font-medium text-[var(--text-muted)]">
        Pages ({String(listProps.pages.length).padStart(2, '0')})
      </span>
      {listProps.selectedPageKeys.size > 0 && (
        <span className="rounded bg-[var(--cobalt)] px-1.5 py-0.5 font-mono-ui text-xs font-medium text-[var(--cobalt-fg)]">
          {listProps.selectedPageKeys.size} sel
        </span>
      )}
    </div>

    <PageThumbnailList {...listProps} className="flex-1 space-y-1.5 overflow-y-auto p-2.5" />

    {/* Single authoritative Merge PDF action */}
    <div className="border-t border-[var(--rule)] p-2.5">
      <button
        type="button"
        aria-label="Add PDF or image files"
        onClick={onAddMorePdfs}
        className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[4px] border border-dashed border-[var(--rule-strong)] bg-[var(--paper)] py-2 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--ink)] hover:bg-[var(--paper-raised)]"
      >
        <FilePlus2 aria-hidden="true" className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        Add PDF or images
      </button>
    </div>
  </aside>
);
