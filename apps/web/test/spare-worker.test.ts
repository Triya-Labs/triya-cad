// M4-22: a drawing's engine worker starts while its file is still being read, so the modules it
// loads are loaded by the time the drawing opens rather than after.
import { describe, expect, it, vi } from 'vitest';
import { SpareWorker } from '../src/spare-worker';

const worker = (n: number) => ({ n, terminate: vi.fn() });

describe('SpareWorker', () => {
  it('hands out the worker started ahead, then starts the next one only when asked', () => {
    let made = 0;
    const create = vi.fn(() => worker(++made));
    const spare = new SpareWorker(create);
    expect(create).not.toHaveBeenCalled();
    spare.start();
    spare.start();
    expect(create).toHaveBeenCalledTimes(1);
    expect(spare.take().n).toBe(1);
    // None waiting: a new one.
    expect(spare.take().n).toBe(2);
    spare.start();
    expect(spare.take().n).toBe(3);
    expect(create).toHaveBeenCalledTimes(3);
  });

  it('warms a spare it starts ahead, not one started for the job about to take it (M10-01 part 4b)', () => {
    let made = 0;
    const warm = vi.fn();
    const spare = new SpareWorker(() => worker(++made), warm);
    spare.start();
    spare.start();
    expect(warm.mock.calls.map(([w]) => (w as { n: number }).n)).toEqual([1]);
    expect(spare.take().n).toBe(1);
    // The open's own start: its job takes it at once.
    spare.startCold();
    expect(spare.take().n).toBe(2);
    // None waiting: a new one, for the job, not warmed.
    expect(spare.take().n).toBe(3);
    expect(warm).toHaveBeenCalledTimes(1);
  });

  it('gives the warm-up of a spare what it was started with (M10-01 part 4c)', () => {
    let made = 0;
    const warm = vi.fn();
    const spare = new SpareWorker<ReturnType<typeof worker>, string>(() => worker(++made), warm);
    spare.start('render port');
    // One waits: nothing starts, and nothing is warmed with the second.
    spare.start('another');
    spare.take();
    spare.start();
    expect(warm.mock.calls.map(([w, with_]) => [(w as { n: number }).n, with_])).toEqual([
      [1, 'render port'],
      [2, undefined],
    ]);
  });

  it('ends a spare nobody took', () => {
    const w = worker(1);
    const spare = new SpareWorker(() => w);
    spare.start();
    spare.discard();
    expect(w.terminate).toHaveBeenCalledTimes(1);
    spare.discard();
    expect(w.terminate).toHaveBeenCalledTimes(1);
    expect(spare.take()).toBe(w);
  });
});
