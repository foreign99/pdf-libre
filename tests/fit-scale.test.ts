import { describe, expect, it } from 'vitest';
import { computeFitScale, MAX_SCALE, MIN_SCALE } from '../src/ui/use-viewer-zoom';

describe('computeFitScale', () => {
  it('fits a Letter page into a 390px container with 48px padding', () => {
    expect(computeFitScale(390, 48, 612)).toBe(0.56);
  });

  it('clamps to the scale limits', () => {
    expect(computeFitScale(3000, 48, 612)).toBe(MAX_SCALE);
    expect(computeFitScale(100, 48, 612)).toBe(MIN_SCALE);
  });

  it('returns the minimum when padding exceeds the container', () => {
    expect(computeFitScale(40, 48, 612)).toBe(MIN_SCALE);
  });

  it('returns null for unmeasurable input', () => {
    expect(computeFitScale(0, 48, 612)).toBeNull();
    expect(computeFitScale(390, 48, 0)).toBeNull();
    expect(computeFitScale(Number.NaN, 48, 612)).toBeNull();
  });
});
