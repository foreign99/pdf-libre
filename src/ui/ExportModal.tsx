import React, { useEffect, useId, useState } from 'react';
import { motion } from 'motion/react';
import { Eye, EyeOff, Lock, LockOpen, ShieldAlert } from 'lucide-react';
import type { DocState, PdfEncryptionOptions } from '../state/doc-state';
import {
  COMPRESSION_STOPS,
  deriveExportPlan,
  formatByteSize,
  type CompressionPreset,
  type ExportFormat,
  type ExportProgress,
  type ExportRequest,
  type ImageExportDpi,
} from '../export/export-pipeline';
import { Modal } from './Modal';
import { MorphExportIcon, SPRING_SNAP } from './motion';

export type { ExportRequest } from '../export/export-pipeline';

export interface ExportInitialMode {
  format: ExportFormat;
  compression?: CompressionPreset;
  protect?: boolean;
}

interface ExportModalProps {
  open: boolean;
  docState: DocState;
  defaultFilename: string;
  selectedPageKeys: Set<string>;
  initialMode?: ExportInitialMode;
  exporting: boolean;
  error: string | null;
  /** Latest pipeline progress while `exporting`; null before the first report. */
  progress?: ExportProgress | null;
  onClose: () => void;
  onExport: (req: ExportRequest) => void;
  /** Cancels the running export; while exporting the footer Cancel calls this and the dialog stays open. */
  onCancelExport?: () => void;
}

/** Visible text. `done` counts finished pages, so show the page being worked on. */
export function describeProgress(progress: ExportProgress | null): string {
  if (!progress) return 'Starting export…';
  if (progress.phase === 'render') {
    return `Rendering page ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`;
  }
  return progress.phase === 'compile' ? 'Preparing pages…' : 'Building the file…';
}

/** Screen-reader text: changes only on phase changes and about every 10% of pages. */
export function announceProgress(progress: ExportProgress | null): string {
  if (!progress) return 'Starting export';
  if (progress.phase === 'render') {
    const tenths = Math.floor((progress.done * 10) / Math.max(1, progress.total));
    return tenths === 0 ? 'Rendering pages' : `Rendering pages, ${tenths * 10} percent done`;
  }
  return progress.phase === 'compile' ? 'Preparing pages' : 'Building the file';
}

const FORMAT_TABS: Array<{ id: ExportFormat; label: string }> = [
  { id: 'pdf', label: 'PDF' },
  { id: 'png', label: 'PNG' },
  { id: 'jpeg', label: 'JPG' },
];

