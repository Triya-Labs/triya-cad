// TriyaToAcad for LAYOUT objects (M1-75 part 20): a layout tab's name, tab order, limits,
// PSLTSCALE / LIMCHECK flags and page setup. The drawing is authored in memory with acad-ts and
// saved once, so "the file" is real bytes; the corpus-wide edits are in
// packages/testkit/src/export/export.corpus.test.ts.
import {
  ACadVersion,
  BlockRecord,
  CadDictionary,
  CadDocument,
  Layout as AcadLayout,
  Line,
  UCS,
  XY,
  XYZ,
} from '@node-projects/acad-ts';
import {
  ChangeSetBuilder,
  DocumentModel,
  isEmptyChangeSet,
  savedTabChange,
  type Layout,
  type LayoutPlot,
} from '@triya/engine';
import { describe, expect, it } from 'vitest';
import {
  documentInit,
  exportDocument,
  readCadDocument,
  UnsupportedChangeError,
  writeCadDocument,
  type CadFormat,
} from '../src/index';

interface Options {
  /** Set the header's $PLIMMIN / $PLIMMAX, $PLIMCHECK and $PSLTSCALE to Layout1's own. */
  readonly headerAgrees?: boolean;
}

/**
 * Model, Layout1 (on *Paper_Space, an A3 page setup with a standard scale) and Layout2 (on
 * *Paper_Space0, a custom 1:2 scale, with a line drawn on its sheet), as AutoCAD saves them:
 * Model's plot flags carry ModelType.
 */
function drawing(
  version = ACadVersion.AC1032,
  format: CadFormat = 'dxf',
  options: Options = {},
): Uint8Array {
  const doc = new CadDocument(version);
  // A new acad-ts document has no LAYOUT objects; AutoCAD links each space block to one.
  const layouts = doc.rootDictionary!.getEntry<CadDictionary>(CadDictionary.acadLayout)!;
  const sheet2 = new BlockRecord('*Paper_Space0');
  doc.blockRecords!.add(sheet2);
  sheet2.entities.add(new Line(new XYZ(10, 10, 0), new XYZ(100, 50, 0)));
  const made: AcadLayout[] = [];
  for (const [name, space, tab] of [
    ['Model', doc.modelSpace!, 0],
    ['Layout1', doc.paperSpace!, 1],
    ['Layout2', sheet2, 2],
  ] as const) {
    const layout = new AcadLayout(name);
    layouts.add(layout);
    layout.associatedBlock = space;
    layout.tabOrder = tab;
    made.push(layout);
  }
  const [model, one, two] = made as [AcadLayout, AcadLayout, AcadLayout];
  model.flags = 11952 as never; // 1024 ModelType | 512 | 128 | 32 | 16 | … as AutoCAD saves it
  model.plotType = 0 as never;
  one.flags = 688 as never; // 512 | 128 | 32 | 16: a standard scale
  one.scaledFit = 16 as never; // DXF 75: 1:1
  one.plotType = 5 as never;
  one.paperSize = 'ISO_A3_(420.00_x_297.00_MM)';
  one.paperWidth = 420;
  one.paperHeight = 297;
  one.paperUnits = 1 as never;
  one.minLimits = new XY(-20, -7.5);
  one.maxLimits = new XY(400, 289.5);
  two.flags = 672 as never; // no 16: the custom scale 142 / 143 applies
  two.plotType = 5 as never;
  two.numeratorScale = 1;
  two.denominatorScale = 2;
  if (options.headerAgrees) {
    const h = doc.header!;
    h.paperSpaceLimitsMin = new XY(-20, -7.5);
    h.paperSpaceLimitsMax = new XY(400, 289.5);
    h.paperSpaceLimitsChecking = false;
    h.paperSpaceLineTypeScaling = 1 as never;
    one.layoutFlags = 1 as never; // PSLTSCALE on, LIMCHECK off
  }
  return writeCadDocument(doc, { format });
}

/**
 * `drawing()` with three named UCSs (M10-31): FRONT, Layout1's own (DXF 345), which `$PUCSNAME`
 * names as Layout1 is current, and TOP and BASE, Layout2's named UCS and its base (345 / 346).
 */
function withNamedUcs(version = ACadVersion.AC1032, format: CadFormat = 'dxf'): Uint8Array {
  const doc = readCadDocument(drawing(version, format, { headerAgrees: true }));
  const ucs = (name: string, x: number) => {
    const u = new UCS(name);
    u.origin = new XYZ(x, 0, 0);
    doc.uCSs!.add(u);
    return u;
  };
  const [front, top, base] = [ucs('FRONT', 1), ucs('TOP', 2), ucs('BASE', 3)];
  doc.layouts!.get('Layout1')!.ucs = front;
  const two = doc.layouts!.get('Layout2')!;
  two.ucs = top;
  two.baseUCS = base;
  doc.header!.paperSpaceUcs.name = 'FRONT';
  return writeCadDocument(doc, { format });
}

const open = (bytes: Uint8Array) => DocumentModel.create(documentInit(readCadDocument(bytes)));

function edit(model: DocumentModel, f: (b: ChangeSetBuilder) => void): void {
  const b = new ChangeSetBuilder(model);
  f(b);
  model.apply(b.build());
}

const layout = (model: DocumentModel, name: string): Layout =>
  model.layouts.find((l) => l.name === name)!;

/** Saves `model` over a fresh read of `bytes` and reads the result. */
function saved(bytes: Uint8Array, model: DocumentModel, format: CadFormat): CadDocument {
  return readCadDocument(exportDocument(readCadDocument(bytes), model, { format }));
}

/** A layout as it maps back, without the reader's link. */
const comparable = ({ raw: _raw, ...rest }: Layout) => rest;

function refusal(f: () => unknown): string[] {
  try {
    f();
  } catch (e) {
    if (e instanceof UnsupportedChangeError) return [...e.problems];
    throw e;
  }
  return [];
}

/** Why a save of `bytes` with the edit `f` is refused. */
function refused(
  f: (b: ChangeSetBuilder, model: DocumentModel) => void,
  bytes = drawing(),
): string[] {
  const model = open(bytes);
  edit(model, (b) => f(b, model));
  return refusal(() => exportDocument(readCadDocument(bytes), model, { format: 'dxf' }));
}

const plotOf = (model: DocumentModel, name: string): LayoutPlot => layout(model, name).plot!;

const SAVES: readonly [ACadVersion, CadFormat][] = [
  [ACadVersion.AC1015, 'dxf'],
  [ACadVersion.AC1015, 'dwg'],
  [ACadVersion.AC1018, 'dwg'],
  [ACadVersion.AC1024, 'dxf'],
  [ACadVersion.AC1032, 'dxf'],
  [ACadVersion.AC1032, 'dwg'],
];

