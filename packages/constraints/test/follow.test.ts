// M11-24 (found by M11-10, finding D-002's last line): a dimensional constraint's dimension line
// follows its geometry, as AutoCAD's associative dimensional constraints do. Whatever moves the
// geometry (a value edited in the Parameters Manager, the solver dragging it after another edit,
// MOVE, ROTATE, a grip) the constraint keeps its offset from what it measures, in the same undo
// step, so U puts both back. The real solver (`constraintSolver` over PlaneGCS) runs the edits,
// as the app's engine worker does.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  DocumentModel,
  PromptBus,
  builtinCommands,
  closestPoint,
  parameterEditCommand,
  toleranceForSize,
  type ConstraintRef,
  type DimensionalConstraintKind,
  type DimensionalConstraintObject,
  type DocumentInit,
  type EntityGeometry,
  type EntityId,
  type GeometricConstraintKind,
  type GeometricConstraintObject,
  type LineGeometry,
  type ParameterEdit,
  type Vec2,
  type ViewHost,
  type ViewReply,
} from '@triya/engine';
import { constraintSolver, loadPlaneGcs, type PlaneGcs } from '../src/index';

let gcs: PlaneGcs;
beforeAll(async () => {
  gcs = await loadPlaneGcs(() =>
    Promise.resolve(readFileSync(new URL('../wasm/planegcs.wasm', import.meta.url))),
  );
});

const MODEL = '1F';

const entity = (handle: string, geom: EntityGeometry) => ({
  handle,
  owner: MODEL,
  type: geom.kind,
  layer: '10',
  color: { kind: 'byLayer' as const },
  linetype: 'ByLayer',
  lineweight: 'ByLayer' as const,
  transparency: 'ByLayer' as const,
  ltScale: 1,
  visible: true,
  geom,
});

const line = (handle: string, x1: number, y1: number, x2: number, y2: number) =>
  entity(handle, { kind: 'LINE', start: { x: x1, y: y1 }, end: { x: x2, y: y2 } });

const geometric = (
  handle: string,
  kind: GeometricConstraintKind,
  refs: readonly ConstraintRef[],
): GeometricConstraintObject => ({ handle, type: 'TRIYA_GEOMCONSTRAINT', owner: '0', kind, refs });

const dimensional = (
  handle: string,
  dimension: DimensionalConstraintKind,
  refs: readonly ConstraintRef[],
  parameter: string,
  expression: string,
  location: Vec2,
): DimensionalConstraintObject => ({
  handle,
  type: 'TRIYA_DIMCONSTRAINT',
  owner: '0',
  dimension,
  refs,
  parameter,
  expression,
  location,
  form: 'dynamic',
});

function setup(
  entities: DocumentInit['entities'],
  objects: readonly (GeometricConstraintObject | DimensionalConstraintObject)[],
) {
  const init: DocumentInit = {
    meta: { sourceVersion: 'AC1032', codePage: 'ANSI_1252', insUnits: 4, measurement: 'metric' },
    handSeed: '80',
    header: new Map(),
    tables: {
      layers: [
        {
          handle: '10',
          name: '0',
          color: { kind: 'aci', index: 7 },
          linetype: '14',
          lineweight: 'Default',
          transparency: { alpha: 255 },
          plot: true,
          on: true,
          frozen: false,
          locked: false,
        },
      ],
      linetypes: [
        {
          handle: '14',
          name: 'Continuous',
          description: '',
          alignment: 'A',
          patternLength: 0,
          elements: [],
        },
      ],
      blockRecords: [
        { handle: MODEL, name: '*Model_Space', units: 0, explodable: true, scalable: true },
      ],
    },
    blocks: [{ handle: MODEL, name: '*Model_Space', basePoint: { x: 0, y: 0 } }],
    layouts: [{ handle: '22', name: 'Model', tabOrder: 0, blockRecord: MODEL }],
    entities,
    objects,
  };
  const model = DocumentModel.create(init);
  const view: ViewHost = {
    request: (r): Promise<ViewReply> => {
      if (r.op !== 'pick') return Promise.resolve({ ok: false, message: 'no' });
      const ids: EntityId[] = [];
      for (const e of model.entities()) {
        if (closestPoint(e.geom, r.point, toleranceForSize(100)).distance < 0.25) ids.push(e.id);
      }
      return Promise.resolve({ ok: true, ids });
    },
  };
  const bus = new PromptBus({
    model,
    registry: builtinCommands(),
    view,
    constraints: () => Promise.resolve(constraintSolver(gcs)),
  });
  const log: string[] = [];
  bus.on((e) => {
    if (e.type === 'log') log.push(e.line);
  });
  const round = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
  /** Where constraint `handle`'s dimension line was placed, to 4 places. */
  const at = (handle: string) => {
    const d = model.objects.get(handle) as DimensionalConstraintObject;
    return { x: round(d.location.x), y: round(d.location.y) };
  };
  const ends = (h: string) => {
    const g = model.entityByHandle(h)!.geom as LineGeometry;
    return [g.start.x, g.start.y, g.end.x, g.end.y].map(round);
  };
  const edit = (e: ParameterEdit) => bus.run(parameterEditCommand(e));
  const select = async (...points: Vec2[]) => {
    for (const p of points) await bus.pick(p);
    await bus.submit('');
  };
  return { model, bus, log, at, ends, edit, select };
}

