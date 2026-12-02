// M11-09 (finding C-005): BOUNDARY, -BOUNDARY and REGION on the PromptBus, with AutoCAD 2024's
// prompts (AutoCAD 2024 Help, "BOUNDARY (Command)", "-BOUNDARY (Command)", "Boundary Creation
// Dialog Box", "REGION (Command)"). A pick point finds its area as HATCH's does.
import { describe, expect, it } from 'vitest';
import type { Entity, EntityGeometry, RegionGeometry } from '../../src/index';
import { LAYER_WALLS, MODEL_SPACE } from '../model/fixtures';
import { circle, line, setup, square } from './hatch-fixtures';

const arc = (x: number, y: number, r: number, a0: number, a1: number): EntityGeometry => ({
  kind: 'ARC',
  center: { x, y },
  radius: r,
  startAngle: a0,
  endAngle: a1,
});

/** The objects of `kind` there are (the fixtures here have no polylines or regions). */
const made = (s: ReturnType<typeof setup>, kind: string): Entity[] =>
  [...s.model.entities()].filter((e) => e.geom.kind === kind);

describe('-BOUNDARY (M11-09)', () => {
  it('makes a closed polyline round the picked area on the current layer, once Enter is pressed', async () => {
    const s = setup(square(0, 0, 10));
    await s.bus.script(['-BOUNDARY']);
    expect(s.bus.promptText).toBe('Specify internal point or [Advanced options]:');
    await s.bus.submit('5,5');
    expect(s.previews.at(-1)?.[0]).toMatchObject({ kind: 'LWPOLYLINE', closed: true });
    expect(made(s, 'LWPOLYLINE')).toHaveLength(0);
    await s.bus.submit('');
    const [p] = made(s, 'LWPOLYLINE');
    expect(p!.layer).toBe(LAYER_WALLS);
    expect(p!.owner).toBe(MODEL_SPACE);
    expect(p!.geom).toMatchObject({ kind: 'LWPOLYLINE', closed: true });
    expect((p!.geom as unknown as { vertices: unknown[] }).vertices).toHaveLength(4);
    expect(s.log).toContain('BOUNDARY created 1 polyline');
    // The four lines stay; one undo step takes the polyline back.
    expect([...s.model.entities()].filter((e) => e.geom.kind === 'LINE')).toHaveLength(4);
    await s.bus.script(['U']);
    expect(made(s, 'LWPOLYLINE')).toHaveLength(0);
  });

  it('makes islands boundaries too, unless Island detection is off', async () => {
    const s = setup([...square(0, 0, 100), circle(50, 50, 10)]);
    await s.bus.script(['-BOUNDARY', '5,5', '']);
    expect(made(s, 'LWPOLYLINE')).toHaveLength(2);
    expect(s.log).toContain('BOUNDARY created 2 polylines');

    const t = setup([...square(0, 0, 100), circle(50, 50, 10)]);
    await t.bus.script(['-BOUNDARY', 'A', 'I']);
    expect(t.bus.promptText).toBe('Do you want island detection? [Yes/No] <Y>:');
    await t.bus.script(['N', '5,5', '']);
    expect(made(t, 'LWPOLYLINE')).toHaveLength(1);
  });

  it('makes regions with Object type Region, one per loop', async () => {
    const s = setup([...square(0, 0, 100), circle(50, 50, 10)]);
    await s.bus.script(['-BOUNDARY', 'A']);
    expect(s.bus.promptText).toBe('Enter an option [Boundary set/Island detection/Object type]:');
    await s.bus.script(['O']);
    expect(s.bus.promptText).toBe('Enter type of boundary object [Region/Polyline] <Polyline>:');
    await s.bus.script(['R', '5,5', '']);
    const regions = made(s, 'REGION');
    expect(regions).toHaveLength(2);
    expect(s.log).toContain('BOUNDARY created 2 regions');
    const kinds = regions.map((r) => (r.geom as RegionGeometry).loops[0]!.edges.map((e) => e.kind));
    expect(kinds).toEqual(expect.arrayContaining([['LINE', 'LINE', 'LINE', 'LINE'], ['CIRCLE']]));
    expect(regions.every((r) => r.layer === LAYER_WALLS)).toBe(true);
    // The drawing remembers Region for its next BOUNDARY.
    await s.bus.script(['-BOUNDARY', 'A', 'O']);
    expect(s.bus.promptText).toBe('Enter type of boundary object [Region/Polyline] <Region>:');
  });

  it('keeps an arc as a bulge of the polyline', async () => {
    const s = setup([
      line(0, 0, 10, 0),
      line(10, 0, 10, 10),
      arc(5, 10, 5, 0, Math.PI),
      line(0, 10, 0, 0),
    ]);
    await s.bus.script(['-BOUNDARY', '5,5', '']);
    const [p] = made(s, 'LWPOLYLINE');
    const bulges = (p!.geom as unknown as { vertices: { bulge: number }[] }).vertices.map((v) =>
      Math.abs(v.bulge),
    );
    expect(bulges.filter((b) => Math.abs(b - 1) < 1e-9)).toHaveLength(1);
  });

  it('says when no area is round the point, and keeps asking', async () => {
    const s = setup(square(0, 0, 10));
    await s.bus.script(['-BOUNDARY', '20,20']);
    expect(s.log).toContain('Valid boundary not found.');
    expect(s.bus.promptText).toBe('Specify internal point or [Advanced options]:');
    await s.bus.submit('');
    expect(made(s, 'LWPOLYLINE')).toHaveLength(0);
  });

  it('finds the area among the objects Boundary set New chose', async () => {
    // Two squares, one inside the other: with only the outer one chosen, the pick finds it.
    const s = setup([...square(0, 0, 100), ...square(40, 40, 20)]);
    await s.bus.script(['-BOUNDARY', 'A', 'B']);
    expect(s.bus.promptText).toBe(
      'Specify candidate set for boundary [New/Everything] <Everything>:',
    );
    await s.bus.script(['N']);
    await s.bus.answer({ kind: 'selection', ids: ['100', '101', '102', '103'].map(s.idOf) });
    await s.bus.script(['50,50', '']);
    const [p] = made(s, 'LWPOLYLINE');
    const xs = (p!.geom as unknown as { vertices: { x: number }[] }).vertices.map((v) => v.x);
    expect(Math.max(...xs)).toBe(100);
  });
});