const IMAGE_DPI_OPTIONS: ReadonlyArray<readonly [ImageExportDpi, string, string]> = [
  [150, 'Standard, 150 DPI', 'Crisp screen and fast share'],
  [220, 'High, 220 DPI', 'Sharp print and zoom detail'],
];

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  docState,
  defaultFilename,
  selectedPageKeys,
  initialMode,
  exporting,
  error,
  progress = null,
  onClose,
  onExport,
  onCancelExport,
}) => {
  const titleId = useId();
  const filenameId = useId();
  const sliderId = useId();
  const scopeName = useId();
  const passwordId = useId();
  const confirmPasswordId = useId();
  const [filename, setFilename] = useState(defaultFilename);
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [compression, setCompression] = useState<CompressionPreset>('standard');
  const [imageDpi, setImageDpi] = useState<ImageExportDpi>(150);
  const [onlySelected, setOnlySelected] = useState(false);
  const [flattenForms, setFlattenForms] = useState(true);
  const [stripMetadata, setStripMetadata] = useState(true);
  const [protectEnabled, setProtectEnabled] = useState(false);
  const [userPassword, setUserPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [allowPrinting, setAllowPrinting] = useState(true);
  const [allowCopying, setAllowCopying] = useState(true);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFilename(defaultFilename);
      setOnlySelected(selectedPageKeys.size > 0);
      setFormat(initialMode?.format ?? 'pdf');
      setCompression(initialMode?.compression ?? 'standard');
      setProtectEnabled(Boolean(initialMode?.protect));
      setUserPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setAllowPrinting(true);
      setAllowCopying(true);
      setPasswordError(null);
    } else {
      // Scrub password strings from React state immediately when modal closes.
      setUserPassword('');
      setConfirmPassword('');
      setPasswordError(null);
    }
  }, [open, defaultFilename, selectedPageKeys.size, initialMode]);

  const pageKeys =
    onlySelected && selectedPageKeys.size > 0
      ? docState.pages.filter((p) => selectedPageKeys.has(p.key)).map((p) => p.key)
      : undefined;

  const encryption: PdfEncryptionOptions | undefined =
    format === 'pdf' && protectEnabled && userPassword.length > 0
      ? {
          userPassword,
          permissions: {
            printing: allowPrinting ? 'highResolution' : false,
            copying: allowCopying,
            modifying: false,
          },
        }
      : undefined;

  const draftRequest: ExportRequest =
    format === 'pdf'
      ? {
          format: 'pdf',
          filename,
          compression,
          opts: {
            keepFillable: !flattenForms,
            stripMetadata,
            pageKeys,
            encryption,
          },
        }
      : {
          format,
          filename,
          dpi: imageDpi,
          pageKeys,
        };

  const plan = deriveExportPlan(docState, draftRequest);
  const exportPageCount = plan.pageCount;
  const singleSourceEligible = plan.canKeepFillable;
  const effectiveFlatten = !plan.effectiveKeepFillable;
  const effectiveStripMetadata = plan.effectiveStripMetadata;
  const hasRedactions = plan.redactionCount > 0;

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
          hasRedactions
            ? `${plan.redactionCount} ${plan.redactionCount === 1 ? 'redaction' : 'redactions'}`
            : null,
          effectiveStripMetadata ? 'Metadata stripped' : 'Metadata kept',
          protectEnabled
            ? 'AES-256 protected'
            : plan.unlockingEncryptedSource
              ? 'Password removed'
              : null,
          plan.baselineBytes > 0 ? `Source ${formatByteSize(plan.baselineBytes)}` : null,
        ].filter(Boolean)
      : [
          `${exportPageCount} ${exportPageCount === 1 ? 'page' : 'pages'}`,
          format === 'png' ? 'PNG' : 'JPG',
          `${imageDpi} DPI`,
          exportPageCount > 1 ? 'Single ZIP archive' : 'Single image',
        ];

  const downloadLabel = (() => {
    if (exporting) {
      if (format === 'pdf') {
        if (hasRedactions) return 'Redacting…';
        return compression === 'standard' ? 'Compiling…' : 'Compressing…';
      }
      return 'Rendering…';
    }
    if (format === 'pdf') {
      return protectEnabled ? 'Download Protected PDF' : 'Download PDF';
    }
    const ext = format === 'png' ? 'PNG' : 'JPG';
    return exportPageCount === 1
      ? `Download ${ext}`
      : `Download ZIP (${exportPageCount} ${ext}s)`;
  })();

  const handleSubmit = () => {
    if (format === 'pdf' && protectEnabled) {
      if (userPassword.length === 0) {
        setPasswordError('Enter a password or turn off Password protection.');
        return;
      }
      if (userPassword !== confirmPassword) {
        setPasswordError('Passwords do not match.');
        return;
      }
    }
    setPasswordError(null);
    onExport(draftRequest);
  };

  const footer = (
    <>
      <button
        type="button"
        onClick={exporting && onCancelExport ? onCancelExport : onClose}
        className="cursor-pointer rounded-md px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--paper-well)] hover:text-[var(--ink)]"
      >
        {exporting && onCancelExport ? 'Cancel export' : 'Cancel'}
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
                  active
                    ? 'font-semibold text-[var(--ink)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--ink)]'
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
                  name={scopeName}
                  checked={!onlySelected}
                  onChange={() => setOnlySelected(false)}
                  className="accent-[var(--cobalt)]"
                />
                All ({docState.pages.length})
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="radio"
                  name={scopeName}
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
                  max={COMPRESSION_STOPS.length - 1}
                  step={1}
                  value={stopIndex}
                  aria-valuetext={activeStop.label}
                  onChange={(e) => setCompression(COMPRESSION_STOPS[Number(e.target.value)].id)}
                  className="k-slider relative z-10 w-full"
                />
              </div>

              <div className="flex justify-between font-mono-ui text-[11px] text-[var(--text-muted)]">
                {COMPRESSION_STOPS.map((stop) => (
                  <button
                    key={stop.id}
                    type="button"
                    onClick={() => setCompression(stop.id)}
                    className="cursor-pointer hover:text-[var(--ink)]"
                  >
                    {stop.shortLabel}
                  </button>
                ))}
              </div>

              <p className="body-pretty text-xs leading-relaxed text-[var(--text-muted)]">
                {activeStop.note}
              </p>
            </div>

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
                  disabled={hasRedactions}
                  aria-pressed={effectiveStripMetadata}
                  onClick={() => setStripMetadata((v) => !v)}
                  className="safeguard-btn flex-1 cursor-pointer px-2.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-75"
                >
                  Strip metadata
                </button>
              </div>
              {hasRedactions ? (
                <div className="flex items-start gap-2 rounded-md border border-[var(--vermilion)]/25 bg-[var(--vermilion)]/6 px-3 py-2 text-xs text-[var(--ink)]">
                  <ShieldAlert
                    className="mt-0.5 size-3.5 shrink-0 text-[var(--vermilion)]"
                    aria-hidden="true"
                  />
                  <span className="leading-relaxed">
                    <strong>Permanent redaction active:</strong> {plan.redactedPageIndices.length}{' '}
                    redacted {plan.redactedPageIndices.length === 1 ? 'page' : 'pages'} will be
                    burned to 220 DPI raster and all metadata purged so hidden text is irreversibly
                    destroyed. Other pages stay crisp vector.
                  </span>
                </div>
              ) : !singleSourceEligible ? (
                <p className="text-xs text-[var(--text-muted)]">
                  {compression !== 'standard'
                    ? 'Compressed presets automatically flatten form fields into raster pages.'
                    : 'Merging, deleting, or reordering pages requires flattening so removed data is purged.'}
                </p>
              ) : null}
            </div>

            {/* Password Protection (AES-256) & Unlock Status */}
            <div className="space-y-2.5 rounded-lg border border-[var(--rule)] bg-[var(--paper)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={protectEnabled}
                    onChange={(e) => {
                      setProtectEnabled(e.target.checked);
                      setPasswordError(null);
                    }}
                    className="accent-[var(--cobalt)]"
                  />
                  <Lock className="size-3.5 text-[var(--cobalt-ink)]" aria-hidden="true" />
                  <span>Password protect PDF</span>
                </label>
                <span className="rounded bg-[var(--paper-well)] px-1.5 py-0.5 font-mono-ui text-[10px] font-medium text-[var(--text-muted)]">
                  AES-256
                </span>
              </div>

              {plan.unlockingEncryptedSource && (
                <div className="flex items-center gap-1.5 rounded-md bg-[var(--forest-tint)] px-2.5 py-1.5 text-xs text-[var(--forest)]">
                  <LockOpen className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Unlocked — open password will be removed on export.</span>
                </div>
              )}

              {protectEnabled && (
                <div className="space-y-2.5 pt-1">
                  <div>
                    <label
                      htmlFor={passwordId}
                      className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]"
                    >
                      Open password
                    </label>
                    <div className="relative">
                      <input
                        id={passwordId}
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={userPassword}
                        onChange={(e) => {
                          setUserPassword(e.target.value);
                          setPasswordError(null);
                        }}
                        placeholder="Enter password to encrypt…"
                        className="w-full rounded-md border border-[var(--rule-strong)] bg-[var(--paper-raised)] py-1.5 pl-3 pr-9 text-xs text-[var(--ink)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--ink)]"
                      >
                        {showPassword ? (
                          <EyeOff className="size-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="size-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor={confirmPasswordId}
                      className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]"
                    >
                      Confirm password
                    </label>
                    <input
                      id={confirmPasswordId}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        setPasswordError(null);
                      }}
                      placeholder="Re-enter password…"
                      className="w-full rounded-md border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-3 py-1.5 text-xs text-[var(--ink)]"
                    />
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-0.5 text-xs text-[var(--text-muted)]">
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={allowPrinting}
                        onChange={(e) => setAllowPrinting(e.target.checked)}
                        className="accent-[var(--cobalt)]"
                      />
                      Allow printing
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={allowCopying}
                        onChange={(e) => setAllowCopying(e.target.checked)}
                        className="accent-[var(--cobalt)]"
                      />
                      Allow copying text
                    </label>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-[var(--rule)] bg-[var(--paper)] p-3.5">
            <div className="mb-2 text-xs font-medium text-[var(--text-muted)]">Image resolution</div>
            <div role="radiogroup" aria-label="Image resolution" className="grid grid-cols-2 gap-2">
              {IMAGE_DPI_OPTIONS.map(([dpiVal, title, sub]) => {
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

        <div className="text-xs text-[var(--text-muted)]">
          <span aria-hidden="true">{exporting && describeProgress(progress)}</span>
          <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {exporting && announceProgress(progress)}
          </span>
        </div>

        {(passwordError || error) && (
          <div
            role="alert"
            className="rounded-md border border-[var(--vermilion)]/30 bg-[var(--vermilion)]/8 px-3 py-2 text-xs text-[var(--vermilion)]"
          >
            {passwordError || error}
          </div>
        )}
      </div>
    </Modal>
  );
};
