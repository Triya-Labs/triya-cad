// A drawing kept open in its I/O worker for its saves (M10-01 part 2, DEC-098). Every save writes
// onto the drawing as opened (ARCHITECTURE.md §6.1), and reading and mapping the file again was
// most of a save (3.5 s of bench-100k's 4.5 s). The worker that opened the drawing keeps what it
// read: the first save writes onto that, and once a save has used it the worker reads the file
// again while the user goes on drawing (`prepare`), so the next save finds it ready too.

import type { CadDocument } from '@node-projects/acad-ts';
import { openDocumentModel, type OpenedDocument } from '../map/document';
import {
  detectFormat,
  readCadDocument,
  summarizeDocument,
  type CadFormat,
  type ReadSummary,
} from '../read';
import { readSaveBase, saveOnto, type SaveBase } from './save';

export class KeptDrawing {
  readonly #bytes: Uint8Array;
  readonly #format: CadFormat;
  /** What the next save writes onto, when read ahead. */
  #base: SaveBase | undefined;

  /** `bytes`, the drawing's file as opened, are kept: do not change them. */
  constructor(bytes: Uint8Array, format?: CadFormat) {
    this.#bytes = bytes;
    this.#format = format ?? detectFormat(bytes);
  }

  /**
   * Reads and maps the drawing (`openDocument`) with its summary, keeping what was read for the
   * first save.
   */
  open(): OpenedDocument & { summary: ReadSummary } {
    return this.map(this.read());
  }

  /** The drawing read, for `map` (the worker reports progress between the two). */
  read(): CadDocument {
    return readCadDocument(this.#bytes, this.#format);
  }

  /**
   * `doc`, which `read` gave, mapped as `open` maps it, and kept for the first save. `mapped`
   * is handed the document as soon as it is mapped (`openDocumentModel`).
   */
  map(
    doc: CadDocument,
    mapped?: (init: OpenedDocument['init']) => void,
  ): OpenedDocument & { summary: ReadSummary } {
    const summary = summarizeDocument(doc, this.#format);
    const { opened, model } = openDocumentModel(doc, mapped);
    this.#base = { original: doc, model };
    return { summary, ...opened };
  }

  /** Reads the next save's base now, unless it is ready. */
  prepare(): void {
    this.#base ??= readSaveBase(this.#bytes, this.#format);
  }

  /** Whether the next save's base is ready. */
  get prepared(): boolean {
    return this.#base !== undefined;
  }

  /**
   * The drawing as opened with the session's `changes` applied, saved as an AC1032 DXF
   * (`saveSession`). Uses up the base read ahead, if any; `prepare` reads the next.
   */
  save(changes: Parameters<typeof saveOnto>[1]): Uint8Array {
    const base = this.#base ?? readSaveBase(this.#bytes, this.#format);
    this.#base = undefined;
    return saveOnto(base, changes);
  }
}
