// M11-08 (B-002): a paste between drawings in other units keeps pasted dimensions legible and
// true. The objects are scaled by the INSUNITS ratio (M2-32); a dimension style the paste
// brings in has its overall scale (DIMSCALE, which multiplies every size, distance and offset
// DIMVAR: AutoCAD 2024 Help, "DIMSCALE") multiplied by the same ratio, as does a dimension's own
// DIMSCALE override, so the arrows and text keep their size on paper; a text style's fixed
// height is scaled likewise. The pasted dimensions are then regenerated, as SCALE regenerates
// one (M2-10 part 3), so each one's text states what it now measures in the drawing's units.
// A one-line note says what the paste scaled.
import { describe, expect, it } from 'vitest';
import {
  DocumentModel,
  PromptBus,
  builtinCommands,
  dstyleOverrides,
  type BusEvent,
  type Clipboard,
  type DimStyleRecord,
  type DimensionGeometry,
  type DimensionRegenerator,
  type DocumentInit,
  type MTextGeometry,
  type TextStyleRecord,
  type ViewReply,
  type ViewRequest,
} from '../../src/index';
import {
  MODEL_SPACE,
  blockRecord,
  entityInit,
  lineGeom,
  record,
  sampleInit,
} from '../model/fixtures';

declare function structuredClone<T>(value: T): T;

const ACAD = '12';
const ISO = '27';
const ROMANS = '29';

const dimension = (
  block: string,
  second: number,
  extra: Partial<DimensionGeometry> = {},
): DimensionGeometry =>
  ({
    kind: 'DIMENSION',
    dimType: 'linear',
    style: ISO,
    block,
    first: { x: 0, y: 0 },
    second: { x: second, y: 0 },
    definitionPoint: { x: second, y: 5 },
    textPosition: { x: second / 2, y: 5 },
    textUserPositioned: false,
    text: '',
    textRotation: 0,
    horizontalDirection: 0,
    attachment: 5,
    lineSpacingStyle: 1,
    lineSpacing: 1,
    rotation: 0,
    ...extra,
  }) as DimensionGeometry;

const text = (contents: string, at: { x: number; y: number }, height = 2.5): MTextGeometry => ({
  kind: 'MTEXT',
  contents,
  style: '',
  position: at,
  height,
  width: 0,
  rotation: 0,
  attachment: 5,
  direction: 1,
  lineSpacingStyle: 1,
  lineSpacing: 1,
});

/** A millimetre drawing: ISO-25 (2.5 text), a 176 dimension and a 40 one with DIMSCALE 2. */
function millimetres(): DocumentInit {
  const base = sampleInit();
  const iso: DimStyleRecord = {
    handle: ISO,
    name: 'ISO-25',
    vars: { DIMTXT: 2.5, DIMASZ: 2.5, DIMSCALE: 1, DIMTXSTY: ROMANS },
  };
  const romans: TextStyleRecord = {
    ...record(ROMANS, 'ROMANS'),
    height: 3.5,
    widthFactor: 1,
    obliqueAngle: 0,
    generation: 0,
    lastHeight: 3.5,
    font: 'romans.shx',
    bigFont: '',
    flags: 0,
  } as TextStyleRecord;
  return {
    ...base,
    entities: [
      entityInit('30', dimension('50', 176)),
      // Stored graphics, as AutoCAD drew them: the 176 text 2.5 mm tall.
      entityInit('51', text('176', { x: 88, y: 6 }), { owner: '50' }),
      entityInit(
        '31',
        dimension('52', 40, { definitionPoint: { x: 40, y: 20 }, textPosition: { x: 20, y: 20 } }),
        {
          xdata: [
            {
              appId: ACAD,
              values: [
                { code: 1000, value: 'DSTYLE' },
                { code: 1002, value: '{' },
                { code: 1070, value: 40 },
                { code: 1040, value: 2 },
                { code: 1002, value: '}' },
              ],
            },
          ],
        },
      ),
      entityInit('53', lineGeom(0, 20, 40, 20), { owner: '52' }),
    ],
    tables: {
      ...base.tables,
      appIds: [record(ACAD, 'ACAD')],
      dimStyles: [iso],
      textStyles: [romans],
      blockRecords: [
        ...(base.tables?.blockRecords ?? []),
        blockRecord('50', '*D1'),
        blockRecord('52', '*D2'),
      ],
    },
    blocks: [
      ...(base.blocks ?? []),
      { handle: '50', name: '*D1', basePoint: { x: 0, y: 0 } },
      { handle: '52', name: '*D2', basePoint: { x: 0, y: 0 } },
    ],
  };
}

