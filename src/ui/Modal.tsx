import React, { useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useDialogScope } from './dialog-scope';
import { SPRING_FAST, SPRING_SNAP } from './motion';

interface ModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  titleId: string;
  maxWidthClass?: string;
  /** `sheet` anchors the panel to the bottom edge, full width (phones). */
  presentation?: 'dialog' | 'sheet';
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/**
 * Accessible zero-dep dialog shell:
 * - role="dialog" + aria-modal="true" + aria-labelledby
 * - Escape key & backdrop dismissal
 * - Restores focus to the triggering element on close
 */
export const Modal: React.FC<ModalProps> = ({
  open,
  title,
  subtitle,
  titleId,
  maxWidthClass = 'max-w-md',
  presentation = 'dialog',
  initialFocusRef,
  onClose,
  children,
  footer,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const sheet = presentation === 'sheet';

  useDialogScope({
    open,
    containerRef: panelRef,
    initialFocusRef,
    onClose,
  });

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={SPRING_FAST}
          className={`fixed inset-0 z-50 flex bg-[oklch(13%_0_0_/_0.38)] backdrop-blur-[2px] ${
            sheet ? 'items-end justify-center' : 'items-center justify-center p-4'
          }`}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            key="modal-panel"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={sheet ? { opacity: 0, y: 48 } : { opacity: 0, y: 8, scale: 0.985 }}
            animate={sheet ? { opacity: 1, y: 0 } : { opacity: 1, y: 0, scale: 1 }}
            exit={sheet ? { opacity: 0, y: 48 } : { opacity: 0, y: 6, scale: 0.985 }}
            transition={SPRING_SNAP}
            className={
              sheet
                ? 'flex max-h-[85dvh] w-full flex-col rounded-t-[12px] border border-b-0 border-[var(--rule-strong)] bg-[var(--paper-raised)] pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_40px_oklch(13%_0_0_/_0.18)] outline-none'
                : `flex max-h-[calc(100dvh-2rem)] w-full ${maxWidthClass} flex-col rounded-[8px] border border-[var(--rule-strong)] bg-[var(--paper-raised)] shadow-[0_24px_64px_oklch(13%_0_0_/_0.18)] outline-none`
            }
          >
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--rule)] px-5 py-4">
              <div>
                <h2
                  id={titleId}
                  className="font-display text-2xl leading-tight text-[var(--ink)]"
                >
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={onClose}
                className={`hit-target flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)] ${
                  sheet ? '[@media(pointer:coarse)]:size-10' : ''
                }`}
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>

            {footer && (
              <div className="flex shrink-0 items-center justify-end gap-2 rounded-b-[8px] border-t border-[var(--rule)] bg-[var(--paper)]/60 px-5 py-3.5">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
