import React, { useRef, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { ArrowRight, Upload } from 'lucide-react';
import { SPRING_FAST, SPRING_MAGNET } from './motion';

export type QuickIntent =
  | 'fill'
  | 'merge'
  | 'images-to-pdf'
  | 'compress'
  | 'pdf-to-images';

interface DropzoneProps {
  onFilesSelected: (files: FileList | File[]) => void;
  onLoadSample: () => void;
  onQuickIntent?: (intent: QuickIntent) => void;
  loading: boolean;
  error: string | null;
}

const QUICK_INTENTS: Array<{ id: QuickIntent; label: string }> = [
  { id: 'fill', label: 'Fill & Sign' },
  { id: 'merge', label: 'Merge & Organize' },
  { id: 'images-to-pdf', label: 'Images → PDF' },
  { id: 'compress', label: 'Compress PDF' },
  { id: 'pdf-to-images', label: 'PDF → Images' },
];

export const Dropzone: React.FC<DropzoneProps> = ({
  onFilesSelected,
  onLoadSample,
  onQuickIntent,
  loading,
  error,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const [dragging, setDragging] = useState(false);
  const reducedMotion = useReducedMotion();

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, SPRING_MAGNET);
  const y = useSpring(rawY, SPRING_MAGNET);

  const updateMagnet = (clientX: number, clientY: number, maxX: number, maxY: number) => {
    if (reducedMotion) return;
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / rect.height) * 2 - 1));
    rawX.set(nx * maxX);
    rawY.set(ny * maxY);
  };

  const resetMagnet = () => {
    rawX.set(0);
    rawY.set(0);
  };

  const handleIntentClick = (intent: QuickIntent) => {
    onQuickIntent?.(intent);
    if (intent === 'images-to-pdf') {
      imageInputRef.current?.click();
      return;
    }
    inputRef.current?.click();
  };

  return (
    <div className="flex min-h-screen flex-col">
      {/* Quiet Architectural Top Bar */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[var(--rule)] bg-[oklch(97.8%_0_0_/_0.92)] px-6 backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-[3px] bg-[var(--ink)] font-mono-ui text-[10px] font-medium text-white">
            PL
          </div>
          <span className="font-mono-label tracking-[0.18em] text-[var(--ink)]">
            PDF Libre
          </span>
        </div>

        <div className="flex items-center gap-2 font-mono-label text-[var(--text-muted)]">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-[var(--patina)]"
          />
          <span>100% In-Browser · Private</span>
        </div>
      </header>

      {/* Editorial Hero & Unified Dropzone */}
      <main className="mx-auto flex w-full max-w-[820px] flex-1 flex-col justify-center px-6 py-14">
        <div className="mb-7">
          <h1
            className="text-[clamp(2.2rem,4.4vw,3.2rem)] font-light leading-[1.06] tracking-[-0.025em] text-[var(--ink)]"
            style={{ textWrap: 'balance' }}
          >
            Fill, sign, convert, and compress PDFs.
          </h1>
          <p
            className="mt-3.5 max-w-[54ch] text-[15px] leading-relaxed text-[var(--text-muted)]"
            style={{ textWrap: 'balance' }}
          >
            Works right in your browser. Your files never leave your device — free, no accounts, MIT open source.
          </p>
        </div>

        {/* Quiet Quick-Intent Strip */}
        <div
          role="group"
          aria-label="Quick PDF workflows"
          className="mb-3.5 flex flex-wrap items-center gap-2"
        >
          {QUICK_INTENTS.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={loading}
              onClick={() => handleIntentClick(item.id)}
              className="btn-tactile-paper cursor-pointer rounded-full px-3 py-1 text-xs font-medium text-[var(--text)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Magnetic Hairline Dropzone Panel */}
        <motion.div
          ref={cardRef}
          style={reducedMotion ? undefined : { x, y }}
          animate={{ scale: dragging && !reducedMotion ? 1.012 : 1 }}
          transition={SPRING_FAST}
          onPointerMove={(e) => {
            if (!dragging) updateMagnet(e.clientX, e.clientY, 3.5, 2.5);
          }}
          onPointerLeave={() => {
            if (!dragging) resetMagnet();
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            dragDepthRef.current += 1;
            setDragging(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
            updateMagnet(e.clientX, e.clientY, 10, 7);
          }}
          onDragLeave={() => {
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) {
              setDragging(false);
              resetMagnet();
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            dragDepthRef.current = 0;
            setDragging(false);
            resetMagnet();
            if (e.dataTransfer.files?.length) {
              onFilesSelected(e.dataTransfer.files);
            }
          }}
          className={`rounded-[8px] border border-dashed px-8 py-11 transition-colors ${
            dragging
              ? 'border-[var(--patina-ink)] bg-[var(--patina-tint)] shadow-[var(--page-lift)]'
              : 'border-[var(--rule-strong)] bg-[var(--paper-raised)] hover:border-[var(--edge)]'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf,image/png,image/jpeg,.png,.jpg,.jpeg"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                onFilesSelected(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                onFilesSelected(e.target.files);
                e.target.value = '';
              }
            }}
          />

          <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--ink)]">
                <motion.span
                  animate={{ y: dragging && !reducedMotion ? -3 : 0 }}
                  transition={SPRING_FAST}
                  className="inline-flex"
                >
                  <Upload
                    className={`h-4 w-4 transition-colors ${
                      dragging ? 'text-[var(--patina-ink)]' : 'text-[var(--text-muted)]'
                    }`}
                  />
                </motion.span>
                <span>{dragging ? 'Release to open' : 'Drop PDFs or images here'}</span>
              </div>
              <p className="mt-1.5 font-mono-label text-[10px] text-[var(--text-muted)]">
                Merge multiple PDFs · Convert PNG/JPG to PDF · Owner-restricted forms supported
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={loading}
                onClick={() => inputRef.current?.click()}
                className="btn-tactile-ink group inline-flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-[4px] px-5 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>{loading ? 'Opening…' : 'Open PDF / Images'}</span>
                <ArrowRight className="h-4 w-4 text-[var(--gold)] transition-transform duration-200 group-hover:translate-x-0.5" />
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={onLoadSample}
                className="btn-tactile-paper inline-flex min-h-[40px] cursor-pointer items-center rounded-[4px] px-4 py-2 text-sm font-medium text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Try sample form
              </button>
            </div>
          </div>

          {error && (
            <div className="mt-5 rounded-[4px] border border-[var(--vermilion)]/30 bg-[var(--vermilion)]/8 px-3.5 py-2.5 text-xs text-[var(--vermilion)]">
              {error}
            </div>
          )}
        </motion.div>

        {/* Bare-Paper 3-Column Hairline Editorial Strip (Zero Bento Cards) */}
        <section
          aria-label="Core capabilities"
          className="mt-12 grid grid-cols-1 border-t border-[var(--rule)] pt-7 sm:grid-cols-3 sm:divide-x sm:divide-[var(--rule)]"
        >
          <div className="pb-6 sm:pr-6 sm:pb-0">
            <div className="font-mono-label text-[var(--text-faint)]">01 / Private</div>
            <h2 className="mt-2 text-sm font-medium text-[var(--ink)]">Files stay on your device</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Every edit, compression, and conversion runs inside your browser tab. Zero server uploads.
            </p>
          </div>

          <div className="border-t border-[var(--rule)] py-6 sm:border-t-0 sm:px-6 sm:py-0">
            <div className="font-mono-label text-[var(--text-faint)]">02 / Forms &amp; Convert</div>
            <h2 className="mt-2 text-sm font-medium text-[var(--ink)]">Fill, sign, and convert</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Fill Unicode AcroForms, stamp signatures, convert PNG/JPG to PDF, or export pages as images.
            </p>
          </div>

          <div className="border-t border-[var(--rule)] pt-6 sm:border-t-0 sm:pt-0 sm:pl-6">
            <div className="font-mono-label text-[var(--text-faint)]">03 / Compress &amp; Organize</div>
            <h2 className="mt-2 text-sm font-medium text-[var(--ink)]">Shrink, merge, and reorder</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Combine files, drag to reorder, rotate, split pages, and compress large PDFs for upload limits.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
};
