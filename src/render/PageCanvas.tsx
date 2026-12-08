import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy, PageViewport } from 'pdfjs-dist';
import type {
  FieldInfo,
  FieldValue,
  Overlay,
  PageRef,
  QuarterTurn,
  SignatureAsset,
  SourceId,
  ToolMode,
} from '../state/doc-state';
import { normalizeQuarterTurn } from '../geometry';
import { PdfTextLayer, RENDER_ANNOTATION_MODE } from './pdfjs';
import { computeSegmentViewportRect, type SearchMatch } from './pdf-search';
import { FieldInputs } from './FieldInputs';
import { OverlayLayer } from './OverlayLayer';
import { useNearViewport } from './use-near-viewport';

const PAGE_ROOT_MARGIN = '100% 0px';
const DEFAULT_PAGE_SIZE = { width: 612, height: 792 };

/** Last measured page size at scale 1, per document, used to size unrendered placeholders. */
const lastPageSize = new WeakMap<object, { width: number; height: number }>();

interface PageCanvasProps {
  pageRef: PageRef;
  pageNumber: number;
  pdfDoc: PDFDocumentProxy | undefined;
  sourceRotation: QuarterTurn;
  fields: FieldInfo[];
  fieldValues: Record<string, FieldValue>;
  signatures: Record<string, SignatureAsset>;
  pngUrls?: Record<string, string>;
  searchMatches?: SearchMatch[];
  activeSearchMatchId?: string | null;
  scale: number;
  activeTool: ToolMode;
  activeSignatureId: string | null;
  inkColor: string;
  textSize: number;
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string | null) => void;
  onFieldChange: (sourceId: SourceId, fieldName: string, value: FieldValue) => void;
  onAddOverlay: (pageKey: string, overlay: Overlay) => void;
  onUpdateOverlay: (pageKey: string, id: string, updater: (o: Overlay) => Overlay) => void;
  onRemoveOverlay: (pageKey: string, id: string) => void;
  onNeedSignature: () => void;
}

