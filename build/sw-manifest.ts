import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// Not precached: the service worker itself, host config, crawler files, and the pdf.js character maps
// (about 170 files only needed for some CJK PDFs; they are cached when first requested).
// index.html is also skipped: hosts such as Cloudflare Pages redirect /index.html to /, and a redirected
// response cannot answer a navigation. The shell is precached once, as './'.
export const PRECACHE_EXCLUDE = [
  /^sw\.js$/,
  /^_headers$/,
  /^robots\.txt$/,
  /^sitemap\.xml$/,
  /^index\.html$/,
  /^pdfjs\/[^/]+\/cmaps\//,
  /(^|\/)LICENSE[^/]*$/,
];

export function listFiles(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full, base) : [relative(base, full).split(sep).join('/')];
  });
}

// URLs are relative to sw.js, which sits at the root of the build, so the same worker works on a sub-path host.
export function precacheUrls(outDir: string): string[] {
  return listFiles(outDir)
    .filter((path) => !PRECACHE_EXCLUDE.some((pattern) => pattern.test(path)))
    .sort()
    .map((path) => `./${path}`);
}

// Hash of every emitted file (path + bytes), so a change to any public/ file or bundle changes the cache name.
// sw.js is hashed from its unstamped source (placeholders intact). The id is stable for a given checkout and
// build platform; line endings of text files in public/ are pinned by .gitattributes.
export function computeBuildId(outDir: string, versions: string[]): string {
  const hash = createHash('sha256');
  hash.update(JSON.stringify(versions));
  for (const path of listFiles(outDir).sort()) {
    hash.update(`\0${path}\0`);
    hash.update(readFileSync(join(outDir, path)));
  }
  return hash.digest('hex').slice(0, 12);
}
