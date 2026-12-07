import type { SignatureAsset } from './doc-state';

const DB_NAME = 'pdf-libre-vault';
const STORE_NAME = 'signatures';
const DB_VERSION = 1;
const FORBIDDEN_IDS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_PNG_BYTES = 5 * 1024 * 1024;

export function isValidSignatureAsset(raw: unknown): raw is SignatureAsset {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  for (const forbidden of FORBIDDEN_IDS) {
    if (Object.hasOwn(obj, forbidden)) return false;
  }
  if (
    !Object.hasOwn(obj, 'id') ||
    typeof obj.id !== 'string' ||
    obj.id.length === 0 ||
    FORBIDDEN_IDS.has(obj.id) ||
    !Object.hasOwn(obj, 'label') ||
    typeof obj.label !== 'string' ||
    !Object.hasOwn(obj, 'createdAt') ||
    typeof obj.createdAt !== 'number' ||
    !Number.isFinite(obj.createdAt)
  ) {
    return false;
  }
  if (obj.kind === 'text') {
    return (
      Object.hasOwn(obj, 'text') &&
      typeof obj.text === 'string' &&
      Object.hasOwn(obj, 'color') &&
      typeof obj.color === 'string'
    );
  }
  if (obj.kind === 'png') {
    return (
      Object.hasOwn(obj, 'bytes') &&
      obj.bytes instanceof Uint8Array &&
      obj.bytes.byteLength > 0 &&
      obj.bytes.byteLength <= MAX_PNG_BYTES &&
      Object.hasOwn(obj, 'width') &&
      typeof obj.width === 'number' &&
      Number.isFinite(obj.width) &&
      obj.width > 0 &&
      Object.hasOwn(obj, 'height') &&
      typeof obj.height === 'number' &&
      Number.isFinite(obj.height) &&
      obj.height > 0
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
