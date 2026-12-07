import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type {
  Overlay,
  QuarterTurn,
  SignatureAsset,
  ToolMode,
} from '../state/doc-state';
import {
  MARK_GLYPHS,
  TEXT_LINE_HEIGHT_RATIO,
  anchoredPdfRectToViewport,
  computeTextSignatureFontSize,
  createOverlayAtViewportPoint,
  createRedactOverlayFromViewportRect,
  pdfPointToViewport,
  resizeRedactOverlayByViewportDelta,
  resizeSignatureOverlayByViewportDelta,
  screenRotationDelta,
  translateOverlayByViewportDelta,
  type ViewportLike,
  type ViewportRect,
} from '../geometry';

interface OverlayLayerProps {
  overlays: Overlay[];
  signatures: Record<string, SignatureAsset>;
  pngUrls?: Record<string, string>;
  viewport: ViewportLike;
  sourceRotation: QuarterTurn;
  extraRotation: QuarterTurn;
  currentPageRotation: QuarterTurn;
  activeTool: ToolMode;
  activeSignatureId: string | null;
  inkColor: string;
  textSize: number;
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string | null) => void;
  onAddOverlay: (overlay: Overlay) => void;
  onUpdateOverlay: (id: string, updater: (o: Overlay) => Overlay) => void;
  onRemoveOverlay: (id: string) => void;
  onNeedSignature: () => void;
}

/**
 * Uses caller-supplied document-level `pngUrls` when provided; otherwise lazily creates
 * Blob URLs ONLY for PNG signatures actually referenced by overlays on this page.
 */
function useResolvedPngUrls(
  externalPngUrls: Record<string, string> | undefined,
  overlays: Overlay[],
  signatures: Record<string, SignatureAsset>,
): Record<string, string> {
  const cacheRef = useRef<Map<string, { bytes: Uint8Array; url: string }>>(new Map());
  const [localUrls, setLocalUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    const cache = cacheRef.current;

    if (externalPngUrls !== undefined) {
      if (cache.size > 0) {
        for (const entry of cache.values()) {
          URL.revokeObjectURL(entry.url);
        }
        cache.clear();
        setLocalUrls({});
      }
      return;
    }

    const neededIds = new Set<string>();
    for (const overlay of overlays) {
      if (overlay.kind !== 'signature') continue;
      const asset = Object.hasOwn(signatures, overlay.signatureId)
        ? signatures[overlay.signatureId]
        : undefined;
      if (asset?.kind === 'png') {
        neededIds.add(asset.id);
      }
    }

    let changed = false;
    for (const [id, entry] of cache.entries()) {
      const asset = Object.hasOwn(signatures, id) ? signatures[id] : undefined;
      if (!neededIds.has(id) || asset?.kind !== 'png' || asset.bytes !== entry.bytes) {
        URL.revokeObjectURL(entry.url);
        cache.delete(id);
        changed = true;
      }
    }

    for (const id of neededIds) {
      if (cache.has(id)) continue;
      const asset = signatures[id];
      if (asset?.kind !== 'png') continue;
      const copy = new Uint8Array(asset.bytes.byteLength);
      copy.set(asset.bytes);
      const url = URL.createObjectURL(new Blob([copy], { type: 'image/png' }));
      cache.set(id, { bytes: asset.bytes, url });
      changed = true;
    }

    if (changed) {
      const next: Record<string, string> = {};
      for (const [id, entry] of cache.entries()) {
        next[id] = entry.url;
      }
      setLocalUrls(next);
    }
  }, [externalPngUrls, overlays, signatures]);

  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      for (const entry of cache.values()) {
        URL.revokeObjectURL(entry.url);
      }
      cache.clear();
    };
  }, []);

  return externalPngUrls ?? localUrls;
}

