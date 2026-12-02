// Save and Save As (M2-13, PRD FR-F2/FR-F4, DEC-047). Every save writes an AC1032 DXF from the
// bytes the drawing was opened from and the change log its engine applied since; the I/O worker
// does the writing (`saveInWorker`). Where it goes:
// - QSAVE (Ctrl+S) writes in place when the drawing has a file handle for an AC1032 DXF: the
//   file it was opened from, or the one the last Save As wrote. A drawing opened from a DWG or an
//   older DXF, or without a handle, goes to Save As: Triya never overwrites a file in another
//   format. For an older DXF, Save As suggests a new name (`plant-2018.dxf`), so one Enter in the
//   folder it came from cannot replace it, and the save says the original was kept (M11-08,
//   B-003). A binary AC1032 DXF saved in place is written as ASCII, and the save says so (B-008).
// - Save As (Ctrl+Shift+S, SAVE, SAVEAS) asks for a `.dxf` name with the File System Access save
//   picker, suggesting the drawing's name with its extension changed (AutoCAD's Save Drawing As;
//   its "Files of type" list holds AutoCAD 2018 DXF only, DEC-047).
// - Without File System Access (Firefox, Safari, PRD §11 degraded mode) both download the file.
// - A picker or permission prompt the browser refuses (M10-19: SecurityError once the click's
//   user activation has gone, NotAllowedError under a policy) downloads it too, with a note
//   saying so: only the user's own cancel saves nothing.
// The picker and the permission prompt need the user's gesture, so both come before the save is
// written, while the gesture still counts. The browser's side is save-browser.ts.
import type { ChangeSet } from '@triya/engine';

type Permission = 'granted' | 'denied' | 'prompt';

/** The parts of a File System Access file handle a save uses (not in TypeScript's DOM lib). */
export interface SaveHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<Blob>;
  createWritable?(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
  queryPermission?(d: { mode: 'readwrite' }): Promise<Permission>;
  requestPermission?(d: { mode: 'readwrite' }): Promise<Permission>;
  /** The same file as `other` (M11-08: a file already open is not opened again). */
  isSameEntry?(other: SaveHandle): Promise<boolean>;
}

/** The file a drawing came from and where Save writes it. */
export interface DrawingFile {
  /** The file as opened: every save starts from it (ARCHITECTURE.md §6.1). */
  readonly bytes: Uint8Array;
  /** The file Save writes in place: the one opened, or the one the last Save As wrote. */
  readonly handle?: SaveHandle;
  /** `handle` is an AC1032 DXF, which Save may overwrite. */
  readonly inPlace: boolean;
  /**
   * The AutoCAD release of the older-version DXF the drawing was opened from ("AutoCAD R12"),
   * which saves never replace (M11-08, B-003); absent for any other file.
   */
  readonly older?: string;
  /** `handle` is a binary DXF, which a save in place replaces with an ASCII one (B-008). */
  readonly binary?: true;
}

/** The version every save writes (DEC-047), as the I/O worker's summary names versions. */
export const SAVE_VERSION = 'AC1032';

/**
 * A `DrawingFile` whose bytes are not enumerable (M2-63). The open document is a prop of most
 * of the chrome, and in development React 19.2 logs each re-rendered component's changed props
 * to the Performance panel, walking objects three levels down with for...in: bytes in an
 * enumerable field were a row per byte (a 1 MB DWG froze the page 0.5 s per component, 5–8 s
 * per tab switch or open). Production builds do not log props; this keeps development usable.
 */
class KeptFile implements DrawingFile {
  declare readonly bytes: Uint8Array;
  readonly handle?: SaveHandle;
  readonly inPlace: boolean;
  readonly older?: string;
  readonly binary?: true;

  constructor(
    bytes: Uint8Array,
    handle: SaveHandle | undefined,
    inPlace: boolean,
    of: { readonly older?: string | undefined; readonly binary?: boolean } = {},
  ) {
    Object.defineProperty(this, 'bytes', { value: bytes, enumerable: false });
    if (handle) this.handle = handle;
    this.inPlace = inPlace;
    if (of.older !== undefined) this.older = of.older;
    if (of.binary) this.binary = true;
  }
}

