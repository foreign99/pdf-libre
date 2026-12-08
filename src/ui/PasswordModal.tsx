import React, { useEffect, useId, useRef, useState } from 'react';
import { Modal } from './Modal';

interface PasswordModalProps {
  fileName: string | null;
  error: string | null;
  submitting?: boolean;
  onCancel: () => void;
  onSubmit: (password: string) => void;
}

export const PasswordModal: React.FC<PasswordModalProps> = ({
  fileName,
  error,
  submitting = false,
  onCancel,
  onSubmit,
}) => {
  const titleId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');

  useEffect(() => {
    setPassword('');
  }, [fileName]);

  return (
    <Modal
      open={Boolean(fileName)}
      onClose={onCancel}
      initialFocusRef={inputRef}
      title="Password Required"
      subtitle="Decrypted locally in your browser."
      titleId={titleId}
      maxWidthClass="max-w-sm"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (submitting) return;
          const submitted = password;
          setPassword('');
          onSubmit(submitted);
        }}
      >
        <div className="space-y-3 p-5">
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            <span className="font-medium text-[var(--ink)]">{fileName}</span> is encrypted.
            Enter its password to unlock it locally.
          </p>
          <div>
            <label htmlFor={inputId} className="sr-only">
              Document password
            </label>
            <input
              id={inputId}
              ref={inputRef}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Document password"
              className="w-full rounded-md border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-3 py-2 text-sm text-[var(--ink)]"
            />
          </div>
          {error && <p role="alert" className="text-xs text-[var(--vermilion)]">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-[var(--rule)] bg-[var(--paper)]/60 px-5 py-3.5 rounded-b-[8px]">
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer rounded-[4px] px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="btn-tactile-ink cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold text-[var(--cobalt-fg)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Unlocking…' : 'Unlock'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
