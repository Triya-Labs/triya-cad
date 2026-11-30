// Main-thread side of the I/O worker (ARCHITECTURE.md §3: "I/O worker is spawned per heavy job
// and terminated after"). Every job gets a fresh worker that is terminated when the job ends,
// however it ends, so a 30 MB parse never blocks interaction and its memory is released.
//
// io compiles without DOM types, so the worker and the abort signal are typed structurally;
// a browser `Worker` and `AbortSignal` satisfy them.
import * as Comlink from 'comlink';
import type { ChangeSet, Clipboard, HeaderValue, LayoutTemplate } from '@triya/engine';
import type { CadFormat, ReadSummary } from '../read';
import type { IoApi, IoProgress, OpenResult, RenderPort } from './api';
import type { WarmRenderPort } from './warm';

export type IoWorker = Comlink.Endpoint & { terminate(): void };

export interface AbortSignalLike {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

export interface ReadInWorkerOptions {
  /** Spawns the worker, e.g. `() => new Worker(new URL('@triya/io/worker', import.meta.url), { type: 'module' })`. */
  readonly createWorker: () => IoWorker;
  /** Defaults to sniffing the bytes. */
  readonly format?: CadFormat;
  readonly onProgress?: (p: IoProgress) => void;
  /** Aborting rejects the job with an `AbortError` and terminates its worker at once. */
  readonly signal?: AbortSignalLike;
}

function abortError(): Error {
  const e = new Error('The I/O job was cancelled.');
  e.name = 'AbortError';
  return e;
}

/**
 * Parses `bytes` in a new worker and resolves with the summary. The bytes are transferred,
 * not copied: afterwards the caller's buffer is detached. A view into a larger buffer is
 * copied first, so the rest of that buffer stays usable.
 */
export function readInWorker(
  bytes: Uint8Array,
  options: ReadInWorkerOptions,
): Promise<ReadSummary> {
  return runJob(bytes, options, (remote, own, progress) =>
    remote.read(own, options.format, progress),
  );
}

/**
 * Opens a drawing in a new worker (M1-22): parses `bytes` and resolves with its summary and
 * the Triya document mapped from it. The bytes are transferred as by `readInWorker`.
 */
export function openInWorker(bytes: Uint8Array, options: ReadInWorkerOptions): Promise<OpenResult> {
  return runJob(bytes, options, (remote, own, progress) =>
    remote.open(own, options.format, progress),
  );
}

/** A drawing open in the I/O worker that opened it, for its saves (`openKeptInWorker`). */
export interface OpenedInWorker {
  /**
   * Save and Save As (M2-13) in the drawing's worker: the drawing as opened with `changes`, as
   * an AC1032 DXF, written onto what the worker read when it opened it (M10-01 part 2).
   */
  save(
    changes: readonly ChangeSet[] | Promise<readonly ChangeSet[]>,
    onProgress?: (p: IoProgress) => void,
  ): Promise<Uint8Array>;
  /**
   * Settles once the opened drawing's `extents`, which come empty, hold each space's (M10-01
   * part 2c): the worker answered before it measured them.
   */
  readonly measured: Promise<void>;
  /** Ends the worker, and what it keeps of the drawing with it. */
  close(): void;
}

/**
 * Opens a drawing as `openInWorker` does, but keeps the worker (M10-01 part 2, DEC-098, an
 * exception to ARCHITECTURE.md §3's worker per job): it holds what it read, so the drawing's
 * saves skip reading and mapping the file again. The caller ends it with `close` when the
 * drawing closes. When the open fails or is aborted the worker ends at once. The answer's
 * `extents` come empty and are filled a moment later (`OpenedInWorker.measured`, M10-01 part 2c):
 * the page takes its copy of the drawing while the worker measures it.
 */
export async function openKeptInWorker(
  bytes: Uint8Array,
  options: ReadInWorkerOptions & {
    /**
     * A render worker's port (`preloadRenderWorker`, M10-01 part 2b), transferred: the worker
     * posts the mapped document on it before it answers.
     */
    readonly render?: RenderPort;
  },
): Promise<{ opened: OpenResult; drawing: OpenedInWorker }> {
  let worker: IoWorker | undefined;
  let remote: Comlink.Remote<IoApi> | undefined;
  const opened = await runJob(
    bytes,
    { ...options, createWorker: () => (worker = options.createWorker()) },
    (r, own, progress) => {
      remote = r;
      const { render } = options;
      const port = render && Comlink.transfer(render, [render as never]);
      return r.open(own, options.format, progress, port, true);
    },
    true,
  );
  // The extents fill the answer's record as soon as the worker has measured them: a closed
  // drawing's never come.
  const measured = remote!.openedExtents().then(
    (extents) => void Object.assign(opened.extents, extents),
    () => undefined,
  );
  let closed = false;
  return {
    opened,
    drawing: {
      measured,
      save: async (changes, onProgress) => {
        if (closed) throw new Error('The drawing was closed.');
        const progress = onProgress && Comlink.proxy(onProgress);
        return remote!.saveOpened(await changes, progress);
      },
      close: () => {
        if (closed) return;
        closed = true;
        worker!.terminate();
      },
    },
  };
}

export interface SaveInWorkerOptions extends ReadInWorkerOptions {
  /**
   * The change sets the drawing's engine applied since it opened, in order; or a promise of
   * them, still being worked out while the worker starts.
   */
  readonly changes: readonly ChangeSet[] | Promise<readonly ChangeSet[]>;
}

/**
 * Save and Save As (M2-13): writes the drawing opened from `bytes`, with `changes`, as an AC1032
 * DXF in a new worker. `bytes` are copied, not transferred: the app keeps them for later saves.
 * The worker starts at once, before `changes` resolve (M4-22): starting it, which loads the
 * writer, took longer than the write, so it overlaps the engine working out what the saved file
 * alone holds. When `changes` reject, the save rejects with their error and the worker ends.
 */
export function saveInWorker(bytes: Uint8Array, options: SaveInWorkerOptions): Promise<Uint8Array> {
  return runJob(bytes.slice(), options, async (remote, own, progress) =>
    remote.save(own, await options.changes, options.format, progress),
  );
}

/**
 * WBLOCK (M5-01 part 4): writes `content`'s objects as a new AC1032 DXF, with `header`'s
 * variables, in a new worker (`writeBlockDrawing`); LAYOUT SAveas's `layout` (M6-01 part 4).
 */
export function writeBlockInWorker(
  content: Clipboard,
  header: Readonly<Record<string, HeaderValue>>,
  options: ReadInWorkerOptions,
  layout?: LayoutTemplate,
): Promise<Uint8Array> {
  return runJob(new Uint8Array(0), options, (remote) => remote.writeBlock(content, header, layout));
}

/**
 * The remote each warming worker was warmed through, kept while the worker is: a Comlink proxy
 * that is collected releases its worker's endpoint once no other proxy holds it, which would end
 * the worker's API before the job it was started for wraps it.
 */
const warming = new WeakMap<object, Comlink.Remote<IoApi>>();

/**
 * Starts warming `worker`, a fresh I/O worker waiting for the next drawing to open, on a small
 * drawing of its own (`IoApi.warm`, M10-01 part 4b, DEC-105). The first job given to the worker
 * ends the warm-up. Resolves with the rounds done. `render`, the warm-up port of a render worker
 * waiting for the same drawing (`warmRenderWorker`), is transferred to the worker, which posts
 * each round's drawing on it (M10-01 part 4c, DEC-106).
 */
export function warmInWorker(worker: IoWorker, render?: WarmRenderPort): Promise<number> {
  const remote = Comlink.wrap<IoApi>(worker);
  warming.set(worker, remote);
  return remote.warm(render && Comlink.transfer(render, [render as never]));
}

async function runJob<T>(
  bytes: Uint8Array,
  options: ReadInWorkerOptions,
  call: (
    remote: Comlink.Remote<IoApi>,
    own: Uint8Array,
    progress: ((p: IoProgress) => void) | undefined,
  ) => Promise<T>,
  /** Keeps the worker once the job succeeds (`openKeptInWorker`). */
  keep = false,
): Promise<T> {
  const { signal } = options;
  if (signal?.aborted) throw abortError();
  const own =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
  const worker = options.createWorker();
  const remote = Comlink.wrap<IoApi>(worker);
  let onAbort: (() => void) | undefined;
  let done = false;
  try {
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(abortError());
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    const progress = options.onProgress && Comlink.proxy(options.onProgress);
    const job = call(remote, Comlink.transfer(own, [own.buffer]), progress);
    const out = await Promise.race([job, aborted]);
    done = true;
    return out;
  } finally {
    if (onAbort) signal?.removeEventListener('abort', onAbort);
    // Terminating discards the worker's whole heap (the parsed document included).
    if (!(keep && done)) worker.terminate();
  }
}
