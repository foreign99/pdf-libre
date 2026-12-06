import React, { useEffect, useId, useState } from 'react';
import { Modal } from './Modal';

interface PasswordModalProps {
  fileName: string | null;
  error: string | null;
  onCancel: () => void;
  onSubmit: (password: string) => void;
}

export const PasswordModal: React.FC<PasswordModalProps> = ({
  fileName,
  error,
  onCancel,
  onSubmit,
}) => {
  const titleId = useId();
  const inputId = useId();
  const [password, setPassword] = useState('');

  useEffect(() => {
    setPassword('');
  }, [fileName]);

  return (
    <Modal
      open={Boolean(fileName)}
      onClose={onCancel}
      title="Password Required"
      subtitle="Decrypted locally in your browser."
      titleId={titleId}
      maxWidthClass="max-w-sm"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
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
              type="password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Document password"
              className="w-full rounded-[4px] border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--patina-ink)]"
            />
          </div>
          {error && <p className="text-xs text-[var(--vermilion)]">{error}</p>}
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
            className="cursor-pointer rounded-[4px] bg-[var(--ink)] px-4 py-2 text-xs font-medium text-white transition hover:opacity-90"
          >
            Unlock
          </button>
        </div>
      </form>
    </Modal>
  );
};
