// M11-01: what a drawing started from a bundled template, or a sample opened from the start
// screen, does with no change, as the 1.0.0-beta.1 testing campaign found it should (bug register
// BUG-001, A-001, F-003, I-001, A-005, D-005). The templates come from
// scripts/templates/build-templates.py, the samples from scripts/corpus/samples.py.
//
// - BUG-001, A-001: the Model tab's page setup (the Model LAYOUT's PLOTSETTINGS) plots the
//   drawing's Extents, Fit to paper and centred, "Plot with plot styles" and "Plot object
//   lineweights" on, with the template's monochrome.ctb, on a sheet in the drawing's own paper
//   units (AutoCAD 2024 Help, "Plot Dialog Box": Fit to paper is the Model layout's default).
// - F-003: the header's DIMVARs are the current dimension style's, so a dimension placed in a
//   new drawing has no `<style overrides>` (DSTYLE xdata) and follows its style's angular
//   precision.
// - I-001: the drawing has AutoCAD's default scale list (ACAD_SCALELIST) and CANNOSCALE 1:1, so
//   the status bar's Annotation Scale, AV and AS show, and CANNOSCALE can be typed.
// - A-005: each sample's Layout2 shows the drawing as its Layout1 does.
// - D-005: STRETCH lengthening the flanged shaft takes its section hatch along.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SCALE_LIST,
  EngineSession,
  PromptBus,
  annotationScales,
  builtinCommands,
  headerDimvarOverrides,
  modelSpaceOf,
  type DimStyleRecord,
  type DocumentModel,
  type HatchGeometry,
  type Layout,
  type LwPolylineGeometry,
  type ViewHost,
  type ViewReply,
  type ViewportGeometry,
  SpatialIndex,
  toleranceForSize,
} from '@triya/engine';
import { regenerateDimension } from '@triya/dims';
import { openDocument, readCadDocument } from '@triya/io';
import { textMeasure } from '@triya/render';
import { describe, expect, it } from 'vitest';
import { bundledFontBook } from '../render/bundled-fonts';

const root = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
const bytesOf = (path: string) => new Uint8Array(readFileSync(root(path)));
const modelOf = (path: string): DocumentModel =>
  new EngineSession(openDocument(readCadDocument(bytesOf(path))).init).model;

const SAMPLES = 'corpus/public/self-authored/samples/';

interface Expected {
  readonly path: string;
  /** The Model page setup's paper: its width and height in its paper units. */
  readonly paper: readonly [number, number];
  readonly paperUnits: 'millimeters' | 'inches';
  /** AutoCAD's default scale list of the drawing's units. */
  readonly scales: 'metric' | 'imperial';
}

const ISO_A3 = { paper: [420, 297], paperUnits: 'millimeters', scales: 'metric' } as const;

const FILES: readonly Expected[] = [
  { path: 'assets/templates/triya-iso.dxf', ...ISO_A3 },
  {
    path: 'assets/templates/triya-ansi.dxf',
    paper: [17, 11],
    paperUnits: 'inches',
    scales: 'imperial',
  },
  {
    path: 'assets/templates/no-template-metric.dxf',
    paper: [297, 210],
    paperUnits: 'millimeters',
    scales: 'metric',
  },
  {
    path: 'assets/templates/no-template-imperial.dxf',
    paper: [11, 8.5],
    paperUnits: 'inches',
    scales: 'imperial',
  },
  ...[
    'flanged-shaft',
    'pressure-vessel',
    'house-plan',
    'pipe-rack',
    'single-line',
    'shaft-sheet',
  ].map((name) => ({ path: `${SAMPLES}${name}.dxf`, ...ISO_A3 })),
];

/** AutoCAD's default list: the ratio scales for a metric drawing, the feet-and-inch ones too. */
const DEFAULT_SCALES = {
  metric: DEFAULT_SCALE_LIST.filter((s) => !s.name.includes('"')).map((s) => s.name),
  imperial: DEFAULT_SCALE_LIST.map((s) => s.name),
};

/** PLOTSETTINGS DXF 70 flags (ObjectARX AcDbPlotSettings). */
const FLAGS = {
  PLOT_CENTERED: 4,
  USE_STANDARD_SCALE: 16,
  PLOT_STYLES: 32,
  LINEWEIGHTS: 128,
  MODEL_TYPE: 1024,
};

