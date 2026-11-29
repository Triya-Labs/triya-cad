// A worker started ahead of the job that takes it (M4-22). Starting a worker loads its modules,
// which took longer than the work asked of it: a drawing's engine worker (hundreds of modules
// before the production build bundles them) waited to start until the I/O worker had read the
// file, so the first edit and the first save after opening a drawing waited for both in turn.
// Started when the file starts being read, the two load side by side.

export class SpareWorker<W extends { terminate(): void }, A = undefined> {
  readonly #create: () => W;
  readonly #warm: ((w: W, with_: A | undefined) => void) | undefined;
  #spare: W | undefined;

  /**
   * `warm` is given each spare `start` starts, to run its job's code before the job comes
   * (M10-01 part 4b), with what `start` was given for it; a worker `take` has to start, or
   * `startCold`, runs only its job.
   */
  constructor(create: () => W, warm?: (w: W, with_: A | undefined) => void) {
    this.#create = create;
    this.#warm = warm;
  }

  /**
   * Starts a spare worker warming up, unless one is already waiting; `with_` goes to its warm-up
   * (the render worker the I/O worker's warm-up drawing goes to, M10-01 part 4c).
   */
  start(with_?: A): void {
    if (this.#spare) return;
    this.#spare = this.#create();
    this.#warm?.(this.#spare, with_);
  }

  /**
   * Starts a spare worker, unless one is already waiting, not warming up: its job is about to
   * take it, so it waits for the job instead of running ahead of it.
   */
  startCold(): void {
    this.#spare ??= this.#create();
  }

  /** The spare worker, or a new one when none is waiting; the job owns it from now on. */
  take(): W {
    const w = this.#spare ?? this.#create();
    this.#spare = undefined;
    return w;
  }

  /** Ends the spare worker, if one is waiting: the job it was started for is not coming. */
  discard(): void {
    this.#spare?.terminate();
    this.#spare = undefined;
  }
}
