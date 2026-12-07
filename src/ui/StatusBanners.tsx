import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface StatusBannersProps {
  loadError: string | null;
  warning: string | null;
  onDismissError: () => void;
  onDismissWarning: () => void;
}

/** Load-error and warning strips shown under the toolbar. */
export const StatusBanners: React.FC<StatusBannersProps> = ({
  loadError,
  warning,
  onDismissError,
  onDismissWarning,
}) => (
  <>
    {loadError && (
      <div
        role="alert"
        className="flex items-center justify-between border-b border-[var(--vermilion)]/30 bg-[var(--vermilion)]/8 px-4 py-2 text-xs text-[var(--vermilion)]"
      >
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{loadError}</span>
        </div>
        <button
          type="button"
          onClick={onDismissError}
          className="cursor-pointer font-mono-label text-[10px] underline underline-offset-4 hover:opacity-80"
        >
          Dismiss
        </button>
      </div>
    )}

    {warning && (
      <div
        role="status"
        className="flex items-center justify-between border-b border-[var(--rule)] bg-[var(--paper-well)] px-4 py-2 text-xs text-[var(--ink)]"
      >
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--vermilion)]" aria-hidden="true" />
          <span>{warning}</span>
        </div>
        <button
          type="button"
          onClick={onDismissWarning}
          className="cursor-pointer font-mono-label text-[10px] text-[var(--text-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
        >
          Dismiss
        </button>
      </div>
    )}
  </>
);
