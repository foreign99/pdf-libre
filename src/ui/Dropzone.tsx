import React, { useRef, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { Moon, Sun, Upload } from 'lucide-react';
import { HalftoneField } from './HalftoneField';
import { HeroDeck, type WorkflowIndex } from './HeroDeck';
import { SPRING_FAST, SPRING_MAGNET, SPRING_SNAP } from './motion';

export type QuickIntent =
  | 'fill'
  | 'sign'
  | 'merge'
  | 'images-to-pdf'
  | 'compress'
  | 'pdf-to-images';

interface DropzoneProps {
  onFilesSelected: (files: FileList | File[]) => void;
  onLoadSample: () => void;
  onQuickIntent?: (intent: QuickIntent) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenCommandMenu: () => void;
  loading: boolean;
  error: string | null;
}

const WORKFLOWS: Array<{
  idx: WorkflowIndex;
  label: string;
  intent: QuickIntent;
  headline: string;
  sub: string;
}> = [
  {
    idx: 0,
    label: 'Fill forms',
    intent: 'fill',
    headline: 'Drop PDFs or PNG/JPG images here',
    sub: 'Fill Unicode AcroForms, merge multiple files, or type directly on scanned pages.',
  },
  {
    idx: 1,
    label: 'Sign',
    intent: 'sign',
    headline: 'Drop a PDF to sign locally',
    sub: 'Draw, type, or upload a clean PNG signature with an optional device-only vault.',
  },
  {
    idx: 2,
    label: 'Compress',
    intent: 'compress',
    headline: 'Drop a large PDF to compress',
    sub: 'Choose Standard, Balanced, or Compact compression to fit portal upload limits.',
  },
  {
    idx: 3,
    label: 'Images to PDF',
    intent: 'images-to-pdf',
    headline: 'Drop PNG or JPG images to combine',
    sub: 'Convert photos and scans into a single PDF with camera EXIF metadata stripped.',
  },
];

export const Dropzone: React.FC<DropzoneProps> = ({
  onFilesSelected,
  onLoadSample,
  onQuickIntent,
  theme,
  onToggleTheme,
  onOpenCommandMenu,
  loading,
  error,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [dragging, setDragging] = useState(false);
  const [activeSheet, setActiveSheet] = useState<WorkflowIndex>(0);
  const reducedMotion = useReducedMotion();

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, SPRING_MAGNET);
  const y = useSpring(rawY, SPRING_MAGNET);

  const activeWorkflow = WORKFLOWS[activeSheet];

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

  const handleSelectWorkflow = (idx: WorkflowIndex) => {
    setActiveSheet(idx);
    onQuickIntent?.(WORKFLOWS[idx].intent);
  };

  const handleActivateSheet = (idx: WorkflowIndex) => {
    onQuickIntent?.(WORKFLOWS[idx].intent);
    if (idx === 0) {
      onLoadSample();
      return;
    }
    if (idx === 3) {
      imageInputRef.current?.click();
      return;
    }
    inputRef.current?.click();
  };

  const handlePrimaryOpen = () => {
    onQuickIntent?.(activeWorkflow.intent);
    if (activeSheet === 3) {
      imageInputRef.current?.click();
      return;
    }
    inputRef.current?.click();
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--paper)] text-[var(--text)]">
      {/* Archival Top Bar */}
      <header
        className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-[var(--rule)] px-5 sm:px-6 backdrop-blur-md"
        style={{ backgroundColor: 'var(--header-bg)' }}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex size-6 items-center justify-center rounded-[4px] bg-[var(--cobalt)] font-mono-ui text-xs font-medium text-[var(--cobalt-fg)]">
            PL
          </div>
          <span className="text-sm font-semibold tracking-tight text-[var(--ink)]">PDF Libre</span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <span className="hidden items-center gap-1.5 rounded-full bg-[var(--forest-tint)] px-2.5 py-1 text-xs font-medium text-[var(--forest)] sm:inline-flex">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--forest)]" />
            Runs privately in your browser
          </span>

          <button
            type="button"
            onClick={onOpenCommandMenu}
            aria-label="Open command menu"
            className="btn-tactile-paper inline-flex h-8 cursor-pointer items-center gap-2 rounded-md px-2.5 text-xs font-medium text-[var(--text)]"
          >
            <span className="hidden sm:inline">Commands</span>
            <kbd className="rounded border border-[var(--rule-strong)] bg-[var(--paper-well)] px-1.5 py-0.5 font-mono-ui text-[11px] text-[var(--text-muted)]">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-pressed={theme === 'dark'}
            aria-label={theme === 'dark' ? 'Switch to light archival paper theme' : 'Switch to obsidian dark theme'}
            title={theme === 'dark' ? 'Archival Paper' : 'Obsidian Dark'}
            className="btn-tactile-paper flex size-8 cursor-pointer items-center justify-center rounded-md text-[var(--ink)]"
          >
            {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
        </div>
      </header>

      {/* Main Hero with Reactive Halftone Canvas & 3D Archival Deck */}
      <div ref={heroRef} className="relative flex flex-1 flex-col justify-center overflow-x-clip">
        <HalftoneField theme={theme} containerRef={heroRef} />

        <main className="relative z-10 mx-auto w-full max-w-[1120px] px-5 py-12 sm:px-8 sm:py-16">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left Column: Display Headline, Workflow Switcher, Magnetic Dropzone */}
            <div className="min-w-0 space-y-7 lg:col-span-7">
              <div className="space-y-3.5">
                <h1 className="font-display text-[clamp(2.5rem,5vw,3.85rem)] font-normal leading-[1.03] text-[var(--ink)]">
                  Fill, sign, convert, and compress PDFs.
                </h1>
                <p className="body-pretty max-w-[46ch] text-[15px] leading-relaxed text-[var(--text-muted)]">
                  Edit documents directly in your browser tab without accounts, watermarks, or server uploads. Free and MIT open source.
                </p>
              </div>

              {/* Story-Driven Workflow Switcher */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--text-muted)]">Workflow preview</div>
                <div
                  role="tablist"
                  aria-label="PDF workflows"
                  className="track-recess inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-lg p-1"
                >
                  {WORKFLOWS.map((wf) => {
                    const selected = activeSheet === wf.idx;
                    return (
                      <button
                        key={wf.label}
                        ref={(el) => {
                          tabRefs.current[wf.idx] = el;
                        }}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        disabled={loading}
                        onClick={() => handleSelectWorkflow(wf.idx)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowRight') {
                            e.preventDefault();
                            const next = ((wf.idx + 1) % 4) as WorkflowIndex;
                            handleSelectWorkflow(next);
                            tabRefs.current[next]?.focus();
                          } else if (e.key === 'ArrowLeft') {
                            e.preventDefault();
                            const prev = ((wf.idx + 3) % 4) as WorkflowIndex;
                            handleSelectWorkflow(prev);
                            tabRefs.current[prev]?.focus();
                          }
                        }}
                        className={`relative cursor-pointer rounded-md px-3 py-1.5 text-xs transition-colors disabled:opacity-50 ${
                          selected
                            ? 'font-semibold text-[var(--ink)]'
                            : 'font-medium text-[var(--text-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {selected && (
                          <motion.span
                            layoutId="landing-workflow-cap"
                            transition={SPRING_SNAP}
                            aria-hidden="true"
                            className="cap-lift pointer-events-none absolute inset-0 rounded-md"
                          />
                        )}
                        <span className="relative z-10">{wf.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Magnetic Dropzone Panel */}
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
                className={`rounded-xl border border-dashed px-6 py-7 transition-colors sm:px-7 sm:py-8 ${
                  dragging
                    ? 'border-[var(--cobalt-ink)] bg-[var(--cobalt-tint)] page-lift'
                    : 'border-[var(--rule-strong)] bg-[var(--paper-raised)] page-lift hover:border-[var(--cobalt-ink)]'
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

                <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                      <motion.span
                        animate={{ y: dragging && !reducedMotion ? -3 : 0 }}
                        transition={SPRING_FAST}
                        className="inline-flex"
                      >
                        <Upload className="size-4 text-[var(--cobalt-ink)]" aria-hidden="true" />
                      </motion.span>
                      <span>{dragging ? 'Release to open' : activeWorkflow.headline}</span>
                    </div>
                    <p className="body-pretty text-xs leading-relaxed text-[var(--text-muted)]">
                      {activeWorkflow.sub}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={handlePrimaryOpen}
                      className="btn-tactile-ink inline-flex min-h-[40px] cursor-pointer items-center rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {loading
                        ? 'Opening…'
                        : activeSheet === 3
                          ? 'Choose images'
                          : 'Open PDF or images'}
                    </button>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={onLoadSample}
                      className="btn-tactile-paper inline-flex min-h-[40px] cursor-pointer items-center rounded-lg px-3.5 py-2 text-xs font-medium text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Try sample form
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-4 rounded-md border border-[var(--vermilion)]/30 bg-[var(--vermilion)]/8 px-3.5 py-2.5 text-xs text-[var(--vermilion)]"
                  >
                    {error}
                  </div>
                )}
              </motion.div>
            </div>

            {/* Right Column: Story-Driven 4-Sheet 3D Archival Deck */}
            <div className="lg:col-span-5">
              <HeroDeck
                activeSheet={activeSheet}
                onSelectSheet={handleSelectWorkflow}
                onActivateSheet={handleActivateSheet}
              />
            </div>
          </div>

          {/* Clean Hairline Capabilities Strip */}
          <section
            aria-label="Core capabilities"
            className="mt-14 grid grid-cols-1 border-t border-[var(--rule)] pt-7 sm:grid-cols-3 sm:divide-x sm:divide-[var(--rule)]"
          >
            <div className="pb-6 sm:pr-6 sm:pb-0">
              <div className="text-xs font-medium text-[var(--forest)]">Private by architecture</div>
              <h2 className="mt-1.5 text-sm font-semibold text-[var(--ink)]">
                Files stay on your device
              </h2>
              <p className="body-pretty mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                Every edit, compression, and conversion runs inside your browser tab with zero server uploads.
              </p>
            </div>

            <div className="border-t border-[var(--rule)] py-6 sm:border-t-0 sm:px-6 sm:py-0">
              <div className="text-xs font-medium text-[var(--cobalt-ink)]">Forms and conversion</div>
              <h2 className="mt-1.5 text-sm font-semibold text-[var(--ink)]">
                Fill, sign, and convert
              </h2>
              <p className="body-pretty mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                Fill Unicode AcroForms, stamp signatures, convert PNG or JPEG scans to PDF, or export pages as images.
              </p>
            </div>

            <div className="border-t border-[var(--rule)] pt-6 sm:border-t-0 sm:pt-0 sm:pl-6">
              <div className="text-xs font-medium text-[var(--ochre)]">Compression and pages</div>
              <h2 className="mt-1.5 text-sm font-semibold text-[var(--ink)]">
                Shrink, merge, and organize
              </h2>
              <p className="body-pretty mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                Combine documents, reorder or rotate pages, extract subsets, and compress large files for upload limits.
              </p>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};
