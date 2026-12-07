import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { PenTool, ShieldAlert } from 'lucide-react';
import type { ToolMode } from '../state/doc-state';
import { SPRING_SNAP } from './motion';

const INK_SWATCHES = [
  { hex: '#111111', label: 'Black ink' },
  { hex: '#1d4ed8', label: 'Blue ink' },
  { hex: '#b91c1c', label: 'Red ink' },
];

const TOOL_LABELS: Record<Exclude<ToolMode, 'select'>, string> = {
  text: 'Text',
  check: 'Check',
  cross: 'Cross',
  dot: 'Dot',
  signature: 'Signature',
  redact: 'Redact',
};

interface ToolPillProps {
  activeTool: ToolMode;
  inkColor: string;
  onInkColorChange: (hex: string) => void;
  textSize: number;
  onTextSizeChange: (size: number) => void;
  onChangeSignature: () => void;
  onDone: () => void;
}

export const ToolPill: React.FC<ToolPillProps> = ({
  activeTool,
  inkColor,
  onInkColorChange,
  textSize,
  onTextSizeChange,
  onChangeSignature,
  onDone,
}) => (
      <AnimatePresence>
        {activeTool !== 'select' && (
          <motion.div
            key="floating-tool-pill"
            role="region"
            aria-label="Active tool controls"
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={SPRING_SNAP}
            className="fixed bottom-5 left-1/2 z-30 flex w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-[6px] border border-[var(--instrument-rule)] bg-[var(--instrument)] px-3.5 py-2 text-xs text-[var(--instrument-text)] shadow-[0_14px_36px_oklch(13%_0_0_/_0.30)]"
          >
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  activeTool === 'redact' ? 'bg-[var(--vermilion)]' : 'bg-[var(--patina)]'
                }`}
              />
              <span className="font-mono-label text-[var(--instrument-text)]">{TOOL_LABELS[activeTool]}</span>
              <span className="hidden text-xs text-[var(--instrument-muted)] sm:inline">
                {activeTool === 'redact'
                  ? 'Drag over sensitive area to burn out on export'
                  : 'Click page to place'}
              </span>
            </div>
            <div className="hidden h-4 w-px bg-[var(--instrument-rule)] sm:block" />
            {activeTool === 'redact' ? (
              <div className="flex items-center gap-1.5 text-xs text-[var(--instrument-muted)]">
                <ShieldAlert className="h-3.5 w-3.5 text-[var(--vermilion)]" aria-hidden="true" />
                <span>Irreversible raster burn-in</span>
              </div>
            ) : activeTool === 'signature' ? (
              <button
                type="button"
                onClick={onChangeSignature}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] bg-[var(--instrument-raised)] px-2.5 py-1 text-xs font-medium text-[var(--instrument-text)] transition hover:bg-white/20"
              >
                <PenTool className="h-3 w-3 text-[var(--gold)]" aria-hidden="true" />
                Change signature
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <div role="radiogroup" aria-label="Ink color" className="flex items-center gap-1">
                  {INK_SWATCHES.map((c) => {
                    const active = inkColor === c.hex;
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={c.label}
                        title={c.label}
                        onClick={() => onInkColorChange(c.hex)}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[3px] hover:bg-white/10"
                      >
                        <span
                          className={`h-3.5 w-3.5 rounded-full border border-white/40 ${active ? 'ring-2 ring-[var(--gold)] ring-offset-1 ring-offset-[var(--instrument)]' : ''}`}
                          style={{ backgroundColor: c.hex }}
                        />
                      </button>
                    );
                  })}
                </div>
                <select
                  aria-label="Font size"
                  value={textSize}
                  onChange={(e) => onTextSizeChange(Number(e.target.value))}
                  className="cursor-pointer rounded-[3px] bg-[var(--instrument-raised)] px-1.5 py-1 font-mono-ui text-xs text-[var(--instrument-text)] outline-none"
                >
                  {[10, 12, 14, 16, 20, 24].map((sz) => (
                    <option key={sz} value={sz} className="bg-[var(--instrument)] text-[var(--instrument-text)]">{sz}pt</option>
                  ))}
                </select>
              </div>
            )}
            <div className="hidden h-4 w-px bg-[var(--instrument-rule)] sm:block" />
            <button
              type="button"
              onClick={onDone}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] px-1.5 py-0.5 text-xs text-[var(--instrument-muted)] transition hover:bg-white/10 hover:text-[var(--instrument-text)]"
            >
              <kbd className="rounded-[2px] border border-[var(--instrument-rule)] bg-[var(--instrument-raised)] px-1 py-0.5 font-mono-ui text-xs text-[var(--instrument-text)]">ESC</kbd>
              <span>Done</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
);
