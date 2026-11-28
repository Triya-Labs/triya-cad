// M10-01 part 2 (DEC-098): a drawing's I/O worker stays open with it, and Save writes onto the
// document that worker read when it opened the drawing, instead of reading and mapping the file
// again (3.5 s of bench-100k's 4.5 s save). Opening must leave that document as a fresh read
// has it, and so must every save after the first, which writes onto a read made ahead: on every
// readable public corpus file the kept drawing's saves are byte for byte `saveSession`'s.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ChangeSetBuilder,
  DocumentModel,
  PromptBus,
  builtinCommands,
  eraseObjects,
  type ChangeSet,
} from '@triya/engine';
import { documentInit, KeptDrawing, readCadDocument, saveSession } from '@triya/io';
import { afterAll, beforeAll, describe, expect, vi } from 'vitest';
import { eachCorpusFile } from '../corpus/each-file.ts';
import { loadManifest, readableFiles } from '../corpus/manifest.ts';
import { withPinnedClock } from '../roundtrip/clock.ts';

const corpusDir = fileURLToPath(new URL('../../../../corpus/', import.meta.url));
const readable = readableFiles(loadManifest(`${corpusDir}corpus.json`));

const modelSpace = (model: DocumentModel): string | undefined =>
  [...model.blocks.values()].find((b) => b.name.toUpperCase() === '*MODEL_SPACE')?.handle;

/** A LINE drawn and the drawing's first model-space object erased, logged as the app logs. */
async function edits(bytes: Uint8Array): Promise<ChangeSet[]> {
  const model = withPinnedClock(() => DocumentModel.create(documentInit(readCadDocument(bytes))));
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
      const log = await edits(bytes);
      const fresh = withPinnedClock(() => saveSession(bytes, log));
      const kept = withPinnedClock(() => new KeptDrawing(bytes.slice()));
      const opened = withPinnedClock(() => kept.open());
      expect(opened.modelSpace, f.path).toBeDefined();
      // The first save writes onto what the open read; the next onto a read made ahead.
      expect(
        withPinnedClock(() => kept.save(log)),
        f.path,
      ).toEqual(fresh);
      withPinnedClock(() => kept.prepare());
      expect(
        withPinnedClock(() => kept.save(log.slice(0, 1))),
        f.path,
      ).toEqual(withPinnedClock(() => saveSession(bytes, log.slice(0, 1))));
      compared++;
    },
    () => expect(compared).toBe(readable.length),
  );
});