function resizeHandlePositionClass(rotDelta: QuarterTurn): string {
  if (rotDelta === 90) return '-bottom-1.5 -left-1.5 cursor-nesw-resize';
  if (rotDelta === 180) return '-top-1.5 -left-1.5 cursor-nwse-resize';
  if (rotDelta === 270) return '-top-1.5 -right-1.5 cursor-nesw-resize';
  return '-bottom-1.5 -right-1.5 cursor-nwse-resize';
}

export const OverlayLayer: React.FC<OverlayLayerProps> = ({
  overlays,
  signatures,
  pngUrls: externalPngUrls,
  viewport,
  sourceRotation,
  extraRotation,
  currentPageRotation,
  activeTool,
  activeSignatureId,
  inkColor,
  textSize,
  selectedOverlayId,
  onSelectOverlay,
  onAddOverlay,
  onUpdateOverlay,
  onRemoveOverlay,
  onNeedSignature,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const skipNextClickRef = useRef(false);
  const pngUrls = useResolvedPngUrls(externalPngUrls, overlays, signatures);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [draftOverlay, setDraftOverlay] = useState<Overlay | null>(null);
  const [draftRedactBox, setDraftRedactBox] = useState<ViewportRect | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const handleBackgroundPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool !== 'redact' || e.button !== 0 || e.target !== containerRef.current) return;
    e.preventDefault();
    dragCleanupRef.current?.();
    onSelectOverlay(null);

    const bounds = containerRef.current.getBoundingClientRect();
    const startX = e.clientX - bounds.left;
    const startY = e.clientY - bounds.top;
    let currentRect: ViewportRect = { left: startX, top: startY, width: 0, height: 0 };
    let moved = false;

    const handleMove = (ev: PointerEvent) => {
      const curX = Math.max(0, Math.min(bounds.width, ev.clientX - bounds.left));
      const curY = Math.max(0, Math.min(bounds.height, ev.clientY - bounds.top));
      const width = Math.abs(curX - startX);
      const height = Math.abs(curY - startY);
      if (width >= 6 || height >= 6) moved = true;
      currentRect = {
        left: Math.min(startX, curX),
        top: Math.min(startY, curY),
        width,
        height,
      };
      if (moved) setDraftRedactBox(currentRect);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };

    const handleCancel = () => {
      cleanup();
      setDraftRedactBox(null);
    };

    const handleUp = () => {
      cleanup();
      setDraftRedactBox(null);
      if (!moved) return;
      skipNextClickRef.current = true;
      requestAnimationFrame(() => {
        skipNextClickRef.current = false;
      });
      const id = `ov_${crypto.randomUUID().slice(0, 8)}`;
      const created = createRedactOverlayFromViewportRect({
        id,
        rect: currentRect,
        viewport,
        sourceRotation,
        extraRotation,
      });
      onAddOverlay(created);
      onSelectOverlay(created.id);
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
  };

  const handleBackgroundClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (skipNextClickRef.current) {
      skipNextClickRef.current = false;
      return;
    }
    if (e.target !== containerRef.current) return;

    if (activeTool === 'select') {
      onSelectOverlay(null);
      setEditingTextId(null);
      return;
    }

    const activeSignature =
      activeSignatureId && Object.hasOwn(signatures, activeSignatureId)
        ? signatures[activeSignatureId]
        : undefined;

    if (activeTool === 'signature' && !activeSignature) {
      onNeedSignature();
      return;
    }

    const bounds = containerRef.current.getBoundingClientRect();
    const id = `ov_${crypto.randomUUID().slice(0, 8)}`;
    const created = createOverlayAtViewportPoint({
      id,
      tool: activeTool,
      point: { x: e.clientX - bounds.left, y: e.clientY - bounds.top },
      viewport,
      sourceRotation,
      extraRotation,
      inkColor,
      textSize,
      signatureAsset: activeSignature,
    });

    if (!created) return;
    onAddOverlay(created);
    onSelectOverlay(created.id);
    if (created.kind === 'text') {
      setEditingTextId(created.id);
    }
  };

  const startDrag = (
    e: React.PointerEvent,
    overlay: Overlay,
    mode: 'move' | 'resize' = 'move',
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragCleanupRef.current?.();
    onSelectOverlay(overlay.id);

    const startX = e.clientX;
    const startY = e.clientY;
    const initialOverlay = overlay;
    const initialAspect =
      initialOverlay.kind === 'signature'
        ? initialOverlay.rect.w / Math.max(1, initialOverlay.rect.h)
        : 1;

    let latestDraft: Overlay | null = null;
    let finalDx = 0;
    let finalDy = 0;

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      finalDx = dx;
      finalDy = dy;

      if (mode === 'move') {
        latestDraft = translateOverlayByViewportDelta(
          initialOverlay,
          dx,
          dy,
          viewport,
        );
        setDraftOverlay(latestDraft);
      } else if (mode === 'resize' && initialOverlay.kind === 'signature') {
        latestDraft = resizeSignatureOverlayByViewportDelta(
          initialOverlay,
          dx,
          dy,
          viewport,
          currentPageRotation,
          initialAspect,
        );
        setDraftOverlay(latestDraft);
      } else if (mode === 'resize' && initialOverlay.kind === 'redact') {
        latestDraft = resizeRedactOverlayByViewportDelta(
          initialOverlay,
          dx,
          dy,
          viewport,
          currentPageRotation,
        );
        setDraftOverlay(latestDraft);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };

    const handleCancel = () => {
      cleanup();
      setDraftOverlay(null);
    };

    const handleUp = () => {
      cleanup();
      const committed = latestDraft;
      setDraftOverlay(null);
      if (!committed || (finalDx === 0 && finalDy === 0)) return;

      onUpdateOverlay(initialOverlay.id, (current) => {
        if (
          (current.kind === 'text' && committed.kind === 'text') ||
          (current.kind === 'mark' && committed.kind === 'mark')
        ) {
          return { ...current, at: committed.at };
        }
        if (
          (current.kind === 'signature' && committed.kind === 'signature') ||
          (current.kind === 'redact' && committed.kind === 'redact')
        ) {
          return { ...current, rect: committed.rect };
        }
        return current;
      });
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
  };

  const cursorClass =
    activeTool === 'select'
      ? 'cursor-default'
      : activeTool === 'text'
        ? 'cursor-text'
        : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      onPointerDown={handleBackgroundPointerDown}
      onClick={handleBackgroundClick}
      className={`absolute inset-0 z-30 ${cursorClass}`}
      style={{ pointerEvents: activeTool === 'select' ? 'none' : 'auto' }}
    >
      {draftRedactBox && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: draftRedactBox.left,
            top: draftRedactBox.top,
            width: draftRedactBox.width,
            height: draftRedactBox.height,
            pointerEvents: 'none',
          }}
          className="border-2 border-dashed border-[var(--vermilion)] bg-zinc-950/75"
        />
      )}
      {overlays.map((baseOverlay) => {
        const overlay =
          draftOverlay && draftOverlay.id === baseOverlay.id ? draftOverlay : baseOverlay;
        const isSelected = overlay.id === selectedOverlayId;
        const rotDelta = screenRotationDelta(currentPageRotation, overlay.rotation);

        if (overlay.kind === 'text') {
          const vp = pdfPointToViewport(viewport, overlay.at);
          const fontPx = overlay.size * viewport.scale;
          const isEditing = editingTextId === overlay.id;
          return (
            <div
              key={overlay.id}
              onPointerDown={(e) => {
                if (!isEditing) startDrag(e, overlay, 'move');
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelectOverlay(overlay.id);
                setEditingTextId(overlay.id);
              }}
              style={{
                position: 'absolute',
                left: vp.x,
                top: vp.y - fontPx,
                transform: rotDelta ? `rotate(${rotDelta}deg)` : undefined,
                transformOrigin: 'left bottom',
                pointerEvents: 'auto',
              }}
              className={`group rounded px-1 py-0.5 transition-shadow ${
                isSelected
                  ? 'ring-2 ring-zinc-900 bg-white/85 shadow-sm'
                  : 'hover:ring-1 hover:ring-zinc-400'
              }`}
            >
              {isEditing ? (
                <textarea
                  autoFocus
                  aria-label="Overlay text"
                  value={overlay.text}
                  onChange={(e) =>
                    onUpdateOverlay(overlay.id, (o) =>
                      o.kind === 'text' ? { ...o, text: e.target.value } : o,
                    )
                  }
                  onBlur={() => setEditingTextId(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setEditingTextId(null);
                  }}
                  style={{
                    fontSize: fontPx,
                    color: overlay.color,
                    lineHeight: TEXT_LINE_HEIGHT_RATIO,
                  }}
                  className="min-w-[120px] resize bg-transparent outline-none"
                  rows={Math.max(1, overlay.text.split('\n').length)}
                />
              ) : (
                <div
                  style={{
                    fontSize: fontPx,
                    color: overlay.color,
                    lineHeight: TEXT_LINE_HEIGHT_RATIO,
                  }}
                  className="cursor-move whitespace-pre select-none"
                >
                  {overlay.text || ' '}
                </div>
              )}
              {isSelected && (
                <button
                  type="button"
                  title="Delete text"
                  aria-label="Delete text"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveOverlay(overlay.id);
                  }}
                  className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 text-white shadow hover:bg-red-600"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        }

        if (overlay.kind === 'mark') {
          const vp = pdfPointToViewport(viewport, overlay.at);
          const sizePx = overlay.size * viewport.scale;
          const desc = MARK_GLYPHS[overlay.glyph];
          return (
            <div
              key={overlay.id}
              onPointerDown={(e) => startDrag(e, overlay, 'move')}
              style={{
                position: 'absolute',
                left: vp.x,
                top: vp.y - sizePx,
                width: sizePx,
                height: sizePx,
                transform: rotDelta ? `rotate(${rotDelta}deg)` : undefined,
                transformOrigin: 'left bottom',
                pointerEvents: 'auto',
              }}
              className={`group cursor-move rounded ${
                isSelected ? 'ring-2 ring-zinc-900 bg-white/50' : 'hover:ring-1 hover:ring-zinc-400'
              }`}
            >
              <svg viewBox="0 0 1 1" className="h-full w-full" fill="none" aria-hidden="true">
                {desc.kind === 'polylines' ? (
                  desc.polylines.map((polyline, idx) => (
                    <polyline
                      key={idx}
                      points={polyline.map(([x, y]) => `${x},${1 - y}`).join(' ')}
                      stroke={overlay.color}
                      strokeWidth={Math.max(
                        desc.minStrokePt / Math.max(1, overlay.size),
                        desc.strokeWidthRatio,
                      )}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))
                ) : (
                  <circle cx={desc.cx} cy={1 - desc.cy} r={desc.r} fill={overlay.color} />
                )}
              </svg>
              {isSelected && (
                <button
                  type="button"
                  title="Delete mark"
                  aria-label="Delete mark"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveOverlay(overlay.id);
                  }}
                  className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 text-white shadow hover:bg-red-600"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        }

        if (overlay.kind === 'signature') {
          const asset = Object.hasOwn(signatures, overlay.signatureId)
            ? signatures[overlay.signatureId]
            : undefined;
          if (!asset) return null;
          const box = anchoredPdfRectToViewport(viewport, overlay.rect, overlay.rotation);
          const pngUrl = Object.hasOwn(pngUrls, asset.id) ? pngUrls[asset.id] : undefined;
          const isQuarterTurnSwapped = rotDelta === 90 || rotDelta === 270;
          const innerStyle: React.CSSProperties = isQuarterTurnSwapped
            ? {
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: overlay.rect.w * viewport.scale,
                height: overlay.rect.h * viewport.scale,
                transform: `translate(-50%, -50%) rotate(${rotDelta}deg)`,
              }
            : {
                transform: rotDelta ? `rotate(${rotDelta}deg)` : undefined,
              };
          return (
            <div
              key={overlay.id}
              onPointerDown={(e) => startDrag(e, overlay, 'move')}
              style={{
                position: 'absolute',
                left: box.left,
                top: box.top,
                width: Math.max(24, box.width),
                height: Math.max(16, box.height),
                pointerEvents: 'auto',
              }}
              className={`group cursor-move rounded ${
                isSelected
                  ? 'ring-2 ring-zinc-900 bg-white/30'
                  : 'hover:ring-1 hover:ring-zinc-400'
              }`}
            >
              <div
                className={
                  isQuarterTurnSwapped
                    ? 'flex items-center justify-center overflow-hidden'
                    : 'flex h-full w-full items-center justify-center overflow-hidden'
                }
                style={innerStyle}
              >
                {asset.kind === 'png' && pngUrl ? (
                  <img
                    src={pngUrl}
                    alt={asset.label}
                    draggable={false}
                    className="h-full w-full object-contain select-none"
                  />
                ) : asset.kind === 'text' ? (
                  <span
                    className="font-signature whitespace-nowrap select-none"
                    style={{
                      color: asset.color,
                      fontSize: computeTextSignatureFontSize(overlay.rect.h) * viewport.scale,
                      lineHeight: 1,
                    }}
                  >
                    {asset.text}
                  </span>
                ) : null}
              </div>

              {isSelected && (
                <>
                  <button
                    type="button"
                    title="Delete signature"
                    aria-label="Delete signature"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveOverlay(overlay.id);
                    }}
                    className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 text-white shadow hover:bg-red-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Drag to resize"
                    aria-label="Resize signature"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => startDrag(e, overlay, 'resize')}
                    className={`absolute h-3.5 w-3.5 rounded-sm border-2 border-white bg-zinc-900 shadow ${resizeHandlePositionClass(rotDelta)}`}
                  />
                </>
              )}
            </div>
          );
        }

        if (overlay.kind === 'redact') {
          const box = anchoredPdfRectToViewport(viewport, overlay.rect, overlay.rotation);
          return (
            <div
              key={overlay.id}
              role="region"
              aria-label="Permanent redaction box"
              onPointerDown={(e) => startDrag(e, overlay, 'move')}
              style={{
                position: 'absolute',
                left: box.left,
                top: box.top,
                width: Math.max(12, box.width),
                height: Math.max(10, box.height),
                pointerEvents: 'auto',
              }}
              className={`group flex cursor-move items-center justify-center bg-zinc-950 transition-shadow ${
                isSelected
                  ? 'ring-2 ring-[var(--vermilion)] shadow-md'
                  : 'border border-dashed border-[var(--vermilion)]/85 hover:ring-1 hover:ring-[var(--vermilion)]'
              }`}
            >
              {box.width >= 56 && box.height >= 16 && (
                <span className="pointer-events-none select-none font-mono-label text-[8px] tracking-[0.14em] text-white/75 opacity-0 transition-opacity group-hover:opacity-100">
                  REDACT
                </span>
              )}
              {isSelected && (
                <>
                  <button
                    type="button"
                    title="Remove redaction"
                    aria-label="Remove redaction"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveOverlay(overlay.id);
                    }}
                    className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--vermilion)] text-white shadow hover:brightness-110"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Drag to resize redaction"
                    aria-label="Resize redaction"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => startDrag(e, overlay, 'resize')}
                    className={`absolute h-3.5 w-3.5 rounded-sm border-2 border-white bg-[var(--vermilion)] shadow ${resizeHandlePositionClass(rotDelta)}`}
                  />
                </>
              )}
            </div>
          );
        }

        return null;
      })}
    </div>
  );
};
