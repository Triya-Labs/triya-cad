// M11-06 (A-003, PRD FR-L3): a layout viewport's scale and display lock without typing. AutoCAD
// 2024's Properties palette for a viewport lists, under Misc, On, Clipped, Display locked,
// Standard scale (the drawing's scale list, or Custom) and Custom scale (paper units per model
// unit), and the status bar's Viewport Scale list sets the scale of the viewport made current or
// of the viewports selected in paper space ("Viewport Scale" and "Lock/Unlock Viewport" on the
// status bar). A display-locked viewport's scale cannot be changed: its scale rows are read only
// and an edit leaves it as it was.
import { describe, expect, it } from 'vitest';
import {
  DocumentModel,
  EngineSession,
  PromptBus,
  VIEWPORT_LOCKED,
  VIEWPORT_OFF,
  builtinCommands,
  propertySheet,
  viewportScaleStatus,
  type BusEvent,
  type CommandOutput,
  type DrawingScale,
  type PropertyRow,
  type PropertySheet,
  type ViewportGeometry,
} from '../../src/index';
import { MODEL_SPACE, PAPER_SPACE, entityInit, sampleInit } from '../model/fixtures';

const viewport = (over: Partial<ViewportGeometry> = {}): ViewportGeometry => ({
  kind: 'VIEWPORT',
  center: { x: 100, y: 50 },
  width: 40,
  height: 20,
  id: 2,
  status: 1,
  flags: 32,
  viewCenter: { x: 10, y: 10 },
  // 20 paper units show 1000 model units: 1:50.
  viewHeight: 1000,
  viewDirection: { x: 0, y: 0, z: 1 },
  viewTarget: { x: 0, y: 0, z: 0 },
  twist: 0,
  lensLength: 50,
  frontClip: 0,
  backClip: 0,
  frozenLayers: [],
  plotStyleSheet: '',
  renderMode: 0,
  ...over,
});

const scale = (handle: string, key: string, name: string, p: number, d: number): DrawingScale => ({
  handle,
  owner: '0',
  type: 'SCALE',
  key,
  name,
  paperUnits: p,
  drawingUnits: d,
  unitScale: name === '1:1',
});

function setup(o: { scales?: boolean } = {}) {
  const base = sampleInit();
  const model = DocumentModel.create({
    ...base,
    entities: [
      ...(base.entities ?? []),
      entityInit('50', viewport(), { owner: PAPER_SPACE }),
      // 1:3, no scale of the list.
      entityInit('51', viewport({ viewHeight: 60, center: { x: 200, y: 50 } }), {
        owner: PAPER_SPACE,
      }),
      entityInit('52', viewport({ flags: 32 | VIEWPORT_LOCKED, center: { x: 300, y: 50 } }), {
        owner: PAPER_SPACE,
      }),
    ],
    ...(o.scales && {
      objects: [
        ...(base.objects ?? []),
        scale('70', 'A0', '1:1', 1, 1),
        scale('71', 'A1', '1:25', 1, 25),
        scale('72', 'A2', 'Half', 1, 2),
      ],
    }),
  });
  const bus = new PromptBus({
    model,
    registry: builtinCommands(),
    view: { request: () => Promise.resolve({ ok: true }) },
    space: () => PAPER_SPACE,
  });
  const log: string[] = [];
  bus.on((e: BusEvent) => {
    if (e.type === 'log') log.push(e.line);
  });
  const id = (h: string) => model.entityByHandle(h)!.id;
  const geom = (h: string) => model.entityByHandle(h)!.geom as ViewportGeometry;
  const sheet = (...hs: string[]) => propertySheet(model, hs.map(id));
  return { model, bus, log, id, geom, sheet };
}

const rowOf = (sheet: PropertySheet, label: string): PropertyRow | undefined =>
  sheet.sections.flatMap((s) => s.rows).find((r) => r.label === label);

