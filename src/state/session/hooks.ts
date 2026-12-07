import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { RenderDocument } from '../../render/pdfjs';
import type { SignatureAsset } from '../doc-state';
import {
  createDocumentSession,
  type DocumentSession,
  type DocumentSessionSnapshot,
} from '../document-session';

function toBlobPart(bytes: Uint8Array): ArrayBuffer {
  if (bytes.buffer instanceof ArrayBuffer) {
    if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
      return bytes.buffer;
    }
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Shared document-level PNG signature Blob URL cache (1 URL per PNG signature across all pages).
 */
export function usePngSignatureUrls(
  signatures: Record<string, SignatureAsset>,
): Record<string, string> {
  const cacheRef = useRef<Map<string, { bytes: Uint8Array; url: string }>>(new Map());
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    const cache = cacheRef.current;
    let changed = false;

    for (const [id, entry] of cache.entries()) {
      const asset = Object.hasOwn(signatures, id) ? signatures[id] : undefined;
      if (asset?.kind !== 'png' || asset.bytes !== entry.bytes) {
        URL.revokeObjectURL(entry.url);
        cache.delete(id);
        changed = true;
      }
    }

    for (const asset of Object.values(signatures)) {
      if (asset.kind !== 'png' || cache.has(asset.id)) continue;
      const url = URL.createObjectURL(new Blob([toBlobPart(asset.bytes)], { type: 'image/png' }));
      cache.set(asset.id, { bytes: asset.bytes, url });
      changed = true;
    }

    if (changed) {
      const next: Record<string, string> = {};
      for (const [id, entry] of cache.entries()) {
        next[id] = entry.url;
      }
      setUrls(next);
    }
  }, [signatures]);

  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      for (const entry of cache.values()) {
        URL.revokeObjectURL(entry.url);
      }
      cache.clear();
    };
  }, []);

  return urls;
}

export function useActivePageObserver(
  containerRef: { readonly current: HTMLElement | null },
  pages: readonly { key: string }[],
  onActivePageChange: (key: string) => void,
): void {
  const pageKeysSignature = pages.map((p) => p.key).join('|');

  useEffect(() => {
    const root = containerRef.current;
    if (!pageKeysSignature || !root || typeof IntersectionObserver === 'undefined') return;

    const ratios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset.pageKey;
          if (key) ratios.set(key, entry.intersectionRatio);
        }
        let bestKey: string | null = null;
        let bestRatio = 0;
        for (const [key, ratio] of ratios) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestKey = key;
          }
        }
        if (bestKey) onActivePageChange(bestKey);
      },
      { root, threshold: [0.1, 0.25, 0.5, 0.75] },
    );

    root.querySelectorAll<HTMLElement>('[data-page-key]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [containerRef, pageKeysSignature, onActivePageChange]);
}

export interface UseDocumentSessionResult {
  snapshot: DocumentSessionSnapshot<RenderDocument>;
  session: DocumentSession<RenderDocument>;
  pngUrls: Record<string, string>;
}

export function useDocumentSession(): UseDocumentSessionResult {
  const sessionRef = useRef<DocumentSession<RenderDocument> | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = createDocumentSession<RenderDocument>();
  }
  const session = sessionRef.current;
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const pngUrls = usePngSignatureUrls(snapshot.docState.signatures);

  useEffect(() => {
    void session.init();
    return () => {
      session.dispose();
    };
  }, [session]);

  return { snapshot, session, pngUrls };
}