/**
 * D-002's drawing: the rectangle 0,0 100,0 100,50 0,50 as four lines joined end to end with
 * AUTOCONSTRAIN's constraints, d1 = 100 its bottom by two points (dimension line at y = -20),
 * d2 = d1/2 its right side by the object (dimension line at x = 120).
 */
function rectangle(withD2 = true) {
  const at = (entity: string, point: 'start' | 'end'): ConstraintRef => ({ entity, point });
  const d2 = dimensional('B2', 'vertical', [{ entity: '31' }], 'd2', 'd1/2', { x: 120, y: 25 });
  return setup(
    [
      line('30', 0, 0, 100, 0),
      line('31', 100, 0, 100, 50),
      line('32', 100, 50, 0, 50),
      line('33', 0, 50, 0, 0),
    ],
    [
      geometric('A1', 'coincident', [at('30', 'end'), at('31', 'start')]),
      geometric('A2', 'coincident', [at('31', 'end'), at('32', 'start')]),
      geometric('A3', 'coincident', [at('32', 'end'), at('33', 'start')]),
      geometric('A4', 'coincident', [at('33', 'end'), at('30', 'start')]),
      geometric('A5', 'horizontal', [{ entity: '30' }]),
      geometric('A6', 'parallel', [{ entity: '30' }, { entity: '32' }]),
      geometric('A7', 'perpendicular', [{ entity: '30' }, { entity: '31' }]),
      geometric('A8', 'parallel', [{ entity: '31' }, { entity: '33' }]),
      dimensional('B1', 'horizontal', [at('30', 'start'), at('30', 'end')], 'd1', '100', {
        x: 50,
        y: -20,
      }),
      ...(withD2 ? [d2] : []),
    ],
  );
}

