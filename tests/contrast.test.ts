import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../src/index.css', import.meta.url)), 'utf8');

function readTokens(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Missing block ${selector}`);
  const end = css.indexOf('\n}', start);
  const tokens = new Map<string, string>();
  for (const m of css.slice(start, end).matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    tokens.set(m[1], m[2]);
  }
  return tokens;
}

function channel(hex: string, offset: number): number {
  const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  return 0.2126 * channel(h, 0) + 0.7152 * channel(h, 2) + 0.0722 * channel(h, 4);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const THEMES = { light: ':root', dark: '[data-theme="dark"]' } as const;
const SURFACES = ['--paper', '--paper-raised', '--paper-well'];
const TEXT_TOKENS = ['--ink', '--text', '--text-muted', '--text-faint'];
const ACCENT_TEXT_TOKENS = ['--cobalt-ink', '--forest', '--ochre', '--vermilion'];
const AA = 4.5;

describe.each(Object.entries(THEMES))('%s theme contrast', (_name, selector) => {
  const tokens = readTokens(selector);
  const get = (token: string) => {
    const value = tokens.get(token);
    if (!value) throw new Error(`${token} is not a hex token in ${selector}`);
    return value;
  };

  const pairs = [
    ...TEXT_TOKENS.flatMap((t) => SURFACES.map((s) => [t, s] as const)),
    ...ACCENT_TEXT_TOKENS.flatMap((t) => SURFACES.slice(0, 2).map((s) => [t, s] as const)),
    ['--cobalt-fg', '--cobalt'] as const,
  ];

  it.each(pairs)('%s on %s is at least 4.5:1', (fg, bg) => {
    const ratio = contrast(get(fg), get(bg));
    console.info(`${_name} ${fg} ${get(fg)} on ${bg} ${get(bg)}: ${ratio.toFixed(2)}`);
    expect(ratio).toBeGreaterThanOrEqual(AA);
  });
});

describe.each(Object.entries(THEMES))('%s theme instrument bar contrast', (_name, selector) => {
  const tokens = readTokens(selector);
  const pairs = [
    ['--instrument-text', '--instrument'],
    ['--instrument-text', '--instrument-raised'],
    ['--instrument-muted', '--instrument'],
    ['--instrument-muted', '--instrument-raised'],
  ] as const;

  it.each(pairs)('%s on %s is at least 4.5:1', (fg, bg) => {
    expect(contrast(tokens.get(fg)!, tokens.get(bg)!)).toBeGreaterThanOrEqual(AA);
  });
});

describe('page-context tokens (never themed)', () => {
  const light = readTokens(':root');
  const dark = readTokens('[data-theme="dark"]');

  it('are not redefined in the dark theme', () => {
    expect([...dark.keys()].filter((k) => k.startsWith('--page-') || k === '--search-hit')).toEqual([]);
  });

  it.each([
    ['--page-field-text', '--page-field-tint'],
    ['--page-field-text', '--page-field-tint-hover'],
    ['--page-field-text', '--page-surface'],
  ] as const)('%s on %s is at least 4.5:1', (fg, bg) => {
    expect(contrast(light.get(fg)!, light.get(bg)!)).toBeGreaterThanOrEqual(AA);
  });
});
