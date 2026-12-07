import { zipSync } from 'fflate';

export interface ZipImageEntry {
  filename: string;
  bytes: Uint8Array;
}

const UNSAFE_ZIP_ENTRY_RE = /[\\/:*?"<>|\x00-\x1f\x7f]+/g;

function sanitizeZipEntryName(name: string, index: number): string {
  const flat = name
    .replace(UNSAFE_ZIP_ENTRY_RE, '-')
    .replace(/^\.+/, '')
    .trim();
  return flat || `file-${index + 1}`;
}

export function buildImageZip(entries: ZipImageEntry[]): Uint8Array {
  const archive: Record<string, Uint8Array> = Object.create(null);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    archive[sanitizeZipEntryName(entry.filename, i)] = entry.bytes;
  }
  return zipSync(archive, { level: 0 });
}