/** An inch drawing without the millimetre drawing's styles. */
function inches(): DocumentInit {
  const base = sampleInit();
  return {
    ...base,
    meta: { ...base.meta!, insUnits: 1, measurement: 'imperial' },
    entities: [],
    tables: { ...base.tables, appIds: [record(ACAD, 'ACAD')] },
  };
}

/** The stand-in dimension engine: the measurement as text, in its style's DIMTXT × DIMSCALE. */
const regenerate: DimensionRegenerator = (e, model, measure) => {
  const g = e.geom;
  if (g.kind !== 'DIMENSION' || g.dimType !== 'linear') return undefined;
  const vars = { ...model.tables.dimStyles.get(g.style)?.vars, ...dstyleOverrides(e.xdata, model) };
  const height = Number(vars['DIMTXT'] ?? 0.18) * Number(vars['DIMSCALE'] ?? 1);
  const label = Math.abs(g.second.x - g.first.x).toFixed(4);
  const at = { x: (g.first.x + g.second.x) / 2, y: g.definitionPoint.y + height };
  if (measure(text(label, at, height)) === undefined) return undefined;
  return { parts: [{ geom: text(label, at, height) }], geom: { ...g, textPosition: at } };
};

/** Two drawings sharing the app's Clipboard; every character measures one unit. */
function app() {
  let held: { from: number; content: Clipboard } | undefined;
  const drawing = (n: number, init: DocumentInit) => {
    const model = DocumentModel.create(init);
    const answer = (r: ViewRequest): ViewReply => {
      if (r.op === 'clipboard') {
        if (r.content) {
          held = { from: n, content: structuredClone(r.content) };
          return { ok: true };
        }
        return held
          ? { ok: true, clipboard: structuredClone(held.content), sameDrawing: held.from === n }
          : { ok: true };
      }
      if (r.op === 'textWidths') return { ok: true, widths: r.texts.map((t) => t.contents.length) };
      return { ok: false, message: 'There is no view to change.' };
    };
    const bus = new PromptBus({
      model,
      registry: builtinCommands(),
      view: { request: (r) => Promise.resolve(answer(r)) },
      dimensions: regenerate,
    });
    const log: string[] = [];
    bus.on((e: BusEvent) => {
      if (e.type === 'log') log.push(e.line);
    });
    const dims = () =>
      model
        .blockEntities(MODEL_SPACE)
        .map((id) => model.entity(id)!)
        .filter((e) => e.geom.kind === 'DIMENSION');
    const contents = (i: number) => {
      const g = dims()[i]!.geom as DimensionGeometry;
      return model.blockEntities(g.block!).map((id) => model.entity(id)!.geom);
    };
    const style = (name: string) =>
      [...model.tables.dimStyles.values()].find((s) => s.name === name);
    return { model, bus, log, dims, contents, style };
  };
  return { drawing };
}

const k = 1 / 25.4;

