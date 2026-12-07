import React, { memo, useCallback, useEffect, useRef } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { GripVertical, RotateCw, Trash2, FilePlus2 } from 'lucide-react';
import type { PageRef, QuarterTurn, Source, SourceId } from '../state/doc-state';
import { normalizeQuarterTurn } from '../geometry';
import { RENDER_ANNOTATION_MODE } from '../render/pdfjs';
import { useNearViewport } from '../render/use-near-viewport';

const THUMB_WIDTH = 128;
const THUMB_ROOT_MARGIN = '400px 0px';
const THUMB_PLACEHOLDER = { width: THUMB_WIDTH, height: Math.round((THUMB_WIDTH * 792) / 612) };

interface ThumbnailSidebarProps {
  pages: PageRef[];
  sources: Record<SourceId, Source>;
  pdfDocs: Record<SourceId, PDFDocumentProxy>;
  activePageKey: string | null;
  selectedPageKeys: Set<string>;
  onTogglePageSelect: (key: string) => void;
  onActivatePage: (key: string) => void;
  onRotatePage: (key: string, delta: 90) => void;
  onDeletePage: (key: string) => void;
  onReorderPages: (fromIndex: number, toIndex: number) => void;
  onAddMorePdfs: () => void;
}

interface ThumbnailItemProps {
  pageRef: PageRef;
  index: number;
  sourceRotation: QuarterTurn;
  pdfDoc: PDFDocumentProxy | undefined;
  active: boolean;
  selected: boolean;
  canDelete: boolean;
  onToggleSelect: (key: string) => void;
  onClick: (key: string) => void;
  onRotate: (key: string) => void;
  onDelete: (key: string) => void;
  onDragStart: (index: number) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (index: number) => void;
}

