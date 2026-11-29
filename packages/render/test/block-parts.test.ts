// M10-01 part 4: what a drawing's first scene cache pass does once instead of once per block
// reference. A block's part is painted and tessellated in the block's coordinates the first
// time a reference draws it in a context (layer, ByBlock colour, linetype, lineweight,
// transparency), and every later reference in that context carries the same primitives through
// its own transform (`BlockSource.parts`). A text's glyphs and a block's parts join their paths
// without an array made for each (`transformPathInto`).
import type { EntityInit, InsertGeometry } from '@triya/engine';
import { describe, expect, it } from 'vitest';
import {
  Canvas2DRenderer,
  defaultPaint,
  expandInsert,
  PATH_A,
  PATH_C,
  PATH_E,
  PATH_L,
  PATH_M,
  PATH_Q,
  PATH_Z,
  transformPath,
  transformPathInto,
  type Affine,
  type BlockPartMemo,
  type BlockSource,
  type RenderStyle,
} from '../src/index';
import { change, drawing, entity, LAYER_RED, line, MODEL, surface } from './fixtures';

const BLOCK = '40';
const DARK: RenderStyle = { background: '#000000', foreground: '#ffffff', showLineweights: false };

const insertOf = (x: number): InsertGeometry => ({
  kind: 'INSERT',
  block: BLOCK,
  position: { x, y: 0 },
  scale: { x: 1, y: 1, z: 1 },
  rotation: 0,
  attributes: [],
});

/** A block of two lines and a circle on layer 0, referenced at x = 0, 10 and 20. */
function setup(references: EntityInit[]) {
  const parts = [
    entity('50', line(0, 0, 1, 0), { owner: BLOCK }),
    entity('51', line(0, 0, 0, 1), { owner: BLOCK }),
    entity('52', { kind: 'CIRCLE', center: { x: 0, y: 0 }, radius: 0.5 }, { owner: BLOCK }),
  ];
  return drawing([...parts, ...references], { blocks: [{ handle: BLOCK, name: 'B' }] });
}

const references = (layers: readonly string[]) =>
  layers.map((l, i) => entity(`6${i}`, insertOf(10 * i), { layer: l }));

describe("a scene cache pass paints a block's parts once per context (M10-01 part 4)", () => {
  it('draws every reference as without the memo, painting each part once per context', () => {
    const d = setup(references(['10', '10', LAYER_RED]));
    let painted = 0;
    const source = (parts?: BlockPartMemo): BlockSource => ({
      model: d.model,
      paint: (e, model, block) => {
        painted++;
        return defaultPaint(e, model, block);
      },
      insertContext: defaultPaint.insertContext,
      order: (b) => d.model.blockEntities(b),
      ...(parts && { parts: () => parts }),
    });
    const inserts = [...d.model.blockEntities(MODEL)].map((id) => d.model.entity(id)!);
    const plain = inserts.map((e) => expandInsert(e, source(), { dashes: false }).prims);
    expect(painted).toBe(9);

    painted = 0;
    const memo: BlockPartMemo = new WeakMap();
    const kept = inserts.map((e) => expandInsert(e, source(memo), { dashes: false }).prims);
    // Two references on layer 0 share one context; the one on RED paints its layer-0 parts red.
    expect(painted).toBe(6);
    expect(kept).toEqual(plain);
    // Each reference has primitives of its own, carried to its place.
    expect(kept[1]![0]).not.toBe(kept[0]![0]);
    expect(kept[2]!.map((p) => p.color)).toEqual(['#ff0000', '#ff0000', '#ff0000']);
  });

  it('keeps the parts only while a pass runs: the renderer redraws an edited part', () => {
    const d = setup(references(['10', '10']));
    const layers: ReturnType<typeof surface>[] = [];
    const r = new Canvas2DRenderer({
      now: () => 0,
      model: d.model,
      index: d.index,
      block: MODEL,
      surface: surface('visible'),
      createLayer: () => {
        const l = surface(layers.length === 0 ? 'scene' : 'transient');
        layers.push(l);
        return l;
      },
      style: DARK,
      requestIdle: () => {},
    });
    r.resize(400, 100, 1);
    r.setView({ center: { x: 10, y: 0 }, scale: 10 });
    const ends = () => {
      const scene = layers[0]!;
      scene.ctx.clear();
      r.frame();
      return new Set(scene.ctx.named('lineTo').map((c) => Math.round(c[1] as number)));
    };
    // Drawn about the view's centre (x 10): the first line of each reference ends at x 1 and 11.
    expect(ends()).toEqual(new Set([-9, 1, -10, 0]));
    const id = d.model.ids.idOf('50')!;
    r.apply(change(d, (b) => b.updateEntity(id, { geom: line(0, 0, 2, 0) })));
    // Both references carry the longer line: neither kept the part as it was.
    expect(ends()).toEqual(new Set([-8, 2, -10, 0]));
  });
});

describe('transformPathInto (M10-01 part 4)', () => {
  const path = [
    PATH_M,
    0,
    0,
    PATH_L,
    1,
    2,
    PATH_A,
    3,
    4,
    1,
    0,
    Math.PI,
    1,
    PATH_E,
    5,
    5,
    2,
    1,
    0.3,
    0,
    1,
    0,
    PATH_Q,
    1,
    1,
    2,
    0,
    PATH_C,
    0,
    1,
    1,
    1,
    2,
    2,
    PATH_Z,
  ];
  const maps: Affine[] = [
    { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    // Turn and uniform scale, a mirror, and a shear.
    { a: 0.6, b: 0.8, c: -0.8, d: 0.6, e: 3, f: -2 },
    { a: -2, b: 0, c: 0, d: 2, e: 1, f: 1 },
    { a: 1, b: 0, c: 0.4, d: 1.5, e: -7, f: 0.25 },
  ];

  it('appends what transformPath gives to the path it is handed', () => {
    for (const m of maps) {
      const out = [9, 9];
      expect(transformPathInto(out, path, m)).toBe(out);
      expect(out).toEqual([9, 9, ...transformPath(path, m)]);
    }
  });
});
