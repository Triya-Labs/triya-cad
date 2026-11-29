// M10-12: an object an edit replaces (`reshapeObject`: PEDIT's conversions, TRIM, BREAK,
// FILLET, EXPLODE, OVERKILL, SPLINEDIT, JOIN) keeps its place in its groups.
//
// AutoCAD 2024's help says what each command does to the geometry but not to group membership
// ("About Groups", "PEDIT (Command)", "BREAK (Command)", "EXPLODE (Command)"). Ambiguity,
// resolved by the common drafter expectation: a group is a set of objects the drafter made on
// purpose, so the object an edit turns into another type (a line PEDIT turns into a polyline)
// is still that member, and the pieces an edit splits it into (BREAK, TRIM, EXPLODE of a
// polyline) all stay in it, at the original's place in the member order. Each new member
// lists the group in its reactors, as GROUP links them (M3-08), so the save keeps both sides
// in step. Pieces of an object in no group join none.
import { describe, expect, it } from 'vitest';
import type { EntityGeometry, Group, LwPolylineGeometry } from '../../src/index';
import { setup } from './edit-harness';

const line = (x0: number, y0: number, x1: number, y1: number): EntityGeometry => ({
  kind: 'LINE',
  start: { x: x0, y: y0 },
  end: { x: x1, y: y1 },
});

const DICT = 'A0';
const DOORS = 'A1';
const PAIR = 'A2';

const group = (handle: string, name: string, entities: string[]): Group => ({
  handle,
  type: 'GROUP',
  owner: DICT,
  reactors: [DICT],
  name,
  description: '',
  selectable: true,
  entities,
});

/**
 * Lines 40 (y 40), 41 (y 50) and 42 (y 60), x 20 to 30, and polyline 43 (a square at x 40 to
 * 50, y 40 to 50). Group DOORS holds 41, 40 and 43 in that order; *A2 holds 40 and 42. Line
 * 44 (y 70) is in no group; the vertical lines 45 (x 23) and 46 (x 27) cross line 42.
 */
function drawing() {
  const square: LwPolylineGeometry = {
    kind: 'LWPOLYLINE',
    closed: true,
    vertices: [
      { x: 40, y: 40, bulge: 0 },
      { x: 50, y: 40, bulge: 0 },
      { x: 50, y: 50, bulge: 0 },
      { x: 40, y: 50, bulge: 0 },
    ],
  };
  const t = setup(
    [
      [line(20, 40, 30, 40), { reactors: [DOORS, PAIR] }],
      [line(20, 50, 30, 50), { reactors: [DOORS] }],
      [line(20, 60, 30, 60), { reactors: [PAIR] }],
      [square, { reactors: [DOORS] }],
      line(20, 70, 30, 70),
      line(23, 55, 23, 65),
      line(27, 55, 27, 65),
    ],
    {
      objects: [
        { handle: DICT, type: 'DICTIONARY', owner: 'C' },
        group(DOORS, 'DOORS', ['41', '40', '43']),
        group(PAIR, '*A2', ['40', '42']),
      ],
      meta: { groupDictionary: DICT },
    },
  );
  const members = (h: string) => (t.model.objects.get(h) as Group).entities;
  const kindOf = (h: string) => t.byHandle(h)?.geom.kind;
  const reactors = (h: string) => t.byHandle(h)?.reactors ?? [];
  /** Every member of every group exists and points back at it; nothing else points at one. */
  const linked = () => {
    for (const g of [DOORS, PAIR]) {
      for (const m of members(g)) expect(reactors(m), `${m} in ${g}`).toContain(g);
    }
    for (const e of t.space()) {
      for (const g of [DOORS, PAIR]) {
        if (e.reactors?.includes(g))
          expect(members(g), `${e.handle} names ${g}`).toContain(e.handle);
      }
    }
  };
  return { ...t, members, kindOf, reactors, linked };
}