const ThumbnailItem = memo(function ThumbnailItem({
  pageRef,
  index,
  sourceRotation,
  pdfDoc,
  active,
  selected,
  canDelete,
  onToggleSelect,
  onClick,
  onRotate,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
}: ThumbnailItemProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const jumpRef = useRef<HTMLButtonElement>(null);
  const near = useNearViewport(jumpRef, { rootMargin: THUMB_ROOT_MARGIN });
  const totalRotation = normalizeQuarterTurn(sourceRotation + pageRef.extraRotation);

  useEffect(() => {
    if (!pdfDoc || !near) return;
    const canvas = canvasRef.current;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let pageProxy: { cleanup: () => unknown } | null = null;

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageRef.sourcePageIndex + 1);
        if (cancelled) return;
        pageProxy = page;
        const baseVp = page.getViewport({ scale: 1, rotation: totalRotation });
        const thumbScale = 128 / Math.max(baseVp.width, 1);
        const vp = page.getViewport({ scale: thumbScale, rotation: totalRotation });
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(vp.width * dpr);
        canvas.height = Math.floor(vp.height * dpr);
        canvas.style.width = `${vp.width}px`;
        canvas.style.height = `${vp.height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        renderTask = page.render({
          canvasContext: ctx,
          viewport: vp,
          canvas,
          annotationMode: RENDER_ANNOTATION_MODE,
        });
        await renderTask.promise;
      } catch {
        // Ignore cancelled renders on rapid reorder/rotate
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      pageProxy?.cleanup();
    };
  }, [pdfDoc, near, pageRef.sourcePageIndex, totalRotation]);

  const pageNumLabel = String(index + 1).padStart(2, '0');

  return (
    <div
      draggable
      onDragStart={() => onDragStart(index)}
      onDragOver={onDragOver}
      onDrop={() => onDrop(index)}
      className={`group relative flex flex-col items-center rounded-lg border p-2 transition-colors ${
        active
          ? 'border-[var(--cobalt-ink)] bg-[var(--cobalt-tint)]'
          : selected
            ? 'border-[var(--forest)] bg-[var(--forest-tint)]'
            : 'border-transparent hover:border-[var(--rule-strong)] hover:bg-[var(--paper)]'
      }`}
    >
      {/* Top Row: Drag handle + Select checkbox + Actions */}
      <div className="mb-1.5 flex w-full items-center justify-between px-0.5">
        <div className="flex items-center gap-1.5">
          <GripVertical
            aria-hidden="true"
            className="h-3.5 w-3.5 cursor-grab text-[var(--text-faint)]"
          />
          <input
            type="checkbox"
            aria-label={`Select page ${index + 1} for export`}
            title="Select page for split/extract"
            checked={selected}
            onChange={() => onToggleSelect(pageRef.key)}
            className="h-3.5 w-3.5 cursor-pointer accent-[var(--cobalt)]"
          />
        </div>

        <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <button
            type="button"
            aria-label={`Rotate page ${index + 1} clockwise`}
            title="Rotate 90° clockwise"
            onClick={(e) => {
              e.stopPropagation();
              onRotate(pageRef.key);
            }}
            className="cursor-pointer rounded-[3px] p-1 text-[var(--text-muted)] hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]"
          >
            <RotateCw className="h-3 w-3" />
          </button>
          {canDelete && (
            <button
              type="button"
              aria-label={`Delete page ${index + 1}`}
              title="Delete page"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(pageRef.key);
              }}
              className="cursor-pointer rounded-[3px] p-1 text-[var(--text-muted)] hover:bg-[var(--vermilion)]/12 hover:text-[var(--vermilion)]"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Thumbnail Canvas */}
      <button
        ref={jumpRef}
        type="button"
        aria-label={`Jump to page ${index + 1}`}
        aria-current={active ? 'page' : undefined}
        onClick={() => onClick(pageRef.key)}
        className="cursor-pointer overflow-hidden rounded-[2px] border border-[var(--rule)] bg-white shadow-[0_1px_3px_oklch(13%_0_0_/_0.08)]"
      >
        <canvas
          ref={canvasRef}
          width={0}
          height={0}
          style={THUMB_PLACEHOLDER}
          className="block"
        />
      </button>

      <div className="mt-1.5 flex items-center gap-1.5">
        {active && (
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-[var(--cobalt-ink)]"
          />
        )}
        <span
          className={`font-mono-ui text-[11px] ${
            active ? 'font-medium text-[var(--ink)]' : 'text-[var(--text-faint)]'
          }`}
        >
          {pageNumLabel}
        </span>
      </div>
    </div>
  );
});

export const ThumbnailSidebar: React.FC<ThumbnailSidebarProps> = ({
  pages,
  sources,
  pdfDocs,
  activePageKey,
  selectedPageKeys,
  onTogglePageSelect,
  onActivatePage,
  onRotatePage,
  onDeletePage,
  onReorderPages,
  onAddMorePdfs,
}) => {
  // A ref, not state: starting a drag must not re-render every thumbnail.
  const dragFromRef = useRef<number | null>(null);

  const handleClick = useCallback(
    (key: string) => {
      onActivatePage(key);
      document.getElementById(`page-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [onActivatePage],
  );
  const handleRotate = useCallback((key: string) => onRotatePage(key, 90), [onRotatePage]);
  const handleDragStart = useCallback((index: number) => {
    dragFromRef.current = index;
  }, []);
  const handleDragOver = useCallback((e: React.DragEvent) => e.preventDefault(), []);
  const handleDrop = useCallback(
    (index: number) => {
      const from = dragFromRef.current;
      if (from !== null && from !== index) onReorderPages(from, index);
      dragFromRef.current = null;
    },
    [onReorderPages],
  );

  return (
    <aside
      aria-label="Document pages"
      className="hidden w-52 shrink-0 flex-col border-r border-[var(--rule)] bg-[var(--paper-raised)]/85 md:flex"
    >
      <div className="flex items-center justify-between border-b border-[var(--rule)] px-3.5 py-2.5">
        <span className="text-xs font-medium text-[var(--text-muted)]">
          Pages ({String(pages.length).padStart(2, '0')})
        </span>
        {selectedPageKeys.size > 0 && (
          <span className="rounded bg-[var(--cobalt)] px-1.5 py-0.5 font-mono-ui text-[11px] font-medium text-[var(--cobalt-fg)]">
            {selectedPageKeys.size} sel
          </span>
        )}
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {pages.map((pageRef, index) => {
          const src = sources[pageRef.sourceId];
          const srcRot = src?.pageRotations[pageRef.sourcePageIndex] ?? 0;
          return (
            <ThumbnailItem
              key={pageRef.key}
              pageRef={pageRef}
              index={index}
              sourceRotation={srcRot}
              pdfDoc={pdfDocs[pageRef.sourceId]}
              active={activePageKey === pageRef.key}
              selected={selectedPageKeys.has(pageRef.key)}
              canDelete={pages.length > 1}
              onToggleSelect={onTogglePageSelect}
              onClick={handleClick}
              onRotate={handleRotate}
              onDelete={onDeletePage}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
            />
          );
        })}
      </div>

      {/* Single authoritative Merge PDF action */}
      <div className="border-t border-[var(--rule)] p-2.5">
        <button
          type="button"
          aria-label="Add PDF or image files"
          onClick={onAddMorePdfs}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[4px] border border-dashed border-[var(--rule-strong)] bg-[var(--paper)] py-2 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--ink)] hover:bg-[var(--paper-raised)]"
        >
          <FilePlus2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          Add PDF or images
        </button>
      </div>
    </aside>
  );
};
