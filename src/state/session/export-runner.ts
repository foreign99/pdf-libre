import type { ExportRequest } from '../../export/export-pipeline';
import type { SessionContext } from './context';
import type { RenderProxyLike } from './types';
import { errorMessage } from './util';

const EXPORT_DONE_RESET_MS = 2200;

export interface ExportRunner {
  runExport(req: ExportRequest): Promise<boolean>;
  clearExportError(): void;
  clearResetTimer(): void;
}

export function createExportRunner<TProxy extends RenderProxyLike>(
  ctx: SessionContext<TProxy>,
): ExportRunner {
  const { state, deps } = ctx;

  function clearResetTimer(): void {
    if (state.exportResetTimer !== null) {
      clearTimeout(state.exportResetTimer);
      state.exportResetTimer = null;
    }
  }

  return {
    clearResetTimer,

    async runExport(req: ExportRequest): Promise<boolean> {
      if (state.exporting || state.disposed) return false;
      const epoch = state.sessionEpoch;
      state.exporting = true;
      state.exportStatus = 'exporting';
      state.exportError = null;
      clearResetTimer();
      ctx.emit();

      try {
        const result = await deps.exportPipeline.run(state.history.present, req);
        if (state.disposed || epoch !== state.sessionEpoch) return false;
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
        if (!state.disposed && epoch === state.sessionEpoch) {
          state.exportStatus = 'idle';
          state.exportError = errorMessage(err, 'Failed to export.');
          ctx.emit();
        }
        return false;
      } finally {
        state.exporting = false;
        if (!state.disposed) ctx.emit();
      }
    },

    clearExportError(): void {
      if (state.exportError === null) return;
      state.exportError = null;
      ctx.emit();
    },
  };
}
