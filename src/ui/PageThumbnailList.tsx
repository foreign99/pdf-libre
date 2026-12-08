import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ArrowDown, ArrowUp, GripVertical, RotateCw, Trash2 } from 'lucide-react';
import type { PageRef, QuarterTurn, Source, SourceId } from '../state/doc-state';
import { normalizeQuarterTurn } from '../geometry';
import { RENDER_ANNOTATION_MODE } from '../render/pdfjs';
import { useNearViewport } from '../render/use-near-viewport';

const THUMB_WIDTH = 128;
const THUMB_ROOT_MARGIN = '400px 0px';
const THUMB_PLACEHOLDER = { width: THUMB_WIDTH, height: Math.round((THUMB_WIDTH * 792) / 612) };

/** Which control inside a thumbnail keeps focus after a keyboard or button move. */
type FocusKind = 'jump' | 'up' | 'down';

const ACTION_BUTTON =
  'flex size-7 cursor-pointer items-center justify-center rounded-[3px] text-[var(--text-muted)] disabled:cursor-not-allowed disabled:text-[var(--text-disabled)] [@media(pointer:coarse)]:size-10';

export interface PageThumbnailListProps {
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
  /** Runs after a thumbnail is chosen; the mobile sheet uses it to close itself. */
  onAfterActivate?: () => void;
  /** Classes for the list container, which is (or sits inside) the scroll root. */
  className?: string;
}

