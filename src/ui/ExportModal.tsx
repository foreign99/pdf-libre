import React, { useEffect, useId, useState } from 'react';
import { motion } from 'motion/react';
import { Lock, ShieldCheck } from 'lucide-react';
import { canKeepFillable, type DocState, type ExportOptions } from '../state/doc-state';
import {
  formatByteSize,
  type CompressionPreset,
  type ExportFormat,
} from '../render/raster-export';
import { Modal } from './Modal';
import { MorphExportIcon, SPRING_SNAP } from './motion';

export type ExportRequest =
  | {
      format: 'pdf';
      filename: string;
      compression: CompressionPreset;
      opts: ExportOptions;
    }
  | {
      format: 'png' | 'jpeg';
      filename: string;
      dpi: 150 | 220;
      pageKeys?: string[];
    };

interface ExportModalProps {
  open: boolean;
  docState: DocState;
  defaultFilename: string;
  selectedPageKeys: Set<string>;
  initialMode?: { format: ExportFormat; compression?: CompressionPreset };
  exporting: boolean;
  error: string | null;
  onClose: () => void;
  onExport: (req: ExportRequest) => void;
}

const FORMAT_TABS: Array<{ id: ExportFormat; label: string }> = [
  { id: 'pdf', label: 'PDF' },
  { id: 'png', label: 'PNG' },
  { id: 'jpeg', label: 'JPG' },
];

