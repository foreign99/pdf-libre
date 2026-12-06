import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type {
  Overlay,
  QuarterTurn,
  SignatureAsset,
  ToolMode,
} from '../state/doc-state';
import {
  anchoredPdfRectToViewport,
  pdfPointToViewport,
  placementRotation,
  screenRotationDelta,
  viewportPointToPdf,
  viewportRectToPdfAnchored,
  type ViewportLike,
} from '../geometry';

interface OverlayLayerProps {
  overlays: Overlay[];
  signatures: Record<string, SignatureAsset>;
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

function usePngUrls(signatures: Record<string, SignatureAsset>): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    const next: Record<string, string> = {};
    const created: string[] = [];
    for (const asset of Object.values(signatures)) {
      if (asset.kind === 'png') {
        const copy = new Uint8Array(asset.bytes.byteLength);
        copy.set(asset.bytes);
        const url = URL.createObjectURL(new Blob([copy], { type: 'image/png' }));
        next[asset.id] = url;
        created.push(url);
      }
    }
    setUrls(next);
    return () => {
      for (const url of created) {
        URL.revokeObjectURL(url);
      }
    };
  }, [signatures]);

  return urls;
}

export const OverlayLayer: React.FC<OverlayLayerProps> = ({
  overlays,
  signatures,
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
  const pngUrls = usePngUrls(signatures);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);

  const handleBackgroundClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== containerRef.current) return;

    if (activeTool === 'select') {
      onSelectOverlay(null);
      setEditingTextId(null);
      return;
    }

    const bounds = containerRef.current.getBoundingClientRect();
    const vx = e.clientX - bounds.left;
    const vy = e.clientY - bounds.top;
    const rot = placementRotation(sourceRotation, extraRotation);

    if (activeTool === 'text') {
      const pdfPt = viewportPointToPdf(viewport, { x: vx, y: vy + textSize * viewport.scale * 0.4 });
      const id = `ov_${crypto.randomUUID().slice(0, 8)}`;
      onAddOverlay({
        id,
        kind: 'text',
        at: pdfPt,
        rotation: rot,
        text: 'Type here',
        size: textSize,
        color: inkColor,
      });
      onSelectOverlay(id);
      setEditingTextId(id);
      return;
    }

    if (activeTool === 'check' || activeTool === 'cross' || activeTool === 'dot') {
      const sizePt = Math.max(14, textSize + 2);
      const halfPx = (sizePt * viewport.scale) / 2;
      const pdfPt = viewportPointToPdf(viewport, { x: vx - halfPx, y: vy + halfPx });
      const id = `ov_${crypto.randomUUID().slice(0, 8)}`;
      onAddOverlay({
        id,
        kind: 'mark',
        at: pdfPt,
        rotation: rot,
        glyph: activeTool,
        size: sizePt,
        color: inkColor,
      });
      onSelectOverlay(id);
      return;
    }

    if (activeTool === 'signature') {
      if (!activeSignatureId || !signatures[activeSignatureId]) {
        onNeedSignature();
        return;
      }
      const asset = signatures[activeSignatureId];
      const aspect =
        asset.kind === 'png' && asset.height > 0 ? asset.width / asset.height : 3.2;
      const wPx = 180 * viewport.scale;
      const hPx = Math.max(36 * viewport.scale, wPx / Math.max(1.2, Math.min(5, aspect)));
      const pdfRect = viewportRectToPdfAnchored(viewport, {
        left: vx - wPx / 2,
        top: vy - hPx / 2,
        width: wPx,
        height: hPx,
      });
      const id = `ov_${crypto.randomUUID().slice(0, 8)}`;
      onAddOverlay({
        id,
        kind: 'signature',
        rect: pdfRect,
        rotation: rot,
        signatureId: activeSignatureId,
      });
      onSelectOverlay(id);
    }
  };

  const startDrag = (
    e: React.PointerEvent,
    overlay: Overlay,
    mode: 'move' | 'resize' = 'move',
  ) => {
    e.stopPropagation();
    onSelectOverlay(overlay.id);
    const startX = e.clientX;
    const startY = e.clientY;
    const initialOverlay = overlay;

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      if (mode === 'move') {
        if (initialOverlay.kind === 'text' || initialOverlay.kind === 'mark') {
          const origVp = pdfPointToViewport(viewport, initialOverlay.at);
          const nextPdf = viewportPointToPdf(viewport, {
            x: origVp.x + dx,
            y: origVp.y + dy,
          });
          onUpdateOverlay(overlay.id, (o) =>
            o.kind === 'text' || o.kind === 'mark' ? { ...o, at: nextPdf } : o,
          );
        } else if (initialOverlay.kind === 'signature') {
          const origVp = pdfPointToViewport(viewport, {
            x: initialOverlay.rect.x,
            y: initialOverlay.rect.y,
          });
          const nextAnchor = viewportPointToPdf(viewport, {
            x: origVp.x + dx,
            y: origVp.y + dy,
          });
          onUpdateOverlay(overlay.id, (o) =>
            o.kind === 'signature'
              ? { ...o, rect: { ...o.rect, x: nextAnchor.x, y: nextAnchor.y } }
              : o,
          );
        }
      } else if (mode === 'resize' && initialOverlay.kind === 'signature') {
        const aspect = initialOverlay.rect.w / Math.max(1, initialOverlay.rect.h);
        const nextW = Math.max(48, initialOverlay.rect.w + dx / viewport.scale);
        const nextH = Math.max(18, nextW / aspect);
        onUpdateOverlay(overlay.id, (o) =>
          o.kind === 'signature'
            ? { ...o, rect: { ...o.rect, w: nextW, h: nextH } }
            : o,
        );
      }
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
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
      onClick={handleBackgroundClick}
      className={`absolute inset-0 ${cursorClass}`}
      style={{ pointerEvents: activeTool === 'select' ? 'none' : 'auto' }}
    >
      {overlays.map((overlay) => {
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
                  style={{ fontSize: fontPx, color: overlay.color, lineHeight: 1.25 }}
                  className="min-w-[120px] resize bg-transparent outline-none"
                  rows={Math.max(1, overlay.text.split('\n').length)}
                />
              ) : (
                <div
                  style={{ fontSize: fontPx, color: overlay.color, lineHeight: 1.25 }}
                  className="cursor-move whitespace-pre select-none"
                >
                  {overlay.text || ' '}
                </div>
              )}
              {isSelected && (
                <button
                  type="button"
                  title="Delete text"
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
              <svg viewBox="0 0 24 24" className="h-full w-full" fill="none">
                {overlay.glyph === 'check' && (
                  <path
                    d="M3 13 L9.5 19.5 L21.5 4.5"
                    stroke={overlay.color}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {overlay.glyph === 'cross' && (
                  <path
                    d="M4 4 L20 20 M20 4 L4 20"
                    stroke={overlay.color}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                )}
                {overlay.glyph === 'dot' && (
                  <circle cx="12" cy="12" r="6" fill={overlay.color} />
                )}
              </svg>
              {isSelected && (
                <button
                  type="button"
                  title="Delete mark"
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
          const asset = signatures[overlay.signatureId];
          if (!asset) return null;
          const box = anchoredPdfRectToViewport(viewport, overlay.rect, overlay.rotation);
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
                className="flex h-full w-full items-center justify-center overflow-hidden"
                style={{
                  transform: rotDelta ? `rotate(${rotDelta}deg)` : undefined,
                }}
              >
                {asset.kind === 'png' && pngUrls[asset.id] ? (
                  <img
                    src={pngUrls[asset.id]}
                    alt={asset.label}
                    draggable={false}
                    className="h-full w-full object-contain select-none"
                  />
                ) : asset.kind === 'text' ? (
                  <span
                    className="font-signature whitespace-nowrap select-none"
                    style={{
                      color: asset.color,
                      fontSize: Math.max(12, box.height * 0.72),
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
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveOverlay(overlay.id);
                    }}
                    className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 text-white shadow hover:bg-red-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                  <div
                    title="Drag to resize"
                    onPointerDown={(e) => startDrag(e, overlay, 'resize')}
                    className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border-2 border-white bg-zinc-900 shadow"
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
