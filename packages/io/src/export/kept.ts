// A drawing kept open in its I/O worker for its saves (M10-01 part 2, DEC-098). Every save writes
// onto the drawing as opened (ARCHITECTURE.md §6.1), and reading and mapping the file again was
// most of a save (3.5 s of bench-100k's 4.5 s). The worker that opened the drawing keeps what it
// read: the first save writes onto that, and once a save has used it the worker reads the file
// again while the user goes on drawing (`prepare`), so the next save finds it ready too.

import type { CadDocument } from '@node-projects/acad-ts';
import type { DocumentPart } from '@triya/engine';
import {
  mapOpened,
  measureOpened,
  openDocumentModel,
  type MappedDocument,
  type OpenedDocument,
} from '../map/document';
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
  /** What `mapFirst` mapped, until `measure`. */
  #measuring: { readonly doc: CadDocument; readonly mapped: MappedDocument } | undefined;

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
   * `doc`, which `read` gave, mapped as `open` maps it, and kept for the first save. `part`
   * is handed the document in parts as it is mapped (`openDocumentModel`).
   */
  map(
    doc: CadDocument,
    part?: (p: DocumentPart) => void,
  ): OpenedDocument & { summary: ReadSummary } {
    const summary = summarizeDocument(doc, this.#format);
    const { opened, model } = openDocumentModel(doc, part);
    this.#base = { original: doc, model };
    return { summary, ...opened };
  }

  /**
   * `map` without the extents, which `measure` makes next (M10-01 part 2c): the page takes its
   * copy of the drawing while this worker makes the first save's model and measures on it.
   */
  mapFirst(
    doc: CadDocument,
    part?: (p: DocumentPart) => void,
  ): MappedDocument & { summary: ReadSummary } {
    const summary = summarizeDocument(doc, this.#format);
    const mapped = mapOpened(doc, part);
    this.#measuring = { doc, mapped };
    return { summary, ...mapped };
  }

  /** The extents of what `mapFirst` mapped, measured on the first save's model, which it keeps. */
  measure(): OpenedDocument['extents'] {
    const m = this.#measuring;
    if (!m) throw new Error('This worker has mapped no drawing to measure.');
    this.#measuring = undefined;
    const { model, extents } = measureOpened(m.mapped);
    this.#base ??= { original: m.doc, model };
    return extents;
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