describe('BOUNDARY dialog (M11-09)', () => {
  it('opens Boundary Creation; Pick Points asks for points and makes the boundaries', async () => {
    const s = setup([...square(0, 0, 100), circle(50, 50, 10)]);
    await s.bus.script(['BO']);
    expect(s.bus.prompt).toMatchObject({
      kind: 'dialog',
      dialog: {
        type: 'boundary',
        settings: { islands: true, objectType: 'polyline', boundarySet: 'viewport' },
        existing: false,
      },
    });
    await s.bus.answer({
      kind: 'dialog',
      action: 'select',
      boundary: {
        settings: { islands: false, objectType: 'region', boundarySet: 'viewport' },
        button: 'pick',
      },
    });
    expect(s.bus.promptText).toBe('Pick internal point:');
    await s.bus.script(['5,5', '']);
    expect(made(s, 'REGION')).toHaveLength(1);
    expect(s.log).toContain('BOUNDARY created 1 region');
    // The dialog opens on what was used.
    await s.bus.script(['BOUNDARY']);
    expect(s.bus.prompt).toMatchObject({
      dialog: { settings: { islands: false, objectType: 'region' } },
    });
  });

  it('New closes it to select objects and opens it again on Existing set', async () => {
    const s = setup(square(0, 0, 10));
    await s.bus.script(['BOUNDARY']);
    await s.bus.answer({
      kind: 'dialog',
      action: 'select',
      boundary: {
        settings: { islands: true, objectType: 'polyline', boundarySet: 'viewport' },
        button: 'new',
      },
    });
    expect(s.bus.promptText).toBe('Select objects:');
    await s.bus.answer({ kind: 'selection', ids: ['100', '101', '102', '103'].map(s.idOf) });
    expect(s.bus.prompt).toMatchObject({
      dialog: { type: 'boundary', existing: true, settings: { boundarySet: 'existing' } },
    });
    await s.bus.answer({ kind: 'dialog', action: 'cancel' });
    expect(s.bus.command).toBeUndefined();
  });
});

