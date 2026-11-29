// M10-01 part 2b (DEC-100): a drawing's first render worker starts with its open and gets the
// document from the I/O worker; the drawing's first canvas takes it, and a drawing that closes
// (or fails to open) before any canvas did ends it. Part 4c (DEC-106): one started ahead of the
// open warms up on the I/O worker's warm-up drawing, and the next open takes it.
import { describe, expect, it, vi } from 'vitest';
import { PreloadedRenderers } from './preloaded';

interface Fake {
  readonly n: number;
  readonly terminate: ReturnType<typeof vi.fn<() => void>>;
  readonly got: string[];
}

function starts(can = true) {
  const made: Fake[] = [];
  const renderers = new PreloadedRenderers<Fake, Fake, string>({
    create: () => {
      if (!can) return undefined;
      const w = { n: made.length + 1, terminate: vi.fn<() => void>(), got: [] };
      made.push(w);
      return w;
    },
    preload: (w) => {
      w.got.push('preload');
      return { worker: w, port: `preload ${w.n}` };
    },
    warm: (w) => {
      w.got.push('warm');
      return `warm ${w.n}`;
    },
  });
  return { made, renderers };
}

describe('PreloadedRenderers', () => {
  it("hands a drawing's preloaded worker to its first canvas only", () => {
    const { made, renderers } = starts();
    const started = renderers.start();
    expect(started).toEqual({ worker: made[0], port: 'preload 1' });
    const init = {};
    renderers.keep(init, started!.worker);
    expect(renderers.take({})).toBeUndefined();
    expect(renderers.take(init)).toBe(made[0]);
    expect(renderers.take(init)).toBeUndefined();
    // Taken, it is the canvas's: closing the drawing leaves it to the canvas.
    renderers.close(init);
    expect(made[0]!.terminate).not.toHaveBeenCalled();
  });

  it('ends a worker no canvas took when its drawing closes or fails to open', () => {
    const { made, renderers } = starts();
    const init = {};
    renderers.keep(init, renderers.start()!.worker);
    renderers.close(init);
    expect(made[0]!.terminate).toHaveBeenCalledTimes(1);
    expect(renderers.take(init)).toBeUndefined();
    renderers.discard(renderers.start());
    expect(made[1]!.terminate).toHaveBeenCalledTimes(1);
    renderers.discard(undefined);
  });

  it('starts none where the canvas cannot draw in a worker', () => {
    const { renderers } = starts(false);
    expect(renderers.warm()).toBeUndefined();
    expect(renderers.start()).toBeUndefined();
  });

  it('warms one worker ahead of the open, which the open then takes (M10-01 part 4c)', () => {
    const { made, renderers } = starts();
    expect(renderers.warm()).toBe('warm 1');
    // One waits already: no second one, and no port for a second warm-up.
    expect(renderers.warm()).toBeUndefined();
    expect(made).toHaveLength(1);
    const started = renderers.start();
    expect(started).toEqual({ worker: made[0], port: 'preload 1' });
    expect(made[0]!.got).toEqual(['warm', 'preload']);
    // None waiting: the next open starts one of its own, not warmed.
    expect(renderers.start()?.worker).toBe(made[1]);
    expect(made[1]!.got).toEqual(['preload']);
    // And the next warm-up starts the next spare.
    expect(renderers.warm()).toBe('warm 3');
  });
});
