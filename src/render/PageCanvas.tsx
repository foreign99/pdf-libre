import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, PageViewport } from 'pdfjs-dist';
import type {
  FieldInfo,
  FieldValue,
  Overlay,
  PageRef,
  QuarterTurn,
  SignatureAsset,
  ToolMode,
} from '../state/doc-state';
import { normalizeQuarterTurn } from '../geometry';
import { PdfTextLayer, RENDER_ANNOTATION_MODE } from './pdfjs';
import { computeSegmentViewportRect, type SearchMatch } from './pdf-search';
import { FieldInputs } from './FieldInputs';
import { OverlayLayer } from './OverlayLayer';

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
  onFieldChange: (fieldName: string, value: FieldValue) => void;
  onAddOverlay: (overlay: Overlay) => void;
  onUpdateOverlay: (id: string, updater: (o: Overlay) => Overlay) => void;
  onRemoveOverlay: (id: string) => void;
  onNeedSignature: () => void;
}

export const PageCanvas: React.FC<PageCanvasProps> = ({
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
  onFieldChange,
  onAddOverlay,
  onUpdateOverlay,
  onRemoveOverlay,
  onNeedSignature,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<PageViewport | null>(null);

  const totalRotation = normalizeQuarterTurn(sourceRotation + pageRef.extraRotation);

  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let textLayer: InstanceType<typeof PdfTextLayer> | null = null;

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageRef.sourcePageIndex + 1);
        if (cancelled) return;

        const vp = page.getViewport({ scale, rotation: totalRotation });
        setViewport(vp);

        const canvas = canvasRef.current;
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
        const textContainer = textLayerRef.current;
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
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
      textLayerRef.current?.replaceChildren();
    };
  }, [pdfDoc, pageRef.sourcePageIndex, scale, totalRotation]);

  return (
    <div
      id={`page-${pageRef.key}`}
      data-page-key={pageRef.key}
      className="relative mx-auto mb-8 flex flex-col items-center"
    >
      <div
        className="page-lift relative overflow-hidden rounded-[2px] border border-[oklch(13%_0_0_/_0.09)] bg-white"
        style={{
          width: viewport ? viewport.width : 612 * scale,
          height: viewport ? viewport.height : 792 * scale,
        }}
      >
        <canvas ref={canvasRef} className="block" />
        {viewport && searchMatches && searchMatches.length > 0 && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5]">
            {searchMatches.map((match) => {
              const isActive = match.id === activeSearchMatchId;
              return match.segments.map((seg, segIdx) => {
                const rect = computeSegmentViewportRect(seg, viewport);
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
                        : 'rounded-[2px] bg-amber-300/55'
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
        {viewport && (
          <>
            <FieldInputs
              fields={fields}
              sourcePageIndex={pageRef.sourcePageIndex}
              viewport={viewport}
              values={fieldValues}
              interactive={activeTool === 'select'}
              onChange={onFieldChange}
            />
            <OverlayLayer
              overlays={pageRef.overlays}
              signatures={signatures}
              pngUrls={pngUrls}
              viewport={viewport}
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
      <div className="mt-2.5 font-mono-label text-[10px] text-[var(--text-faint)]">
        Page {String(pageNumber).padStart(2, '0')}
      </div>
    </div>
  );
};