/**
 * The releases of DXF versions older than the one saves write, as AutoCAD's Save As list names
 * them (AutoCAD DXF reference, $ACADVER).
 */
const RELEASES: Readonly<Record<string, string>> = {
  AC1006: 'AutoCAD R10',
  AC1009: 'AutoCAD R12',
  AC1012: 'AutoCAD R13',
  AC1014: 'AutoCAD R14',
  AC1015: 'AutoCAD 2000',
  AC1018: 'AutoCAD 2004',
  AC1021: 'AutoCAD 2007',
  AC1024: 'AutoCAD 2010',
  AC1027: 'AutoCAD 2013',
};

/** The sentinel a binary DXF starts with (AutoCAD DXF reference, "Binary DXF Files"). */
const BINARY_DXF = 'AutoCAD Binary DXF';

const isBinaryDxf = (bytes: Uint8Array): boolean =>
  String.fromCharCode(...bytes.subarray(0, BINARY_DXF.length)) === BINARY_DXF;

/** The drawing as opened: a DXF already in the version saves write can be saved over. */
export function drawingFile(
  bytes: Uint8Array,
  summary: { readonly format: string; readonly version: string },
  handle: SaveHandle | undefined,
): DrawingFile {
  const dxf = summary.format === 'dxf';
  const inPlace = dxf && summary.version === SAVE_VERSION;
  return new KeptFile(bytes, handle, inPlace && handle !== undefined, {
    older: dxf && !inPlace ? (RELEASES[summary.version] ?? summary.version) : undefined,
    binary: dxf && isBinaryDxf(bytes),
  });
}

/** The name Save As suggests: the drawing's, as a `.dxf`. */
export function dxfName(name: string): string {
  const base = name.replace(/\.(dwg|dxf|dwt|dws)$/i, '');
  return `${base === '' ? 'Drawing1' : base}.dxf`;
}

/**
 * The name Save As suggests for the drawing `name` opened from `file`: `dxfName`'s, but for an
 * older-version DXF a new one (`plant-2018.dxf`, after the AutoCAD 2018 DXF saves write), so the
 * picker's one Enter in the folder it came from never replaces the original (M11-08, B-003; PRD
 * FR-F2 "the original file is never overwritten in another format").
 */
export function saveAsName(name: string, file: Pick<DrawingFile, 'older'>): string {
  const dxf = dxfName(name);
  return file.older === undefined ? dxf : dxf.replace(/\.dxf$/, '-2018.dxf');
}

export type SaveMode = 'qsave' | 'saveas';

/** The changes a save writes, or a promise of them while the engine still works them out. */
export type SaveChanges = readonly ChangeSet[] | Promise<readonly ChangeSet[]>;

/** What a save needs of the browser and the I/O worker; the app's is `browserSave` (save-browser.ts). */
export interface SaveEnv {
  /**
   * Writes the AC1032 DXF (the I/O worker). Given the changes still being worked out, it starts
   * the writer meanwhile (M4-22) and rejects with their error if they cannot be.
   */
  write(bytes: Uint8Array, changes: SaveChanges): Promise<Uint8Array>;
  /**
   * The save picker, undefined when cancelled; absent without File System Access, when saves
   * download.
   */
  pick?(suggestedName: string): Promise<SaveHandle | undefined>;
  download(name: string, bytes: Uint8Array): void;
}

export type SaveOutcome =
  | {
      readonly ok: true;
      readonly name: string;
      readonly file: DrawingFile;
      /** Why it was downloaded instead of saved where asked (M10-19), shown for "Saved …". */
      readonly note?: string;
    }
  | { readonly ok: false; readonly cancelled?: true; readonly message: string };

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The picker's or the permission prompt's rejection when the user dismissed it. */
const isCancel = (e: unknown): boolean => e instanceof Error && e.name === 'AbortError';

/**
 * Saves the drawing `name`, from `file` with the engine's `changes` (QSAVE or Save As). The
 * changes may be worked out once the file is picked (`changes(savedName)`, given the name it is
 * saved as, which the drawing's fields show: FIELDEVAL, M4-10 part 3): what only the saved file
 * holds, such as the blocks of dimensions that have none (M2-30 part 2), asks the engine and
 * the canvas, which must not use up the user's gesture the picker needs.
 */
