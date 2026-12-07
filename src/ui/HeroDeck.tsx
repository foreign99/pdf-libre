import React, { useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

export type WorkflowIndex = 0 | 1 | 2 | 3;

interface HeroDeckProps {
  activeSheet: WorkflowIndex;
  onSelectSheet: (idx: WorkflowIndex) => void;
  onActivateSheet: () => void;
}

/**
 * Interactive 4-sheet 3D archival paper stack.
 * Clicking a back sheet shuffles it forward; activating the front sheet starts that workflow.
 */
export const HeroDeck: React.FC<HeroDeckProps> = ({
  activeSheet,
  onSelectSheet,
  onActivateSheet,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const el = stageRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = ((e.clientY - r.top) / r.height) * 2 - 1;
    setTilt({ rx: Number((-ny * 5.5).toFixed(2)), ry: Number((nx * 7).toFixed(2)) });
  };

  const resetTilt = () => setTilt({ rx: 0, ry: 0 });

  const relPos = (idx: WorkflowIndex) => ((idx - activeSheet + 4) % 4) as 0 | 1 | 2 | 3;

  const handleSheetClick = (idx: WorkflowIndex) => {
    if (idx === activeSheet) {
      onActivateSheet();
    } else {
      onSelectSheet(idx);
    }
  };

  return (
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      className="deck-stage mx-auto w-full max-w-[356px] py-4"
    >
      <div
        className="deck-rig relative h-[332px] w-full"
        style={
          reducedMotion
            ? undefined
            : { transform: `rotateY(${tilt.ry}deg) rotateX(${tilt.rx}deg)` }
        }
      >
        {/* Sheet 0: Interactive Form */}
        <button
          type="button"
          data-pos={relPos(0)}
          onClick={() => handleSheetClick(0)}
          aria-label="Fill forms preview: Release and Waiver. Activate to open a PDF to fill."
          className="deck-sheet flex cursor-pointer flex-col justify-between rounded-xl p-5"
          style={{ backgroundColor: 'var(--sheet-form)' }}
        >
          <div
            className="flex w-full items-start justify-between gap-2 border-b pb-3"
            style={{ borderColor: 'var(--rule)' }}
          >
            <div>
              <div className="text-xs font-medium text-[var(--cobalt-ink)]">Interactive form</div>
              <div className="font-display text-2xl leading-tight text-[var(--ink)]">
                Release &amp; Waiver
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-[var(--forest-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--forest)]">
              Unicode
            </span>
          </div>

          <div className="my-auto w-full space-y-3">
            <div>
              <div className="mb-1 text-xs text-[var(--text-muted)]">Full legal name</div>
              <div className="rounded-md border border-[var(--cobalt-ink)] bg-[var(--cobalt-tint)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)]">
                José María García
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="mb-1 text-xs text-[var(--text-muted)]">Safety check</div>
                <div className="flex items-center gap-1.5 rounded-md border border-[var(--rule-strong)] px-2 py-1 text-xs text-[var(--ink)]">
                  <span aria-hidden="true" className="text-[var(--forest)]">
                    ☑
                  </span>
                  Verified
                </div>
              </div>
              <div>
                <div className="mb-1 text-xs text-[var(--text-muted)]">Export mode</div>
                <div className="rounded-md border border-[var(--rule-strong)] px-2 py-1 font-mono-ui text-xs text-[var(--ink)]">
                  Flattened
                </div>
              </div>
            </div>
          </div>

          <div
            className="flex w-full items-center justify-between border-t pt-2.5 text-xs text-[var(--text-muted)]"
            style={{ borderColor: 'var(--rule)' }}
          >
            <span className="font-mono-ui">Page 1 of 2</span>
            <span className="font-medium text-[var(--cobalt-ink)]">Open PDF to fill</span>
          </div>
        </button>

        {/* Sheet 1: Signature Vellum */}
        <button
          type="button"
          data-pos={relPos(1)}
          onClick={() => handleSheetClick(1)}
          aria-label="Sign preview: Local signature vault. Activate to open a PDF to sign."
          className="deck-sheet flex cursor-pointer flex-col justify-between rounded-xl p-5"
          style={{ backgroundColor: 'var(--sheet-sign)' }}
        >
          <div
            className="flex w-full items-start justify-between gap-2 border-b pb-3"
            style={{ borderColor: 'var(--rule)' }}
          >
            <div>
              <div className="text-xs font-medium text-[var(--ochre)]">Signature vault</div>
              <div className="font-display text-2xl leading-tight text-[var(--ink)]">
                Sign &amp; Initial
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-[var(--ochre-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--ochre)]">
              Device only
            </span>
          </div>

          <div
            className="my-auto flex w-full flex-col items-center justify-center rounded-lg border p-4"
            style={{ borderColor: 'var(--rule)', backgroundColor: 'var(--paper-raised)' }}
          >
            <svg
              viewBox="0 0 220 64"
              className="h-14 w-44 text-[var(--cobalt-ink)]"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 46 C 28 14, 46 12, 42 44 C 40 52, 58 22, 68 36 C 74 44, 86 22, 96 34 C 106 46, 118 26, 128 36 C 142 38, 168 30, 202 34" />
              <path d="M14 54 L 204 54" strokeWidth="1" strokeOpacity="0.28" />
            </svg>
            <span className="font-display-italic mt-1 text-sm text-[var(--text-muted)]">
              Signed locally without uploads
            </span>
          </div>

          <div
            className="flex w-full items-center justify-between border-t pt-2.5 text-xs text-[var(--text-muted)]"
            style={{ borderColor: 'var(--rule)' }}
          >
            <span>Draw, type, or upload PNG</span>
            <span className="font-medium text-[var(--cobalt-ink)]">Open PDF to sign</span>
          </div>
        </button>

        {/* Sheet 2: Compression Blueprint */}
        <button
          type="button"
          data-pos={relPos(2)}
          onClick={() => handleSheetClick(2)}
          aria-label="Compress preview: Balanced 150 DPI reduces file size for upload limits. Activate to open a PDF to compress."
          className="deck-sheet flex cursor-pointer flex-col justify-between rounded-xl p-5"
          style={{ backgroundColor: 'var(--sheet-compress)' }}
        >
          <div
            className="flex w-full items-start justify-between gap-2 border-b pb-3"
            style={{ borderColor: 'var(--rule)' }}
          >
            <div>
              <div className="text-xs font-medium text-[var(--cobalt-ink)]">Size optimizer</div>
              <div className="font-display text-2xl leading-tight text-[var(--ink)]">
                Compress PDF
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-[var(--forest-tint)] px-2.5 py-0.5 font-mono-ui text-xs font-medium text-[var(--forest)]">
              -72% size
            </span>
          </div>

          <div className="my-auto w-full space-y-3">
            <div className="flex items-baseline justify-between font-mono-ui text-xs">
              <span className="text-[var(--text-muted)]">2.4 MB source</span>
              <span className="font-medium text-[var(--forest)]">680 KB output</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--paper-well)]">
              <div
                className="h-full w-full rounded-full bg-[var(--forest)]"
                style={{ transform: 'scaleX(0.28)', transformOrigin: 'left center' }}
              />
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              Balanced 150 DPI compression fits strict upload limits while stripping hidden metadata.
            </p>
          </div>

          <div
            className="flex w-full items-center justify-between border-t pt-2.5 text-xs text-[var(--text-muted)]"
            style={{ borderColor: 'var(--rule)' }}
          >
            <span className="font-mono-ui">150 DPI balanced</span>
            <span className="font-medium text-[var(--cobalt-ink)]">Open PDF to compress</span>
          </div>
        </button>

        {/* Sheet 3: Images to PDF */}
        <button
          type="button"
          data-pos={relPos(3)}
          onClick={() => handleSheetClick(3)}
          aria-label="Images to PDF preview: Combine PNG and JPEG scans into one PDF. Activate to choose images."
          className="deck-sheet flex cursor-pointer flex-col justify-between rounded-xl p-5"
          style={{ backgroundColor: 'var(--sheet-images)' }}
        >
          <div
            className="flex w-full items-start justify-between gap-2 border-b pb-3"
            style={{ borderColor: 'var(--rule)' }}
          >
            <div>
              <div className="text-xs font-medium text-[var(--cobalt-ink)]">Image converter</div>
              <div className="font-display text-2xl leading-tight text-[var(--ink)]">
                Images to PDF
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-[var(--cobalt-tint)] px-2.5 py-0.5 font-mono-ui text-xs font-medium text-[var(--cobalt-ink)]">
              PNG &amp; JPG
            </span>
          </div>

          <div className="my-auto grid w-full grid-cols-2 gap-2.5">
            <div className="space-y-2 rounded-lg border border-[var(--rule-strong)] bg-[var(--paper-raised)] p-3">
              <div className="flex h-14 items-center justify-center rounded bg-[var(--paper-well)] font-mono-ui text-xs text-[var(--text-muted)]">
                JPG
              </div>
              <div className="truncate font-mono-ui text-xs text-[var(--ink)]">receipt-01.jpg</div>
            </div>
            <div className="space-y-2 rounded-lg border border-[var(--rule-strong)] bg-[var(--paper-raised)] p-3">
              <div className="flex h-14 items-center justify-center rounded bg-[var(--paper-well)] font-mono-ui text-xs text-[var(--text-muted)]">
                PNG
              </div>
              <div className="truncate font-mono-ui text-xs text-[var(--ink)]">id-scan.png</div>
            </div>
          </div>

          <div
            className="flex w-full items-center justify-between border-t pt-2.5 text-xs text-[var(--text-muted)]"
            style={{ borderColor: 'var(--rule)' }}
          >
            <span>EXIF metadata stripped</span>
            <span className="font-medium text-[var(--cobalt-ink)]">Choose images</span>
          </div>
        </button>
      </div>
    </div>
  );
};