describe("a viewport's scale and display lock in Properties (M11-06)", () => {
  it("lists AutoCAD's Misc rows for a viewport", () => {
    const s = setup();
    const misc = s.sheet('50').sections.find((x) => x.title === 'Misc');
    expect(misc?.rows.map((r) => r.label)).toEqual([
      'On',
      'Clipped',
      'Display locked',
      'Standard scale',
      'Custom scale',
      'UCS per viewport',
    ]);
    expect(rowOf(s.sheet('50'), 'On')).toMatchObject({ kind: 'choice', value: 'yes' });
    expect(rowOf(s.sheet('50'), 'Clipped')).toMatchObject({ value: 'no', readOnly: true });
    expect(rowOf(s.sheet('50'), 'Display locked')).toMatchObject({ kind: 'choice', value: 'no' });
    expect(rowOf(s.sheet('52'), 'Display locked')?.value).toBe('yes');
  });

  it("shows the scale as a scale of the drawing's list, or Custom, and its ratio", () => {
    const s = setup();
    // No scale list: AutoCAD's default one, as MVIEW's scale prompts offer it.
    const standard = rowOf(s.sheet('50'), 'Standard scale')!;
    expect(standard).toMatchObject({ kind: 'choice', value: '1:50' });
    expect(standard.options?.map((o) => o.label)).toContain('1:100');
    expect(standard.options?.at(-1)).toEqual({ value: 'custom', label: 'Custom' });
    expect(rowOf(s.sheet('50'), 'Custom scale')).toMatchObject({ kind: 'number', value: 0.02 });
    expect(rowOf(s.sheet('51'), 'Standard scale')?.value).toBe('custom');
    expect(rowOf(s.sheet('51'), 'Custom scale')?.value).toBeCloseTo(1 / 3, 12);
    expect(rowOf(s.sheet('50', '51'), 'Standard scale')?.varies).toBe(true);
    // The drawing's own list.
    const own = setup({ scales: true });
    expect(rowOf(own.sheet('50'), 'Standard scale')?.options?.map((o) => o.label)).toEqual([
      '1:1',
      '1:25',
      'Half',
      'Custom',
    ]);
    expect(rowOf(own.sheet('50'), 'Standard scale')?.value).toBe('custom');
  });

  it('makes the scale rows read only for a display-locked viewport', () => {
    const s = setup();
    expect(rowOf(s.sheet('52'), 'Standard scale')?.readOnly).toBe(true);
    expect(rowOf(s.sheet('52'), 'Custom scale')?.readOnly).toBe(true);
    expect(rowOf(s.sheet('50'), 'Standard scale')?.readOnly).toBeUndefined();
  });

  it('scales the view about the middle of the frame, one undo step', async () => {
    const s = setup({ scales: true });
    await s.bus.selectAll();
    await s.bus.setProperty({ key: 'standardScale', value: '1:25' }, 'VIEWPORT');
    // The locked one is left as it was, and said so.
    expect(s.geom('52').viewHeight).toBe(1000);
    expect(s.log.at(-1)).toBe('1 object was not changed: the viewport display is locked.');
    expect(s.geom('50').viewHeight).toBeCloseTo(500, 9);
    expect(s.geom('50').viewCenter).toEqual({ x: 10, y: 10 });
    expect(s.geom('51').viewHeight).toBeCloseTo(500, 9);
    await s.bus.submit('U');
    expect(s.geom('50').viewHeight).toBe(1000);
    expect(s.geom('51').viewHeight).toBe(60);
  });

  it('takes a typed custom scale as a ratio, a:b or nXP', async () => {
    const s = setup();
    await s.bus.selectAll();
    await s.bus.setProperty({ key: 'customScale', value: '0.04' }, 'VIEWPORT');
    expect(s.geom('50').viewHeight).toBeCloseTo(500, 9);
    await s.bus.setProperty({ key: 'customScale', value: '1:200' }, 'VIEWPORT');
    expect(s.geom('50').viewHeight).toBeCloseTo(4000, 9);
    await s.bus.setProperty({ key: 'customScale', value: '0.5xp' }, 'VIEWPORT');
    expect(s.geom('50').viewHeight).toBeCloseTo(40, 9);
    await s.bus.setProperty({ key: 'customScale', value: '0' }, 'VIEWPORT');
    expect(s.log.at(-1)).toBe('Invalid input.');
    expect(s.geom('50').viewHeight).toBeCloseTo(40, 9);
    // Custom picked from the Standard scale list changes nothing.
    await s.bus.setProperty({ key: 'standardScale', value: 'custom' }, 'VIEWPORT');
    expect(s.geom('50').viewHeight).toBeCloseTo(40, 9);
  });

  it('locks and unlocks the display, and turns the viewport off and on', async () => {
    const s = setup();
    await s.bus.selectAll();
    await s.bus.setProperty({ key: 'displayLocked', value: 'yes' }, 'VIEWPORT');
    expect(s.geom('50').flags & VIEWPORT_LOCKED).toBe(VIEWPORT_LOCKED);
    expect(s.geom('51').flags & VIEWPORT_LOCKED).toBe(VIEWPORT_LOCKED);
    await s.bus.setProperty({ key: 'displayLocked', value: 'no' }, 'VIEWPORT');
    expect(s.geom('52').flags & VIEWPORT_LOCKED).toBe(0);
    await s.bus.setProperty({ key: 'on', value: 'no' }, 'VIEWPORT');
    expect(s.geom('50').flags & VIEWPORT_OFF).toBe(VIEWPORT_OFF);
    expect(s.geom('50').status).toBe(0);
    await s.bus.setProperty({ key: 'on', value: 'yes' }, 'VIEWPORT');
    expect(s.geom('50').flags & VIEWPORT_OFF).toBe(0);
    expect(s.geom('50').status).toBeGreaterThan(0);
  });
});