interface ThumbnailItemProps {
  pageRef: PageRef;
  index: number;
  sourceRotation: QuarterTurn;
  pdfDoc: PDFDocumentProxy | undefined;
  active: boolean;
  selected: boolean;
  canDelete: boolean;
  isLast: boolean;
  onToggleSelect: (key: string) => void;
  onClick: (key: string) => void;
  onRotate: (key: string) => void;
  onDelete: (key: string) => void;
  onMove: (index: number, delta: -1 | 1, kind: FocusKind) => void;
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
  isLast,
  onToggleSelect,
  onClick,
  onRotate,
  onDelete,
  onMove,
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
  const isFirst = index === 0;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const delta = e.key === 'ArrowUp' ? -1 : 1;
    if ((delta === -1 && isFirst) || (delta === 1 && isLast)) return;
    const kind = (e.target as HTMLElement).dataset.focusKind as FocusKind | undefined;
    onMove(index, delta, kind ?? 'jump');
  };

  return (
    // The key handler only adds a shortcut to the focusable controls inside.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      data-thumb-key={pageRef.key}
      draggable
      onDragStart={() => onDragStart(index)}
      onDragOver={onDragOver}
      onDrop={() => onDrop(index)}
      onKeyDown={handleKeyDown}
      className={`group relative flex flex-col items-center rounded-lg border p-2 transition-colors ${
        active
          ? 'border-[var(--cobalt-ink)] bg-[var(--cobalt-tint)]'
          : selected
            ? 'border-[var(--forest)] bg-[var(--forest-tint)]'
            : 'border-transparent hover:border-[var(--rule-strong)] hover:bg-[var(--paper)]'
      }`}
    >
      {/* Top row: drag handle + select checkbox + actions */}
      <div className="mb-1.5 flex w-full flex-wrap items-center justify-between px-0.5">
        <div className="flex items-center gap-1">
          <GripVertical
            aria-hidden="true"
            className="h-3.5 w-3.5 cursor-grab text-[var(--text-faint)]"
          />
          <label
            title="Select page for split/extract"
            className="flex size-7 cursor-pointer items-center justify-center [@media(pointer:coarse)]:size-10"
          >
            <input
              type="checkbox"
              aria-label={`Select page ${index + 1} for export`}
              checked={selected}
              onChange={() => onToggleSelect(pageRef.key)}
              className="h-3.5 w-3.5 cursor-pointer accent-[var(--cobalt)] [@media(pointer:coarse)]:size-5"
            />
          </label>
        </div>

        <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(pointer:coarse)]:opacity-100">
          <button
            type="button"
            data-focus-kind="up"
            aria-label={`Move page ${index + 1} up`}
            title="Move page up (Alt+Up)"
            disabled={isFirst}
            onClick={() => onMove(index, -1, 'up')}
            className={`${ACTION_BUTTON} hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]`}
          >
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-focus-kind="down"
            aria-label={`Move page ${index + 1} down`}
            title="Move page down (Alt+Down)"
            disabled={isLast}
            onClick={() => onMove(index, 1, 'down')}
            className={`${ACTION_BUTTON} hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]`}
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Rotate page ${index + 1} clockwise`}
            title="Rotate 90° clockwise"
            onClick={(e) => {
              e.stopPropagation();
              onRotate(pageRef.key);
            }}
            className={`${ACTION_BUTTON} hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]`}
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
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
              className={`${ACTION_BUTTON} hover:bg-[var(--vermilion)]/12 hover:text-[var(--vermilion)]`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Thumbnail canvas */}
      <button
        ref={jumpRef}
        type="button"
        data-focus-kind="jump"
        aria-label={`Jump to page ${index + 1}`}
        aria-current={active ? 'page' : undefined}
        onClick={() => onClick(pageRef.key)}
        className="cursor-pointer overflow-hidden rounded-[2px] border border-[var(--rule)] bg-[var(--page-surface)] [color-scheme:light] shadow-[0_1px_3px_oklch(13%_0_0_/_0.08)]"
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
          className={`font-mono-ui text-xs ${
            active ? 'font-medium text-[var(--ink)]' : 'text-[var(--text-faint)]'
          }`}
        >
          {pageNumLabel}
        </span>
      </div>
    </div>
  );
});

/** Pick the control that should hold focus after a move; the clicked button may now be disabled. */
function pickFocusTarget(item: HTMLElement, kind: FocusKind): HTMLElement | null {
  const wanted = item.querySelector<HTMLButtonElement>(`[data-focus-kind="${kind}"]`);
  if (wanted && !wanted.disabled) return wanted;
  const other = kind === 'up' ? 'down' : 'up';
  const fallback = item.querySelector<HTMLButtonElement>(`[data-focus-kind="${other}"]`);
  if (fallback && !fallback.disabled) return fallback;
  return item.querySelector<HTMLElement>('[data-focus-kind="jump"]');
}

/** Thumbnail list shared by the desktop sidebar and the mobile pages sheet. */
export const PageThumbnailList: React.FC<PageThumbnailListProps> = ({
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
  onAfterActivate,
  className,
}) => {
  // Refs, not state: starting a drag or a move must not re-render every thumbnail.
  const dragFromRef = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<{ key: string; kind: FocusKind } | null>(null);
  const pagesRef = useRef(pages);
  const [announcement, setAnnouncement] = useState('');

  useLayoutEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  // Re-focus after the reorder lands: moving a focused DOM node can drop focus.
  useLayoutEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    const items = listRef.current?.querySelectorAll<HTMLElement>('[data-thumb-key]');
    const item = items && [...items].find((el) => el.dataset.thumbKey === pending.key);
    if (item) pickFocusTarget(item, pending.kind)?.focus();
  }, [pages]);

  const handleClick = useCallback(
    (key: string) => {
      onActivatePage(key);
      document.getElementById(`page-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onAfterActivate?.();
    },
    [onActivatePage, onAfterActivate],
  );
  const handleRotate = useCallback((key: string) => onRotatePage(key, 90), [onRotatePage]);
  const handleMove = useCallback(
    (index: number, delta: -1 | 1, kind: FocusKind) => {
      const target = index + delta;
      const moved = pagesRef.current[index];
      if (!moved || target < 0 || target >= pagesRef.current.length) return;
      pendingFocusRef.current = { key: moved.key, kind };
      onReorderPages(index, target);
      // Alternate a trailing space so repeating the same move is re-announced.
      setAnnouncement((prev) =>
        `Page ${index + 1} moved to position ${target + 1}${prev.endsWith(' ') ? '' : ' '}`,
      );
    },
    [onReorderPages],
  );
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
    <>
      <div ref={listRef} className={className}>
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
              isLast={index === pages.length - 1}
              onToggleSelect={onTogglePageSelect}
              onClick={handleClick}
              onRotate={handleRotate}
              onDelete={onDeletePage}
              onMove={handleMove}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
            />
          );
        })}
      </div>
      <div aria-live="polite" role="status" className="sr-only">
        {announcement}
      </div>
    </>
  );
};
