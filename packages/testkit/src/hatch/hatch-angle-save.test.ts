// A rotated pattern hatch saves its pattern lines' angles as typed (M11-29, F-009): -HATCH
// TRIYA_LINES45 at 30° stores its one line at 75°, which the save wrote as DXF 53 =
// 74.99999999999999 (the angles were added in radians). Drawn on a small self-authored drawing,
// saved as AC1032 DXF (DEC-047) and read back.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DocumentModel,
  PromptBus,
  builtinCommands,
  type Entity,
  type HatchGeometry,
  type ViewReply,
  type ViewRequest,
} from '@triya/engine';
import { bundledPatterns, patternLines } from '@triya/hatch';
import { documentInit, readCadDocument } from '@triya/io';
import { describe, expect, it } from 'vitest';
import { withPinnedClock } from '../roundtrip/clock.ts';
import { saveAc1032Dxf } from '../dxf-audit/saves.ts';

const FILE = fileURLToPath(
  new URL('../../../../corpus/public/self-authored/transparency.dxf', import.meta.url),
);
const library = bundledPatterns();
const X = -777_000;
const at = (x: number, y: number) => `${X + x},${X + y}`;

function view(r: ViewRequest): Promise<ViewReply> {
  if (r.op === 'get') {
    return Promise.resolve({
      ok: true,
      view: { center: { x: X + 50, y: X + 50 }, width: 300, height: 200, paper: false },
    });
  }
  if (r.op === 'hatchPattern') {
    const p = library.get(r.name)!;
    return Promise.resolve({
      ok: true,
      pattern: { name: p.name, custom: false, lines: r.placements.map((o) => patternLines(p, o)) },
    });
  }
  return Promise.resolve({ ok: false, message: 'no view' });
}

/** The group code/value pairs of the saved entity of this type with this handle. */
function tags(dxf: string, handle: string, type = 'HATCH'): [number, string][] {
  const lines = dxf.split(/\r?\n/).map((l) => l.trim());
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i]), lines[i + 1]!]);
  const start = pairs.findIndex(
    ([c, v], i) => c === 5 && v === handle && pairs[i - 1]?.[1] === type,
  );
  const end = pairs.findIndex(([c], i) => i > start && c === 0);
  return pairs.slice(start, end);
}

/** Runs a command script on the drawing; returns the model, the new entities and the save. */
async function drawAndSave(script: string[]) {
  const bytes = new Uint8Array(readFileSync(FILE));
  const model = withPinnedClock(() => DocumentModel.create(documentInit(readCadDocument(bytes))));
  const bus = new PromptBus({ model, registry: builtinCommands(), view: { request: view } });
  const before = new Set([...model.entities()].map((e) => e.id));
  for (const answer of script) await bus.submit(answer);
  expect(bus.promptText).toBe('Command:');
  const added = [...model.entities()].filter((e) => !before.has(e.id));
  const save = withPinnedClock(() => saveAc1032Dxf(readCadDocument(bytes), model));
  return { added, dxf: new TextDecoder().decode(save) };
}

async function hatchAngles(angle: string): Promise<[number, string][]> {
  const { added, dxf } = await drawAndSave([
    ...['RECTANG', at(0, 0), at(100, 100)],
    ...['-HATCH', 'P', 'TRIYA_LINES45', '1', angle, at(10, 10), ''],
  ]);
  const hatch = added.find((e): e is Entity & { geom: HatchGeometry } => e.geom.kind === 'HATCH')!;
  expect(hatch.geom.pattern).toBe('TRIYA_LINES45');
  return tags(dxf, hatch.handle).filter(([c]) => c === 52 || c === 53);
}

describe('A rotated pattern hatch saves clean angles (M11-29)', () => {
  it('-HATCH TRIYA_LINES45 at 30° saves 52 = 30 and 53 = 75', async () => {
    expect(await hatchAngles('30')).toEqual([
      [52, '30'],
      [53, '75'],
    ]);
  });
});

// M11-30: the command line turned a typed 19 into (19 · π) / 180, a bit off the radians a reader
// makes of 19° (19 · (π / 180)), so the save wrote 18.999999999999996 (and 63.99999999999999).
describe('Typed angles save as typed (M11-30)', () => {
  it('-HATCH TRIYA_LINES45 at 19° saves 52 = 19 and 53 = 64', async () => {
    expect(await hatchAngles('19')).toEqual([
      [52, '19'],
      [53, '64'],
    ]);
  });

  it('TEXT at rotation 19 saves 50 = 19', async () => {
    const { added, dxf } = await drawAndSave(['TEXT', at(10, 10), '2.5', '19', 'M11-30', '']);
    const text = added.find((e) => e.geom.kind === 'TEXT')!;
    expect(tags(dxf, text.handle, 'TEXT').filter(([c]) => c === 50)).toEqual([[50, '19']]);
  });
});
