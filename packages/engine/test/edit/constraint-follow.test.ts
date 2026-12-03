// M11-24: a dimensional constraint's dimension line follows its geometry (`followedLocation`), and
// the bus's pass at a command's end (`followConstraintLocations`) carries the constraints on what
// the step moved, leaving those the step placed itself. packages/constraints/test/follow.test.ts
// runs D-002's steps and the modify commands with the real solver.
import { describe, expect, it } from 'vitest';
import {
  ChangeSetBuilder,
  DocumentModel,
  followConstraintLocations,
  followedLocation,
  type ChangeSet,
  type DimensionalConstraintObject,
  type Entity,
  type EntityGeometry,
  type NonGraphicalObject,
  type Vec2,
} from '../../src/index';
import { circleGeom, entityInit, lineGeom, sampleInit } from '../model/fixtures';

const dim = (
  o: Pick<DimensionalConstraintObject, 'dimension' | 'refs' | 'location'> &
    Partial<DimensionalConstraintObject>,
): DimensionalConstraintObject => ({
  handle: 'D1',
  type: 'TRIYA_DIMCONSTRAINT',
  owner: 'C',
  parameter: 'd1',
  expression: '10',
  form: 'dynamic',
  ...o,
});

const arcGeom = (x: number, y: number, r: number, a0: number, a1: number): EntityGeometry => ({
  kind: 'ARC',
  center: { x, y },
  radius: r,
  startAngle: (a0 * Math.PI) / 180,
  endAngle: (a1 * Math.PI) / 180,
});

const entity = (handle: string, geom: EntityGeometry) =>
  ({ ...entityInit(handle, geom), id: handle }) as unknown as Entity;

/** A lookup over the entities given, by handle. */
const lookup =
  (...es: [string, EntityGeometry][]) =>
  (h: string) => {
    const g = es.find(([k]) => k === h)?.[1];
    return g ? entity(h, g) : undefined;
  };

const round = (p: Vec2 | undefined) =>
  p && { x: Math.round(p.x * 1e9) / 1e9 + 0, y: Math.round(p.y * 1e9) / 1e9 + 0 };

const ends = (h: string) =>
  [
    { entity: h, point: 'start' },
    { entity: h, point: 'end' },
  ] as const;

