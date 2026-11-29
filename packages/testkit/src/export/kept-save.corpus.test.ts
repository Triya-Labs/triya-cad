// M10-01 part 2 (DEC-098): a drawing's I/O worker stays open with it, and Save writes onto the
// document that worker read when it opened the drawing, instead of reading and mapping the file
// again (3.5 s of bench-100k's 4.5 s save). Opening must leave that document as a fresh read
// has it: on every readable public corpus file the kept drawing's first save, after edits made on
// the document the open mapped, is byte for byte `saveSession`'s. The open posts the document in
// parts (part 2c), which put together are the document the page gets.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ChangeSetBuilder,
  DocumentModel,
  PromptBus,
  builtinCommands,
  eraseObjects,
  type ChangeSet,
  type DocumentInit,
  type DocumentPart,
} from '@triya/engine';
import { KeptDrawing, saveSession } from '@triya/io';
import { afterAll, beforeAll, describe, expect, vi } from 'vitest';
import { eachCorpusFile } from '../corpus/each-file.ts';
import { loadManifest, readableFiles } from '../corpus/manifest.ts';
import { withPinnedClock } from '../roundtrip/clock.ts';

const corpusDir = fileURLToPath(new URL('../../../../corpus/', import.meta.url));
const readable = readableFiles(loadManifest(`${corpusDir}corpus.json`));

const modelSpace = (model: DocumentModel): string | undefined =>
  [...model.blocks.values()].find((b) => b.name.toUpperCase() === '*MODEL_SPACE')?.handle;

/**
 * A LINE drawn and the drawing's first model-space object erased, on the document as the app
 * has it (a structured clone of what the open mapped), logged as the app logs.
 */
async function edits(init: DocumentInit): Promise<ChangeSet[]> {
  const model = DocumentModel.create(structuredClone(init));
  const space = modelSpace(model)!;
  const log: ChangeSet[] = [];
  const apply = (cs: ChangeSet) => {
    model.apply(cs);
    log.push(structuredClone(cs));
  };
  const bus = new PromptBus({ model, registry: builtinCommands(), apply, space: () => space });
  await bus.script(['LINE', '0,0', '100,100', '']);
  const first = model
    .blockEntities(space)
    .find((id) => model.tables.layers.get(model.entity(id)!.layer)?.locked !== true);
  if (first !== undefined) {
    const b = new ChangeSetBuilder(model);
    eraseObjects(b, model, [first]);
    apply(b.build());
  }
  return log;
}

/**
 * Where two saves first differ, with the text around it there in each, or undefined when they are
 * the same. `toEqual` compares a byte array a byte at a time through its generic equality: 8 s
 * for the 2.5 MB save of each acadsharp sample DXF locally, over the 30 s timeout on a slow CI
 * runner (#711).
 */
function firstDifference(a: Uint8Array, b: Uint8Array): string | undefined {
  if (Buffer.compare(a, b) === 0) return undefined;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const near = (x: Uint8Array) =>
    JSON.stringify(new TextDecoder('latin1').decode(x.subarray(Math.max(0, i - 80), i + 80)));
  return `byte ${i} of ${a.length} and ${b.length}: ${near(a)} and ${near(b)}`;
}

/** The document the parts posted to a render worker make. */
function joinParts(parts: readonly DocumentPart[]): DocumentInit {
  let init = {} as DocumentInit;
  const entities: NonNullable<DocumentInit['entities']>[number][] = [];
  for (const p of parts) {
    if ('head' in p) init = { ...p.head, ...init };
    else if ('entities' in p) entities.push(...p.entities);
    else init = { ...init, ...p.rest };
  }
  return { ...init, entities };
}

describe('Save onto the document the open read (M10-01 part 2, DEC-098)', () => {
  // A file without $FINGERPRINTGUID or $VERSIONGUID gets a random one at each read.
  beforeAll(() => {
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000000');
  });
  afterAll(() => {
    vi.restoreAllMocks();
  });
  let compared = 0;
  eachCorpusFile(
    readable,
    async (f) => {
      const bytes = new Uint8Array(readFileSync(`${corpusDir}${f.path}`));
      const kept = new KeptDrawing(bytes.slice());
      // As the app's I/O worker opens it (M10-01 part 2c): the document posted to the render
      // worker in parts as it is mapped, copied as each is posted, then the extents measured.
      const parts: DocumentPart[] = [];
      const opened = withPinnedClock(() =>
        kept.mapFirst(kept.read(), (p) => parts.push(structuredClone(p))),
      );
      expect(opened.modelSpace, f.path).toBeDefined();
      // Nothing mapped later changes a part posted before: the render worker's copy is the page's.
      expect(joinParts(parts), f.path).toEqual(opened.init);
      withPinnedClock(() => kept.measure());
      const log = await edits(opened.init);
      // A save after the first writes onto a read made ahead (`prepare`), which is the read
      // `saveSession` makes; save.test.ts saves twice in a kept worker.
      const saved = withPinnedClock(() => kept.save(log));
      expect(
        firstDifference(
          saved,
          withPinnedClock(() => saveSession(bytes, log)),
        ),
        f.path,
      ).toBe(undefined);
      compared++;
    },
    () => expect(compared).toBe(readable.length),
  );
});
