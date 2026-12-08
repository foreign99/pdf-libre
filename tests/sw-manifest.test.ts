import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeBuildId, precacheUrls } from '../build/sw-manifest';

let dir: string;

function put(path: string, content: string) {
  const full = join(dir, path);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sw-manifest-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('precacheUrls', () => {
  it('excludes host, crawler, shell and character-map files and licenses', () => {
    for (const path of [
      'sw.js',
      '_headers',
      'robots.txt',
      'sitemap.xml',
      'index.html',
      'pdfjs/v6.5.438/cmaps/Adobe-Japan1-UCS2.bcmap',
      'pdfjs/v6.5.438/LICENSE',
      'LICENSE.txt',
      'assets/index-abc.js',
      'manifest.webmanifest',
    ]) {
      put(path, 'x');
    }
    expect(precacheUrls(dir)).toEqual(['./assets/index-abc.js', './manifest.webmanifest']);
  });

  it('returns sorted URLs relative to sw.js, with forward slashes', () => {
    put('b.js', '1');
    put('assets/z.js', '1');
    put('assets/a/deep.css', '1');
    expect(precacheUrls(dir)).toEqual(['./assets/a/deep.css', './assets/z.js', './b.js']);
  });
});

describe('computeBuildId', () => {
  const versions = ['6.5.438', '1.0.0'];

  it('is stable for identical content', () => {
    put('a.js', 'one');
    put('assets/b.js', 'two');
    expect(computeBuildId(dir, versions)).toBe(computeBuildId(dir, versions));
    expect(computeBuildId(dir, versions)).toMatch(/^[0-9a-f]{12}$/);
  });

  it('changes when any file changes', () => {
    put('a.js', 'one');
    put('assets/b.js', 'two');
    const before = computeBuildId(dir, versions);
    put('assets/b.js', 'twp');
    expect(computeBuildId(dir, versions)).not.toBe(before);
  });

  it('changes when a file is added', () => {
    put('a.js', 'one');
    const before = computeBuildId(dir, versions);
    put('c.js', '');
    expect(computeBuildId(dir, versions)).not.toBe(before);
  });

  it('changes when a version changes', () => {
    put('a.js', 'one');
    expect(computeBuildId(dir, versions)).not.toBe(computeBuildId(dir, ['6.5.439', '1.0.0']));
  });
});
