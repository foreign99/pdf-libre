import { isValidSignatureAsset } from '../signature-store';
import type { SignatureAsset } from '../doc-state';
import type { SessionContext } from './context';
import type {
  RenderProxyLike,
  SignaturePersistResult,
  VaultActionResult,
} from './types';
import { errorMessage } from './util';

export interface SignatureVaultController {
  hydrate(): Promise<void>;
  saveSignature(asset: SignatureAsset, rememberOnDevice: boolean): Promise<SignaturePersistResult>;
  deleteSignature(id: string): Promise<VaultActionResult>;
  wipeSavedSignatures(): Promise<VaultActionResult>;
  selectSignature(id: string): void;
}

export function createSignatureVault<TProxy extends RenderProxyLike>(
  ctx: SessionContext<TProxy>,
): SignatureVaultController {
  const { state, deps } = ctx;
  const { signatureVault } = deps;

  function enqueueVaultOp<T>(op: () => Promise<T>): Promise<T> {
    const next = state.vaultQueue.then(op, op);
    state.vaultQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  return {
    async hydrate(): Promise<void> {
      const startVaultEpoch = state.vaultEpoch;
      try {
        const loaded = await signatureVault.load();
        if (state.disposed || startVaultEpoch !== state.vaultEpoch) return;
        const valid = loaded.filter(isValidSignatureAsset);
        if (valid.length === 0) return;

        for (const asset of valid) {
          state.savedSignatureIds.add(asset.id);
        }
        ctx.dispatchHistory({ type: 'HYDRATE_SIGNATURES', assets: valid });
        if (!state.activeSignatureId) {
          state.activeSignatureId = valid[0].id;
        }
        ctx.emit();
      } catch {
        // Ignore startup vault read failure; user can still create session signatures
      }
    },

    async saveSignature(
      asset: SignatureAsset,
      rememberOnDevice: boolean,
    ): Promise<SignaturePersistResult> {
      ctx.dispatchHistory({ type: 'ADD_SIGNATURE', asset });
      state.activeSignatureId = asset.id;
      state.activeTool = 'signature';

      if (!rememberOnDevice) {
        ctx.appendToast({
          title: 'Signature ready',
          detail: 'Active for this session',
          tone: 'success',
        });
        ctx.emit();
        return { ok: true, persisted: false };
      }

      const startVaultEpoch = state.vaultEpoch;
      state.cancelledSaveIds.delete(asset.id);
      state.pendingSaveIds.add(asset.id);
      ctx.emit();

      return enqueueVaultOp(async (): Promise<SignaturePersistResult> => {
        const isStale = (): boolean =>
          state.disposed ||
          startVaultEpoch !== state.vaultEpoch ||
          state.cancelledSaveIds.has(asset.id);

        if (isStale()) {
          state.pendingSaveIds.delete(asset.id);
          return { ok: false, persisted: false };
        }

        try {
          await signatureVault.save(asset);
          state.pendingSaveIds.delete(asset.id);
          if (isStale()) {
            // A wipe or delete raced with this save; delete/wipe queued next will remove it from IDB.
            return { ok: false, persisted: false };
          }
          state.savedSignatureIds.add(asset.id);
          ctx.appendToast({
            title: 'Signature ready',
            detail: 'Saved locally on this device',
            tone: 'success',
          });
          ctx.emit();
          return { ok: true, persisted: true };
        } catch (err) {
          state.pendingSaveIds.delete(asset.id);
          const message = errorMessage(err, 'Could not save signature to device storage.');
          if (isStale()) {
            return { ok: false, persisted: false, error: message };
          }
          ctx.appendToast({
            title: 'Signature active for session only',
            detail: 'Could not save to device storage',
            tone: 'warning',
          });
          ctx.emit();
          return { ok: false, persisted: false, error: message };
        }
      });
    },

    async deleteSignature(id: string): Promise<VaultActionResult> {
      const needsVaultRemove = state.savedSignatureIds.has(id) || state.pendingSaveIds.has(id);
      state.cancelledSaveIds.add(id);
      state.savedSignatureIds.delete(id);
      ctx.dispatchHistory({ type: 'REMOVE_SIGNATURE', signatureId: id });
      ctx.emit();

      if (!needsVaultRemove) {
        return { ok: true };
      }

      return enqueueVaultOp(async (): Promise<VaultActionResult> => {
        try {
          await signatureVault.remove(id);
          state.pendingSaveIds.delete(id);
          return { ok: true };
        } catch (err) {
          const message = errorMessage(err, 'Could not delete signature from device storage.');
          if (!state.disposed) {
            ctx.appendToast({
              title: 'Removed from session only',
              detail: 'Could not delete from device storage',
              tone: 'warning',
            });
            ctx.emit();
          }
          return { ok: false, error: message };
        }
      });
    },

    async wipeSavedSignatures(): Promise<VaultActionResult> {
      state.vaultEpoch += 1;
      state.savedSignatureIds.clear();
      ctx.dispatchHistory({ type: 'WIPE_SIGNATURES' });
      state.activeSignatureId = null;
      if (state.activeTool === 'signature') {
        state.activeTool = 'select';
      }
      ctx.emit();

      return enqueueVaultOp(async (): Promise<VaultActionResult> => {
        try {
          await signatureVault.wipeAll();
          state.pendingSaveIds.clear();
          state.cancelledSaveIds.clear();
          if (!state.disposed) {
            ctx.appendToast({
              title: 'Saved signatures wiped',
              detail: 'Removed from device storage',
              tone: 'warning',
            });
            ctx.emit();
          }
          return { ok: true };
        } catch (err) {
          const message = errorMessage(err, 'Could not wipe saved signatures from device storage.');
          if (!state.disposed) {
            ctx.appendToast({
              title: 'Cleared from memory only',
              detail: 'Could not wipe device storage',
              tone: 'warning',
            });
            ctx.emit();
          }
          return { ok: false, error: message };
        }
      });
    },

    selectSignature(id: string): void {
      if (!Object.hasOwn(state.history.present.signatures, id)) return;
      state.activeSignatureId = id;
      state.activeTool = 'signature';
      ctx.emit();
    },
  };
}
