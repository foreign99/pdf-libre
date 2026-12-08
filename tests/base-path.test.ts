import { describe, expect, it } from 'vitest';
import { resolveBasePath } from '../build/base-path';

describe('resolveBasePath', () => {
  it('defaults to the root', () => {
    expect(resolveBasePath(undefined)).toBe('/');
    expect(resolveBasePath('')).toBe('/');
    expect(resolveBasePath('  ')).toBe('/');
    expect(resolveBasePath('/')).toBe('/');
  });

  it('adds the leading and trailing slash', () => {
    expect(resolveBasePath('pdf-libre')).toBe('/pdf-libre/');
    expect(resolveBasePath('/pdf-libre')).toBe('/pdf-libre/');
    expect(resolveBasePath('/pdf-libre/')).toBe('/pdf-libre/');
    expect(resolveBasePath('//tools/pdf//')).toBe('/tools/pdf/');
  });

  it('rejects anything that is not a plain path', () => {
    for (const bad of ['https://example.com/app', '/a b/', '/a/../b?x=1', '/a//b/', '/"x"/']) {
      expect(() => resolveBasePath(bad), bad).toThrow(/BASE_PATH/);
    }
  });
});
