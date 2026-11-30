// Opening a drawing (M1-22): the bytes go to a fresh I/O worker, which parses and maps them;
// only the client is imported here, so acad-ts never loads on the main thread.
import IoWorker from '@triya/io/worker?worker';
import {
  openInWorker,
  openKeptInWorker,
  warmInWorker,
  type OpenedInWorker,
} from '@triya/io/client';
import type { OpenResult, RenderPort, WarmRenderPort } from '@triya/io';
import { SpareWorker } from './spare-worker';

export async function openDrawing(file: Blob | Uint8Array): Promise<OpenResult> {
  const bytes = file instanceof Uint8Array ? file : new Uint8Array(await file.arrayBuffer());
  return openInWorker(bytes, { createWorker: () => new IoWorker() });
}

/**
 * Each drawing open in a tab keeps the I/O worker that opened it, for its saves (M10-01 part 2,
 * DEC-098), by the bytes the app keeps of the drawing: every save starts from those bytes, and
 * the worker holds what it read of them.
 */
const openedInWorkers = new WeakMap<Uint8Array, OpenedInWorker>();

/** The performance mark made each time the waiting I/O worker has warmed (the perf bench waits for it). */
export const IO_WARMED = 'triya:io-worker-warmed';

/**
 * The I/O worker of the next drawing to open (M10-01 part 2c): started with the open, it loads
 * its code (the DXF and DWG readers) while the file is read, as the engine and render workers do.
 * Started ahead of the open (once the page has settled, and again after each open), it reads and
 * maps a small drawing of its own while it waits, so the open meets a reader the JavaScript
 * engine has already optimised (M10-01 part 4b, DEC-105). `start` is given the means to start the
 * next open's render worker warming up on the same drawing (`PreloadedRenderers.warm`, M10-01
 * part 4c, DEC-106), asked only when a new spare starts: its port, or undefined.
 */
export const nextIoWorker = new SpareWorker<
  InstanceType<typeof IoWorker>,
  () => WarmRenderPort | undefined
>(
  () => new IoWorker(),
  (w, render) => void warmInWorker(w, render?.()).then(() => performance.mark(IO_WARMED)),
);

/**
 * Opens the drawing `bytes` hold as `openDrawing` does, keeping its I/O worker for saves of the
 * same bytes (`openedInWorker`) until `closeOpened`. The worker reads a copy: `bytes` stay the
 * caller's.
 */
export async function openDrawingKept(
  bytes: Uint8Array,
  /** Where the drawing's first render worker waits for the document (M10-01 part 2b). */
  render?: RenderPort,
): Promise<OpenResult> {
  const { opened, drawing } = await openKeptInWorker(bytes.slice(), {
    createWorker: () => nextIoWorker.take(),
    ...(render && { render }),
  });
  openedInWorkers.set(bytes, drawing);
  return opened;
}

/** The I/O worker that opened the drawing `bytes` hold, while it is open. */
export function openedInWorker(bytes: Uint8Array): OpenedInWorker | undefined {
  return openedInWorkers.get(bytes);
}

/** Ends the I/O worker kept for the drawing `bytes` hold: the drawing closed. */
export function closeOpened(bytes: Uint8Array): void {
  openedInWorkers.get(bytes)?.close();
  openedInWorkers.delete(bytes);
}

/** The message shown when a file cannot be opened. */
export function openError(name: string, e: unknown): string {
  const reason = e instanceof Error ? e.message : String(e);
  return `${name} could not be opened: ${reason}`;
}
