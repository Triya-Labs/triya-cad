// A worker started ahead of the job that takes it (M4-22). Starting a worker loads its modules,
// which took longer than the work asked of it: a drawing's engine worker (hundreds of modules
// before the production build bundles them) waited to start until the I/O worker had read the
// file, so the first edit and the first save after opening a drawing waited for both in turn.
// Started when the file starts being read, the two load side by side.

export class SpareWorker<W extends { terminate(): void }> {
  readonly #create: () => W;
  readonly #warm: ((w: W) => void) | undefined;
  #spare: W | undefined;

  /**
   * `warm` is given each spare `start` starts, to run its job's code before the job comes
   * (M10-01 part 4b); a worker `take` has to start runs only its job.
   */
  constructor(create: () => W, warm?: (w: W) => void) {
    this.#create = create;
    this.#warm = warm;
  }

  /**
   * Starts a spare worker, unless one is already waiting. `warm` false: its job is about to
   * take it, so it waits for the job instead of running ahead of it.
   */
  start(warm = true): void {
    if (this.#spare) return;
    this.#spare = this.#create();
    if (warm) this.#warm?.(this.#spare);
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