const modelLayout = (model: DocumentModel): Layout =>
  model.layouts.find((l) => l.blockRecord === modelSpaceOf(model))!;

/**
 * The canvas as a command sees it: text measured with the bundled fonts, so dimensions are
 * regenerated, and a crossing window taking what its box meets, a window what its box holds
 * (the stretch itself moves only the points inside).
 */
function canvasOf(model: DocumentModel): ViewHost {
  const measure = textMeasure({
    fonts: bundledFontBook(),
    style: (h) => model.tables.textStyles.get(h),
  });
  return {
    request: (r): Promise<ViewReply> => {
      if (r.op === 'textWidths')
        return Promise.resolve({ ok: true, widths: r.texts.map((t) => measure(t) ?? null) });
      if (r.op === 'select') {
        const index = SpatialIndex.build(model, { tol: toleranceForSize(1000) });
        const box = {
          minX: Math.min(r.a.x, r.b.x),
          minY: Math.min(r.a.y, r.b.y),
          maxX: Math.max(r.a.x, r.b.x),
          maxY: Math.max(r.a.y, r.b.y),
        };
        // A crossing window takes what its box meets, a window what lies wholly in it.
        const ids = index.query(modelSpaceOf(model), box).filter((id) => {
          if (r.crossing) return true;
          const b = index.bounds(id);
          return (
            b?.kind === 'box' &&
            b.box.minX >= box.minX &&
            b.box.minY >= box.minY &&
            b.box.maxX <= box.maxX &&
            b.box.maxY <= box.maxY
          );
        });
        return Promise.resolve({ ok: true, ids });
      }
      return Promise.resolve({ ok: false, message: 'no view' });
    },
  };
}

const currentStyle = (model: DocumentModel): DimStyleRecord => {
  const name = String(model.header.get('$DIMSTYLE')).toUpperCase();
  return [...model.tables.dimStyles.values()].find((s) => s.name.toUpperCase() === name)!;
};

/** A layout's floating viewports (not its own paper-space viewport, AutoCAD's number 1). */
const viewports = (model: DocumentModel, name: string): ViewportGeometry[] => {
  const layout = model.layouts.find((l) => l.name === name)!;
  return model
    .blockEntities(layout.blockRecord)
    .map((id) => model.entity(id)!.geom)
    .filter((g): g is ViewportGeometry => g.kind === 'VIEWPORT' && g.id !== 1);
};

describe.each(FILES)('$path, as it opens (M11-01)', (t) => {
  const model = modelOf(t.path);

  it('plots the Model tab’s extents fitted to its paper with plot styles (BUG-001, A-001)', () => {
    const plot = modelLayout(model).plot!;
    const want = Object.values(FLAGS).reduce((a, b) => a | b, 0);
    expect(plot.flags & want).toBe(want);
    // DXF 74 1 Extents; DXF 75 0 "Scaled to Fit".
    expect(plot.plotType).toBe(1);
    expect(plot.standardScaleType).toBe(0);
    expect(plot.styleSheet).toBe('monochrome.ctb');
    expect(plot.paperUnits).toBe(t.paperUnits);
    // DXF 44/45 are millimetres; the scale, when Fit is unticked, 1 paper unit to 1 unit.
    const k = t.paperUnits === 'inches' ? 25.4 : 1;
    expect([plot.paperWidth / k, plot.paperHeight / k]).toEqual(t.paper);
    expect(plot.scale).toEqual({ numerator: 1, denominator: 1 });
    expect(plot.rotation).toBe(0);
  });

  it('has the current dimension style’s values in its header: no style overrides (F-003)', () => {
    expect(headerDimvarOverrides(model, currentStyle(model))).toEqual({});
  });

  it('has AutoCAD’s default scale list and CANNOSCALE 1:1, for the status bar (I-001)', () => {
    expect(annotationScales(model).map((s) => s.name)).toEqual(DEFAULT_SCALES[t.scales]);
    expect(model.header.get('CANNOSCALE')).toBe('1:1');
  });

  it('takes CANNOSCALE typed at Command: (I-001)', async () => {
    const own = modelOf(t.path);
    const bus = new PromptBus({ model: own, registry: builtinCommands(), view: canvasOf(own) });
    await bus.script(['CANNOSCALE', '1:2']);
    expect(bus.history.join('\n')).not.toContain('Unknown command');
    expect(own.header.get('CANNOSCALE')).toBe('1:2');
    expect(own.header.get('CANNOSCALEVALUE')).toBe(0.5);
  });
});

