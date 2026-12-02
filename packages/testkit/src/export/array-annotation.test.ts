// M11-04 (bug register F-002): ARRAYRECT, ARRAYPOLAR and COPY's Array of a dimension, a table, a center mark,
// a centerline or a hatch, as separate objects and as an associative array, in a new drawing
// from the ISO template. Each copy of an object drawn through an anonymous block (`*D` for a
// dimension, `*T` for a table, `*U` for a center mark or centerline) gets a block of its own,
// so the drawing saves: the 1.0.0-beta.1 saver refused it with "another block is named *D2"
// because every item of the array's preview took the same name. The hatch's draw order entry
// (HPDRAWORDER sends a new hatch back) goes with it into an associative array's source block,
// so no SORTENTS entry names an entity that is not in its block. CI's ezdxf audit reads the
// save of all of them (audit.py `FIXTURE_SAVES`, kind `array-annotation`). ERASE of a new hatch
// had the same draw order fault.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  EngineSession,
  PromptBus,
  SpatialIndex,
  builtinCommands,
  modelSpaceOf,
  toleranceForSize,
  type DocumentModel,
  type EntityId,
  type SortEntsTable,
  type ViewHost,
  type ViewReply,
} from '@triya/engine';
import { regenerateDimension } from '@triya/dims';
import { openDocument, readCadDocument } from '@triya/io';
import { textMeasure } from '@triya/render';
import { describe, expect, it } from 'vitest';
import { bundledFontBook } from '../render/bundled-fonts';
import { saveAc1032Dxf, writeAuditSave } from '../dxf-audit/saves';
import { withPinnedClock } from '../roundtrip/clock';

