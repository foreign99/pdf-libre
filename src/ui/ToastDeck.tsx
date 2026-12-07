import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { SPRING_SNAP } from './motion';

export interface ToastItem {
  id: string;
  title: string;
  detail?: string;
  tone?: 'neutral' | 'success' | 'warning';
  durationMs?: number;
}

const MAX_VISIBLE = 3;
const DEFAULT_DURATION_MS = 3400;

const TONE_DOT: Record<NonNullable<ToastItem['tone']>, string> = {
  neutral: 'bg-[var(--cobalt-ink)]',
  success: 'bg-[var(--forest)]',
  warning: 'bg-[var(--ochre)]',
};

export const ToastDeck: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  const [expanded, setExpanded] = useState(false);
  const reducedMotion = useReducedMotion();
  const timersRef = useRef<Map<string, number>>(new Map());
  const visible = toasts.slice(0, MAX_VISIBLE);

  useEffect(() => {
    const activeIds = new Set(toasts.map((t) => t.id));
    for (const [id, handle] of timersRef.current) {
      if (!activeIds.has(id) || expanded) {
        window.clearTimeout(handle);
        timersRef.current.delete(id);
      }
    }
    if (expanded) return;

    for (const toast of toasts) {
      if (!timersRef.current.has(toast.id)) {
        const delay = toast.durationMs ?? DEFAULT_DURATION_MS;
        const handle = window.setTimeout(() => {
          timersRef.current.delete(toast.id);
          onDismiss(toast.id);
        }, delay);
        timersRef.current.set(toast.id, handle);
      }
    }
  }, [toasts, expanded, onDismiss]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const handle of timers.values()) {
        window.clearTimeout(handle);
      }
      timers.clear();
    };
  }, []);

  if (visible.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onFocus={() => setExpanded(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setExpanded(false);
        }
      }}
      className="pointer-events-none fixed right-5 bottom-5 z-[60] w-[320px] max-w-[calc(100vw-2.5rem)]"
    >
      <div className="relative h-[62px]">
        <AnimatePresence initial={false}>
          {visible.map((toast, i) => {
            const targetY = expanded ? -i * 68 : -i * 10;
            const targetScale = expanded ? 1 : 1 - i * 0.04;
            const targetOpacity = expanded ? 1 : Math.max(0.55, 1 - i * 0.18);

            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{
                  opacity: targetOpacity,
                  y: targetY,
                  scale: targetScale,
                }}
                exit={
                  reducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: 48, scale: 0.96 }
                }
                transition={SPRING_SNAP}
                drag={reducedMotion ? false : 'x'}
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={{ left: 0.08, right: 0.55 }}
                onDragEnd={(_, info) => {
                  if (info.offset.x > 64 || info.velocity.x > 320) {
                    onDismiss(toast.id);
                  }
                }}
                style={{ zIndex: 30 - i }}
                className="pointer-events-auto absolute inset-x-0 bottom-0 flex cursor-grab items-start justify-between gap-2.5 rounded-[6px] border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-3.5 py-2.5 shadow-[var(--page-lift)] active:cursor-grabbing"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                      TONE_DOT[toast.tone ?? 'neutral']
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[var(--ink)]">
                      {toast.title}
                    </div>
                    {toast.detail && (
                      <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                        {toast.detail}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => onDismiss(toast.id)}
                  className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
};
