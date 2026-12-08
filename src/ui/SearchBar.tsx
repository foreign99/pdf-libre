import React, { useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useDialogScope } from './dialog-scope';
import { SPRING_FAST } from './motion';

interface SearchBarProps {
  open: boolean;
  query: string;
  matchCount: number;
  activeMatchIndex: number;
  indexing: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onQueryChange: (query: string) => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  open,
  query,
  matchCount,
  activeMatchIndex,
  indexing,
  inputRef,
  onQueryChange,
  onNext,
  onPrev,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useDialogScope({
    open,
    containerRef,
    initialFocusRef: inputRef,
    onClose,
    trapFocus: false,
    closeOnOutsideClick: false,
  });

  const trimmed = query.trim();
  const statusText = (() => {
    if (!trimmed) return '';
    if (matchCount === 0) return indexing ? 'Indexing…' : '0 / 0';
    // A trailing + marks a count that is still growing while pages are indexed.
    return `${activeMatchIndex + 1} / ${matchCount}${indexing ? '+' : ''}`;
  })();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={containerRef}
          role="search"
          aria-label="Find text in document"
          initial={{ opacity: 0, y: -8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.98 }}
          transition={SPRING_FAST}
          className="fixed right-2 top-[64px] z-30 flex max-w-[calc(100vw-1rem)] items-center gap-1.5 [@media(pointer:coarse)]:gap-2.5 sm:right-5 rounded-xl border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-2.5 py-1.5 shadow-[0_14px_34px_rgba(17,24,39,0.18)]"
        >
          <Search className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) onPrev();
                else onNext();
              }
            }}
            placeholder="Find in document…"
            aria-label="Find in document"
            className="w-28 min-w-0 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--text-faint)] outline-none min-[420px]:w-44 sm:w-56"
          />

          <span
            aria-live="polite"
            className={`min-w-[44px] text-right font-mono-ui text-xs ${
              trimmed && !indexing && matchCount === 0
                ? 'text-[var(--vermilion)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            {statusText}
          </span>

          <div className="h-4 w-px bg-[var(--rule)]" />

          <button
            type="button"
            disabled={matchCount === 0}
            onClick={onPrev}
            aria-label="Previous match"
            title="Previous match (Shift+Enter)"
            className="hit-target [--hit-w:34px] flex size-6 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronUp className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={matchCount === 0}
            onClick={onNext}
            aria-label="Next match"
            title="Next match (Enter)"
            className="hit-target [--hit-w:34px] flex size-6 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronDown className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close find bar"
            title="Close (Esc)"
            className="hit-target [--hit-w:34px] flex size-6 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