const COMPRESSION_PRESETS: Array<{
  id: CompressionPreset;
  label: string;
  meta: string;
}> = [
  { id: 'standard', label: 'Standard', meta: 'Crisp text & forms' },
  { id: 'balanced', label: 'Balanced', meta: '150 DPI · ~50–70% smaller' },
  { id: 'compact', label: 'Compact', meta: '110 DPI · smallest size' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  docState,
  defaultFilename,
  selectedPageKeys,
  initialMode,
  exporting,
  error,
  onClose,
  onExport,
}) => {
  const titleId = useId();
  const filenameId = useId();
  const [filename, setFilename] = useState(defaultFilename);
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [compression, setCompression] = useState<CompressionPreset>('standard');
  const [imageDpi, setImageDpi] = useState<150 | 220>(150);
  const [onlySelected, setOnlySelected] = useState(false);
  const [flattenForms, setFlattenForms] = useState(true);
  const [stripMetadata, setStripMetadata] = useState(true);

  useEffect(() => {
    if (open) {
      setFilename(defaultFilename);
      setOnlySelected(selectedPageKeys.size > 0);
      setFormat(initialMode?.format ?? 'pdf');
      setCompression(initialMode?.compression ?? 'standard');
    }
  }, [open, defaultFilename, selectedPageKeys.size, initialMode]);

  const pageKeys =
    onlySelected && selectedPageKeys.size > 0
      ? docState.pages.filter((p) => selectedPageKeys.has(p.key)).map((p) => p.key)
      : undefined;

  const exportPageCount = pageKeys ? pageKeys.length : docState.pages.length;
  const singleSourceEligible =
    compression === 'standard' && canKeepFillable(docState, pageKeys);
  const effectiveFlatten = singleSourceEligible ? flattenForms : true;

  const sourceTotalBytes = Object.values(docState.sources).reduce(
    (sum, s) => sum + s.bytes.byteLength,
    0,
  );

  const presetLabel =
    compression === 'standard'
      ? effectiveFlatten
        ? 'FLATTENED'
        : 'FILLABLE'
      : compression === 'balanced'
        ? 'BALANCED · 150 DPI'
        : 'COMPACT · 110 DPI';

  const summaryLine =
    format === 'pdf'
      ? [
          `${exportPageCount} ${exportPageCount === 1 ? 'PAGE' : 'PAGES'}`,
          presetLabel,
          stripMetadata ? 'METADATA STRIPPED' : 'METADATA KEPT',
          sourceTotalBytes > 0 ? `SOURCE ${formatByteSize(sourceTotalBytes)}` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : [
          `${exportPageCount} ${exportPageCount === 1 ? 'PAGE' : 'PAGES'}`,
          format === 'png' ? 'PNG' : 'JPG',
          `${imageDpi} DPI`,
          exportPageCount > 1 ? 'SINGLE ZIP' : 'SINGLE IMAGE',
        ].join(' · ');

  const downloadLabel = (() => {
    if (exporting) {
      if (format === 'pdf') return compression === 'standard' ? 'Compiling…' : 'Compressing…';
      return 'Rendering…';
    }
    if (format === 'pdf') return 'Download PDF';
    const ext = format === 'png' ? 'PNG' : 'JPG';
    return exportPageCount === 1
      ? `Download ${ext}`
      : `Download ZIP (${exportPageCount} ${ext}s)`;
  })();

  const handleSubmit = () => {
    const cleanBase = (filename.trim() || 'document.pdf').replace(/\.(pdf|png|jpe?g|zip)$/i, '');
    if (format === 'pdf') {
      const pdfName = `${cleanBase}.pdf`;
      onExport({
        format: 'pdf',
        filename: pdfName,
        compression,
        opts: {
          keepFillable: !effectiveFlatten,
          stripMetadata,
          pageKeys,
        },
      });
      return;
    }

    onExport({
      format,
      filename: cleanBase,
      dpi: imageDpi,
      pageKeys,
    });
  };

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
        onClick={handleSubmit}
        className="btn-tactile-ink inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] px-4 py-2 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        <MorphExportIcon status={exporting ? 'exporting' : 'idle'} />
        {downloadLabel}
      </button>
    </>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Export"
      subtitle="Processed right in your browser — nothing is uploaded."
      titleId={titleId}
      maxWidthClass="max-w-md"
      footer={footer}
    >
      <div className="space-y-4 p-5">
        {/* Format Segmented Track */}
        <div
          role="tablist"
          aria-label="Export format"
          className="track-recess grid grid-cols-3 gap-1 rounded-[6px] p-[3px]"
        >
          {FORMAT_TABS.map((tab) => {
            const active = format === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setFormat(tab.id)}
                className={`relative cursor-pointer rounded-[4px] py-1.5 text-xs font-medium transition-colors ${
                  active ? 'text-[var(--ink)]' : 'text-[var(--text-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="export-format-cap"
                    transition={SPRING_SNAP}
                    aria-hidden="true"
                    className="cap-lift pointer-events-none absolute inset-0 rounded-[4px]"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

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

        {format === 'pdf' ? (
          <>
            {/* Compression Preset Selector */}
            <div className="rounded-[6px] border border-[var(--rule)] bg-[var(--paper)] p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono-label text-[var(--text-muted)]">Compression</span>
                {compression !== 'standard' && (
                  <span className="font-mono-ui text-[10px] text-[var(--patina-ink)]">
                    Rasterizes text to JPEG
                  </span>
                )}
              </div>
              <div role="radiogroup" aria-label="PDF compression preset" className="grid grid-cols-3 gap-1.5">
                {COMPRESSION_PRESETS.map((preset) => {
                  const selected = compression === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setCompression(preset.id)}
                      className={`cursor-pointer rounded-[4px] border px-2 py-2 text-left transition ${
                        selected
                          ? 'border-[var(--ink)] bg-[var(--paper-raised)] text-[var(--ink)]'
                          : 'border-[var(--rule-strong)] bg-transparent text-[var(--text-muted)] hover:border-[var(--edge)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <div className="text-xs font-medium">{preset.label}</div>
                      <div className="mt-0.5 text-[10px] leading-tight text-[var(--text-muted)]">
                        {preset.meta}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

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
                  {compression !== 'standard'
                    ? 'Compressed presets rasterize pages so file size shrinks reliably.'
                    : singleSourceEligible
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
          </>
        ) : (
          <div className="rounded-[6px] border border-[var(--rule)] bg-[var(--paper)] p-3">
            <div className="mb-2 font-mono-label text-[var(--text-muted)]">Image resolution</div>
            <div role="radiogroup" aria-label="Image resolution" className="grid grid-cols-2 gap-2">
              {(
                [
                  [150, 'Standard · 150 DPI', 'Crisp screen & fast share'],
                  [220, 'High · 220 DPI', 'Sharp print & zoom detail'],
                ] as const
              ).map(([dpiVal, title, sub]) => {
                const selected = imageDpi === dpiVal;
                return (
                  <button
                    key={dpiVal}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setImageDpi(dpiVal)}
                    className={`cursor-pointer rounded-[4px] border px-3 py-2 text-left transition ${
                      selected
                        ? 'border-[var(--ink)] bg-[var(--paper-raised)] text-[var(--ink)]'
                        : 'border-[var(--rule-strong)] bg-transparent text-[var(--text-muted)] hover:border-[var(--edge)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <div className="text-xs font-medium">{title}</div>
                    <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">{sub}</div>
                  </button>
                );
              })}
            </div>
            {exportPageCount > 1 && (
              <p className="mt-2.5 text-[11px] text-[var(--text-muted)]">
                Multiple pages bundle into a single <code className="font-mono-ui">.zip</code> archive.
              </p>
            )}
          </div>
        )}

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
