import type { RenderDocument } from '../../render/pdfjs';
import {
  deleteSignatureLocally,
  loadSavedSignatures,
  saveSignatureLocally,
  wipeAllLocalSignatures,
} from '../signature-store';
import type { SignatureVaultAdapter } from './types';

export const defaultSignatureVault: SignatureVaultAdapter = {
  load: loadSavedSignatures,
  save: saveSignatureLocally,
  remove: deleteSignatureLocally,
  wipeAll: wipeAllLocalSignatures,
};

export async function defaultOpenRenderProxy(
  bytes: Uint8Array,
  password: string,
): Promise<RenderDocument> {
  // Lazy-import pdf.js so Node unit tests never evaluate browser DOM/worker globals.
  const { openPdfForRender } = await import('../../render/pdfjs');
  return openPdfForRender(bytes, password);
}
