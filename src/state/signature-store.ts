import type { SignatureAsset } from './doc-state';

const DB_NAME = 'pdf-libre-vault';
const STORE_NAME = 'signatures';
const DB_VERSION = 1;
const FORBIDDEN_IDS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_PNG_BYTES = 5 * 1024 * 1024;

function isValidSignatureAsset(raw: unknown): raw is SignatureAsset {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    obj.id.length === 0 ||
    FORBIDDEN_IDS.has(obj.id) ||
    typeof obj.label !== 'string' ||
    typeof obj.createdAt !== 'number' ||
    !Number.isFinite(obj.createdAt)
  ) {
    return false;
  }
  if (obj.kind === 'text') {
    return typeof obj.text === 'string' && typeof obj.color === 'string';
  }
  if (obj.kind === 'png') {
    return (
      obj.bytes instanceof Uint8Array &&
      obj.bytes.byteLength > 0 &&
      obj.bytes.byteLength <= MAX_PNG_BYTES &&
      typeof obj.width === 'number' &&
      typeof obj.height === 'number' &&
      Number.isFinite(obj.width) &&
      Number.isFinite(obj.height)
    );
  }
  return false;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadSavedSignatures(): Promise<SignatureAsset[]> {
  if (typeof indexedDB === 'undefined') return [];
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const raw = await new Promise<unknown[]>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    return raw.filter(isValidSignatureAsset);
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

export async function saveSignatureLocally(asset: SignatureAsset): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(asset);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    });
  } finally {
    db.close();
  }
}

export async function deleteSignatureLocally(id: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    });
  } finally {
    db.close();
  }
}

export async function wipeAllLocalSignatures(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    });
  } finally {
    db.close();
  }
}
