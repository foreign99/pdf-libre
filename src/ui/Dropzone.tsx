import React, { useRef, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { ArrowRight, Upload } from 'lucide-react';
import { SPRING_FAST, SPRING_MAGNET } from './motion';

interface DropzoneProps {
  onFilesSelected: (files: FileList | File[]) => void;
  onLoadSample: () => void;
  loading: boolean;
  error: string | null;
}

export const Dropzone: React.FC<DropzoneProps> = ({
  onFilesSelected,
  onLoadSample,
  loading,
  error,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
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
          <span>Local · Offline Ready</span>
        </div>
      </header>

      {/* Editorial Hero & Dropzone */}
      <main className="mx-auto flex w-full max-w-[820px] flex-1 flex-col justify-center px-6 py-14">
        <div className="mb-9">
          <h1
            className="text-[clamp(2.25rem,4.6vw,3.35rem)] font-light leading-[1.06] tracking-[-0.025em] text-[var(--ink)]"
            style={{ textWrap: 'balance' }}
          >
            Fill, sign, and organize PDFs.
          </h1>
          <p
            className="mt-3.5 max-w-[48ch] text-[15px] leading-relaxed text-[var(--text-muted)]"
            style={{ textWrap: 'balance' }}
          >
            Runs entirely in your browser. Zero uploads, no accounts, MIT open source.
          </p>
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
            accept="application/pdf,.pdf"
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
                <span>{dragging ? 'Release to open PDF' : 'Drop one or more PDF files here'}</span>
              </div>
              <p className="mt-1.5 font-mono-label text-[10px] text-[var(--text-muted)]">
                Drop multiple files to merge · Owner-restricted forms supported
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={loading}
                onClick={() => inputRef.current?.click()}
                className="btn-tactile-ink group inline-flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-[4px] px-5 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>{loading ? 'Opening…' : 'Open PDF'}</span>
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
            <div className="font-mono-label text-[var(--text-faint)]">01 / Offline</div>
            <h2 className="mt-2 text-sm font-medium text-[var(--ink)]">Zero network uploads</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Turn off Wi-Fi and keep editing. Strict CSP headers block third-party requests.
            </p>
          </div>

          <div className="border-t border-[var(--rule)] py-6 sm:border-t-0 sm:px-6 sm:py-0">
            <div className="font-mono-label text-[var(--text-faint)]">02 / Forms &amp; Ink</div>
            <h2 className="mt-2 text-sm font-medium text-[var(--ink)]">Unicode &amp; signatures</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Fill AcroForms without character loss, type on flat scans, draw or type signatures.
            </p>
          </div>

          <div className="border-t border-[var(--rule)] pt-6 sm:border-t-0 sm:pt-0 sm:pl-6">
            <div className="font-mono-label text-[var(--text-faint)]">03 / Pages</div>
            <h2 className="mt-2 text-sm font-medium text-[var(--ink)]">Organize &amp; flatten</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Merge multiple PDFs, drag to reorder, rotate, delete, or extract selected pages.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
};