export async function saveDrawing(
  name: string,
  file: DrawingFile,
  changes: readonly ChangeSet[] | ((savedName: string) => Promise<readonly ChangeSet[]>),
  mode: SaveMode,
  env: SaveEnv,
): Promise<SaveOutcome> {
  let target: SaveHandle | undefined;
  // Why the save downloads where it was to be saved in place or picked (M10-19).
  let refused: ((saved: string) => string) | undefined;
  if (mode === 'qsave' && file.inPlace && file.handle) {
    const h = file.handle;
    let allowed: boolean;
    try {
      allowed = await mayWrite(h);
    } catch (e) {
      // The user's "Don't allow" answers 'denied'; a throw is the browser's own refusal.
      if (isCancel(e)) return { ok: false, cancelled: true, message: 'Save cancelled.' };
      allowed = false;
      refused = (saved) =>
        `The browser did not let Triya write to ${h.name}, so ${saved} was downloaded instead.`;
    }
    if (allowed) target = h;
    else if (!refused) {
      return { ok: false, message: `${name} was not saved: writing to it was not allowed.` };
    }
  } else if (env.pick) {
    try {
      target = await env.pick(saveAsName(name, file));
      if (!target) return { ok: false, cancelled: true, message: 'Save cancelled.' };
    } catch (e) {
      // AbortError is the user dismissing the picker. Anything else is the browser refusing to
      // show it, which must never lose the save.
      if (isCancel(e)) return { ok: false, cancelled: true, message: 'Save cancelled.' };
      refused = (saved) =>
        `The browser did not open the Save As dialog, so ${saved} was downloaded instead.`;
    }
  }
  let out: Uint8Array;
  try {
    // Handed over before they are worked out, so the I/O worker starts meanwhile (M4-22).
    const all =
      typeof changes === 'function' ? changes(target?.name ?? saveAsName(name, file)) : changes;
    out = await env.write(file.bytes, all);
  } catch (e) {
    return { ok: false, message: `${name} was not saved: ${reason(e)}` };
  }
  if (!target) {
    const saved = saveAsName(name, file);
    env.download(saved, out);
    const note = refused?.(saved) ?? (file.older && kept(name, file.older, saved));
    return {
      ok: true,
      name: saved,
      file: new KeptFile(file.bytes, undefined, false),
      ...(note && { note }),
    };
  }
  try {
    const w = await target.createWritable!();
    await w.write(new Blob([out as Uint8Array<ArrayBuffer>], { type: 'application/dxf' }));
    await w.close();
  } catch (e) {
    return { ok: false, message: `${target.name} was not saved: ${reason(e)}` };
  }
  // What the save did that the drafter did not ask for, said in its note (M11-08).
  let note: string | undefined;
  if (target === file.handle && file.binary)
    note = `Saved ${target.name} as an ASCII DXF; it was a binary DXF.`;
  else if (file.older && !(await sameFile(target, file.handle)))
    note = kept(name, file.older, target.name);
  return {
    ok: true,
    name: target.name,
    file: new KeptFile(file.bytes, target, true),
    ...(note && { note }),
  };
}

/** The note of a save that left the older-version DXF `name` as it was (B-003). */
const kept = (name: string, release: string, saved: string): string =>
  `Saved ${saved} as an AutoCAD 2018 DXF; ${name}, an ${release} DXF, is kept as it was.`;

/** `a` and `b` are the same file: by `isSameEntry` where the browser can tell, else by name. */
async function sameFile(a: SaveHandle, b: SaveHandle | undefined): Promise<boolean> {
  if (!b) return false;
  if (a.isSameEntry) return a.isSameEntry(b).catch(() => false);
  return a.name.toUpperCase() === b.name.toUpperCase();
}

/** Asks for write access to a file opened for reading (Chromium asks the user once). */
async function mayWrite(h: SaveHandle): Promise<boolean> {
  if (!h.createWritable) return false;
  if (!h.queryPermission || !h.requestPermission) return true;
  if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  return (await h.requestPermission({ mode: 'readwrite' })) === 'granted';
}
