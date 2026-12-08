import type { ExportProgress, ExportRequest } from '../../export/export-pipeline';
import type { SessionContext } from './context';
import type { RenderProxyLike } from './types';
import { errorMessage } from './util';

const EXPORT_DONE_RESET_MS = 2200;

export interface ExportRunner {
  runExport(req: ExportRequest): Promise<boolean>;
  clearExportError(): void;
  clearResetTimer(): void;
  cancelExport(): void;
  /** Aborts an in-flight export without a toast; used when the document or session goes away. */
  abortSilently(): void;
}

export function createExportRunner<TProxy extends RenderProxyLike>(
  ctx: SessionContext<TProxy>,
): ExportRunner {
  const { state, deps } = ctx;
  /**
   * Settlement of the latest pipeline run. The worker cannot be cancelled, so a cancelled run keeps
   * its structured-clone copy of the sources until it finishes; the next run waits for that.
   */
  let pipelineSettled: Promise<void> | null = null;

  function clearResetTimer(): void {
    if (state.exportResetTimer !== null) {
      clearTimeout(state.exportResetTimer);
      state.exportResetTimer = null;
    }
  }

  /** Detaches the in-flight run so its late result is ignored and a new export may start. */
  function detachInFlight(): boolean {
    const controller = state.exportAbort;
    if (!controller) return false;
    state.exportAbort = null;
    controller.abort();
    state.exporting = false;
    state.exportProgress = null;
    return true;
  }

  return {
    clearResetTimer,

    async runExport(req: ExportRequest): Promise<boolean> {
      if (state.exporting || state.disposed) return false;
      const epoch = state.sessionEpoch;
      const controller = new AbortController();
      const isCurrent = (): boolean =>
        state.exportAbort === controller && !state.disposed && epoch === state.sessionEpoch;
      state.exportAbort = controller;
      state.exporting = true;
      state.exportStatus = 'exporting';
      state.exportError = null;
      state.exportProgress = null;
      clearResetTimer();
      ctx.emit();

      const onProgress = (progress: ExportProgress): void => {
        if (!isCurrent()) return;
        state.exportProgress = progress;
        ctx.emit();
      };

      try {
        const earlier = pipelineSettled;
        if (earlier) {
          await earlier;
          if (!isCurrent()) return false;
        }
        const running = deps.exportPipeline.run(state.history.present, req, {
          onProgress,
          signal: controller.signal,
        });
        const settled: Promise<void> = running.then(
          () => undefined,
          () => undefined,
        );
        pipelineSettled = settled;
        void settled.then(() => {
          if (pipelineSettled === settled) pipelineSettled = null;
        });
        const result = await running;
        if (!isCurrent()) return false;
        deps.downloadFile(result.bytes, result.filename, result.mimeType);
        ctx.appendToast({ ...result.toastMessage, tone: 'success' });
        state.exportStatus = 'done';
        state.exportResetTimer = setTimeout(() => {
          state.exportResetTimer = null;
          if (!state.disposed && epoch === state.sessionEpoch) {
            state.exportStatus = 'idle';
            ctx.emit();
          }
        }, EXPORT_DONE_RESET_MS);
        ctx.emit();
        return true;
      } catch (err) {
        if (isCurrent()) {
          state.exportStatus = 'idle';
          state.exportError = errorMessage(err, 'Failed to export.');
          ctx.emit();
        }
        return false;
      } finally {
        // A cancelled run already reset these; do not clobber a newer export's flags.
        if (state.exportAbort === controller) {
          state.exportAbort = null;
          state.exporting = false;
          state.exportProgress = null;
          if (!state.disposed) ctx.emit();
        }
      }
    },

    clearExportError(): void {
      if (state.exportError === null) return;
      state.exportError = null;
      ctx.emit();
    },

    cancelExport(): void {
      if (!detachInFlight()) return;
      state.exportStatus = 'idle';
      state.exportError = null;
      ctx.appendToast({
        title: 'Export cancelled',
        detail: 'Nothing was downloaded',
        tone: 'neutral',
      });
      ctx.emit();
    },

    abortSilently(): void {
      detachInFlight();
    },
  };
}
