// M11-02 (A-002): a new drawing's layouts come from its template with their viewports' views as
// the template saved them, which show a fixed corner of model space. AutoCAD initializes a
// template's layout the first time it is shown, its viewport showing the drawing's extents
// (AutoCAD 2024 Help, "LAYOUTCREATEVIEWPORT"; COMMANDS.md LAYOUT row). Triya does that for a
// drawing made from a template (`DocumentInit.fromTemplate`): each floating viewport of the
// layout, unless display locked or off, zooms to model space's extents, once, as one undo step.
import { describe, expect, it } from 'vitest';
import {
  EngineSession,
  type DocumentInit,
  type EntityInit,
  type ViewReply,
  type ViewportGeometry,
} from '../../src/index';
import { MODEL_SPACE, PAPER_SPACE, entityInit, sampleInit } from '../model/fixtures';

const EXTENTS = { minX: -80, minY: -80, maxX: 80, maxY: 60 };

const viewport = (over: Partial<ViewportGeometry>): ViewportGeometry => ({
  kind: 'VIEWPORT',
  center: { x: 210, y: 148.5 },
  width: 420,
  height: 297,
  id: 1,
  status: 0,
  flags: 32800,
  viewCenter: { x: 210, y: 148.5 },
  viewHeight: 297,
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

/** The template's sheet viewport: 400 × 277 mm on the A3 sheet, showing model 0..400 × 0..277. */
const SHEET_VIEWPORT = viewport({
  id: 2,
  center: { x: 210, y: 148.5 },
  width: 400,
  height: 277,
  viewCenter: { x: 200, y: 138.5 },
  viewHeight: 277,
});

/** The sample with Layout1 holding its paper-space viewport and `floating`, as a template's. */
function init(
  fromTemplate: boolean,
  floating: ViewportGeometry[] = [SHEET_VIEWPORT],
): DocumentInit {
  const base = sampleInit();
  const vps: EntityInit[] = [
    entityInit('60', viewport({}), { owner: PAPER_SPACE }),
    ...floating.map((g, i) =>
      entityInit((0x61 + i).toString(16).toUpperCase(), g, { owner: PAPER_SPACE }),
    ),
  ];
  return {
    ...base,
    handSeed: '100',
    entities: [...(base.entities ?? []), ...vps],
    ...(fromTemplate && { fromTemplate: true }),
  };
}

function setup(d: DocumentInit) {
  const s = new EngineSession(d);
  s.onCommand((o) => {
    if (o.type !== 'view') return;
    const r = o.request;
    let reply: ViewReply = { ok: true };
    if (r.op === 'bounds') reply = { ok: true, box: EXTENTS };
    else if (r.op === 'sysvar') reply = { ok: false, message: 'No app.' };
    void s.command({ kind: 'view', id: o.id, reply });
  });
  return s;
}

const viewports = (s: EngineSession): ViewportGeometry[] =>
  s.model
    .blockEntities(PAPER_SPACE)
    .map((id) => s.model.entity(id)!.geom)
    .filter((g): g is ViewportGeometry => g.kind === 'VIEWPORT');

describe('a template layout shown for the first time (M11-02, A-002)', () => {
  it("zooms its viewport to model space's extents, once, as one undo step", async () => {
    const s = setup(init(true));
    const undoable = s.undoState.undoable;
    await s.command({ kind: 'space', block: PAPER_SPACE });
    const [own, sheet] = viewports(s);
    // The layout's own paper-space viewport stays as it was.
    expect(own).toEqual(viewport({}));
    // The whole of model space, centred: 160 × 140 shown in a 400 × 277 frame is 160 wide.
    expect(sheet!.viewCenter).toEqual({ x: 0, y: -10 });
    expect(sheet!.viewHeight).toBeCloseTo(Math.max(140, (160 * 277) / 400));
    // Its frame on the sheet is the template's.
    expect(sheet!.center).toEqual(SHEET_VIEWPORT.center);
    expect(sheet!.width).toBe(400);
    expect(s.undoState).toMatchObject({ undoable: undoable + 1, nextUndo: 'LAYOUT' });

    // Shown again after more is drawn: initialized once, as AutoCAD does.
    await s.command({ kind: 'space', block: MODEL_SPACE });
    await s.command({ kind: 'space', block: PAPER_SPACE });
    expect(s.undoState.undoable).toBe(undoable + 1);
  });

  it('leaves the views of a drawing opened from a file as they were saved', async () => {
    const s = setup(init(false));
    const undoable = s.undoState.undoable;
    await s.command({ kind: 'space', block: PAPER_SPACE });
    expect(viewports(s)[1]).toEqual(SHEET_VIEWPORT);
    expect(s.undoState.undoable).toBe(undoable);
  });

  it('leaves a display-locked or switched-off viewport as the template has it', async () => {
    const locked = viewport({ ...SHEET_VIEWPORT, flags: 32800 | 0x4000 });
    const off = viewport({ ...SHEET_VIEWPORT, id: 3, flags: 32800 | 0x20000 });
    const s = setup(init(true, [locked, off]));
    await s.command({ kind: 'space', block: PAPER_SPACE });
    expect(viewports(s).slice(1)).toEqual([locked, off]);
  });

  it('waits while model space is empty, then fits the first time it has something', async () => {
    // AutoCAD would show the limits and keep them; a drafter who looks at Layout1 before
    // drawing expects the part there afterwards, so the layout is initialized once it has one.
    const d = init(true);
    const s = setup({ ...d, entities: d.entities!.filter((e) => e.owner !== MODEL_SPACE) });
    const undoable = s.undoState.undoable;
    await s.command({ kind: 'space', block: PAPER_SPACE });
    expect(viewports(s)[1]).toEqual(SHEET_VIEWPORT);
    expect(s.undoState.undoable).toBe(undoable);

    await s.command({ kind: 'space', block: MODEL_SPACE });
    for (const text of ['LINE', '-80,-80', '80,60', '']) await s.command({ kind: 'submit', text });
    await s.command({ kind: 'space', block: PAPER_SPACE });
    expect(viewports(s)[1]!.viewCenter).toEqual({ x: 0, y: -10 });
  });
});
