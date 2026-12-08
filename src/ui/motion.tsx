import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { ExportVisualState } from '../state/session-types';

export const SPRING_SNAP = { type: 'spring' as const, duration: 0.26, bounce: 0 };
export const SPRING_FAST = { type: 'spring' as const, duration: 0.18, bounce: 0 };
export const SPRING_MAGNET = { stiffness: 320, damping: 28, mass: 0.6 };

export type { ExportVisualState };

export const MorphExportIcon: React.FC<{
  status: ExportVisualState;
  className?: string;
}> = ({ status, className = 'h-3.5 w-3.5' }) => (
  <AnimatePresence mode="wait" initial={false}>
    {status === 'idle' && (
      <motion.svg
        key="idle"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`${className} shrink-0 text-[var(--cobalt-fg)]`}
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.85 }}
        transition={SPRING_FAST}
      >
        <path d="M8 2.5v7" />
        <path d="M5.2 7.2 8 10l2.8-2.8" />
        <path d="M3 12.5h10" />
      </motion.svg>
    )}

    {status === 'exporting' && (
      <motion.svg
        key="exporting"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        aria-hidden="true"
        className={`${className} shrink-0 text-[var(--cobalt-fg)]`}
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1, rotate: 360 }}
        exit={{ opacity: 0, scale: 0.85 }}
        transition={{
          opacity: SPRING_FAST,
          scale: SPRING_FAST,
          rotate: { duration: 0.8, ease: 'linear', repeat: Infinity },
        }}
      >
        <circle cx="8" cy="8" r="5" strokeOpacity="0.24" />
        <path d="M8 3a5 5 0 0 1 5 5" />
      </motion.svg>
    )}

    {status === 'done' && (
      <motion.svg
        key="done"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`${className} shrink-0 text-emerald-300`}
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.85 }}
        transition={SPRING_FAST}
      >
        <motion.path
          d="M3.5 8.5 6.5 11.5 12.5 5"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={SPRING_SNAP}
        />
      </motion.svg>
    )}
  </AnimatePresence>
);