describe('a new drawing’s dimension (F-003)', () => {
  it.each(['assets/templates/triya-iso.dxf', 'assets/templates/no-template-metric.dxf'])(
    'in %s has no style overrides and shows the style’s angular precision',
    async (path) => {
      const model = modelOf(path);
      const bus = new PromptBus({
        model,
        registry: builtinCommands(),
        view: canvasOf(model),
        dimensions: regenerateDimension,
      });
      const before = new Set([...model.entities()].map((e) => e.id));
      // The angle at 0,0 between 100,0 and 100,60: atan(0.6) = 30.9638°.
      await bus.script(['DIMANGULAR', '', '0,0', '100,0', '100,60', '50,15']);
      expect(bus.command).toBeUndefined();
      // ISO-25: DIMADEC 2, decimal comma.
      expect(bus.history.join('\n')).toContain('Dimension text = 30,96°');
      const made = [...model.entities()].filter(
        (e) => !before.has(e.id) && e.geom.kind === 'DIMENSION',
      );
      expect(made).toHaveLength(1);
      expect(JSON.stringify(made[0]!.xdata ?? [])).not.toContain('DSTYLE');
    },
  );
});

describe('the samples’ Layout2 (A-005)', () => {
  const view = (g: ViewportGeometry) => ({
    center: g.viewCenter,
    height: +g.viewHeight.toFixed(9),
    size: [g.width, g.height],
  });

  it.each(['flanged-shaft', 'pressure-vessel', 'house-plan', 'pipe-rack', 'single-line'])(
    '%s shows the drawing as its Layout1 does',
    (name) => {
      const model = modelOf(`${SAMPLES}${name}.dxf`);
      const [one] = viewports(model, 'Layout1');
      const [two, ...more] = viewports(model, 'Layout2');
      expect(more).toEqual([]);
      expect(view(two!)).toEqual(view(one!));
    },
  );

  it('shaft-sheet shows the shaft as the flanged-shaft sample’s Layout1 does', () => {
    const [shaft] = viewports(modelOf(`${SAMPLES}flanged-shaft.dxf`), 'Layout1');
    const [two, ...more] = viewports(modelOf(`${SAMPLES}shaft-sheet.dxf`), 'Layout2');
    expect(more).toEqual([]);
    expect(view(two!)).toEqual(view(shaft!));
  });
});

describe('STRETCH on the flanged-shaft sample (D-005)', () => {
  it('lengthens the shaft with its section hatch', async () => {
    const model = modelOf(`${SAMPLES}flanged-shaft.dxf`);
    const space = modelSpaceOf(model);
    const ids = () => model.blockEntities(space).map((id) => model.entity(id)!);
    const hatch = () => ids().find((e) => e.geom.kind === 'HATCH')!.geom as HatchGeometry;
    const maxX = (vs: readonly { x: number }[]) => Math.max(...vs.map((v) => v.x));
    const hatchEnd = () => maxX(hatch().loops.flatMap((l) => l.polyline?.vertices ?? []));
    expect(hatchEnd()).toBe(176);
    const bus = new PromptBus({
      model,
      registry: builtinCommands(),
      view: canvasOf(model),
      space: () => space,
      dimensions: regenerateDimension,
    });
    await bus.script(['STRETCH', 'C', '160,-30', '200,30', '', '0,0', '20,0']);
    expect(bus.command).toBeUndefined();
    expect(bus.history.join('\n')).not.toContain('a hatch is only moved');
    expect(hatchEnd()).toBe(196);
    // The outline it fills went the same way.
    const outlines = ids()
      .filter((e) => e.geom.kind === 'LWPOLYLINE')
      .map((e) => maxX((e.geom as LwPolylineGeometry).vertices));
    expect(Math.max(...outlines)).toBe(196);
  });
});
