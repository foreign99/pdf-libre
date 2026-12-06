import React, { useEffect, useId, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { canKeepFillable, type DocState, type ExportOptions } from '../state/doc-state';
import { Modal } from './Modal';
import { MorphExportIcon } from './motion';

interface ExportModalProps {
  open: boolean;
  docState: DocState;
  defaultFilename: string;
  selectedPageKeys: Set<string>;
  exporting: boolean;
  error: string | null;
  onClose: () => void;
  onExport: (filename: string, opts: ExportOptions) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  docState,
  defaultFilename,
  selectedPageKeys,
  exporting,
  error,
  onClose,
  onExport,
}) => {
  const titleId = useId();
  const filenameId = useId();
  const [filename, setFilename] = useState(defaultFilename);
  const [onlySelected, setOnlySelected] = useState(false);
  const [flattenForms, setFlattenForms] = useState(true);
  const [stripMetadata, setStripMetadata] = useState(true);

  useEffect(() => {
    if (open) {
      setFilename(defaultFilename);
      setOnlySelected(selectedPageKeys.size > 0);
    }
  }, [open, defaultFilename, selectedPageKeys.size]);

  const pageKeys =
    onlySelected && selectedPageKeys.size > 0
      ? docState.pages.filter((p) => selectedPageKeys.has(p.key)).map((p) => p.key)
      : undefined;

  const exportPageCount = pageKeys ? pageKeys.length : docState.pages.length;
  const singleSourceEligible = canKeepFillable(docState, pageKeys);
  const effectiveFlatten = singleSourceEligible ? flattenForms : true;

  const summaryLine = [
    `${exportPageCount} ${exportPageCount === 1 ? 'PAGE' : 'PAGES'}`,
    effectiveFlatten ? 'FLATTENED' : 'FILLABLE',
    stripMetadata ? 'METADATA STRIPPED' : 'METADATA KEPT',
  ].join(' · ');

  const footer = (
    <>
      <button
        type="button"
        onClick={onClose}
        className="cursor-pointer rounded-[4px] px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
      >
        Cancel
      </button>
      <button
        type="button"
        disabled={exporting}
        onClick={() => {
          const safeName = filename.trim() || 'document.pdf';
          const finalName = safeName.toLowerCase().endsWith('.pdf')
            ? safeName
            : `${safeName}.pdf`;
          onExport(finalName, {
            keepFillable: !effectiveFlatten,
            stripMetadata,
            pageKeys,
          });
        }}
        className="btn-tactile-ink inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] px-4 py-2 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        <MorphExportIcon status={exporting ? 'exporting' : 'idle'} />
        {exporting ? 'Compiling locally…' : 'Download PDF'}
      </button>
    </>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Export PDF"
      subtitle="Compiled locally in your browser — nothing is uploaded."
      titleId={titleId}
      maxWidthClass="max-w-md"
      footer={footer}
    >
      <div className="space-y-4 p-5">
        <div>
          <label
            htmlFor={filenameId}
            className="mb-1.5 block font-mono-label text-[var(--text-muted)]"
          >
            File name
          </label>
          <input
            id={filenameId}
            type="text"
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            className="w-full rounded-[4px] border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--patina-ink)]"
          />
        </div>

        {selectedPageKeys.size > 0 && (
          <div className="rounded-[6px] border border-[var(--rule)] bg-[var(--paper)] p-3">
            <div className="mb-2 font-mono-label text-[var(--text-muted)]">Page scope</div>
            <div className="flex gap-5 text-xs text-[var(--text)]">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="radio"
                  checked={!onlySelected}
                  onChange={() => setOnlySelected(false)}
                  className="accent-[var(--ink)]"
                />
                All ({docState.pages.length})
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="radio"
                  checked={onlySelected}
                  onChange={() => setOnlySelected(true)}
                  className="accent-[var(--ink)]"
                />
                Selected ({selectedPageKeys.size})
              </label>
            </div>
          </div>
        )}

        <label
          className={`flex items-start gap-2.5 rounded-[6px] border p-3 transition ${
            singleSourceEligible
              ? 'cursor-pointer border-[var(--rule-strong)] hover:bg-[var(--paper)]'
              : 'border-[var(--rule)] bg-[var(--paper)] opacity-80'
          }`}
        >
          <input
            type="checkbox"
            checked={effectiveFlatten}
            disabled={!singleSourceEligible}
            onChange={(e) => setFlattenForms(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[var(--ink)]"
          />
          <div className="text-xs">
            <div className="flex items-center gap-1.5 font-medium text-[var(--ink)]">
              <Lock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Flatten form answers (Recommended)
            </div>
            <p className="mt-0.5 leading-relaxed text-[var(--text-muted)]">
              {singleSourceEligible
                ? 'Bakes form values directly into the pages so portals and viewers never drop your answers.'
                : 'Required when merging, deleting, reordering, or extracting pages so excluded page data and form fields are cleanly removed.'}
            </p>
          </div>
        </label>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-[6px] border border-[var(--rule-strong)] p-3 transition hover:bg-[var(--paper)]">
          <input
            type="checkbox"
            checked={stripMetadata}
            onChange={(e) => setStripMetadata(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[var(--ink)]"
          />
          <div className="text-xs">
            <div className="flex items-center gap-1.5 font-medium text-[var(--ink)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--patina-ink)]" />
              Strip document metadata
            </div>
            <p className="mt-0.5 leading-relaxed text-[var(--text-muted)]">
              Clears author, creator app, producer, and timestamp metadata before saving.
            </p>
          </div>
        </label>

        <div className="rounded-[4px] bg-[var(--paper-well)] px-3 py-2 font-mono-label text-[10px] text-[var(--text-muted)]">
          {summaryLine}
        </div>

        {error && (
          <div className="rounded-[4px] border border-[var(--vermilion)]/30 bg-[var(--vermilion)]/8 px-3 py-2 text-xs text-[var(--vermilion)]">
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
};