describe('objects an edit replaces keep their groups (M10-12)', () => {
  it('PEDIT: the polyline a grouped line turns into takes its place in every group', async () => {
    const d = drawing();
    await d.bus.script(['PEDIT']);
    await d.bus.pick({ x: 25, y: 40 });
    expect(d.bus.promptText).toBe('Do you want to turn it into one? [Yes/No] <Y>:');
    await d.bus.script(['', '']);
    expect(d.byHandle('40')).toBeUndefined();
    const [, made, square] = d.members(DOORS);
    expect(d.members(DOORS)).toHaveLength(3);
    expect(d.members(DOORS)[0]).toBe('41');
    expect(square).toBe('43');
    expect(d.kindOf(made!)).toBe('LWPOLYLINE');
    expect(d.members(PAIR)).toEqual([made, '42']);
    expect(d.reactors(made!)).toEqual([DOORS, PAIR]);
    d.linked();
  });

  it('BREAK: both pieces of a grouped line stay in its groups, in its place', async () => {
    const d = drawing();
    await d.bus.script(['BREAK']);
    await d.bus.pick({ x: 23, y: 40 });
    await d.bus.script(['27,40']);
    expect(d.bus.command).toBeUndefined();
    const pieces = d.space().filter((e) => e.geom.kind === 'LINE' && d.ends(e)[1] === 40);
    expect(pieces.map(d.ends)).toEqual([
      [20, 40, 23, 40],
      [27, 40, 30, 40],
    ]);
    const second = pieces[1]!.handle;
    expect(d.members(DOORS)).toEqual(['41', '40', second, '43']);
    expect(d.members(PAIR)).toEqual(['40', second, '42']);
    d.linked();
  });

  it('TRIM: the piece past the cut a grouped line keeps stays in its group', async () => {
    const d = drawing();
    await d.bus.script(['TRIM']);
    // Quick mode: the part of line 42 between the edges 45 and 46 goes.
    await d.bus.pick({ x: 25, y: 60 });
    await d.bus.submit('');
    expect(d.bus.command).toBeUndefined();
    const pieces = d.space().filter((e) => e.geom.kind === 'LINE' && d.ends(e)[1] === 60);
    expect(pieces.map(d.ends)).toEqual([
      [20, 60, 23, 60],
      [27, 60, 30, 60],
    ]);
    expect(d.members(PAIR)).toEqual(['40', '42', pieces[1]!.handle]);
    expect(d.members(DOORS)).toEqual(['41', '40', '43']);
    d.linked();
  });

  it('EXPLODE: the lines a grouped polyline breaks into take its place in the group', async () => {
    const d = drawing();
    await d.bus.script(['EXPLODE']);
    await d.bus.pick({ x: 45, y: 40 });
    await d.bus.script(['']);
    expect(d.byHandle('43')).toBeUndefined();
    const doors = d.members(DOORS);
    expect(doors.slice(0, 2)).toEqual(['41', '40']);
    expect(doors.slice(2).map(d.kindOf)).toEqual(['LINE', 'LINE', 'LINE', 'LINE']);
    d.linked();
  });

  it('EXPLODE: what a grouped block reference holds takes its place in the group', async () => {
    // The reference (41) is drawn last, so EXPLODE's Last takes it; DOORS lists it first.
    const t = setup(
      [
        [line(20, 40, 30, 40), { reactors: [DOORS] }],
        [
          {
            kind: 'INSERT',
            block: '50',
            position: { x: 100, y: 100 },
            scale: { x: 1, y: 1, z: 1 },
            rotation: 0,
            attributes: [],
          },
          { reactors: [DOORS] },
        ],
      ],
      {
        objects: [
          { handle: DICT, type: 'DICTIONARY', owner: 'C' },
          group(DOORS, 'DOORS', ['41', '40']),
        ],
        meta: { groupDictionary: DICT },
      },
    );
    await t.bus.script(['EXPLODE', 'L', '']);
    expect(t.byHandle('41')).toBeUndefined();
    const doors = (t.model.objects.get(DOORS) as Group).entities;
    expect(doors.at(-1)).toBe('40');
    const parts = doors.slice(0, -1);
    expect(parts.map((h) => t.byHandle(h)?.geom.kind)).toEqual(['LINE', 'CIRCLE']);
    for (const h of doors) expect(t.byHandle(h)?.reactors).toContain(DOORS);
  });

  it('pieces of an object in no group join none', async () => {
    const d = drawing();
    await d.bus.script(['BREAK']);
    await d.bus.pick({ x: 23, y: 70 });
    await d.bus.script(['27,70']);
    const pieces = d.space().filter((e) => e.geom.kind === 'LINE' && d.ends(e)[1] === 70);
    expect(pieces).toHaveLength(2);
    for (const p of pieces) expect(p.reactors ?? []).toEqual([]);
    expect(d.members(DOORS)).toEqual(['41', '40', '43']);
    expect(d.members(PAIR)).toEqual(['40', '42']);
  });

  it('UNDO puts the groups back as they were', async () => {
    const d = drawing();
    await d.bus.script(['PEDIT']);
    await d.bus.pick({ x: 25, y: 40 });
    await d.bus.script(['', '']);
    await d.bus.script(['U']);
    expect(d.members(DOORS)).toEqual(['41', '40', '43']);
    expect(d.members(PAIR)).toEqual(['40', '42']);
    expect(d.reactors('40')).toEqual([DOORS, PAIR]);
    d.linked();
  });
});
