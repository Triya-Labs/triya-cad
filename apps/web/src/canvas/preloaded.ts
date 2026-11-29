// A drawing's first render worker, started with its open (M10-01 part 2b, DEC-100). The I/O
// worker that maps the drawing posts the document straight to it, so the main thread neither
// copies it there nor waits while the render worker takes its copy: that was 0.6 s of opening
// bench-100k, and the render worker took its copy only after the page had its own. The drawing's
// first canvas takes the worker (`RendererHostOptions.preloaded`); later canvases start their own.
//
// One is started ahead of the open, as the next drawing's I/O worker is (M10-01 part 4c,
// DEC-106): it draws the I/O worker's warm-up drawing while it waits, so the open meets code the
// JavaScript engine has already optimised, and the next open takes it.

/** A started worker and the port its document is posted on. */
export interface Preload<W, P> {
  readonly worker: W;
  readonly port: P;
}

/** How a render worker is started, sent its document, or warmed up. */
export interface RenderWorkerStarts<R, W, P, A extends unknown[]> {
  /** A new render worker; undefined where a canvas cannot draw in a worker. */
  create(): R | undefined;
  /** `r` set waiting for the document the I/O worker posts on the port it gives. */
  preload(r: R, ...args: A): Preload<W, P>;
  /** `r` set warming up on the warm-up drawing the I/O worker posts on the port it gives. */
  warm(r: R, ...args: A): P;
}

export class PreloadedRenderers<
  R extends { terminate(): void },
  W extends { terminate(): void },
  P,
  A extends unknown[] = [],
> {
  readonly #starts: RenderWorkerStarts<R, W, P, A>;
  /** The worker started ahead of the next open (`warm`), until an open takes it. */
  #spare: R | undefined;
  /** By the opened drawing's init, which its canvases draw: the worker no canvas took yet. */
  readonly #kept = new Map<object, W>();

  constructor(starts: RenderWorkerStarts<R, W, P, A>) {
    this.#starts = starts;
  }

  /**
   * Starts the next open's render worker ahead of it, warming up, unless one is waiting: the
   * port for the warm-up drawing, or undefined when no new worker was started.
   */
  warm(...args: A): P | undefined {
    if (this.#spare) return undefined;
    const r = this.#starts.create();
    if (!r) return undefined;
    this.#spare = r;
    return this.#starts.warm(r, ...args);
  }

  /** A render worker for a drawing about to open, waiting for its document on `port`. */
  start(...args: A): Preload<W, P> | undefined {
    const r = this.#spare ?? this.#starts.create();
    this.#spare = undefined;
    return r && this.#starts.preload(r, ...args);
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