describe('dimensional constraints follow their geometry (M11-24)', () => {
  it("D-002: d1 = 150 leaves d2's dimension line 20 right of the moved side; U puts it back", async () => {
    const s = rectangle();
    await s.edit({ kind: 'expression', name: 'd1', expression: '150' });
    expect(s.ends('31')).toEqual([150, 0, 150, 75]);
    // 20 right of the side, and still halfway up it.
    expect(s.at('B2')).toEqual({ x: 170, y: 37.5 });
    // The bottom stayed where it was, so d1's line did too (its text over the new middle).
    expect(s.at('B1')).toEqual({ x: 75, y: -20 });
    await s.edit({ kind: 'expression', name: 'd1', expression: '200' });
    expect(s.at('B2')).toEqual({ x: 220, y: 50 });
    await s.edit({ kind: 'expression', name: 'd1', expression: '100' });
    expect(s.ends('31')).toEqual([100, 0, 100, 50]);
    expect(s.at('B2')).toEqual({ x: 120, y: 25 });
    // U takes each edit back with the dimension line it moved.
    await s.bus.script(['U']);
    expect(s.at('B2')).toEqual({ x: 220, y: 50 });
    await s.bus.script(['U']);
    expect(s.ends('31')).toEqual([150, 0, 150, 75]);
    expect(s.at('B2')).toEqual({ x: 170, y: 37.5 });
    await s.bus.script(['U']);
    expect(s.ends('31')).toEqual([100, 0, 100, 50]);
    expect(s.at('B2')).toEqual({ x: 120, y: 25 });
    expect(s.at('B1')).toEqual({ x: 50, y: -20 });
    // And REDO does it again.
    await s.bus.script(['REDO']);
    expect(s.at('B2')).toEqual({ x: 170, y: 37.5 });
  });

  it('MOVE of the whole rectangle carries both dimension lines with it', async () => {
    const s = rectangle();
    await s.bus.script(['MOVE']);
    await s.select({ x: 50, y: 0 }, { x: 100, y: 25 }, { x: 50, y: 50 }, { x: 0, y: 25 });
    await s.bus.script(['0,0', '10,5']);
    expect(s.bus.command).toBeUndefined();
    expect(s.ends('30')).toEqual([10, 5, 110, 5]);
    expect(s.at('B1')).toEqual({ x: 60, y: -15 });
    expect(s.at('B2')).toEqual({ x: 130, y: 30 });
  });

  it('a grip drag of the top dragging the sides keeps d2 beside its side, d1 under the bottom', async () => {
    // d1 holds the width; the top's grip drag moves it up whole, the sides stretching after it.
    const s = rectangle(false);
    await s.bus.pick({ x: 50, y: 50 });
    await s.bus.pick({ x: 50, y: 50 }, { grip: 0.5 });
    expect(s.bus.command).toBe('GRIP');
    await s.bus.submit('50,80');
    expect(s.bus.command).toBeUndefined();
    expect(s.ends('32').map(Math.round)).toEqual([100, 80, 0, 80]);
    expect(s.at('B1')).toEqual({ x: 50, y: -20 });
  });

  it('ROTATE turns an aligned dimension line with its line, at the same offset', async () => {
    const s = setup(
      [line('30', 0, 0, 10, 0)],
      [
        dimensional(
          'B1',
          'aligned',
          [
            { entity: '30', point: 'start' },
            { entity: '30', point: 'end' },
          ],
          'd1',
          '10',
          { x: 5, y: -2 },
        ),
      ],
    );
    await s.bus.script(['ROTATE']);
    await s.select({ x: 5, y: 0 });
    await s.bus.script(['0,0', '90']);
    expect(s.ends('30')).toEqual([0, 0, 0, 10]);
    // Two to the right of the upright line, as it was two below the level one.
    expect(s.at('B1')).toEqual({ x: 2, y: 5 });
  });

  it('a radius keeps its distance outside the circle as the radius changes', async () => {
    const s = setup(
      [entity('30', { kind: 'CIRCLE', center: { x: 0, y: 0 }, radius: 10 })],
      [dimensional('B1', 'radial', [{ entity: '30' }], 'rad1', '10', { x: 15, y: 0 })],
    );
    await s.edit({ kind: 'expression', name: 'rad1', expression: '20' });
    expect((s.model.entityByHandle('30')!.geom as { radius: number }).radius).toBeCloseTo(20, 9);
    expect(s.at('B1')).toEqual({ x: 25, y: 0 });
  });

  it('an angle keeps its arc the same distance from the corner as a side turns', async () => {
    const s = setup(
      [line('30', 0, 0, 10, 0), line('31', 0, 0, 0, 10)],
      [
        geometric('A1', 'coincident', [
          { entity: '30', point: 'start' },
          { entity: '31', point: 'start' },
        ]),
        geometric('A2', 'fix', [{ entity: '30' }]),
        dimensional('B1', 'angular', [{ entity: '30' }, { entity: '31' }], 'ang1', '90', {
          x: 3,
          y: 3,
        }),
      ],
    );
    await s.edit({ kind: 'expression', name: 'ang1', expression: '60' });
    const r = Math.hypot(3, 3);
    // Still on the arc's middle, now at 30 degrees, the same distance out.
    expect(s.at('B1')).toEqual({
      x: Math.round(r * Math.cos(Math.PI / 6) * 1e4) / 1e4,
      y: Math.round(r * Math.sin(Math.PI / 6) * 1e4) / 1e4,
    });
  });
});