describe('PASTECLIP between millimetre and inch drawings (M11-08, B-002)', () => {
  it('scales the dimension styles it brings in and regenerates the pasted dimensions', async () => {
    const a = app();
    const mm = a.drawing(1, millimetres());
    const inch = a.drawing(2, inches());
    await mm.bus.script(['COPYCLIP', 'ALL', '']);
    await inch.bus.script(['PASTECLIP', '0,0']);
    expect(inch.bus.command).toBeUndefined();

    // The style came in with its sizes kept and its overall scale in inches.
    const iso = inch.style('ISO-25')!;
    expect(iso.vars['DIMTXT']).toBe(2.5);
    expect(iso.vars['DIMSCALE']).toBeCloseTo(k, 12);
    // Its text style's fixed height, 3.5 mm, is 3.5 mm still.
    const romans = [...inch.model.tables.textStyles.values()].find((s) => s.name === 'ROMANS')!;
    expect(romans.height).toBeCloseTo(3.5 * k, 12);
    // A dimension's own DIMSCALE override is scaled too.
    const [d176, d40] = inch.dims();
    expect(Number(dstyleOverrides(d40!.xdata, inch.model)['DIMSCALE'])).toBeCloseTo(2 * k, 12);
    expect(dstyleOverrides(d176!.xdata, inch.model)).toEqual({});

    // Regenerated: the text says what the dimension measures in inches, 2.5 mm tall.
    const [t176] = inch.contents(0) as MTextGeometry[];
    expect(t176).toMatchObject({ kind: 'MTEXT', contents: (176 * k).toFixed(4) });
    expect(t176!.height).toBeCloseTo(2.5 * k, 12);
    const [t40] = inch.contents(1) as MTextGeometry[];
    expect(t40).toMatchObject({ contents: (40 * k).toFixed(4) });
    expect(t40!.height).toBeCloseTo(2.5 * 2 * k, 12);

    // The source drawing's style is untouched.
    expect(mm.style('ISO-25')!.vars['DIMSCALE']).toBe(1);
    // One line says what happened.
    expect(inch.log).toContain(
      'Scaled by 0.0394 from Millimeters to Inches; dimension style ISO-25 scaled to match.',
    );
    // The paste and its regeneration are one undo step.
    await inch.bus.script(['U']);
    expect(inch.dims()).toHaveLength(0);
    expect(inch.style('ISO-25')).toBeUndefined();
  });

  it("keeps a style the drawing has already: the drawing's own", async () => {
    const a = app();
    const mm = a.drawing(1, millimetres());
    const own = inches();
    const inchIso: DimStyleRecord = {
      handle: '27',
      name: 'ISO-25',
      vars: { DIMTXT: 0.1, DIMSCALE: 1 },
    };
    const inch = a.drawing(2, { ...own, tables: { ...own.tables, dimStyles: [inchIso] } });
    await mm.bus.script(['COPYCLIP', 'ALL', '']);
    await inch.bus.script(['PASTECLIP', '0,0']);
    expect(inch.style('ISO-25')!.vars).toEqual({ DIMTXT: 0.1, DIMSCALE: 1 });
    const [t176] = inch.contents(0) as MTextGeometry[];
    expect(t176!.height).toBeCloseTo(0.1, 12);
    expect(inch.log).toContain('Scaled by 0.0394 from Millimeters to Inches.');
  });

  it('PASTEORIG scales and regenerates as PASTECLIP does', async () => {
    const a = app();
    const mm = a.drawing(1, millimetres());
    const inch = a.drawing(2, inches());
    await mm.bus.script(['COPYCLIP', 'ALL', '']);
    await inch.bus.script(['PASTEORIG']);
    expect(inch.style('ISO-25')!.vars['DIMSCALE']).toBeCloseTo(k, 12);
    const [t176] = inch.contents(0) as MTextGeometry[];
    expect(t176).toMatchObject({ contents: (176 * k).toFixed(4) });
  });

  it('PASTEBLOCK keeps the block in the source units and says how its reference is scaled', async () => {
    const a = app();
    const mm = a.drawing(1, millimetres());
    const inch = a.drawing(2, inches());
    await mm.bus.script(['COPYCLIP', 'ALL', '']);
    await inch.bus.script(['PASTEBLOCK', '0,0']);
    // The block's dimensions are in millimetres, so their style stays as it was.
    expect(inch.style('ISO-25')!.vars['DIMSCALE']).toBe(1);
    expect(inch.log).toContain('Scaled by 0.0394 from Millimeters to Inches.');
  });

  it('says nothing more for a paste in the same units', async () => {
    const a = app();
    const one = a.drawing(1, millimetres());
    const two = a.drawing(2, { ...inches(), meta: millimetres().meta! });
    await one.bus.script(['COPYCLIP', 'ALL', '']);
    await two.bus.script(['PASTECLIP', '0,0']);
    expect(two.style('ISO-25')!.vars['DIMSCALE']).toBe(1);
    expect(two.log.some((l) => l.startsWith('Scaled by'))).toBe(false);
    // Not regenerated: the stored block is drawn as it was.
    expect(two.contents(0)).toMatchObject([{ kind: 'MTEXT', contents: '176' }]);
  });
});
