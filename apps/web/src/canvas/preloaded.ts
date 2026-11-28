// A drawing's first render worker, started with its open (M10-01 part 2b, DEC-100). The I/O
// worker that maps the drawing posts the document straight to it, so the main thread neither
// copies it there nor waits while the render worker takes its copy: that was 0.6 s of opening
// bench-100k, and the render worker took its copy only after the page had its own. The drawing's
// first canvas takes the worker (`RendererHostOptions.preloaded`); later canvases start their own.

/** A started worker and the port its document is posted on. */
export interface Preload<W, P> {
  readonly worker: W;
  readonly port: P;
}

export class PreloadedRenderers<W extends { terminate(): void }, P, A extends unknown[] = []> {
  readonly #start: (...args: A) => Preload<W, P> | undefined;
  /** By the opened drawing's init, which its canvases draw: the worker no canvas took yet. */
  readonly #kept = new Map<object, W>();

  /** `start` gives undefined where a canvas cannot draw in a worker. */
  constructor(start: (...args: A) => Preload<W, P> | undefined) {
    this.#start = start;
  }

  /** A render worker for a drawing about to open, waiting for its document on `port`. */
  start(...args: A): Preload<W, P> | undefined {
    return this.#start(...args);
  }

  /** The drawing opened: `worker` holds its document, until its first canvas takes it. */
  keep(init: object, worker: W): void {
    this.#kept.set(init, worker);
  }

  /** The worker preloaded with the drawing `init` opened, for its first canvas; once. */
  take(init: object): W | undefined {
    const w = this.#kept.get(init);
    this.#kept.delete(init);
    return w;
  }

  /** The drawing closed: a worker no canvas took ends. */
  close(init: object): void {
    this.take(init)?.terminate();
  }

  /** The drawing it was started for did not open. */
  discard(preload: Preload<W, P> | undefined): void {
    preload?.worker.terminate();
  }
}
