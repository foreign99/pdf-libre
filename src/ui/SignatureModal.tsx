import React, { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { PenTool, Trash2, Type, Upload } from 'lucide-react';
import type { SignatureAsset } from '../state/doc-state';
import { Modal } from './Modal';
import { SPRING_SNAP } from './motion';

interface SignatureModalProps {
  open: boolean;
  savedSignatures: SignatureAsset[];
  activeSignatureId: string | null;
  onClose: () => void;
  onCreateSignature: (asset: SignatureAsset, rememberOnDevice: boolean) => void;
  onSelectSignature: (id: string) => void;
  onDeleteSignature: (id: string) => void;
  onWipeSaved: () => void;
}

const SIG_COLORS = [
  { hex: '#111111', label: 'Black ink' },
  { hex: '#1d4ed8', label: 'Blue ink' },
  { hex: '#0f766e', label: 'Teal ink' },
];

export const SignatureModal: React.FC<SignatureModalProps> = ({
  open,
  savedSignatures,
  activeSignatureId,
  onClose,
  onCreateSignature,
  onSelectSignature,
  onDeleteSignature,
  onWipeSaved,
}) => {
  const titleId = useId();
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState('#111111');
  const [typedText, setTypedText] = useState('');
  const [remember, setRemember] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [hasDrawn, setHasDrawn] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!open || tab !== 'draw') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  }, [open, tab]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPtRef.current = getCanvasPoint(e);
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const pt = getCanvasPoint(e);

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const commitDrawn = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasDrawn) return;

    const ctx = canvas.getContext('2d')!;
    const { width, height } = canvas;
    const imgData = ctx.getImageData(0, 0, width, height).data;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (imgData[(y * width + x) * 4 + 3] > 10) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    const pad = 12;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.max(20, Math.min(width - sx, maxX - minX + pad * 2));
    const sh = Math.max(20, Math.min(height - sy, maxY - minY + pad * 2));

    const trimmed = document.createElement('canvas');
    trimmed.width = sw;
    trimmed.height = sh;
    trimmed.getContext('2d')!.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);

    const blob = await new Promise<Blob | null>((resolve) =>
      trimmed.toBlob(resolve, 'image/png'),
    );
    if (!blob) return;
    const bytes = new Uint8Array(await blob.arrayBuffer());

    const asset: SignatureAsset = {
      id: `sig_${crypto.randomUUID().slice(0, 8)}`,
      label: 'Drawn signature',
      kind: 'png',
      bytes,
      width: sw,
      height: sh,
      createdAt: Date.now(),
    };
    onCreateSignature(asset, remember);
    onClose();
  };

  const commitTyped = () => {
    const clean = typedText.trim();
    if (!clean) return;
    const asset: SignatureAsset = {
      id: `sig_${crypto.randomUUID().slice(0, 8)}`,
      label: clean,
      kind: 'text',
      text: clean,
      color: inkColor,
      createdAt: Date.now(),
    };
    onCreateSignature(asset, remember);
    onClose();
  };

  const handleFileUpload = async (file: File) => {
    setUploadError(null);
    if (file.type !== 'image/png' && file.type !== 'image/jpeg') {
      setUploadError('Only PNG and JPEG images are accepted (SVG is blocked for security).');
      return;
    }

    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 900;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));

      const offscreen = document.createElement('canvas');
      offscreen.width = w;
      offscreen.height = h;
      offscreen.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();

      const blob = await new Promise<Blob | null>((resolve) =>
        offscreen.toBlob(resolve, 'image/png'),
      );
      if (!blob) throw new Error('Failed to encode image.');
      const bytes = new Uint8Array(await blob.arrayBuffer());

      const asset: SignatureAsset = {
        id: `sig_${crypto.randomUUID().slice(0, 8)}`,
        label: file.name.replace(/\.[^.]+$/, ''),
        kind: 'png',
        bytes,
        width: w,
        height: h,
        createdAt: Date.now(),
      };
      onCreateSignature(asset, remember);
      onClose();
    } catch {
      setUploadError('Could not decode image file. Try a standard PNG or JPEG.');
    }
  };

  const footer = (
    <>
      <button
        type="button"
        onClick={onClose}
        className="cursor-pointer rounded-[4px] px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
      >
        Cancel
      </button>
      {tab === 'draw' && (
        <button
          type="button"
          disabled={!hasDrawn}
          onClick={() => void commitDrawn()}
          className="btn-tactile-ink cursor-pointer rounded-[4px] px-4 py-2 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-35"
        >
          Use Signature
        </button>
      )}
      {tab === 'type' && (
        <button
          type="button"
          disabled={!typedText.trim()}
          onClick={commitTyped}
          className="btn-tactile-ink cursor-pointer rounded-[4px] px-4 py-2 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-35"
        >
          Use Signature
        </button>
      )}
    </>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Signature"
      subtitle="Create or select a signature, then click anywhere on a page to stamp it."
      titleId={titleId}
      maxWidthClass="max-w-lg"
      footer={footer}
    >
      {/* Saved Signatures Shelf */}
      {savedSignatures.length > 0 && (
        <div className="border-b border-[var(--rule)] bg-[var(--paper)] px-5 py-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono-label text-[var(--text-muted)]">Saved</span>
            <button
              type="button"
              onClick={onWipeSaved}
              className="cursor-pointer text-[11px] font-medium text-[var(--vermilion)] hover:underline"
            >
              Wipe from device
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {savedSignatures.map((sig) => (
              <div
                key={sig.id}
                className={`group relative flex h-12 min-w-[110px] shrink-0 items-center justify-center rounded-[4px] border bg-[var(--paper-raised)] px-3 transition ${
                  activeSignatureId === sig.id
                    ? 'border-[var(--ink)] ring-1 ring-[var(--ink)]'
                    : 'border-[var(--rule-strong)] hover:border-[var(--edge)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectSignature(sig.id);
                    onClose();
                  }}
                  className="flex h-full w-full cursor-pointer items-center justify-center"
                >
                  {sig.kind === 'text' ? (
                    <span
                      className="font-signature truncate text-xl"
                      style={{ color: sig.color }}
                    >
                      {sig.text}
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-[var(--text)]">{sig.label}</span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${sig.label}`}
                  onClick={() => onDeleteSignature(sig.id)}
                  className="absolute -right-1.5 -top-1.5 hidden h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-[var(--ink)] text-white group-hover:flex group-focus-within:flex hover:bg-[var(--vermilion)]"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mode Tabs + Aligned Ink Swatches */}
      <div className="flex items-center justify-between border-b border-[var(--rule)] px-5">
        <div role="tablist" aria-label="Signature input method" className="flex gap-5">
          {(
            [
              ['draw', 'Draw', PenTool],
              ['type', 'Type', Type],
              ['upload', 'Upload PNG/JPG', Upload],
            ] as const
          ).map(([id, label, Icon]) => {
            const selected = tab === id;
            return (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={selected}
                onClick={() => setTab(id)}
                className={`relative inline-flex cursor-pointer items-center gap-1.5 py-3 text-xs font-medium transition-colors ${
                  selected
                    ? 'text-[var(--ink)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
                {selected && (
                  <motion.span
                    layoutId="signature-tab-indicator"
                    transition={SPRING_SNAP}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 -bottom-px h-[2px] bg-[var(--ink)]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {tab !== 'upload' && (
          <div role="radiogroup" aria-label="Signature ink color" className="flex items-center gap-0.5">
            {SIG_COLORS.map((c) => {
              const active = inkColor === c.hex;
              return (
                <button
                  key={c.hex}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => setInkColor(c.hex)}
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] transition hover:bg-[var(--paper-well)]"
                >
                  <span
                    className={`h-3.5 w-3.5 rounded-full transition ${
                      active ? 'ring-2 ring-[var(--ink)] ring-offset-2 ring-offset-[var(--paper-raised)]' : ''
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Body */}
      <div className="p-5">
        {tab === 'draw' && (
          <div>
            <div className="relative overflow-hidden rounded-[6px] border border-[var(--rule-strong)] bg-[var(--paper)]">
              <canvas
                ref={canvasRef}
                width={900}
                height={320}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="h-40 w-full cursor-crosshair touch-none"
              />
              {/* Paper baseline guide */}
              <div className="pointer-events-none absolute inset-x-6 bottom-8 flex items-center gap-2">
                <span className="font-mono-ui text-xs text-[var(--text-faint)]">×</span>
                <div className="h-px flex-1 bg-[var(--rule-strong)]" />
              </div>
              {!hasDrawn && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-4 text-xs text-[var(--text-faint)]">
                  Sign with mouse, trackpad, or touch
                </div>
              )}
            </div>
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={clearCanvas}
                className="cursor-pointer text-xs text-[var(--text-muted)] transition hover:text-[var(--ink)]"
              >
                Clear pad
              </button>
            </div>
          </div>
        )}

        {tab === 'type' && (
          <div className="space-y-3">
            <label htmlFor="typed-signature-input" className="sr-only">
              Type your signature
            </label>
            <input
              id="typed-signature-input"
              type="text"
              autoFocus
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder="Type your full name…"
              className="w-full rounded-[4px] border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--patina-ink)]"
            />
            <div className="flex h-28 items-center justify-center rounded-[6px] border border-[var(--rule)] bg-[var(--paper)] px-4">
              <span
                className="font-signature truncate text-4xl"
                style={{ color: inkColor }}
              >
                {typedText.trim() || 'Your Signature'}
              </span>
            </div>
          </div>
        )}

        {tab === 'upload' && (
          <div className="space-y-3">
            <label className="flex h-36 cursor-pointer flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--edge)] bg-[var(--paper)] text-center transition hover:border-[var(--ink)]">
              <Upload className="mb-2 h-5 w-5 text-[var(--text-muted)]" />
              <span className="text-xs font-medium text-[var(--ink)]">
                Choose a PNG or JPEG image
              </span>
              <span className="mt-1 font-mono-label text-[10px] text-[var(--text-muted)]">
                Re-encoded via canvas · SVG blocked
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileUpload(f);
                }}
              />
            </label>
            {uploadError && (
              <p className="text-xs text-[var(--vermilion)]">{uploadError}</p>
            )}
          </div>
        )}

        <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs text-[var(--text-muted)]">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-3.5 w-3.5 accent-[var(--ink)]"
          />
          Remember on this device (local IndexedDB only)
        </label>
      </div>
    </Modal>
  );
};
