// M11-09 (bug register C-005): BOUNDARY, as polylines and as regions, and REGION, in a new drawing
// from the ISO template, as the finding's steps draw them; then a region copied, moved, turned
// and scaled. The save is read back with the same boundaries, and CI's ezdxf audit reads it
// (audit.py `FIXTURE_SAVES`, kind `boundary-region`): each new REGION carries an ACIS body of its
// own (SAB in ACDSDATA, io acis/write.ts).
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
  type Entity,
  type EntityId,
  type RegionGeometry,
  type ViewHost,
  type ViewReply,
} from '@triya/engine';
import { openDocument, readCadDocument } from '@triya/io';
import { describe, expect, it } from 'vitest';
import { saveAc1032Dxf, writeAuditSave } from '../dxf-audit/saves';
import { withPinnedClock } from '../roundtrip/clock';

const TEMPLATE = 'assets/templates/triya-iso.dxf';
const bytes = () =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../${TEMPLATE}`, import.meta.url))));

/** A new drawing from the template, whose canvas picks the object under a point. */
function drawing() {
  const model = new EngineSession(openDocument(readCadDocument(bytes())).init).model;
  const under = (p: { x: number; y: number }): EntityId[] => {
    const index = SpatialIndex.build(model, { tol: toleranceForSize(1000) });
    const r = 0.5;
    return index
      .query(modelSpaceOf(model), { minX: p.x - r, minY: p.y - r, maxX: p.x + r, maxY: p.y + r })
      .slice(0, 1);
  };
  const view: ViewHost = {
    request: (r): Promise<ViewReply> =>
      Promise.resolve(
        r.op === 'pick' ? { ok: true, ids: under(r.point) } : { ok: false, message: 'no' },
      ),
  };
  const bus = new PromptBus({ model, registry: builtinCommands(), view });
  return { model, bus };
}

const regions = (model: DocumentModel): Entity[] =>
  [...model.entities()].filter((e) => e.geom.kind === 'REGION' && e.owner === modelSpaceOf(model));
const kinds = (g: RegionGeometry) =>
  g.loops.map((l) =>
    l.edges
      .map((e) => e.kind)
      .sort()
      .join(' '),
  );

describe('BOUNDARY and REGION save (M11-09, C-005)', () => {
  it('saves polylines, regions and copies of them that read back the same', async () => {
    const { model, bus } = drawing();
    const steps = [
      // A plate with a hole, and a slot of two lines and two arcs beside it.
      'RECTANG',
      '0,0',
      '100,60',
      'CIRCLE',
      '30,30',
      '10',
      'LINE',
      '120,10',
      '160,10',
      '',
      'LINE',
      '120,30',
      '160,30',
      '',
      'ARC',
      'C',
      '160,20',
      '160,10',
      '160,30',
      'ARC',
      'C',
      '120,20',
      '120,30',
      '120,10',
      'ELLIPSE',
      '200,30',
      '230,30',
      '10',
      // BOUNDARY as polylines round the plate and its hole, then as regions.
      '-BOUNDARY',
      '60,10',
      '',
      '-BOUNDARY',
      'A',
      'O',
      'R',
      '60,10',
      '',
      // REGION of the slot's four objects and of the ellipse, each picked.
      'REGION',
      [140, 10],
      [140, 30],
      [170, 20],
      [110, 20],
      [230, 30],
      '',
    ] as const;
    for (const s of steps) {
      if (typeof s === 'string') await bus.submit(s);
      else await bus.pick({ x: s[0], y: s[1] });
    }
    expect(bus.command, bus.history.join('\n')).toBeUndefined();
    expect(bus.history.join('\n')).toContain('BOUNDARY created 2 polylines');
    expect(bus.history.join('\n')).toContain('BOUNDARY created 2 regions');
    expect(bus.history.join('\n'), bus.history.join('\n')).toContain('2 Regions created.');
    expect(regions(model)).toHaveLength(4);
    // One region copied and the copy moved, turned and scaled.
    for (const s of [
      'COPY',
      'L',
      '',
      '0,0',
      '0,100',
      '',
      'ROTATE',
      'L',
      '',
      '0,100',
      '30',
      'SCALE',
      'L',
      '',
      '0,100',
      '2',
    ]) {
      await bus.submit(s);
    }
    expect(bus.command, bus.history.join('\n')).toBeUndefined();
    const made = regions(model)
      .map((e) => kinds(e.geom as RegionGeometry))
      .sort();
    expect(made, bus.history.slice(-25).join('\n')).toHaveLength(5);

    const saved = withPinnedClock(() => saveAc1032Dxf(readCadDocument(bytes()), model));
    writeAuditSave(TEMPLATE, 'boundary-region', () => saved);
    const back = new EngineSession(openDocument(readCadDocument(saved)).init).model;
    const read = regions(back);
    expect(read.map((e) => kinds(e.geom as RegionGeometry)).sort()).toEqual(made);
    // Each region where it was drawn, to the drawing's tolerance.
    const box = (e: Entity) => {
      const pts = (e.geom as RegionGeometry).loops.flatMap((l) =>
        l.edges.flatMap((x) => ('start' in x ? [x.start, x.end] : [x.center])),
      );
      return [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y))].map((v) =>
        Math.round(v * 1e6),
      );
    };
    expect(read.map(box).sort()).toEqual(regions(model).map(box).sort());
    // The polylines BOUNDARY made are there too.
    const plines = [...back.entities()].filter(
      (e) => e.geom.kind === 'LWPOLYLINE' && e.owner === modelSpaceOf(back),
    );
    expect(plines.length).toBeGreaterThanOrEqual(3);
  });
});