const PageCanvasImpl: React.FC<PageCanvasProps> = ({
  pageRef,
  pageNumber,
  pdfDoc,
  sourceRotation,
  fields,
  fieldValues,
  signatures,
  pngUrls,
  searchMatches,
  activeSearchMatchId,
  scale,
  activeTool,
  activeSignatureId,
  inkColor,
  textSize,
  selectedOverlayId,
  onSelectOverlay,
  onFieldChange: onFieldChangeById,
  onAddOverlay: onAddOverlayByKey,
  onUpdateOverlay: onUpdateOverlayByKey,
  onRemoveOverlay: onRemoveOverlayByKey,
  onNeedSignature,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<PageViewport | null>(null);
  const [renderError, setRenderError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const near = useNearViewport(wrapperRef, { rootMargin: PAGE_ROOT_MARGIN });
  const lastScrolledMatch = useRef<string | null>(null);

  const totalRotation = normalizeQuarterTurn(sourceRotation + pageRef.extraRotation);

  const { key: pageKey, sourceId } = pageRef;
  const onFieldChange = useCallback(
    (fieldName: string, value: FieldValue) => onFieldChangeById(sourceId, fieldName, value),
    [onFieldChangeById, sourceId],
  );
  const onAddOverlay = useCallback(
    (overlay: Overlay) => onAddOverlayByKey(pageKey, overlay),
    [onAddOverlayByKey, pageKey],
  );
  const onUpdateOverlay = useCallback(
    (id: string, updater: (o: Overlay) => Overlay) => onUpdateOverlayByKey(pageKey, id, updater),
    [onUpdateOverlayByKey, pageKey],
  );
  const onRemoveOverlay = useCallback(
    (id: string) => onRemoveOverlayByKey(pageKey, id),
    [onRemoveOverlayByKey, pageKey],
  );

  useEffect(() => {
    if (!pdfDoc || !near) return;
    setRenderError(false);
    const canvas = canvasRef.current;
    const textContainer = textLayerRef.current;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let textLayer: InstanceType<typeof PdfTextLayer> | null = null;
    let pageProxy: { cleanup: () => unknown } | null = null;

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageRef.sourcePageIndex + 1);
        if (cancelled) return;
        pageProxy = page;

        const vp = page.getViewport({ scale, rotation: totalRotation });
        lastPageSize.set(pdfDoc, { width: vp.width / scale, height: vp.height / scale });
        setViewport(vp);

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
        if (cancelled) return;

        // Mount pdf.js TextLayer so users can select and copy text natively in Fill/Select mode.
        if (textContainer) {
          textContainer.replaceChildren();
          textContainer.style.setProperty('--total-scale-factor', String(vp.scale));
          const textContent = await page.getTextContent();
          if (cancelled) return;
          textLayer = new PdfTextLayer({
            textContentSource: textContent,
            container: textContainer,
            viewport: vp,
          });
          await textLayer.render();
        }
      } catch (err) {
        if (
          err instanceof Error &&
          err.name === 'RenderingCancelledException'
        ) {
          return;
        }
        if (!cancelled) setRenderError(true);
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
      textContainer?.replaceChildren();
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      pageProxy?.cleanup();
    };
  }, [pdfDoc, near, attempt, pageRef.sourcePageIndex, scale, totalRotation]);

  const matchesHere = searchMatches?.some((m) => m.id === activeSearchMatchId) ?? false;
  const activeId = matchesHere ? activeSearchMatchId : null;
  useEffect(() => {
    if (!activeId || !viewport || !near) return;
    if (lastScrolledMatch.current === activeId) return;
    const target = wrapperRef.current?.querySelector('[data-active-search-match="true"]');
    if (!target) return;
    lastScrolledMatch.current = activeId;
    target.scrollIntoView({ block: 'center', behavior: 'auto' });
  }, [activeId, viewport, near]);
  useEffect(() => {
    if (!activeId) lastScrolledMatch.current = null;
  }, [activeId]);

  // Layers use a viewport derived synchronously from the current scale and rotation, so they stay mounted
  // (keeping focus, an open editor and an in-progress nudge) while pdf.js re-renders the canvas.
  const layerViewport = useMemo(() => {
    if (!viewport) return null;
    if (viewport.scale === scale && viewport.rotation === totalRotation) return viewport;
    return viewport.clone({ scale, rotation: totalRotation });
  }, [viewport, scale, totalRotation]);
  const hasSelectedOverlay =
    selectedOverlayId !== null && pageRef.overlays.some((o) => o.id === selectedOverlayId);
  const showLayers = layerViewport !== null && (near || hasSelectedOverlay);

  const base = (pdfDoc && lastPageSize.get(pdfDoc)) ?? DEFAULT_PAGE_SIZE;
  const pageWidth = layerViewport ? layerViewport.width : base.width * scale;
  const pageHeight = layerViewport ? layerViewport.height : base.height * scale;

  return (
    <div
      ref={wrapperRef}
      id={`page-${pageRef.key}`}
      data-page-key={pageRef.key}
      data-page-measured={viewport ? 'true' : undefined}
      className="relative mx-auto mb-8 flex flex-col items-center"
    >
      <div
        className="page-lift relative overflow-hidden rounded-[2px] border border-[oklch(13%_0_0_/_0.09)] bg-[var(--page-surface)] [color-scheme:light]"
        style={{
          width: pageWidth,
          height: pageHeight,
        }}
      >
        <canvas ref={canvasRef} width={0} height={0} className="block" />
        {renderError && (
          <div
            role="alert"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-[var(--page-surface)]/90 text-sm text-[var(--text-muted)]"
          >
            <span>Couldn&apos;t render this page</span>
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="cursor-pointer rounded border border-[var(--rule-strong)] px-3 py-1 text-[var(--ink)] hover:bg-[var(--paper-muted)]"
            >
              Retry
            </button>
          </div>
        )}
        {layerViewport && searchMatches && searchMatches.length > 0 && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5]">
            {searchMatches.map((match) => {
              const isActive = match.id === activeSearchMatchId;
              return match.segments.map((seg, segIdx) => {
                const rect = computeSegmentViewportRect(seg, layerViewport);
                if (!rect) return null;
                return (
                  <div
                    key={`${match.id}:${segIdx}`}
                    data-active-search-match={isActive && segIdx === 0 ? 'true' : undefined}
                    style={{
                      position: 'absolute',
                      left: rect.left,
                      top: rect.top,
                      width: rect.width,
                      height: rect.height,
                    }}
                    className={
                      isActive
                        ? 'rounded-[2px] bg-[var(--cobalt)]/30 ring-2 ring-[var(--cobalt)]'
                        : 'rounded-[2px] bg-[var(--search-hit)]/55'
                    }
                  />
                );
              });
            })}
          </div>
        )}
        <div
          ref={textLayerRef}
          className="textLayer z-10"
          style={{
            pointerEvents: activeTool === 'select' ? 'auto' : 'none',
            userSelect: activeTool === 'select' ? 'text' : 'none',
          }}
        />
        {layerViewport && showLayers && (
          <>
            <FieldInputs
              fields={fields}
              sourcePageIndex={pageRef.sourcePageIndex}
              viewport={layerViewport}
              values={fieldValues}
              interactive={activeTool === 'select'}
              onChange={onFieldChange}
            />
            <OverlayLayer
              overlays={pageRef.overlays}
              signatures={signatures}
              pngUrls={pngUrls}
              viewport={layerViewport}
              sourceRotation={sourceRotation}
              extraRotation={pageRef.extraRotation}
              currentPageRotation={totalRotation}
              activeTool={activeTool}
              activeSignatureId={activeSignatureId}
              inkColor={inkColor}
              textSize={textSize}
              selectedOverlayId={selectedOverlayId}
              onSelectOverlay={onSelectOverlay}
              onAddOverlay={onAddOverlay}
              onUpdateOverlay={onUpdateOverlay}
              onRemoveOverlay={onRemoveOverlay}
              onNeedSignature={onNeedSignature}
            />
          </>
        )}
      </div>
      <div className="mt-2.5 font-mono-label text-[var(--text-faint)]">
        Page {String(pageNumber).padStart(2, '0')}
      </div>
    </div>
  );
};

export const PageCanvas = memo(PageCanvasImpl);
