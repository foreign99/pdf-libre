import { describe, expect, it } from 'vitest';
import { announceProgress, describeProgress } from '../src/ui/ExportModal';

const render = (done: number, total: number) => ({ phase: 'render' as const, done, total });

describe('export progress text', () => {
  it('shows the page being worked on, capped at the total', () => {
    expect(describeProgress(render(0, 100))).toBe('Rendering page 1 of 100');
    expect(describeProgress(render(41, 100))).toBe('Rendering page 42 of 100');
    expect(describeProgress(render(100, 100))).toBe('Rendering page 100 of 100');
  });

  it('announces only phase changes and about every 10 percent', () => {
    const announced = new Set<string>();
    for (let done = 1; done <= 100; done++) announced.add(announceProgress(render(done, 100)));
    expect(announced.size).toBeLessThanOrEqual(11);
    expect(announceProgress(render(11, 100))).toBe(announceProgress(render(19, 100)));
    expect(announceProgress(render(20, 100))).not.toBe(announceProgress(render(19, 100)));
    expect(announceProgress({ phase: 'compile', done: 0, total: 1 })).toBe('Preparing pages');
    expect(announceProgress({ phase: 'assemble', done: 0, total: 1 })).toBe('Building the file');
  });
});
