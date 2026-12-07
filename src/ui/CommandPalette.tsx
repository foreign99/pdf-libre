import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Search } from 'lucide-react';
import { SPRING_FAST, SPRING_SNAP } from './motion';

export interface CommandAction {
  id: string;
  title: string;
  hint: string;
  keywords?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  actions: CommandAction[];
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  actions,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => {
      const hay = `${a.title} ${a.hint} ${a.keywords ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const previouslyFocused = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() => inputRef.current?.focus());

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      if (e.key === 'Tab') {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusables = Array.from(
          dialog.querySelectorAll<HTMLElement>('input, button:not(:disabled)'),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      previouslyFocused?.focus();
    };
  }, [open, onClose]);

  const execute = (action: CommandAction | undefined) => {
    if (!action) return;
    onClose();
    action.run();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cmdk-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={SPRING_FAST}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-4 pt-20 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            key="cmdk-dialog"
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Command menu"
            initial={{ opacity: 0, y: 8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.985 }}
            transition={SPRING_SNAP}
            className="w-full max-w-md overflow-hidden rounded-xl border border-[var(--rule-strong)] bg-[var(--paper-raised)] shadow-[0_24px_64px_rgba(17,24,39,0.28)]"
          >
            <div className="flex items-center gap-2.5 border-b border-[var(--rule)] px-3.5 py-2.5">
              <Search className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <label htmlFor="pdf-libre-cmdk-input" className="sr-only">
                Search PDF Libre commands
              </label>
              <input
                id="pdf-libre-cmdk-input"
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveIndex((prev) => (matches.length ? (prev + 1) % matches.length : 0));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveIndex((prev) =>
                      matches.length ? (prev - 1 + matches.length) % matches.length : 0,
                    );
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    execute(matches[activeIndex]);
                  }
                }}
                placeholder="Search commands…"
                className="w-full rounded bg-transparent px-1 py-0.5 text-sm text-[var(--ink)] placeholder:text-[var(--text-faint)]"
              />
              <kbd className="rounded border border-[var(--rule-strong)] bg-[var(--paper-well)] px-1.5 py-0.5 font-mono-ui text-[11px] text-[var(--text-muted)]">
                ESC
              </kbd>
            </div>

            <div className="max-h-72 space-y-0.5 overflow-y-auto p-1.5">
              {matches.length === 0 ? (
                <div className="px-3 py-5 text-center text-xs text-[var(--text-muted)]">
                  No matching commands
                </div>
              ) : (
                matches.map((action, idx) => {
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => execute(action)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'bg-[var(--cobalt)] text-[var(--cobalt-fg)]'
                          : 'text-[var(--ink)] hover:bg-[var(--paper-well)]'
                      }`}
                    >
                      <span className="font-medium">{action.title}</span>
                      <span
                        className={`shrink-0 font-mono-ui text-[11px] ${
                          active ? 'text-white/80' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {action.hint}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