describe('REGION (M11-09)', () => {
  it('makes a region of each closed object and of lines joined end to end, erasing them', async () => {
    const s = setup([...square(0, 0, 10), circle(50, 50, 5), line(20, 20, 30, 30)]);
    await s.bus.script(['REGION']);
    expect(s.bus.promptText).toBe('Select objects:');
    await s.bus.answer({
      kind: 'selection',
      ids: ['100', '101', '102', '103', '104', '105'].map(s.idOf),
    });
    expect(s.log).toContain('2 loops extracted.');
    expect(s.log).toContain('2 Regions created.');
    expect(s.log).toContain('1 closed, degenerate or unsupported object rejected.');
    const regions = [...s.model.entities()].filter((e) => e.geom.kind === 'REGION');
    expect(regions).toHaveLength(2);
    // DELOBJ's default erases what the regions were made of; the open line stays.
    expect([...s.model.entities()].map((e) => e.geom.kind).sort()).toEqual([
      'LINE',
      'REGION',
      'REGION',
    ]);
    const square4 = regions.find((r) => (r.geom as RegionGeometry).loops[0]!.edges.length === 4)!;
    expect(square4.geom).toMatchObject({ kind: 'REGION', loops: [{ face: 0 }] });
    await s.bus.script(['U']);
    expect([...s.model.entities()].filter((e) => e.geom.kind === 'REGION')).toHaveLength(0);
    expect([...s.model.entities()]).toHaveLength(6);
  });

  it('keeps its source objects when DELOBJ is 0, and takes the first object’s layer', async () => {
    const s = setup([[circle(5, 5, 2), '0']], { header: [['$DELOBJ', 0]] });
    await s.bus.script(['REG']);
    await s.bus.answer({ kind: 'selection', ids: [s.idOf('100')] });
    const kinds = [...s.model.entities()].map((e) => e.geom.kind).sort();
    expect(kinds).toEqual(['CIRCLE', 'REGION']);
    expect([...s.model.entities()].find((e) => e.geom.kind === 'REGION')!.layer).toBe('0');
  });

  it('rejects a loop that crosses itself, and leaves out a line that meets no end', async () => {
    const bow = [line(0, 0, 10, 10), line(10, 10, 10, 0), line(10, 0, 0, 10), line(0, 10, 0, 0)];
    const s = setup(bow);
    await s.bus.script(['REGION']);
    await s.bus.answer({ kind: 'selection', ids: ['100', '101', '102', '103'].map(s.idOf) });
    expect(s.log).toContain('0 loops extracted.');
    expect(s.log).toContain('4 closed, degenerate or unsupported objects rejected.');
    const t = setup([...square(0, 0, 10), line(5, 0, 5, 10)]);
    await t.bus.script(['REGION']);
    await t.bus.answer({ kind: 'selection', ids: ['100', '101', '102', '103', '104'].map(t.idOf) });
    expect(t.log).toContain('1 loop extracted.');
    expect(t.log).toContain('1 closed, degenerate or unsupported object rejected.');
  });

  it('joins arcs, an open polyline and an elliptical arc into one loop', async () => {
    const s = setup([
      {
        kind: 'LWPOLYLINE',
        closed: false,
        vertices: [
          { x: 0, y: 0, bulge: 0 },
          { x: 10, y: 0, bulge: 0 },
          { x: 10, y: 5, bulge: 0 },
        ],
      },
      arc(5, 5, 5, 0, Math.PI),
      {
        kind: 'ELLIPSE',
        center: { x: 0, y: 2.5 },
        majorAxis: { x: 0, y: 2.5 },
        ratio: 0.4,
        startParam: 0,
        endParam: Math.PI,
      },
    ]);
    await s.bus.script(['REGION']);
    await s.bus.answer({ kind: 'selection', ids: ['100', '101', '102'].map(s.idOf) });
    expect(s.log).toContain('1 loop extracted.');
    const [r] = [...s.model.entities()].filter((e) => e.geom.kind === 'REGION');
    expect((r!.geom as RegionGeometry).loops[0]!.edges.map((e) => e.kind).sort()).toEqual([
      'ARC',
      'ELLIPSE',
      'LINE',
      'LINE',
    ]);
  });
});
