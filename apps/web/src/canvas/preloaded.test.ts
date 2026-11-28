// M10-01 part 2b (DEC-100): a drawing's first render worker starts with its open and gets the
// document from the I/O worker; the drawing's first canvas takes it, and a drawing that closes
// (or fails to open) before any canvas did ends it.
import { describe, expect, it, vi } from 'vitest';
import { PreloadedRenderers } from './preloaded';

const worker = () => ({ terminate: vi.fn() });

describe('PreloadedRenderers', () => {
  it("hands a drawing's preloaded worker to its first canvas only", () => {
    const made: ReturnType<typeof worker>[] = [];
    const renderers = new PreloadedRenderers(() => {
      const w = worker();
      made.push(w);
      return { worker: w, port: 'port' };
    });
    const started = renderers.start();
    expect(started).toEqual({ worker: made[0], port: 'port' });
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
    const made: ReturnType<typeof worker>[] = [];
    const renderers = new PreloadedRenderers(() => {
      const w = worker();
      made.push(w);
      return { worker: w, port: undefined };
    });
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
    const renderers = new PreloadedRenderers<{ terminate(): void }, unknown>(() => undefined);
    expect(renderers.start()).toBeUndefined();
  });
});
