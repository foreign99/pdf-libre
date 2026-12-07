import React, { useEffect, useId, useState } from 'react';
import { motion } from 'motion/react';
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

const COMPRESSION_STOPS: Array<{
  id: CompressionPreset;
  label: string;
  detail: string;
  note: string;
  fillScale: number;
}> = [
  {
    id: 'compact',
    label: 'Compact, 110 DPI',
    detail: 'Smallest size for strict upload limits',
    note: 'Rasterizes pages to compressed JPEG (text will not be selectable).',
    fillScale: 0.04,
  },
  {
    id: 'balanced',
    label: 'Balanced, 150 DPI',
    detail: 'Good clarity, smaller scan size',
    note: 'Rasterizes pages to compressed JPEG for email and portal limits.',
    fillScale: 0.5,
  },
  {
    id: 'standard',
    label: 'Standard, lossless vector',
    detail: 'Crisp selectable text and forms',
    note: 'Preserves selectable text with lossless object-stream optimization.',
    fillScale: 1,
  },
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
  const sliderId = useId();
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

  const stopIndex = Math.max(
    0,
    COMPRESSION_STOPS.findIndex((s) => s.id === compression),
  );
  const activeStop = COMPRESSION_STOPS[stopIndex];

  const summaryParts =
    format === 'pdf'
      ? [
          `${exportPageCount} ${exportPageCount === 1 ? 'page' : 'pages'}`,
          compression === 'standard'
            ? effectiveFlatten
              ? 'Flattened'
              : 'Fillable'
            : activeStop.label,
          stripMetadata ? 'Metadata stripped' : 'Metadata kept',
          sourceTotalBytes > 0 ? `Source ${formatByteSize(sourceTotalBytes)}` : null,
        ].filter(Boolean)
      : [
          `${exportPageCount} ${exportPageCount === 1 ? 'page' : 'pages'}`,
          format === 'png' ? 'PNG' : 'JPG',
          `${imageDpi} DPI`,
          exportPageCount > 1 ? 'Single ZIP archive' : 'Single image',
        ];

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
      onExport({
        format: 'pdf',
        filename: `${cleanBase}.pdf`,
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
        className="cursor-pointer rounded-md px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
      >
        Cancel
      </button>
      <button
        type="button"
        disabled={exporting}
        onClick={handleSubmit}
        className="btn-tactile-ink inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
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
      title="Export document"
      subtitle="Processed directly in your browser tab without uploads."
      titleId={titleId}
      maxWidthClass="max-w-md"
      footer={footer}
    >
      <div className="space-y-4 p-5">
        {/* Format Segmented Track */}
        <div
          role="tablist"
          aria-label="Output format"
          className="track-recess grid grid-cols-3 gap-1 rounded-lg p-[3px]"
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
                className={`relative cursor-pointer rounded-md py-1.5 text-xs font-medium transition-colors ${
                  active ? 'font-semibold text-[var(--ink)]' : 'text-[var(--text-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="export-format-cap"
                    transition={SPRING_SNAP}
                    aria-hidden="true"
                    className="cap-lift pointer-events-none absolute inset-0 rounded-md"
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
            className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]"
          >
            File name
          </label>
          <input
            id={filenameId}
            type="text"
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            className="w-full rounded-md border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-3 py-2 text-sm text-[var(--ink)]"
          />
        </div>

        {selectedPageKeys.size > 0 && (
          <div className="rounded-lg border border-[var(--rule)] bg-[var(--paper)] p-3">
            <div className="mb-2 text-xs font-medium text-[var(--text-muted)]">Page scope</div>
            <div className="flex gap-5 text-xs text-[var(--text)]">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="radio"
                  checked={!onlySelected}
                  onChange={() => setOnlySelected(false)}
                  className="accent-[var(--cobalt)]"
                />
                All ({docState.pages.length})
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="radio"
                  checked={onlySelected}
                  onChange={() => setOnlySelected(true)}
                  className="accent-[var(--cobalt)]"
                />
                Selected ({selectedPageKeys.size})
              </label>
            </div>
          </div>
        )}

        {format === 'pdf' ? (
          <>
            {/* Tactile 3-Stop Compression Slider */}
            <div className="space-y-2.5 rounded-lg border border-[var(--rule)] bg-[var(--paper)] p-3.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor={sliderId} className="font-medium text-[var(--text-muted)]">
                  Compression
                </label>
                <span className="font-semibold text-[var(--cobalt-ink)]">{activeStop.label}</span>
              </div>

              <div className="relative flex h-6 items-center">
                <div className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full border border-[var(--rule)] bg-[var(--paper-well)]">
                  <div
                    className="scale-bar h-full w-full bg-[var(--cobalt)]"
                    style={{ transform: `scaleX(${activeStop.fillScale})` }}
                  />
                </div>
                <input
                  id={sliderId}
                  type="range"
                  min={0}
                  max={2}
                  step={1}
                  value={stopIndex}
                  onChange={(e) => setCompression(COMPRESSION_STOPS[Number(e.target.value)].id)}
                  className="k-slider relative z-10 w-full"
                />
              </div>

              <div className="flex justify-between font-mono-ui text-[11px] text-[var(--text-muted)]">
                <button
                  type="button"
                  onClick={() => setCompression('compact')}
                  className="cursor-pointer hover:text-[var(--ink)]"
                >
                  Compact
                </button>
                <button
                  type="button"
                  onClick={() => setCompression('balanced')}
                  className="cursor-pointer hover:text-[var(--ink)]"
                >
                  Balanced
                </button>
                <button
                  type="button"
                  onClick={() => setCompression('standard')}
                  className="cursor-pointer hover:text-[var(--ink)]"
                >
                  Standard
                </button>
              </div>

              <p className="body-pretty text-xs leading-relaxed text-[var(--text-muted)]">
                {activeStop.note}
              </p>
            </div>

            {/* Connected Multi-Select Export Safeguards */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--text-muted)]">Export safeguards</div>
              <div role="group" aria-label="Export safeguards" className="safeguard-tray w-full">
                <button
                  type="button"
                  disabled={!singleSourceEligible}
                  aria-pressed={effectiveFlatten}
                  onClick={() => setFlattenForms((v) => !v)}
                  className="safeguard-btn flex-1 cursor-pointer px-2.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-75"
                >
                  Flatten answers
                </button>
                <button
                  type="button"
                  aria-pressed={stripMetadata}
                  onClick={() => setStripMetadata((v) => !v)}
                  className="safeguard-btn flex-1 cursor-pointer px-2.5 py-1.5 text-xs font-medium"
                >
                  Strip metadata
                </button>
              </div>
              {!singleSourceEligible && (
                <p className="text-xs text-[var(--text-muted)]">
                  {compression !== 'standard'
                    ? 'Compressed presets automatically flatten form fields into raster pages.'
                    : 'Merging, deleting, or reordering pages requires flattening so removed data is purged.'}
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-[var(--rule)] bg-[var(--paper)] p-3.5">
            <div className="mb-2 text-xs font-medium text-[var(--text-muted)]">Image resolution</div>
            <div role="radiogroup" aria-label="Image resolution" className="grid grid-cols-2 gap-2">
              {(
                [
                  [150, 'Standard, 150 DPI', 'Crisp screen and fast share'],
                  [220, 'High, 220 DPI', 'Sharp print and zoom detail'],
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
                    className={`cursor-pointer rounded-md border px-3 py-2 text-left transition ${
                      selected
                        ? 'border-[var(--cobalt-ink)] bg-[var(--cobalt-tint)] text-[var(--ink)]'
                        : 'border-[var(--rule-strong)] bg-transparent text-[var(--text-muted)] hover:border-[var(--edge)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <div className="text-xs font-medium">{title}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{sub}</div>
                  </button>
                );
              })}
            </div>
            {exportPageCount > 1 && (
              <p className="mt-2.5 text-xs text-[var(--text-muted)]">
                Multiple pages download together as one <code className="font-mono-ui">.zip</code> archive.
              </p>
            )}
          </div>
        )}

        <div className="rounded-md bg-[var(--paper-well)] px-3 py-2 font-mono-ui text-xs text-[var(--text-muted)]">
          {summaryParts.join(', ')}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-[var(--vermilion)]/30 bg-[var(--vermilion)]/8 px-3 py-2 text-xs text-[var(--vermilion)]"
          >
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
};
