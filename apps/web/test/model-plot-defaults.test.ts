// M11-01 (BUG-001, A-001): PLOT on the Model tab with no change, in a drawing from each bundled
// template and in each sample. The Plot dialog opens on the Model layout's page setup
// (`defaultPlotSettings`): it must plot the drawing's extents fitted to the page and centred,
// with "Plot with plot styles" on and the template's monochrome.ctb, so the PDF is all black;
// an inch drawing's page setup is in inches, so at 1:1 a 6 × 2 in rectangle plots 6 × 2 in.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OPS, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  ChangeSetBuilder,
  DocumentModel,
  SpatialIndex,
  currentLayer,
  modelSpaceOf,
  namedPageSetups,
  toleranceForSize,
} from '@triya/engine';
import { openDocument, readCadDocument } from '@triya/io';
import { PlotResolver, plotParts } from '@triya/render';
import { describe, expect, it } from 'vitest';
import { bundledFontBook } from '../../../packages/testkit/src/render/bundled-fonts';
import { defaultPlotSettings, plotPage, plotPdf, plotTable } from '../src/plot';
import { sheetSpace } from '../src/publish';

const repo = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));

/** The drawing as it opens, with a rectangle drawn in a template (it has nothing to plot). */
function opened(path: string, rectangle?: readonly [number, number]): DocumentModel {
  const { init } = openDocument(readCadDocument(new Uint8Array(readFileSync(repo(path)))));
  const model = DocumentModel.create(init);
  if (rectangle) {
    const [w, h] = rectangle;
    const b = new ChangeSetBuilder(model);
    b.addEntity({
      owner: modelSpaceOf(model),
      layer: currentLayer(model),
      geom: {
        kind: 'LWPOLYLINE',
        closed: true,
        vertices: [
          { x: 0, y: 0, bulge: 0 },
          { x: w, y: 0, bulge: 0 },
          { x: w, y: h, bulge: 0 },
          { x: 0, y: h, bulge: 0 },
        ],
      },
    });
    model.apply(b.build());
  }
  return model;
}

/** What the Plot dialog plots model space from: its page setup, extents and named setups. */
function modelSpace(model: DocumentModel) {
  const msp = modelSpaceOf(model);
  const extents = SpatialIndex.build(model, { tol: toleranceForSize(1e5) }).drawnExtents(msp);
  return sheetSpace({
    name: 'Model',
    layout: model.layouts.find((l) => l.blockRecord === msp),
    model: true,
    extents,
    pageSetups: namedPageSetups(model, 'model'),
  });
}

/** Every colour the page's operators set, stroke and fill, as `#rrggbb`. */
async function pageColours(bytes: Uint8Array): Promise<Set<string>> {
  const pdf = await getDocument({ data: bytes.slice(), useWasm: false }).promise;
  const ops = await (await pdf.getPage(1)).getOperatorList();
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  const out = new Set<string>();
  ops.fnArray.forEach((fn, i) => {
    if (fn !== OPS.setStrokeRGBColor && fn !== OPS.setFillRGBColor) return;
    const [c] = ops.argsArray[i] as [string | ArrayLike<number>];
    out.add(typeof c === 'string' ? c.toLowerCase() : `#${Array.from(c, hex).join('')}`);
  });
  return out;
}

const SAMPLES = 'corpus/public/self-authored/samples/';

const DRAWINGS: readonly {
  readonly path: string;
  readonly rectangle?: readonly [number, number];
  /** The page, millimetres. */
  readonly page: readonly [number, number];
}[] = [
  { path: 'assets/templates/triya-iso.dxf', rectangle: [150, 50], page: [420, 297] },
  { path: 'assets/templates/triya-ansi.dxf', rectangle: [6, 2], page: [431.8, 279.4] },
  { path: 'assets/templates/no-template-metric.dxf', rectangle: [150, 50], page: [297, 210] },
  { path: 'assets/templates/no-template-imperial.dxf', rectangle: [6, 2], page: [279.4, 215.9] },
  ...[
    'flanged-shaft',
    'pressure-vessel',
    'house-plan',
    'pipe-rack',
    'single-line',
    'shaft-sheet',
  ].map((name) => ({ path: `${SAMPLES}${name}.dxf`, page: [420, 297] as const })),
];

describe.each(DRAWINGS)('PLOT on the Model tab of $path, unchanged (M11-01)', (d) => {
  const model = opened(d.path, d.rectangle);
  const space = modelSpace(model);
  const settings = defaultPlotSettings(space);

  it('plots the extents fitted to the page and centred, with plot styles (A-001)', () => {
    expect(settings).toMatchObject({
      area: 'extents',
      fit: true,
      center: true,
      plotStyles: true,
      lineweights: true,
      table: 'triya-monochrome.ctb',
    });
    const page = plotPage(settings, space);
    expect([page.width, page.height].map((v) => +v.toFixed(3))).toEqual(d.page);
    // Fit to paper: the extents fill the page one way and fit the other.
    const e = space.extents!;
    const across = ((e.maxX - e.minX) * page.scale) / page.width;
    const up = ((e.maxY - e.minY) * page.scale) / page.height;
    expect(Math.max(across, up)).toBeCloseTo(1, 6);
    expect(Math.min(across, up)).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('plots in black with monochrome.ctb (BUG-001)', async () => {
    const fonts = bundledFontBook();
    const msp = modelSpaceOf(model);
    const parts = plotParts(model, msp, {
      resolver: new PlotResolver(plotTable(settings, space)),
      tessellate: { text: { fonts, style: (h) => model.tables.textStyles.get(h) } },
    });
    const pdf = plotPdf(parts, plotPage(settings, space), settings, space, 'Model');
    const colours = await pageColours(pdf);
    expect(colours.size).toBeGreaterThan(0);
    expect([...colours].filter((c) => c !== '#000000')).toEqual([]);
  });
});

describe('an inch drawing plotted 1:1 (A-001)', () => {
  it.each(['assets/templates/triya-ansi.dxf', 'assets/templates/no-template-imperial.dxf'])(
    'plots a 6 × 2 in rectangle 6 × 2 in on %s’s paper',
    (path) => {
      const space = modelSpace(opened(path, [6, 2]));
      // Fit to paper unticked: the page setup's own scale, 1 inch = 1 unit.
      const settings = { ...defaultPlotSettings(space), fit: false };
      expect(settings.scale).toEqual({ mm: 25.4, units: 1 });
      const page = plotPage(settings, space);
      expect(6 * page.scale).toBeCloseTo(152.4, 9);
      expect(2 * page.scale).toBeCloseTo(50.8, 9);
    },
  );
});
