import { zipSync } from 'fflate';

export interface ZipImageEntry {
  filename: string;
  bytes: Uint8Array;
}

export function buildImageZip(entries: ZipImageEntry[]): Uint8Array {
  const archive: Record<string, Uint8Array> = Object.create(null);
  for (const entry of entries) {
    archive[entry.filename] = entry.bytes;
  }
  return zipSync(archive, { level: 0 });
}