describe('followedLocation (M11-24)', () => {
  it('Horizontal: as far beyond the nearer point across, as far from the middle along', () => {
    const c = dim({ dimension: 'horizontal', refs: ends('30'), location: { x: 7, y: -3 } });
    const to = followedLocation(
      c,
      lookup(['30', lineGeom(0, 0, 10, 2)]),
      lookup(['30', lineGeom(4, 5, 20, 9)]),
    );
    // Below the lower point (0) by 3, now below 5; 2 right of the middle (5), now of 12.
    expect(round(to)).toEqual({ x: 14, y: 2 });
  });

  it('Horizontal between its points stays the same part of the way between them', () => {
    const c = dim({ dimension: 'horizontal', refs: ends('30'), location: { x: 5, y: 2.5 } });
    const to = followedLocation(
      c,
      lookup(['30', lineGeom(0, 0, 10, 10)]),
      lookup(['30', lineGeom(0, 0, 10, 20)]),
    );
    expect(round(to)).toEqual({ x: 5, y: 5 });
  });

  it('Vertical above and beyond the higher point keeps its gap', () => {
    const c = dim({ dimension: 'vertical', refs: [{ entity: '30' }], location: { x: 12, y: 1 } });
    const to = followedLocation(
      c,
      lookup(['30', lineGeom(10, 0, 10, 4)]),
      lookup(['30', lineGeom(15, 0, 15, 6)]),
    );
    expect(round(to)).toEqual({ x: 17, y: 2 });
  });

  it('Aligned turns with what it measures; a point to a line too', () => {
    const c = dim({ dimension: 'aligned', refs: ends('30'), location: { x: 5, y: -2 } });
    const turned = followedLocation(
      c,
      lookup(['30', lineGeom(0, 0, 10, 0)]),
      lookup(['30', lineGeom(0, 0, 0, 20)]),
    );
    expect(round(turned)).toEqual({ x: 2, y: 10 });
    const foot = dim({
      dimension: 'aligned',
      refs: [{ entity: '31', point: 'start' }, { entity: '30' }],
      location: { x: 13, y: 2 },
    });
    // From (10,2) to its foot (10,0): 3 to the right; the point moves up, the line stays.
    const to = followedLocation(
      foot,
      lookup(['30', lineGeom(0, 0, 20, 0)], ['31', lineGeom(10, 2, 10, 9)]),
      lookup(['30', lineGeom(0, 0, 20, 0)], ['31', lineGeom(10, 6, 10, 9)]),
    );
    expect(round(to)).toEqual({ x: 13, y: 4 });
    // Nothing to measure once its ends meet: left as it was by the caller.
    expect(
      followedLocation(
        c,
        lookup(['30', lineGeom(0, 0, 10, 0)]),
        lookup(['30', lineGeom(1, 1, 1, 1)]),
      ),
    ).toBeUndefined();
  });

  it('Radius and Diameter keep their gap outside the curve, or their part of it inside', () => {
    const out = dim({ dimension: 'radial', refs: [{ entity: '40' }], location: { x: 0, y: 8 } });
    expect(
      round(
        followedLocation(
          out,
          lookup(['40', circleGeom(0, 0, 5)]),
          lookup(['40', circleGeom(1, 1, 10)]),
        ),
      ),
    ).toEqual({ x: 1, y: 14 });
    const inside = dim({
      dimension: 'diameter',
      refs: [{ entity: '40' }],
      location: { x: 2, y: 0 },
    });
    expect(
      round(
        followedLocation(
          inside,
          lookup(['40', circleGeom(0, 0, 4)]),
          lookup(['40', circleGeom(0, 0, 8)]),
        ),
      ),
    ).toEqual({ x: 4, y: 0 });
    // At the centre: at the new centre.
    const centre = dim({ dimension: 'radial', refs: [{ entity: '40' }], location: { x: 0, y: 0 } });
    expect(
      followedLocation(
        centre,
        lookup(['40', circleGeom(0, 0, 4)]),
        lookup(['40', circleGeom(3, 3, 4)]),
      ),
    ).toEqual({ x: 3, y: 3 });
    expect(followedLocation(centre, lookup(), lookup())).toBeUndefined();
  });

  it('Angular on an arc keeps its gap outside the arc and its place along it', () => {
    const c = dim({ dimension: 'angular', refs: [{ entity: '40' }], location: { x: 0, y: 7 } });
    // Arc r 5 from 0 to 180 degrees, its middle up; now r 3 from 90 to 180, its middle at 135.
    const to = followedLocation(
      c,
      lookup(['40', arcGeom(0, 0, 5, 0, 180)]),
      lookup(['40', arcGeom(0, 0, 3, 90, 180)]),
    );
    expect(round(to)).toEqual(
      round({ x: 5 * Math.cos((3 * Math.PI) / 4), y: 5 * Math.sin((3 * Math.PI) / 4) }),
    );
    expect(
      followedLocation(
        c,
        lookup(['40', arcGeom(0, 0, 5, 0, 180)]),
        lookup(['40', circleGeom(0, 0, 5)]),
      ),
    ).toBeUndefined();
  });

  it('Angular between two lines or by three points stays on the turned arc', () => {
    const two = dim({
      dimension: 'angular',
      refs: [{ entity: '30' }, { entity: '31' }],
      location: { x: 0, y: 4 },
    });
    // 90 degrees from the x axis; the second line turned to 45: the arc's middle from 45 to
    // 22.5, so the location (at 90) turns to 67.5.
    const to = followedLocation(
      two,
      lookup(['30', lineGeom(0, 0, 10, 0)], ['31', lineGeom(0, 0, 0, 10)]),
      lookup(['30', lineGeom(0, 0, 10, 0)], ['31', lineGeom(0, 0, 10, 10)]),
    );
    const a = (67.5 * Math.PI) / 180;
    expect(round(to)).toEqual(round({ x: 4 * Math.cos(a), y: 4 * Math.sin(a) }));
    const at = dim({
      dimension: 'angular',
      refs: [
        { entity: '30', point: 'start' },
        { entity: '30', point: 'end' },
        { entity: '31', point: 'end' },
      ],
      location: { x: 0, y: 0 },
    });
    // On the vertex: on the new vertex.
    expect(
      followedLocation(
        at,
        lookup(['30', lineGeom(0, 0, 10, 0)], ['31', lineGeom(0, 0, 0, 10)]),
        lookup(['30', lineGeom(2, 2, 10, 2)], ['31', lineGeom(0, 0, 0, 10)]),
      ),
    ).toEqual({ x: 2, y: 2 });
  });
});

