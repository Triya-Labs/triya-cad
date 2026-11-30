// What the I/O worker exposes over Comlink (ARCHITECTURE.md §3). Pure functions of their
// arguments, so the same object runs behind a real Worker or, in tests, a MessageChannel.
import type {
  ChangeSet,
  Clipboard,
  DocumentPart,
  HeaderValue,
  LayoutTemplate,
} from '@triya/engine';
import * as Comlink from 'comlink';
import { KeptDrawing } from '../export/kept';
import { saveSession } from '../export/save';
import { writeBlockDrawing } from '../export/write-block';
import { warmUp, type WarmRenderPort } from './warm';
import type { OpenedDocument } from '../map/document';
import {
  detectFormat,
  readCadDocument,
  summarizeDocument,
  type CadFormat,
  type ReadSummary,
} from '../read';

/**
 * A job's progress. acad-ts parses in one synchronous call, so progress is reported per stage
 * (parse 0, summarize or map 0.9, done 1) rather than per byte.
 */
export interface IoProgress {
  readonly stage: 'parse' | 'summarize' | 'map' | 'write' | 'done';
  readonly fraction: number;
}

/** An opened drawing: its summary and the Triya document the app builds on (M1-22). */
export interface OpenResult extends OpenedDocument {
  readonly summary: ReadSummary;
}

export type ProgressCallback = (p: IoProgress) => void | Promise<void>;

/**
 * The end of a MessageChannel whose other end a render worker listens on (M10-01 part 2b,
 * `preloadRenderWorker`): the document is posted there in parts as it is mapped (`DocumentPart`,
 * part 2c).
 */
export interface RenderPort {
  postMessage(message: DocumentPart): void;
}

// io compiles without DOM or Node types; workers and Node both have timers.
declare function setTimeout(f: () => void, ms: number): unknown;
declare function clearTimeout(t: unknown): void;

/**
 * What a worker exposes. The worker keeps the drawing it opened for its saves while the app
 * keeps the worker (`openKeptInWorker`, M10-01 part 2, DEC-098), so each worker (or, in tests,
 * each MessageChannel) has an API of its own.
 */
export function createIoApi() {
  let kept: KeptDrawing | undefined;
  /** The read of the next save's base, waiting for the worker to be idle. */
  let preparing: unknown;
  /** Whether the worker has been given a job, which ends its warm-up (`warm`). */
  let working = false;
  const work = () => {
    working = true;
  };
  return {
    /**
     * Runs an open's code on a small drawing made here, a step at a time, so the drawing the
     * worker is started for meets an optimised reader (M10-01 part 4b, DEC-105). Ends at the
     * first step after any other call; resolves with the rounds done (`warmUp`). `render`, a
     * waiting render worker's warm-up port, transferred, is posted each round's drawing as it is
     * mapped (M10-01 part 4c, DEC-106).
     */
    warm(render?: WarmRenderPort): Promise<number> {
      if (!working) return warmUp(() => working, render);
      render?.postMessage({ warmed: 0 });
      return Promise.resolve(0);
    },

    /** Parses a DWG or DXF and summarises it. Throws the reader's error on an unreadable file. */
    async read(
      bytes: Uint8Array,
      format?: CadFormat,
      onProgress?: ProgressCallback,
    ): Promise<ReadSummary> {
      work();
      // Progress goes back over the port; awaiting it keeps the stages in order.
      await onProgress?.({ stage: 'parse', fraction: 0 });
      const f = format ?? detectFormat(bytes);
      const doc = readCadDocument(bytes, f);
      await onProgress?.({ stage: 'summarize', fraction: 0.9 });
      const summary = summarizeDocument(doc, f);
      await onProgress?.({ stage: 'done', fraction: 1 });
      return summary;
    },

    /**
     * Parses a DWG or DXF and maps it to a Triya document (AcadToTriya), with its summary. The
     * result is plain data, so it crosses postMessage as a structured clone.
     */
    async open(
      bytes: Uint8Array,
      format?: CadFormat,
      onProgress?: ProgressCallback,
      render?: RenderPort,
      /** Answer without the extents, which `openedExtents` gives next (M10-01 part 2c). */
      measureLater = false,
    ): Promise<OpenResult> {
      work();
      await onProgress?.({ stage: 'parse', fraction: 0 });
      // What it read stays for the drawing's first save, if the app keeps this worker.
      kept = new KeptDrawing(bytes, format);
      const doc = kept.read();
      await onProgress?.({ stage: 'map', fraction: 0.9 });
      // The drawing's first render worker gets the document first, straight from here and in
      // parts as it is mapped: it takes its copy while this worker maps the rest, measures the
      // drawing and the page takes its own (M10-01 part 2b, 2c).
      const post = render && ((p: DocumentPart) => render.postMessage(p));
      // Kept for its saves, the page has its answer before the save's model is made and the
      // extents measured on it (`openedExtents`, M10-01 part 2c).
      const result = measureLater
        ? { ...kept.mapFirst(doc, post), extents: {} }
        : kept.map(doc, post);
      await onProgress?.({ stage: 'done', fraction: 1 });
      return result;
    },

    /**
     * The extents of the drawing `open` opened with `measureLater`, which its answer left empty,
     * measured on the model its first save writes onto.
     */
    openedExtents(): OpenResult['extents'] {
      work();
      if (!kept) throw new Error('This worker has opened no drawing.');
      return kept.measure();
    },

    /**
     * Save and Save As in the worker that opened the drawing (M10-01 part 2): `save`, onto what
     * the open read, or read again ahead of it. Once written the worker reads the file again for
     * the next save as soon as it is idle.
     */
    async saveOpened(
      changes: readonly ChangeSet[],
      onProgress?: ProgressCallback,
    ): Promise<Uint8Array> {
      work();
      if (!kept) throw new Error('This worker has opened no drawing.');
      await onProgress?.({ stage: 'write', fraction: 0 });
      clearTimeout(preparing);
      const drawing = kept;
      let out: Uint8Array;
      try {
        out = drawing.save(changes);
      } finally {
        preparing = setTimeout(() => drawing.prepare(), 0);
      }
      await onProgress?.({ stage: 'done', fraction: 1 });
      return Comlink.transfer(out, [out.buffer]);
    },

    /**
     * Save and Save As (M2-13): the drawing `bytes` held, with the change sets its engine applied
     * since it opened, as an AC1032 DXF (`saveSession`). Throws `UnsupportedChangeError` for a
     * change no writer handles yet.
     */
    async save(
      bytes: Uint8Array,
      changes: readonly ChangeSet[],
      format?: CadFormat,
      onProgress?: ProgressCallback,
    ): Promise<Uint8Array> {
      work();
      await onProgress?.({ stage: 'write', fraction: 0 });
      const out = saveSession(bytes, changes, format);
      await onProgress?.({ stage: 'done', fraction: 1 });
      return Comlink.transfer(out, [out.buffer]);
    },

    /**
     * WBLOCK (M5-01 part 4): a new AC1032 DXF holding `content`'s objects, based at its origin,
     * with `header`'s variables (`writeBlockDrawing`); LAYOUT SAveas's `layout` (M6-01 part 4).
     */
    async writeBlock(
      content: Clipboard,
      header: Readonly<Record<string, HeaderValue>>,
      layout?: LayoutTemplate,
    ): Promise<Uint8Array> {
      work();
      const out = writeBlockDrawing(content, header, layout);
      return Comlink.transfer(out, [out.buffer]);
    },
  };
}

/** The API of a worker that keeps no drawing open between calls (or of one that does). */
export const ioApi = createIoApi();

export type IoApi = ReturnType<typeof createIoApi>;