describe("the status bar's viewport scale (M11-06)", () => {
  it('shows the selected viewports in paper space, the current one in model space', async () => {
    const s = setup();
    expect(viewportScaleStatus(s.model, s.bus.viewportScaleTargets())).toBeUndefined();
    await s.bus.selectAll();
    const all = viewportScaleStatus(s.model, s.bus.viewportScaleTargets())!;
    expect(all.count).toBe(3);
    expect(all.standard).toBeUndefined();
    expect(all.locked).toBeUndefined();
    expect(all.scales.map((x) => x.name)).toContain('1:50');

    await s.bus.submit('MSPACE');
    const current = viewportScaleStatus(s.model, s.bus.viewportScaleTargets())!;
    expect(current).toMatchObject({ count: 1, standard: '1:50', value: 0.02, locked: false });
  });

  it('sets the scale and the lock of the viewports it shows, one undo step each', async () => {
    const s = setup();
    await s.bus.submit('MSPACE');
    const shown = s.bus.viewportScaleTargets();
    expect(shown).toHaveLength(1);
    const h = s.model.entity(shown[0]!)!.handle;
    await s.bus.setViewportProperty({ key: 'standardScale', value: '1:100' });
    expect(s.geom(h).viewHeight).toBeCloseTo(2000, 9);
    await s.bus.setViewportProperty({ key: 'displayLocked', value: 'yes' });
    expect(s.geom(h).flags & VIEWPORT_LOCKED).toBe(VIEWPORT_LOCKED);
    await s.bus.submit('U');
    expect(s.geom(h).flags & VIEWPORT_LOCKED).toBe(0);
    await s.bus.submit('U');
    expect(s.geom(h).viewHeight).toBe(1000);
  });
});

describe("the engine session's viewport scale output (M11-06)", () => {
  const flush = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };

  it('follows the space, MSPACE and the selection while open, and a pick sets the scale', async () => {
    const base = sampleInit();
    const se = new EngineSession({
      ...base,
      entities: [...(base.entities ?? []), entityInit('50', viewport(), { owner: PAPER_SPACE })],
    });
    const out: CommandOutput[] = [];
    se.onCommand((o) => {
      out.push(o);
      if (o.type === 'view') void se.command({ kind: 'view', id: o.id, reply: { ok: true } });
    });
    const last = () =>
      out
        .filter(
          (o): o is Extract<CommandOutput, { type: 'viewport-scale' }> =>
            o.type === 'viewport-scale',
        )
        .at(-1)?.status;
    await se.command({ kind: 'viewport-scale', open: true });
    expect(last()).toBeNull();
    await se.command({ kind: 'space', block: PAPER_SPACE });
    await flush();
    expect(last()).toBeNull();
    await se.command({ kind: 'select-all' });
    await flush();
    expect(last()).toMatchObject({ count: 1, standard: '1:50', locked: false });
    await se.command({ kind: 'invoke', name: 'MSPACE' });
    await flush();
    expect(last()).toMatchObject({ count: 1, standard: '1:50' });
    await se.command({
      kind: 'viewport-scale-edit',
      edit: { key: 'standardScale', value: '1:20' },
    });
    await flush();
    expect(last()).toMatchObject({ standard: '1:20', value: 0.05 });
    await se.command({ kind: 'viewport-scale-edit', edit: { key: 'displayLocked', value: 'yes' } });
    await flush();
    expect(last()?.locked).toBe(true);
    await se.command({ kind: 'space', block: MODEL_SPACE });
    await flush();
    expect(last()).toBeNull();
  });
});