describe('LAYOUT objects', () => {
  it.each(SAVES)(
    'writes a renamed, reordered layout with a new page setup and limits (%s %s)',
    (version, format) => {
      const bytes = drawing(version, format);
      const model = open(bytes);
      edit(model, (b) => {
        // LAYOUT Rename, dragging Layout2's tab in front of Layout1, PAGESETUP, LIMITS.
        const one = layout(model, 'Layout1');
        const two = layout(model, 'Layout2');
        b.updateLayout(one.handle, { name: 'Elevations', tabOrder: 2 });
        b.updateLayout(two.handle, {
          name: 'Plans',
          tabOrder: 1,
          flags: 2,
          limits: { min: { x: 0, y: 0 }, max: { x: 841, y: 594 } },
          plot: {
            ...two.plot!,
            paperSize: 'ISO_A1_(841.00_x_594.00_MM)',
            paperWidth: 841,
            paperHeight: 594,
            margins: { left: 5, bottom: 7.5, right: 5, top: 7.5 },
            paperUnits: 'millimeters',
            rotation: 1,
            origin: { x: 2.5, y: -1 },
            scale: { numerator: 1, denominator: 50 },
            plotType: 1,
            flags: 672 | 1 | 64, // + PlotViewportBorders, ScaleLineweights
            styleSheet: 'monochrome.ctb',
            // M2-45: a named page setup applied (DXF 1).
            pageSetupName: 'A3 Monochrome',
          },
        });
      });
      const doc = saved(bytes, model, format);
      const back = documentInit(doc).layouts!;
      expect(back.map(comparable)).toEqual(model.layouts.map(comparable));
      expect(back.map((l) => l.name)).toEqual(['Model', 'Plans', 'Elevations']);
      // The ACAD_LAYOUT dictionary lists each layout under its new name.
      const dict = doc.rootDictionary!.getEntry<CadDictionary>(CadDictionary.acadLayout)!;
      expect([...dict.entryNames].sort()).toEqual(['Elevations', 'Model', 'Plans']);
      expect(dict.get('Plans')).toBe(doc.layouts!.get('Plans'));
      // The rest of the drawing maps as it did.
      const { layouts: _a, ...rest } = documentInit(doc);
      const { layouts: _b, ...was } = documentInit(readCadDocument(bytes));
      expect(JSON.stringify({ ...rest, header: undefined, meta: undefined })).toBe(
        JSON.stringify({ ...was, header: undefined, meta: undefined }),
      );
    },
  );

  it('lets two layouts trade names', () => {
    const bytes = drawing();
    const model = open(bytes);
    edit(model, (b) => {
      b.updateLayout(layout(model, 'Layout1').handle, { name: 'Layout2' });
      b.updateLayout(layout(model, 'Layout2').handle, { name: 'layout1' });
    });
    const back = documentInit(saved(bytes, model, 'dxf')).layouts!;
    expect(back.map(comparable)).toEqual(model.layouts.map(comparable));
  });

  it('keeps the header limits, LIMCHECK and PSLTSCALE in step with the current layout', () => {
    const bytes = drawing(ACadVersion.AC1032, 'dxf', { headerAgrees: true });
    const limits = { min: { x: 0, y: 0 }, max: { x: 594, y: 420 } };
    // Changing the layout alone would leave AutoCAD's $PLIMMIN / $PLIMMAX on the old limits.
    expect(
      refused((b, m) => b.updateLayout(layout(m, 'Layout1').handle, { limits, flags: 2 }), bytes),
    ).toEqual([
      expect.stringMatching(/Layout1 .*: limits: \$PLIMMIN and \$PLIMMAX state the current/),
      expect.stringMatching(/Layout1 .*: PSLTSCALE \(flag 1\): \$PSLTSCALE states the current/),
      expect.stringMatching(/Layout1 .*: LIMCHECK \(flag 2\): \$PLIMCHECK states the current/),
    ]);
    // With the header changed alike (LIMITS and PSLTSCALE in a layout set both), it saves.
    const model = open(bytes);
    const was = model.header;
    const flag = (v: unknown, on: boolean) => (typeof v === 'boolean' ? on : on ? 1 : 0);
    edit(model, (b) => {
      b.updateLayout(layout(model, 'Layout1').handle, { limits, flags: 2 });
      b.setHeader('$PLIMMIN', limits.min);
      b.setHeader('$PLIMMAX', limits.max);
      b.setHeader('$PSLTSCALE', flag(was.get('$PSLTSCALE'), false));
      b.setHeader('$PLIMCHECK', flag(was.get('$PLIMCHECK'), true));
    });
    const back = documentInit(saved(bytes, model, 'dxf'));
    expect(back.layouts!.map(comparable)).toEqual(model.layouts.map(comparable));
    expect(new Map(back.header).get('$PLIMMAX')).toEqual(limits.max);
    // A layout that is not current has no header variables of its own.
    expect(
      refused((b, m) => b.updateLayout(layout(m, 'Layout2').handle, { limits, flags: 2 }), bytes),
    ).toEqual([]);
  });

  // M11-18 (A-007): SETVAR PSLTSCALE 0 changes the header only; the engine takes the current
  // layout's flag with it, so the saved LAYOUT 70 and $PSLTSCALE agree.
  it('saves a header-only PSLTSCALE change in the current layout’s flags too', () => {
    const bytes = drawing(ACadVersion.AC1032, 'dxf', { headerAgrees: true });
    const model = open(bytes);
    const was = model.header.get('$PSLTSCALE');
    edit(model, (b) => b.setHeader('$PSLTSCALE', typeof was === 'boolean' ? false : 0));
    const back = documentInit(saved(bytes, model, 'dxf'));
    const one = back.layouts!.find((l) => l.name === 'Layout1')!;
    expect((one.flags ?? 0) & 1).toBe(0);
    expect(new Map(back.header).get('$PSLTSCALE')).toBeFalsy();
    // Layout2, not current, keeps its own.
    expect((back.layouts!.find((l) => l.name === 'Layout2')!.flags ?? 1) & 1).toBe(1);
  });

  it('refuses names AutoCAD refuses', () => {
    const rename = (from: string, name: string) =>
      refused((b, m) => b.updateLayout(layout(m, from).handle, { name }));
    expect(rename('Model', 'Space')).toEqual([
      expect.stringMatching(/layout Space .*: the Model layout cannot be renamed/),
    ]);
    expect(rename('Layout1', 'model')).toEqual([
      expect.stringMatching(/layout model .*: Model is the model layout's name/),
    ]);
    expect(rename('Layout1', 'LAYOUT2')).toEqual([
      expect.stringMatching(/layout LAYOUT2 .*: another layout is named LAYOUT2/),
    ]);
    expect(rename('Layout1', '')).toEqual([expect.stringMatching(/: a layout needs a name/)]);
    for (const name of ['A*B', 'Plan: east', 'x'.repeat(256)]) {
      expect(rename('Layout1', name)).toEqual([
        expect.stringMatching(/is not a valid layout name/),
      ]);
    }
  });

  it('refuses tab orders AutoCAD does not keep', () => {
    const tabs = (orders: Record<string, number>) =>
      refused((b, m) => {
        for (const [name, tabOrder] of Object.entries(orders))
          b.updateLayout(layout(m, name).handle, { tabOrder });
      });
    expect(tabs({ Model: 1, Layout1: 0 })).toEqual([
      expect.stringMatching(/layout Model .*: the Model tab is always first \(tab order 0\)/),
      expect.stringMatching(/layout tabs: the layouts' tab orders are not 1 to 2/),
    ]);
    expect(tabs({ Layout1: 2 })).toEqual([
      expect.stringMatching(/layout tabs: the layouts' tab orders are not 1 to 2/),
    ]);
    expect(tabs({ Layout1: 3, Layout2: 1 })).toEqual([
      expect.stringMatching(/layout tabs: the layouts' tab orders are not 1 to 2/),
    ]);
    expect(tabs({ Layout1: 1.5 })).toEqual([
      expect.stringMatching(/tabOrder: 1.5 is not a whole number/),
      expect.stringMatching(/layout tabs/),
    ]);
  });

  it('refuses limits, flags and page setups AutoCAD does not take', () => {
    const update = (name: string, patch: (m: DocumentModel) => Partial<Layout>) =>
      refused((b, m) => b.updateLayout(layout(m, name).handle, patch(m)));
    const plot = (name: string, p: Partial<LayoutPlot>) =>
      update(name, (m) => ({ plot: { ...plotOf(m, name), ...p } }));
    expect(
      update('Layout1', () => ({ limits: { min: { x: 0, y: 0 }, max: { x: 0, y: 10 } } })),
    ).toEqual([
      expect.stringMatching(/limits: the upper right corner is not above and right of the lower/),
    ]);
    expect(
      update('Layout1', () => ({ limits: { min: { x: 0, y: Number.NaN }, max: { x: 1, y: 1 } } })),
    ).toEqual([expect.stringMatching(/limits: each value is a number/)]);
    expect(update('Layout1', () => ({ flags: 1 | 4 }))).toEqual([
      expect.stringMatching(/flags: 5 has bits other than 1 \(PSLTSCALE\) and 2 \(LIMCHECK\)/),
    ]);
    expect(update('Layout1', (m) => ({ blockRecord: layout(m, 'Layout2').blockRecord }))).toEqual([
      expect.stringMatching(/blockRecord: a layout keeps its block record/),
    ]);
    // Layout xdata is written (M6-04 part 2), its applications registered as for any object's.
    expect(
      update('Layout1', () => ({
        xdata: [{ appId: 'FFFF0', values: [{ code: 1071, value: 1 }] }],
      })),
    ).toEqual([
      expect.stringMatching(/application FFFF0 is not a registered application \(APPID\)/),
    ]);
    expect(update('Layout1', () => ({ reactors: ['1'] }))).toEqual([
      expect.stringMatching(/reactors changes/),
    ]);
    expect(update('Layout1', () => ({ plot: undefined }) as unknown as Partial<Layout>)).toEqual([
      expect.stringMatching(/plot: a layout keeps its page setup/),
    ]);
    expect(plot('Layout1', { paperWidth: 0, paperHeight: -1 })).toEqual([
      expect.stringMatching(/paperWidth: 0 is not a number more than 0/),
      expect.stringMatching(/paperHeight: -1 is not a number more than 0/),
    ]);
    expect(plot('Layout1', { margins: { left: -1, bottom: 0, right: 0, top: 0 } })).toEqual([
      expect.stringMatching(/margins: each value is a number of 0 or more/),
    ]);
    expect(plot('Layout1', { paperSize: 3 as never })).toEqual([
      expect.stringMatching(/paperSize: 3 is not text/),
    ]);
    expect(plot('Layout1', { pageSetupName: 7 as never })).toEqual([
      expect.stringMatching(/pageSetupName: 7 is not text/),
    ]);
    expect(plot('Layout1', { styleSheet: 7 as never })).toEqual([
      expect.stringMatching(/styleSheet: 7 is not text/),
    ]);
    expect(plot('Layout1', { paperUnits: 'feet' as never, rotation: 4 as never })).toEqual([
      expect.stringMatching(/paperUnits: "feet" is not inches, millimeters or pixels/),
      expect.stringMatching(/rotation: 4 is not 0, 1, 2 or 3/),
    ]);
    expect(plot('Layout1', { origin: { x: Number.POSITIVE_INFINITY, y: 0 } })).toEqual([
      expect.stringMatching(/origin: each value is a number/),
    ]);
    expect(plot('Layout2', { scale: { numerator: 1, denominator: 0 } })).toEqual([
      expect.stringMatching(/scale: each value is a number more than 0/),
    ]);
    // Plot area View and Window name a view (DXF 6) and a window (48, 49, 140, 141).
    expect(plot('Layout1', { plotType: 3 })).toEqual([
      expect.stringMatching(/plotType: 3 \(View\) needs the view's name \(DXF 6\)/),
    ]);
    expect(plot('Layout1', { plotType: 4 })).toEqual([
      expect.stringMatching(/plotType: 4 \(Window\) needs the window \(DXF 48, 49, 140, 141\)/),
    ]);
    expect(
      plot('Layout1', { plotType: 4, window: { min: { x: 5, y: 5 }, max: { x: 5, y: 5 } } }),
    ).toEqual([expect.stringMatching(/window: the upper right corner is not above or right/)]);
    expect(
      plot('Layout1', {
        plotType: 4,
        window: { min: { x: 0, y: Number.NaN }, max: { x: 5, y: 5 } },
      }),
    ).toEqual([expect.stringMatching(/window: each value is a number/)]);
    expect(plot('Layout1', { standardScaleType: 33 })).toEqual([
      expect.stringMatching(/standardScaleType: 33 is not a whole number from 0 to 32/),
    ]);
    expect(plot('Layout1', { plotType: 6 })).toEqual([
      expect.stringMatching(/plotType: 6 is not a whole number from 0 to 5/),
    ]);
    expect(plot('Model', { plotType: 5 })).toEqual([
      expect.stringMatching(/plotType: the Model layout has no layout to plot \(5\)/),
    ]);
    // Flag 16: the scale is the standard one DXF 75 names, which a page setup made without one
    // does not state.
    expect(
      update('Layout2', (m) => {
        const { standardScaleType: _, ...made } = plotOf(m, 'Layout2');
        return { plot: { ...made, flags: 672 | 16 } };
      }),
    ).toEqual([expect.stringMatching(/flags: a standard scale \(16\) is the one DXF 75 names/)]);
    expect(plot('Layout1', { scale: { numerator: 1, denominator: 100 } })).toEqual([
      expect.stringMatching(/scale: the layout plots at a standard scale \(flag 16\)/),
    ]);
    // Fit to paper (16 with DXF 75 = 0) stores the scale it fitted.
    expect(
      plot('Layout1', { standardScaleType: 0, scale: { numerator: 1, denominator: 100 } }),
    ).toEqual([]);
    expect(plot('Layout1', { flags: 688 | 256 })).toEqual([
      expect.stringMatching(/flags: 944 has bits AutoCAD does not define \(256\)/),
    ]);
    expect(plot('Layout1', { flags: 688 | 1024 })).toEqual([
      expect.stringMatching(/flags: ModelType \(1024\) marks the Model layout's page setup/),
    ]);
  });

  it.each(SAVES)(
    'writes a Window plot area and Fit to paper chosen in the Plot dialog (%s %s)',
    (version, format) => {
      // M2-17 part 4, Apply to Layout: model space plotted from a window, fitted, centred.
      const bytes = drawing(version, format);
      const model = open(bytes);
      edit(model, (b) => {
        const m = layout(model, 'Model');
        const two = layout(model, 'Layout2');
        b.updateLayout(m.handle, {
          plot: {
            ...m.plot!,
            plotType: 4,
            window: { min: { x: -10, y: 2.5 }, max: { x: 300, y: 210 } },
            standardScaleType: 0,
            scale: { numerator: 1, denominator: 1.5 },
            flags: m.plot!.flags | 16 | 4,
          },
        });
        // Fit to paper chosen where a custom scale was.
        b.updateLayout(two.handle, {
          plot: { ...two.plot!, standardScaleType: 0, flags: two.plot!.flags | 16 },
        });
      });
      const back = documentInit(saved(bytes, model, format)).layouts!;
      expect(back.map(comparable)).toEqual(model.layouts.map(comparable));
      expect(back[0]!.plot!.window).toEqual({ min: { x: -10, y: 2.5 }, max: { x: 300, y: 210 } });
    },
  );

  it('accepts a custom scale chosen in place of a standard one', () => {
    const bytes = drawing();
    const model = open(bytes);
    edit(model, (b) => {
      // A custom scale clears flag 16, and with it the standard scale DXF 75 named.
      const { standardScaleType: _, ...plot } = plotOf(model, 'Layout1');
      b.updateLayout(layout(model, 'Layout1').handle, {
        plot: { ...plot, flags: 688 & ~16, scale: { numerator: 1, denominator: 20 } },
      });
    });
    const back = documentInit(saved(bytes, model, 'dwg')).layouts!;
    expect(back.map(comparable)).toEqual(model.layouts.map(comparable));
  });

  // M2-45: Apply to Layout of a named page setup writes its name (DXF 1); applying the dialog's
  // "<None>" clears it, written as AutoCAD writes none: ''.
  it.each(['dxf', 'dwg'] as const)(
    'writes and clears the applied page setup name (%s)',
    (format) => {
      const bytes = drawing();
      const model = open(bytes);
      edit(model, (b) => {
        b.updateLayout(layout(model, 'Layout1').handle, {
          plot: { ...plotOf(model, 'Layout1'), pageSetupName: 'A3 Monochrome' },
        });
      });
      const named = saved(bytes, model, format);
      expect(named.layouts!.get('Layout1')!.pageName).toBe('A3 Monochrome');
      expect(named.layouts!.get('Layout2')!.pageName).toBe(
        readCadDocument(bytes).layouts!.get('Layout2')!.pageName,
      );
      const again = writeCadDocument(named, { format });
      const model2 = open(again);
      expect(plotOf(model2, 'Layout1').pageSetupName).toBe('A3 Monochrome');
      edit(model2, (b) => {
        const { pageSetupName: _, ...plot } = plotOf(model2, 'Layout1');
        b.updateLayout(layout(model2, 'Layout1').handle, { plot });
      });
      const cleared = saved(again, model2, format);
      expect(cleared.layouts!.get('Layout1')!.pageName).toBe('');
      expect(
        documentInit(cleared).layouts!.find((l) => l.name === 'Layout1')!.plot,
      ).not.toHaveProperty('pageSetupName');
    },
  );

  // M6-04 part 2: the Plot dialog's "What to plot" View names a view of the space (DXF 74 = 3 with
  // the view's name in DXF 6). DXF and R2000 DWG keep the name as text; a DWG from R2004 on points
  // at the VIEW by a handle acad-ts does not read or write, so that save is refused.
  it.each([
    [ACadVersion.AC1032, 'dxf'],
    [ACadVersion.AC1018, 'dxf'],
    [ACadVersion.AC1015, 'dwg'],
  ] as const)('writes the View plot area with its view name (%s %s)', (version, format) => {
    const bytes = drawing(version, format);
    const model = open(bytes);
    edit(model, (b) => {
      b.updateLayout(layout(model, 'Layout1').handle, {
        plot: { ...plotOf(model, 'Layout1'), plotType: 3, viewName: 'Title block' },
      });
    });
    const doc = saved(bytes, model, format);
    expect(doc.layouts!.get('Layout1')!.plotViewName).toBe('Title block');
    const back = documentInit(doc).layouts!;
    expect(back.map(comparable)).toEqual(model.layouts.map(comparable));
    // A layout plotting no view maps no name (acad-ts reads DXF 6 as '').
    expect(back.find((l) => l.name === 'Layout2')!.plot).not.toHaveProperty('viewName');
    // Another plot area drops the name, as AutoCAD keeps only the area's own values.
    const again = writeCadDocument(doc, { format });
    const model2 = open(again);
    edit(model2, (b) => {
      const { viewName: _, ...plot } = plotOf(model2, 'Layout1');
      b.updateLayout(layout(model2, 'Layout1').handle, { plot: { ...plot, plotType: 5 } });
    });
    expect(saved(again, model2, format).layouts!.get('Layout1')!.plotViewName).toBe('');
  });

  it('refuses a View plot area a DWG from R2004 cannot name, and a view name that is not text', () => {
    const view = (m: DocumentModel) =>
      ({ plot: { ...plotOf(m, 'Layout1'), plotType: 3, viewName: 'Title block' } }) as const;
    const bytes = drawing(ACadVersion.AC1018, 'dwg');
    const model = open(bytes);
    edit(model, (b) => b.updateLayout(layout(model, 'Layout1').handle, view(model)));
    expect(refusal(() => exportDocument(readCadDocument(bytes), model, { format: 'dwg' }))).toEqual(
      [
        expect.stringMatching(
          /viewName: a DWG from R2004 names the plot view by a handle, which Triya does not write/,
        ),
      ],
    );
    // The same drawing saved as DXF (DEC-047) takes it.
    expect(refusal(() => exportDocument(readCadDocument(bytes), model, { format: 'dxf' }))).toEqual(
      [],
    );
    expect(
      refused((b, m) =>
        b.updateLayout(layout(m, 'Layout1').handle, {
          plot: { ...plotOf(m, 'Layout1'), plotType: 3, viewName: 7 as never },
        }),
      ),
    ).toEqual([expect.stringMatching(/viewName: 7 is not text/)]);
    expect(
      refused((b, m) =>
        b.updateLayout(layout(m, 'Layout1').handle, {
          plot: { ...plotOf(m, 'Layout1'), plotType: 3, viewName: '' },
        }),
      ),
    ).toEqual([expect.stringMatching(/plotType: 3 \(View\) needs the view's name \(DXF 6\)/)]);
  });

  // M6-04 part 2: Apply to Layout keeps "Plot transparency" in the LAYOUT's PLOTTRANSPARENCY xdata
  // (1071), as AutoCAD does, registering the application in the same save when the drawing lacks it.
  it.each(['dxf', 'dwg'] as const)(
    'writes the layout xdata Plot transparency keeps, with its new APPID (%s)',
    (format) => {
      const bytes = drawing(ACadVersion.AC1032, format);
      const model = open(bytes);
      edit(model, (b) => {
        const app = b.addTableRecord('appIds', { name: 'PLOTTRANSPARENCY', flags: 0 }).handle;
        b.updateLayout(layout(model, 'Layout1').handle, {
          xdata: [{ appId: app, values: [{ code: 1071, value: 1 }] }],
        });
      });
      const doc = saved(bytes, model, format);
      const back = documentInit(doc).layouts!;
      expect(back.map(comparable)).toEqual(model.layouts.map(comparable));
      const acad = doc.layouts!.get('Layout1')!;
      const apps = [...acad.extendedData];
      expect(apps.map(([app]) => app.name)).toEqual(['PLOTTRANSPARENCY']);
      expect(apps[0]![1].records.map((r) => r.rawValue)).toEqual([1]);
      // Turned off again: the application stays with 0.
      const again = writeCadDocument(doc, { format });
      const model2 = open(again);
      const l1 = layout(model2, 'Layout1');
      edit(model2, (b) =>
        b.updateLayout(l1.handle, {
          xdata: [{ appId: l1.xdata![0]!.appId, values: [{ code: 1071, value: 0 }] }],
        }),
      );
      const off = documentInit(saved(again, model2, format)).layouts!;
      expect(off.find((l) => l.name === 'Layout1')!.xdata).toEqual(layout(model2, 'Layout1').xdata);
    },
  );

  it('refuses layout changes in drawings before R2000, which introduced layouts', () => {
    const problems = refused(
      (b, m) => b.updateLayout(layout(m, 'Layout1').handle, { name: 'Sheet' }),
      drawing(ACadVersion.AC1014, 'dwg'),
    );
    expect(problems).toEqual([expect.stringMatching(/AC1014 has no layouts \(R2000 added them\)/)]);
    // M11-18: SETVAR PSLTSCALE carries the header into the current layout's flags; before R2000
    // that is the header's change alone, which saves.
    expect(
      refused(
        (b, m) => {
          const was = m.header.get('$PSLTSCALE');
          b.setHeader('$PSLTSCALE', typeof was === 'boolean' ? !was : was === 0 ? 1 : 0);
        },
        drawing(ACadVersion.AC1014, 'dwg'),
      ),
    ).toEqual([]);
    // A flag the header does not state is still refused.
    expect(
      refused(
        (b, m) => b.updateLayout(layout(m, 'Layout1').handle, { flags: 0 }),
        drawing(ACadVersion.AC1014, 'dwg'),
      ),
    ).toEqual([expect.stringMatching(/AC1014 has no layouts/)]);
  });

  it('refuses a layout added or removed without its block', () => {
    const bytes = drawing();
    const init = documentInit(readCadDocument(bytes));
    const [model, one, two] = init.layouts!;
    const less = DocumentModel.create({ ...init, layouts: [model!, one!] });
    expect(refusal(() => exportDocument(readCadDocument(bytes), less, { format: 'dxf' }))).toEqual([
      expect.stringMatching(
        /layout Layout2 .*: its block \*Paper_Space0 \(.*\) stays; LAYOUT Delete takes it/,
      ),
    ]);
    // A second layout on Layout2's sheet.
    const more = DocumentModel.create({
      ...init,
      layouts: [model!, one!, two!, { ...two!, handle: 'FFF0', name: 'Layout3', tabOrder: 3 }],
    });
    expect(refusal(() => exportDocument(readCadDocument(bytes), more, { format: 'dxf' }))).toEqual([
      expect.stringMatching(
        /layout Layout3 \(FFF0\): a new layout comes with a new \*Paper_Space block/,
      ),
    ]);
  });
});

/** Layout1's A3 page setup at a custom scale: DXF 75, which names a standard one, is not mapped. */
/** Layout1's page setup at a custom scale: flag 16 off, so no DXF 75 (M2-17 part 4). */
const sheetPlot = (m: DocumentModel): LayoutPlot => {
  const { standardScaleType: _, ...plot } = plotOf(m, 'Layout1');
  return { ...plot, flags: 672 };
};

describe('LAYOUT New and Delete', () => {
  /**
   * What the drawing maps to, without what LAYOUT New and Delete change (BLOCK and ENDBLK, which
   * Triya does not map, are among the passthrough handles: `changedPassthrough` checks those).
   */
  const rest = (doc: CadDocument) => {
    const {
      layouts: _l,
      blocks: _b,
      entities: _e,
      tables,
      header: _h,
      meta: _m,
      handSeed: _s,
      passthrough: _p,
      ...others
    } = documentInit(doc);
    const { blockRecords: _r, ...otherTables } = tables ?? {};
    return JSON.parse(JSON.stringify({ ...others, tables: otherTables })) as unknown;
  };

  /** The passthrough objects one of `a`, `b` has and the other not, by DXF name. */
  const changedPassthrough = (a: CadDocument, b: CadDocument): string[] => {
    const [x, y] = [a, b].map((d) => new Set(documentInit(d).passthrough));
    const names = (d: CadDocument, hs: string[]) =>
      hs.map((h) => d.getCadObject(Number.parseInt(h, 16))?.objectName ?? h);
    return [
      ...names(
        a,
        [...x!].filter((h) => !y!.has(h)),
      ),
      ...names(
        b,
        [...y!].filter((h) => !x!.has(h)),
      ),
    ].sort();
  };

  it.each(SAVES)('writes a new layout and draws on its sheet (%s %s)', (version, format) => {
    const bytes = drawing(version, format);
    const model = open(bytes);
    const two = layout(model, 'Layout2');
    let sheet!: Layout;
    edit(model, (b) => {
      sheet = b.addLayout({
        name: 'Details',
        flags: 1,
        limits: { min: { x: 0, y: 0 }, max: { x: 594, y: 420 } },
        plot: {
          ...two.plot!,
          paperSize: 'ISO_A2_(594.00_x_420.00_MM)',
          paperWidth: 594,
          paperHeight: 420,
        },
      });
      b.addEntity({
        owner: sheet.blockRecord,
        layer: model.tables.layers.keys().next().value!,
        geom: { kind: 'LINE', start: { x: 0, y: 0 }, end: { x: 594, y: 420 } },
      });
    });
    const doc = saved(bytes, model, format);
    const back = documentInit(doc);
    expect(back.layouts!.map(comparable)).toEqual(model.layouts.map(comparable));
    // Its block is the next *Paper_Space, linked both ways, and holds the line.
    const record = back.tables!.blockRecords!.find((r) => r.handle === sheet.blockRecord);
    expect(record).toMatchObject({ name: '*Paper_Space1', layout: sheet.handle });
    expect(back.blocks!.find((d) => d.handle === sheet.blockRecord)?.basePoint).toEqual({
      x: 0,
      y: 0,
    });
    const lines = back.entities!.filter((e) => e.owner === sheet.blockRecord);
    expect(lines.map((e) => e.geom)).toEqual([
      { kind: 'LINE', start: { x: 0, y: 0 }, end: { x: 594, y: 420 } },
    ]);
    // The ACAD_LAYOUT dictionary lists it; nothing else changes.
    const dict = doc.rootDictionary!.getEntry<CadDictionary>(CadDictionary.acadLayout)!;
    expect(dict.get('Details')).toBe(doc.layouts!.get('Details'));
    expect(doc.layouts!.get('Details')!.associatedBlock?.name).toBe('*Paper_Space1');
    expect(rest(doc)).toEqual(rest(readCadDocument(bytes)));
    expect(changedPassthrough(readCadDocument(bytes), doc)).toEqual(['BLOCK', 'ENDBLK']);
    expect(back.entities!.length).toBe(documentInit(readCadDocument(bytes)).entities!.length + 1);
  });

  it.each(SAVES)(
    'removes a layout with its block and what is on its sheet (%s %s)',
    (version, format) => {
      const bytes = drawing(version, format);
      const model = open(bytes);
      const two = layout(model, 'Layout2');
      const was = documentInit(readCadDocument(bytes));
      expect(was.entities!.filter((e) => e.owner === two.blockRecord)).toHaveLength(1);
      edit(model, (b) => b.removeLayout(two.handle));
      const doc = saved(bytes, model, format);
      const back = documentInit(doc);
      expect(back.layouts!.map((l) => l.name)).toEqual(['Model', 'Layout1']);
      expect(back.tables!.blockRecords!.some((r) => r.handle === two.blockRecord)).toBe(false);
      expect(back.blocks!.some((d) => d.handle === two.blockRecord)).toBe(false);
      expect(back.entities!.length).toBe(was.entities!.length - 1);
      const dict = doc.rootDictionary!.getEntry<CadDictionary>(CadDictionary.acadLayout)!;
      expect([...dict.entryNames].sort()).toEqual(['Layout1', 'Model']);
      expect(doc.getCadObject(Number.parseInt(two.handle, 16))).toBeNull();
      expect(rest(doc)).toEqual(rest(readCadDocument(bytes)));
      expect(changedPassthrough(readCadDocument(bytes), doc)).toEqual(['BLOCK', 'ENDBLK']);
    },
  );

  it('deletes a layout and makes another in one save', () => {
    const bytes = drawing();
    const model = open(bytes);
    edit(model, (b) => {
      b.removeLayout(layout(model, 'Layout2').handle);
      // *Paper_Space0 goes in the same save, so the new sheet is *Paper_Space1.
      b.addLayout({
        name: 'Layout2',
        limits: layout(model, 'Layout1').limits!,
        plot: sheetPlot(model),
      });
    });
    const back = documentInit(saved(bytes, model, 'dwg'));
    expect(back.layouts!.map(comparable)).toEqual(model.layouts.map(comparable));
    const sheet = model.layouts.find((l) => l.name === 'Layout2')!;
    expect(back.tables!.blockRecords!.find((r) => r.handle === sheet.blockRecord)?.name).toBe(
      '*Paper_Space1',
    );
  });

  it('refuses what LAYOUT New and Delete do not do', () => {
    // AutoCAD makes another layout current before deleting the current one, which moves
    // *Paper_Space to that layout's block.
    expect(refused((b, m) => b.removeLayout(layout(m, 'Layout1').handle))).toEqual([
      expect.stringMatching(
        /layout Layout1 .*: the current layout \(on \*Paper_Space\) goes only once another is made current/,
      ),
    ]);
    // Every layout is set up for plotting.
    expect(refused((b) => b.addLayout({ name: 'Sheet' }))).toEqual([
      expect.stringMatching(/layout Sheet .*: a new layout needs its limits/),
      expect.stringMatching(/layout Sheet .*: a new layout needs its page setup/),
    ]);
    const full = (m: DocumentModel) => ({
      limits: layout(m, 'Layout1').limits!,
      plot: sheetPlot(m),
    });
    expect(refused((b, m) => b.addLayout({ name: 'layout1', ...full(m) }))).toEqual([
      expect.stringMatching(/layout layout1 .*: another layout is named layout1/),
    ]);
    expect(refused((b, m) => b.addLayout({ name: 'A|B', ...full(m) }))).toEqual([
      expect.stringMatching(/is not a valid layout name/),
    ]);
    expect(refused((b, m) => b.addLayout({ name: 'Sheet', tabOrder: 5, ...full(m) }))).toEqual([
      expect.stringMatching(/layout tabs: the layouts' tab orders are not 1 to 3/),
    ]);
    expect(
      refused((b, m) => {
        const sheet = b.addLayout({ name: 'Sheet', ...full(m) });
        b.updateBlock(sheet.blockRecord, { basePoint: { x: 5, y: 5 } });
      }),
    ).toEqual([expect.stringMatching(/a new layout's block has its base point at 0,0/)]);
    expect(
      refused(
        (b, m) => b.addLayout({ name: 'Sheet', ...full(m) }),
        drawing(ACadVersion.AC1014, 'dwg'),
      ),
    ).toEqual([expect.stringMatching(/AC1014 has no layouts \(R2000 added them\)/)]);
  });
});

describe('Making another layout current', () => {
  const recordName = (doc: CadDocument, h: string) =>
    (doc.getCadObject(Number.parseInt(h, 16)) as BlockRecord | null)?.name;
  const paperHeader = (m: Map<string, unknown> | ReadonlyMap<string, unknown>) =>
    Object.fromEntries(
      [...m].filter(([k]) => /^\$P(LIM|SLTSCALE|INSBASE|EXT|ELEVATION|UCS)/.test(k)),
    );

  it.each(SAVES)(
    'swaps *Paper_Space to the new current layout and the header to its state (%s %s)',
    (version, format) => {
      const bytes = drawing(version, format, { headerAgrees: true });
      const model = open(bytes);
      const [one, two] = [layout(model, 'Layout1'), layout(model, 'Layout2')];
      const was = documentInit(readCadDocument(bytes));
      edit(model, (b) => b.setCurrentLayout(two.handle));
      expect(model.header.get('$PLIMMAX')).toEqual(two.limits!.max);
      const doc = saved(bytes, model, format);
      // The sheet blocks keep their handles and swap names.
      expect([recordName(doc, two.blockRecord), recordName(doc, one.blockRecord)]).toEqual([
        '*Paper_Space',
        '*Paper_Space0',
      ]);
      expect(doc.paperSpace?.handle.toString(16).toUpperCase()).toBe(two.blockRecord);
      const back = documentInit(doc);
      expect(back.layouts!.map(comparable)).toEqual(model.layouts.map(comparable));
      expect(paperHeader(new Map(back.header))).toEqual(paperHeader(model.header));
      // Layout2's line is on its sheet, now the current one, as it was.
      expect(back.entities).toEqual(was.entities);
    },
  );

  it.each(SAVES)(
    'deletes the layout that was current once another is (%s %s)',
    (version, format) => {
      const bytes = drawing(version, format, { headerAgrees: true });
      const model = open(bytes);
      const [one, two] = [layout(model, 'Layout1'), layout(model, 'Layout2')];
      edit(model, (b) => {
        b.setCurrentLayout(two.handle);
        b.removeLayout(one.handle);
      });
      const doc = saved(bytes, model, format);
      const back = documentInit(doc);
      expect(back.layouts!.map(comparable)).toEqual(model.layouts.map(comparable));
      expect(back.layouts!.map((l) => l.name)).toEqual(['Model', 'Layout2']);
      expect(recordName(doc, two.blockRecord)).toBe('*Paper_Space');
      expect(doc.getCadObject(Number.parseInt(one.blockRecord, 16))).toBeNull();
      expect(doc.getCadObject(Number.parseInt(one.handle, 16))).toBeNull();
      expect(back.entities!.filter((e) => e.owner === two.blockRecord)).toHaveLength(1);
    },
  );

  // M10-30: a layout the same save adds made current (the `+` tab, LAYOUT New or Copy, then a
  // save on it). AutoCAD writes it as any current layout: its block is *Paper_Space, whose
  // entities DXF writes in ENTITIES, and the block that had the name takes the new block's.
  it.each(SAVES)('makes a layout the same save adds current (%s %s)', (version, format) => {
    const bytes = drawing(version, format, { headerAgrees: true });
    const model = open(bytes);
    const [one, two] = [layout(model, 'Layout1'), layout(model, 'Layout2')];
    let sheet!: Layout;
    edit(model, (b) => {
      sheet = b.addLayout({
        name: 'Sheet',
        limits: { min: { x: 0, y: 0 }, max: { x: 594, y: 420 } },
        plot: sheetPlot(model),
      });
      b.addEntity({
        owner: sheet.blockRecord,
        layer: model.tables.layers.keys().next().value!,
        geom: { kind: 'LINE', start: { x: 0, y: 0 }, end: { x: 594, y: 420 } },
      });
    });
    const made = model.tables.blockRecords.get(sheet.blockRecord)!.name;
    expect(made).toBe('*Paper_Space1');
    edit(model, (b) => b.setCurrentLayout(sheet.handle));
    expect(model.header.get('$PLIMMAX')).toEqual({ x: 594, y: 420 });
    const doc = saved(bytes, model, format);
    expect([
      recordName(doc, sheet.blockRecord),
      recordName(doc, one.blockRecord),
      recordName(doc, two.blockRecord),
    ]).toEqual(['*Paper_Space', made, '*Paper_Space0']);
    expect(doc.paperSpace?.handle.toString(16).toUpperCase()).toBe(sheet.blockRecord);
    expect(doc.layouts!.get('Sheet')!.associatedBlock).toBe(doc.paperSpace);
    const back = documentInit(doc);
    expect(back.layouts!.map(comparable)).toEqual(model.layouts.map(comparable));
    expect(paperHeader(new Map(back.header))).toEqual(paperHeader(model.header));
    // The line drawn on the new sheet is on it, now *Paper_Space; Layout2's stays on its own.
    const on = (h: string) => back.entities!.filter((e) => e.owner === h).map((e) => e.geom);
    expect(on(sheet.blockRecord)).toEqual([
      { kind: 'LINE', start: { x: 0, y: 0 }, end: { x: 594, y: 420 } },
    ]);
    expect(on(two.blockRecord)).toHaveLength(1);
    // And it reopens as it was saved: a further save with nothing changed is the same.
    const again = DocumentModel.create(back);
    expect(again.tables.blockRecords.get(sheet.blockRecord)?.name).toBe('*Paper_Space');
  });

  it.each(SAVES)(
    'deletes the layout that was current once a layout the same save adds is (%s %s)',
    (version, format) => {
      const bytes = drawing(version, format, { headerAgrees: true });
      const model = open(bytes);
      const one = layout(model, 'Layout1');
      let sheet!: Layout;
      edit(model, (b) => {
        sheet = b.addLayout({
          name: 'Sheet',
          limits: one.limits!,
          plot: sheetPlot(model),
        });
        b.setCurrentLayout(sheet.handle);
        b.removeLayout(one.handle);
      });
      const doc = saved(bytes, model, format);
      const back = documentInit(doc);
      expect(back.layouts!.map(comparable)).toEqual(model.layouts.map(comparable));
      expect(back.layouts!.map((l) => l.name)).toEqual(['Model', 'Layout2', 'Sheet']);
      expect(recordName(doc, sheet.blockRecord)).toBe('*Paper_Space');
      expect(doc.getCadObject(Number.parseInt(one.blockRecord, 16))).toBeNull();
      expect(doc.getCadObject(Number.parseInt(one.handle, 16))).toBeNull();
    },
  );

  it('writes a layout whose space changes', () => {
    const bytes = drawing();
    const model = open(bytes);
    const two = layout(model, 'Layout2');
    const space = {
      ...two.space!,
      insertionBase: { x: 5, y: 6, z: 0 },
      extents: { min: { x: 1, y: 2, z: 0 }, max: { x: 300, y: 200, z: 0 } },
    };
    edit(model, (b) => b.updateLayout(two.handle, { space }));
    expect(
      layout(open(exportDocument(readCadDocument(bytes), model, { format: 'dxf' })), 'Layout2')
        .space,
    ).toEqual(space);
  });

  it('refuses a switch the header or the blocks do not follow', () => {
    const agreeing = drawing(ACadVersion.AC1032, 'dxf', { headerAgrees: true });
    // The header stated Layout1's limits, so it must state Layout2's.
    expect(
      refused((b, m) => {
        b.setCurrentLayout(layout(m, 'Layout2').handle);
        b.setHeader('$PLIMMAX', layout(m, 'Layout1').limits!.max);
      }, agreeing),
    ).toEqual([
      expect.stringMatching(
        /layout Layout2 .*: made current, \$PLIMMAX states the current layout's; set it to Layout2's/,
      ),
    ]);
    // Values a space cannot have.
    expect(
      refused((b, m) => {
        const two = layout(m, 'Layout2');
        b.updateLayout(two.handle, { space: { ...two.space!, elevation: Number.NaN } });
      }),
    ).toEqual([expect.stringMatching(/layout Layout2 .*: space: each value is a number/)]);
  });
});

// M10-29: a save records the tab shown (`savedTabChange`, which the app adds to what it saves):
// TILEMODE, and the layout shown made the current one, so the drawing reopens there as AutoCAD's
// does (M10-28 opens TILEMODE 0 on the layout *Paper_Space holds).
describe('A save records the tab shown', () => {
  /** The tab a drawing opens on (the app's `savedSpace`). */
  function opensOn(doc: CadDocument): string {
    const init = documentInit(doc);
    const tile = new Map(init.header ?? []).get('$TILEMODE');
    if (tile !== false && tile !== 0) return 'Model';
    const paper = init.tables!.blockRecords!.find((r) => r.name.toUpperCase() === '*PAPER_SPACE');
    return init.layouts!.find((l) => l.blockRecord === paper?.handle)!.name;
  }

  /** `bytes` saved with `name`'s tab shown, as written and read again. */
  function savedOn(bytes: Uint8Array, name: string): Uint8Array {
    const model = open(bytes);
    model.apply(savedTabChange(model, layout(model, name).blockRecord));
    return exportDocument(readCadDocument(bytes), model, { format: 'dxf' });
  }

  it('reopens on the tab it was saved on', () => {
    const bytes = drawing(ACadVersion.AC1032, 'dxf', { headerAgrees: true });
    expect(opensOn(readCadDocument(bytes))).toBe('Model');
    const two = savedOn(bytes, 'Layout2');
    expect(opensOn(readCadDocument(two))).toBe('Layout2');
    expect(opensOn(readCadDocument(savedOn(bytes, 'Layout1')))).toBe('Layout1');
    // Saved again from Model, and from Layout1, which takes *Paper_Space back.
    expect(opensOn(readCadDocument(savedOn(two, 'Model')))).toBe('Model');
    const one = readCadDocument(savedOn(two, 'Layout1'));
    expect(opensOn(one)).toBe('Layout1');
    // Layout2's line stays on its sheet through both swaps.
    const back = documentInit(one);
    const sheet2 = back.layouts!.find((l) => l.name === 'Layout2')!.blockRecord;
    expect(back.entities!.filter((e) => e.owner === sheet2)).toHaveLength(1);
  });

  it('reopens on a layout added since the drawing opened (M10-30)', () => {
    const bytes = drawing(ACadVersion.AC1032, 'dxf', { headerAgrees: true });
    const model = open(bytes);
    let sheet!: Layout;
    edit(model, (b) => {
      sheet = b.addLayout({
        name: 'Layout3',
        limits: layout(model, 'Layout1').limits!,
        plot: sheetPlot(model),
      });
    });
    model.apply(savedTabChange(model, sheet.blockRecord));
    const doc = readCadDocument(exportDocument(readCadDocument(bytes), model, { format: 'dxf' }));
    expect(opensOn(doc)).toBe('Layout3');
  });

  it('changes nothing when the tab shown is the one the drawing was saved on', () => {
    const bytes = drawing(ACadVersion.AC1032, 'dxf', { headerAgrees: true });
    const model = open(bytes);
    expect(isEmptyChangeSet(savedTabChange(model, layout(model, 'Model').blockRecord))).toBe(true);
    const two = open(savedOn(bytes, 'Layout2'));
    expect(isEmptyChangeSet(savedTabChange(two, layout(two, 'Layout2').blockRecord))).toBe(true);
  });

  it('writes the extents measured of model space and the layout current after it (M11-03)', () => {
    // B-004: the app measures each space for a save. A layout made current brings its own
    // extents into the header, which the save checks against its LAYOUT: both are the measure.
    // The header states Layout1's extents, as AutoCAD keeps the current layout's there.
    const agreeing = readCadDocument(drawing(ACadVersion.AC1032, 'dxf', { headerAgrees: true }));
    const one = agreeing.layouts!.get('Layout1')!;
    agreeing.header!.paperSpaceExtMin = new XYZ(one.minExtents.x, one.minExtents.y, 0);
    agreeing.header!.paperSpaceExtMax = new XYZ(one.maxExtents.x, one.maxExtents.y, 0);
    const bytes = writeCadDocument(agreeing, { format: 'dxf' });
    const box = (n: number) => ({ minX: -n, minY: -n / 2, maxX: 10 * n, maxY: 5 * n });
    for (const [name, n] of [
      ['Model', 1],
      ['Layout1', 2],
      ['Layout2', 3],
    ] as const) {
      const model = open(bytes);
      const extents = Object.fromEntries(
        ['Model', 'Layout1', 'Layout2'].map((l, i) => [layout(model, l).blockRecord, box(i + 1)]),
      );
      model.apply(savedTabChange(model, layout(model, name).blockRecord, extents));
      const doc = readCadDocument(exportDocument(readCadDocument(bytes), model, { format: 'dxf' }));
      const corner = (p: { x: number; y: number; z: number }) => [p.x, p.y, p.z];
      expect(corner(doc.header!.modelSpaceExtMin)).toEqual([-1, -0.5, 0]);
      expect(corner(doc.header!.modelSpaceExtMax)).toEqual([10, 5, 0]);
      // On Model the current layout stays Layout1.
      const paper = name === 'Model' ? 2 : n;
      expect(corner(doc.header!.paperSpaceExtMin)).toEqual([-paper, -paper / 2, 0]);
      expect(corner(doc.header!.paperSpaceExtMax)).toEqual([10 * paper, 5 * paper, 0]);
    }
  });

  it('reopens on a layout that names a UCS, which goes with it (M10-31)', () => {
    const bytes = withNamedUcs();
    const two = readCadDocument(savedOn(bytes, 'Layout2'));
    expect(opensOn(two)).toBe('Layout2');
    expect(two.header!.paperSpaceUcs.name).toBe('TOP');
    // And back on Layout1, whose UCS the save on Layout2 kept in its LAYOUT.
    const one = readCadDocument(savedOn(writeCadDocument(two, { format: 'dxf' }), 'Layout1'));
    expect(opensOn(one)).toBe('Layout1');
    expect([one.header!.paperSpaceUcs.name, one.header!.paperSpaceUcsBase.name]).toEqual([
      'FRONT',
      '',
    ]);
  });
});

// M10-31: a LAYOUT's DXF 345 and 346 are the UCS records of its named UCS and of that UCS's base,
// which `$PUCSNAME` and `$PUCSBASE` name while it is the current layout. Making another layout
// current moves them as AutoCAD does: the layout that was current keeps the header's in its
// LAYOUT, and the header names the new current layout's ('' for none).
describe('A named paper-space UCS', () => {
  const DXF_SAVES = SAVES.filter(([, format]) => format === 'dxf');
  const ucsHandle = (model: DocumentModel, name: string) =>
    [...model.tables.ucs.values()].find((u) => u.name === name)!.handle;

  it('maps DXF 345 and 346 to the layouts', () => {
    const model = open(withNamedUcs());
    expect(layout(model, 'Layout1').namedUcs).toBe(ucsHandle(model, 'FRONT'));
    expect(layout(model, 'Layout1')).not.toHaveProperty('baseUcs');
    expect(layout(model, 'Layout2')).toMatchObject({
      namedUcs: ucsHandle(model, 'TOP'),
      baseUcs: ucsHandle(model, 'BASE'),
    });
    expect(layout(model, 'Model')).not.toHaveProperty('namedUcs');
  });

  it.each(DXF_SAVES)(
    'carries the named UCS to the layout made current (%s %s)',
    (version, format) => {
      const bytes = withNamedUcs(version, format);
      const model = open(bytes);
      edit(model, (b) => b.setCurrentLayout(layout(model, 'Layout2').handle));
      expect(model.header.get('$PUCSNAME')).toBe('TOP');
      const doc = saved(bytes, model, format);
      expect([doc.header!.paperSpaceUcs.name, doc.header!.paperSpaceUcsBase.name]).toEqual([
        'TOP',
        'BASE',
      ]);
      const [one, two] = [doc.layouts!.get('Layout1')!, doc.layouts!.get('Layout2')!];
      expect([one.ucs?.name, one.baseUCS ?? null]).toEqual(['FRONT', null]);
      expect([two.ucs?.name, two.baseUCS?.name]).toEqual(['TOP', 'BASE']);
      expect(one.ucs).toBe(doc.uCSs!.get('FRONT'));
      const back = documentInit(doc);
      expect(back.layouts!.map(comparable)).toEqual(model.layouts.map(comparable));
      expect(new Map(back.header).get('$PUCSNAME')).toBe('TOP');
    },
  );

  it('carries it from a layout to one without, which leaves the header naming none', () => {
    const bytes = withNamedUcs();
    const model = open(bytes);
    // Layout2 current first (as the file is saved), then Layout1 again: its UCS comes back.
    edit(model, (b) => b.setCurrentLayout(layout(model, 'Layout2').handle));
    const two = exportDocument(readCadDocument(bytes), model, { format: 'dxf' });
    const reopened = open(two);
    edit(reopened, (b) => b.setCurrentLayout(layout(reopened, 'Layout1').handle));
    const doc = saved(two, reopened, 'dxf');
    expect([doc.header!.paperSpaceUcs.name, doc.header!.paperSpaceUcsBase.name]).toEqual([
      'FRONT',
      '',
    ]);
    const text = new TextDecoder().decode(
      exportDocument(readCadDocument(two), reopened, { format: 'dxf' }),
    );
    expect(text).toMatch(/\$PUCSNAME\r?\n *2\r?\nFRONT\r?\n/);
    expect(text).toMatch(/\$PUCSBASE\r?\n *2\r?\n\r?\n/);
  });

  it("refuses a switch whose header does not name the new layout's UCS", () => {
    expect(
      refused((b, m) => {
        b.setCurrentLayout(layout(m, 'Layout2').handle);
        b.setHeader('$PUCSNAME', 'FRONT');
      }, withNamedUcs()),
    ).toEqual([
      expect.stringMatching(
        /layout Layout2 .*: made current, \$PUCSNAME names the current layout's UCS; set it to Layout2's/,
      ),
    ]);
  });

  it('refuses removing a UCS record a layout names', () => {
    expect(
      refused((b, m) => b.removeTableRecord('ucs', ucsHandle(m, 'TOP')), withNamedUcs()),
    ).toEqual([expect.stringMatching(/UCS TOP .*: LAYOUT .* refers to it/)]);
  });

  it('refuses a layout naming no UCS record, and a DWG save carrying one', () => {
    expect(
      refused((b, m) => b.updateLayout(layout(m, 'Layout2').handle, { namedUcs: '7FFF' })),
    ).toEqual([expect.stringMatching(/layout Layout2 .*: namedUcs: 7FFF is no UCS record/)]);
    const dwg = withNamedUcs(ACadVersion.AC1018, 'dwg');
    const model = open(dwg);
    edit(model, (b) => b.setCurrentLayout(layout(model, 'Layout2').handle));
    expect(refusal(() => exportDocument(readCadDocument(dwg), model, { format: 'dwg' }))).toEqual([
      expect.stringMatching(/made current, a DWG save does not carry its named UCS/),
    ]);
  });
});