describe('followConstraintLocations (M11-24)', () => {
  /** Line 30 (0,0)-(10,0) with constraints `dims`, and the edit that moves it up by 5. */
  function moved(dims: readonly DimensionalConstraintObject[]) {
    const init = sampleInit();
    const model = DocumentModel.create({
      ...init,
      meta: { ...init.meta, rootDictionary: 'C' },
      entities: [...(init.entities ?? []), entityInit('30', lineGeom(0, 0, 10, 0))],
      objects: [...(init.objects ?? []), ...dims],
    });
    const before = model.entityByHandle('30')!;
    const changes: ChangeSet[] = [];
    const edit = (build: (b: ChangeSetBuilder) => void) => {
      const b = new ChangeSetBuilder(model);
      build(b);
      const cs = b.build();
      model.apply(cs);
      changes.push(cs);
    };
    edit((b) => b.updateEntity(before.id, { geom: lineGeom(0, 5, 10, 5) }));
    const at = (h: string) => (model.objects.get(h) as DimensionalConstraintObject).location;
    return { model, edit, changes, at };
  }

  const aligned = (handle: string, location: Vec2) =>
    dim({ handle, dimension: 'aligned', refs: ends('30'), location });

  it('carries a constraint on what moved in one edit, once however often it is called', () => {
    const s = moved([aligned('D1', { x: 5, y: -2 })]);
    followConstraintLocations(s.model, s.edit, s.changes);
    expect(s.at('D1')).toEqual({ x: 5, y: 3 });
    const n = s.changes.length;
    followConstraintLocations(s.model, s.edit, [...s.changes]);
    expect(s.changes).toHaveLength(n);
    expect(s.at('D1')).toEqual({ x: 5, y: 3 });
  });

  it('leaves one the step placed: added, or its location or references set', () => {
    const s = moved([aligned('D1', { x: 5, y: -2 }), aligned('D2', { x: 5, y: -4 })]);
    s.edit((b) => {
      b.updateObject('D1', { location: { x: 1, y: 1 } } as Partial<NonGraphicalObject>);
      b.updateObject('D2', {
        refs: [
          { entity: '30', point: 'end' },
          { entity: '30', point: 'start' },
        ],
      } as Partial<NonGraphicalObject>);
      const { handle: _, ...d3 } = aligned('D3', { x: 5, y: -6 });
      b.addObject(d3);
    });
    followConstraintLocations(s.model, s.edit, s.changes);
    expect(s.at('D1')).toEqual({ x: 1, y: 1 });
    expect(s.at('D2')).toEqual({ x: 5, y: -4 });
    const d3 = [...s.model.objects.values()].find(
      (o) => o.type === 'TRIYA_DIMCONSTRAINT' && !['D1', 'D2'].includes(o.handle),
    ) as DimensionalConstraintObject;
    expect(d3.location).toEqual({ x: 5, y: -6 });
  });

  it('does nothing without geometry moved, or for constraints on other objects', () => {
    const s = moved([
      dim({ handle: 'D1', dimension: 'aligned', refs: ends('99'), location: { x: 0, y: 0 } }),
    ]);
    followConstraintLocations(s.model, s.edit, s.changes);
    expect(s.at('D1')).toEqual({ x: 0, y: 0 });
    const n = s.changes.length;
    followConstraintLocations(s.model, s.edit, []);
    expect(s.changes).toHaveLength(n);
  });
});