const TEMPLATE = 'assets/templates/triya-iso.dxf';
const bytes = () =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../${TEMPLATE}`, import.meta.url))));

/**
 * A new drawing from the template, with a command line whose canvas picks the object under a
 * point and selects by window, measures text with the bundled fonts, and answers
 * ARRAYASSOCIATIVITY as `associative` says.
 */
function drawing(associative: boolean) {
  const model = new EngineSession(openDocument(readCadDocument(bytes())).init).model;
  const measure = textMeasure({
    fonts: bundledFontBook(),
    style: (h) => model.tables.textStyles.get(h),
  });
  const under = (p: { x: number; y: number }): EntityId[] => {
    const index = SpatialIndex.build(model, { tol: toleranceForSize(1000) });
    const r = 0.5;
    return index
      .query(modelSpaceOf(model), { minX: p.x - r, minY: p.y - r, maxX: p.x + r, maxY: p.y + r })
      .slice(0, 1);
  };
  const view: ViewHost = {
    request: (r): Promise<ViewReply> => {
      switch (r.op) {
        case 'textWidths':
          return Promise.resolve({ ok: true, widths: r.texts.map((t) => measure(t) ?? null) });
        case 'pick':
          return Promise.resolve({ ok: true, ids: under(r.point) });
        case 'sysvar':
          return Promise.resolve(
            r.name === 'ARRAYASSOCIATIVITY'
              ? { ok: true, value: associative ? 1 : 0 }
              : { ok: false, message: 'no' },
          );
        default:
          return Promise.resolve({ ok: false, message: 'no' });
      }
    },
  };
  const bus = new PromptBus({
    model,
    registry: builtinCommands(),
    view,
    dimensions: regenerateDimension,
  });
  return { model, bus };
}

type Step = string | { pick: [number, number] } | 'Esc';

/** The steps that draw each object of F-002 around (75, 0); the arrays select it as Last. */
const OBJECTS: Readonly<Record<string, readonly Step[]>> = {
  'center mark': ['CIRCLE', '75,0', '9', 'CENTERMARK', { pick: [75, 9] }, ''],
  dimension: ['DIMLINEAR', '60,-30', '90,-30', '75,-50'],
  // The new table's cell editor closed at once (Ctrl+Enter in the app).
  table: ['-TABLE', '2', '2', '0,100', 'Esc'],
  centerline: [
    'LINE',
    '60,-30',
    '90,-30',
    '',
    'LINE',
    '60,-40',
    '90,-40',
    '',
    'CENTERLINE',
    { pick: [75, -30] },
    { pick: [75, -40] },
  ],
  // Solid, picked inside the circle; HPDRAWORDER sends it behind the circle (a SORTENTS entry).
  hatch: ['CIRCLE', '75,0', '9', '-HATCH', 'P', 'S', '75,0', ''],
};

const ARRAYS: Readonly<Record<string, readonly string[]>> = {
  ARRAYRECT: ['ARRAYRECT', 'L', '', 'COU', '3', '1', ''],
  ARRAYPOLAR: ['ARRAYPOLAR', 'L', '', '0,0', 'I', '6', ''],
  // COPY's Array option makes its row in one edit too.
  'COPY Array': ['COPY', 'L', '', '0,0', 'A', '3', '0,40', ''],
};

async function run(bus: PromptBus, steps: readonly Step[]): Promise<void> {
  for (const s of steps) {
    if (s === 'Esc') await bus.cancel();
    else if (typeof s === 'string') await bus.submit(s);
    else await bus.pick({ x: s.pick[0], y: s.pick[1] });
  }
}

/** Every anonymous block name the drawing has more than once. */
const doubledNames = (model: DocumentModel): string[] => {
  const seen = new Map<string, number>();
  for (const b of model.blocks.values()) seen.set(b.name, (seen.get(b.name) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([name]) => name);
};

const ANONYMOUS = /^\*[DTU]\d+$/i;

/** The blocks objects of the drawing reference. */
const referenced = (model: DocumentModel): Set<string> => {
  const used = new Set<string>();
  for (const e of model.entities()) {
    const block = (e.geom as { readonly block?: string }).block;
    if (block !== undefined) used.add(block);
  }
  return used;
};

/** The anonymous blocks (`*D`, `*T`, `*U`) no object in the drawing references. */
const unreferenced = (model: DocumentModel): string[] => {
  const used = referenced(model);
  return [...model.blocks.values()]
    .filter((b) => ANONYMOUS.test(b.name) && !used.has(b.handle))
    .map((b) => b.name);
};

/** The anonymous blocks objects of the drawing draw through. */
const anonymous = (model: DocumentModel): string[] => {
  const used = referenced(model);
  return [...model.blocks.values()]
    .filter((b) => ANONYMOUS.test(b.name) && used.has(b.handle))
    .map((b) => b.name);
};

/** The SORTENTS entries that name an entity outside their table's block. */
const strayDrawOrder = (model: DocumentModel): string[] =>
  [...model.objects.values()]
    .filter((o): o is SortEntsTable => o.type === 'SORTENTSTABLE')
    .flatMap((t) =>
      t.entries
        .filter((e) => model.entityByHandle(e.entity)?.owner !== t.block)
        .map((e) => `${t.handle}: ${e.entity}`),
    );

const save = (model: DocumentModel) =>
  withPinnedClock(() => saveAc1032Dxf(readCadDocument(bytes()), model));

describe('ARRAY of annotation objects saves (M11-04, F-002)', () => {
  for (const associative of [false, true]) {
    for (const [object, draw] of Object.entries(OBJECTS)) {
      for (const [command, array] of Object.entries(ARRAYS)) {
        // ARRAYASSOCIATIVITY is ARRAY's alone.
        if (associative && command === 'COPY Array') continue;
        it(`${command} of a ${object}, ${associative ? 'associative' : 'separate objects'}`, async () => {
          const { model, bus } = drawing(associative);
          await run(bus, draw);
          expect(bus.command, bus.history.join('\n')).toBeUndefined();
          // Unreferenced after the array: what was before, and the source's own block when an
          // associative array copies the source into its source block and erases it (as ERASE
          // leaves an erased dimension's block, for PURGE).
          const allowed = new Set([...unreferenced(model), ...anonymous(model)]);
          await run(bus, array);
          expect(bus.command, bus.history.join('\n')).toBeUndefined();
          expect(doubledNames(model)).toEqual([]);
          // The preview's copies took their blocks with them when they went.
          expect(unreferenced(model).filter((n) => !allowed.has(n))).toEqual([]);
          expect(strayDrawOrder(model)).toEqual([]);
          expect(() => save(model)).not.toThrow();
        });
      }
    }
  }

  it('ERASE of a new hatch takes its draw order entry with it', async () => {
    const { model, bus } = drawing(false);
    await run(bus, [...OBJECTS['hatch']!, 'ERASE', 'L', '']);
    expect(bus.command).toBeUndefined();
    expect([...model.entities()].some((e) => e.geom.kind === 'HATCH')).toBe(false);
    expect(strayDrawOrder(model)).toEqual([]);
    expect(() => save(model)).not.toThrow();
  });

  it('saves all of them in one drawing, which reads back with each block once', async () => {
    const { model, bus } = drawing(true);
    for (const [i, draw] of Object.values(OBJECTS).entries()) {
      await run(bus, draw);
      await run(bus, i % 2 === 0 ? ARRAYS['ARRAYPOLAR']! : ARRAYS['ARRAYRECT']!);
    }
    expect(bus.command).toBeUndefined();
    const out = save(model);
    writeAuditSave(TEMPLATE, 'array-annotation', () => out);
    const back = new EngineSession(openDocument(readCadDocument(out)).init).model;
    expect(doubledNames(back)).toEqual([]);
  });
});
