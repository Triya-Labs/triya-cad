// M5-10: the bundled drawing templates (assets/templates, written by
// scripts/templates/build-templates.py; UI_SPEC.md §9, DEC-024, DEC-074, DEC-109). Each opens in
// acad-ts and in Triya with what §9 lists: the layers, the drafting linetypes from the bundled
// .lin files, the text styles drawn by bundled fonts, the dimension styles, AutoCAD's two layouts
// Layout1 and Layout2 (M10-22: each a plain A3 or Tabloid sheet with one viewport, no border),
// the sheet sizes as named page setups, and the title block and revision table as blocks to
// insert. Each round-trips with no structural difference, and CI's ezdxf audit reads the
// template as bundled (kind `template`) and a new drawing made from it, drawn in, its title
// block inserted on Layout1 and filled in, and saved (kind `new`; audit.py `FIXTURE_SAVES`).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  EngineSession,
  PromptBus,
  builtinCommands,
  modelSpaceOf,
  namedPageSetups,
  type DocumentModel,
  type InsertGeometry,
  type ViewportGeometry,
} from '@triya/engine';
import { ACadVersion } from '@node-projects/acad-ts';
import { openDocument, readCadDocument } from '@triya/io';
import { SHX_EQUIVALENTS } from '@triya/text';
import { describe, expect, it } from 'vitest';
import { saveAc1032Dxf, writeAuditSave } from '../dxf-audit/saves';
import { roundTrip } from '../roundtrip/roundtrip';

const root = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
const bytesOf = (path: string) => new Uint8Array(readFileSync(root(path)));

interface Expected {
  readonly path: string;
  readonly lin: string;
  readonly insunits: number;
  readonly measurement: number;
  /** Layout1's and Layout2's sheet: its media name, width and height in paper units. */
  readonly sheet: readonly [string, number, number];
  /** The named page setups: name, media name, width, height in paper units. */
  readonly pageSetups: readonly (readonly [string, string, number, number])[];
  readonly paperUnits: 'mm' | 'inches';
  readonly dimstyles: readonly (readonly [string, number])[];
  readonly dimtxt: number;
  /** Model space's grid limits, $LIMMAX. */
  readonly limits: readonly [number, number];
}

const TEMPLATES: readonly Expected[] = [
  {
    path: 'assets/templates/triya-iso.dxf',
    lin: 'assets/linetypes/triya-drafting-iso.lin',
    insunits: 4,
    measurement: 1,
    sheet: ['ISO_full_bleed_A3_(420.00_x_297.00_MM)', 420, 297],
    pageSetups: [
      ['ISO A4', 'ISO_full_bleed_A4_(297.00_x_210.00_MM)', 297, 210],
      ['ISO A3', 'ISO_full_bleed_A3_(420.00_x_297.00_MM)', 420, 297],
      ['ISO A2', 'ISO_full_bleed_A2_(594.00_x_420.00_MM)', 594, 420],
      ['ISO A1', 'ISO_full_bleed_A1_(841.00_x_594.00_MM)', 841, 594],
      ['ISO A0', 'ISO_full_bleed_A0_(1189.00_x_841.00_MM)', 1189, 841],
    ],
    paperUnits: 'mm',
    dimstyles: [
      ['ISO-25', 1],
      ['ISO-25-5', 5],
      ['ISO-25-10', 10],
      ['ISO-25-20', 20],
      ['ISO-25-50', 50],
    ],
    dimtxt: 2.5,
    limits: [420, 297],
  },
  {
    path: 'assets/templates/triya-ansi.dxf',
    lin: 'assets/linetypes/triya-drafting.lin',
    insunits: 1,
    measurement: 0,
    // Tabloid, ANSI B.
    sheet: ['ANSI_full_bleed_B_(17.00_x_11.00_Inches)', 17, 11],
    pageSetups: [
      ['ANSI A', 'ANSI_full_bleed_A_(11.00_x_8.50_Inches)', 11, 8.5],
      ['ANSI B', 'ANSI_full_bleed_B_(17.00_x_11.00_Inches)', 17, 11],
      ['ANSI C', 'ANSI_full_bleed_C_(22.00_x_17.00_Inches)', 22, 17],
      ['ANSI D', 'ANSI_full_bleed_D_(34.00_x_22.00_Inches)', 34, 22],
      ['ANSI E', 'ANSI_full_bleed_E_(44.00_x_34.00_Inches)', 44, 34],
    ],
    paperUnits: 'inches',
    dimstyles: [
      ['ANSI-DEC', 1],
      ['ANSI-DEC-2', 2],
      ['ANSI-DEC-4', 4],
      ['ANSI-DEC-8', 8],
      ['ANSI-DEC-16', 16],
    ],
    dimtxt: 0.125,
    limits: [12, 9],
  },
];

/** UI_SPEC.md §9's layers: colour, linetype, lineweight (1/100 mm, -3 default), plotted. */
const LAYERS: readonly (readonly [string, number, string, number, boolean])[] = [
  ['0', 7, 'CONTINUOUS', -3, true],
  ['Defpoints', 7, 'CONTINUOUS', -3, false],
  ['CENTER', 1, 'CENTER2', -3, true],
  ['HIDDEN', 2, 'HIDDEN2', -3, true],
  ['DIMENSIONS', 3, 'CONTINUOUS', -3, true],
  ['TEXT', 7, 'CONTINUOUS', -3, true],
  ['HATCH', 8, 'CONTINUOUS', -3, true],
  ['TITLE', 7, 'CONTINUOUS', 50, true],
  ['VIEWPORT', 7, 'CONTINUOUS', -3, false],
  ['NOTES', 7, 'CONTINUOUS', -3, true],
  ['REVISION', 6, 'CONTINUOUS', -3, true],
];

const TITLE_TAGS = [
  'PROJECT',
  'CLIENT',
  'TITLE',
  'DRAWN',
  'CHECKED',
  'APPROVED',
  'DATE',
  'DWGNO',
  'REV',
  'SCALE',
  'SHEET',
];
const REVISION_TAGS = [1, 2, 3, 4].flatMap((n) => ['REV', 'DESC', 'DATE', 'BY'].map((c) => c + n));

/** The dashes and gaps of each linetype of a .lin file. */
function linPatterns(text: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (!line.startsWith('*')) return;
    const name = line.slice(1).split(',')[0]!.toUpperCase();
    out.set(name, lines[i + 1]!.split(',').slice(1).map(Number));
  });
  return out;
}

const modelOf = (bytes: Uint8Array): DocumentModel =>
  new EngineSession(openDocument(readCadDocument(bytes)).init).model;

const inserts = (model: DocumentModel, block: string) =>
  model
    .blockEntities(block)
    .map((id) => model.entity(id)!)
    .filter((e) => e.geom.kind === 'INSERT')
    .map((e) => ({ layer: e.layer, geom: e.geom as InsertGeometry }));

const recordName = (model: DocumentModel, handle: string) =>
  model.tables.blockRecords.get(handle)?.name;

describe.each(TEMPLATES)('the bundled template $path (M5-10)', (t) => {
  const bytes = bytesOf(t.path);

  it('is an AC1032 DXF in the template’s units', () => {
    const doc = readCadDocument(bytes);
    expect(doc.header?.version).toBe(ACadVersion.AC1032);
    const model = modelOf(bytes);
    expect(model.header.get('$INSUNITS')).toBe(t.insunits);
    expect(model.header.get('$MEASUREMENT')).toBe(t.measurement);
    expect(model.header.get('$DIMSTYLE')).toBe(t.dimstyles[0]![0]);
    expect(model.header.get('$DIMTXT')).toBe(t.dimtxt);
    expect(model.header.get('$CLAYER')).toBe('0');
    const limmax = model.header.get('$LIMMAX') as { x: number; y: number };
    expect([limmax.x, limmax.y]).toEqual(t.limits);
  });

  it('has UI_SPEC §9’s layers, and the drafting linetypes of the bundled .lin file', () => {
    const model = modelOf(bytes);
    const linetypes = [...model.tables.linetypes.values()];
    const linetypeName = (h: string) => linetypes.find((l) => l.handle === h)?.name.toUpperCase();
    const layers = [...model.tables.layers.values()].map((l) => [
      l.name,
      l.color.kind === 'aci' ? l.color.index : l.color,
      linetypeName(l.linetype),
      l.lineweight === 'Default' ? -3 : l.lineweight,
      l.plot,
    ]);
    expect(layers).toEqual(LAYERS);

    const lin = linPatterns(readFileSync(root(t.lin), 'utf8'));
    for (const name of ['CENTER2', 'HIDDEN2']) {
      const lt = linetypes.find((l) => l.name === name)!;
      expect(lt.elements.map((e) => e.length)).toEqual(lin.get(name));
    }
  });

  it('has text styles every one of which a bundled font draws, and its dimension styles', () => {
    const model = modelOf(bytes);
    const styles = [...model.tables.textStyles.values()].map((s) => [s.name, s.font]);
    expect(styles).toEqual([
      ['Standard', 'simplex.shx'],
      ['ROMANS', 'romans.shx'],
      ['ISOCP', 'isocp.shx'],
      ['Arial', 'arial.ttf'],
    ]);
    for (const [, font] of styles.slice(0, 3))
      expect(SHX_EQUIVALENTS[font!.replace(/\.shx$/, '')]).toBe('oet-simplex');

    const dims = [...model.tables.dimStyles.values()];
    for (const [name, scale] of t.dimstyles) {
      const d = dims.find((s) => s.name === name);
      expect(d, name).toBeDefined();
      expect(d!.vars.DIMSCALE).toBe(scale);
      expect(d!.vars.DIMTXT).toBe(t.dimtxt);
    }
  });

  it('has AutoCAD’s Layout1 and Layout2: a plain sheet with one viewport, no border (M10-22)', () => {
    const model = modelOf(bytes);
    const sheets = model.layouts.filter((l) => l.name !== 'Model');
    expect(sheets.map((l) => l.name)).toEqual(['Layout1', 'Layout2']);
    const k = t.paperUnits === 'mm' ? 1 : 25.4;
    const [media, w, h] = t.sheet;
    for (const layout of sheets) {
      const plot = layout.plot!;
      expect(plot.paperSize).toBe(media);
      expect(plot.paperUnits).toBe(t.paperUnits === 'mm' ? 'millimeters' : 'inches');
      expect(plot.paperWidth / k).toBeCloseTo(w, 6);
      expect(plot.paperHeight / k).toBeCloseTo(h, 6);
      expect(plot.styleSheet).toBe('monochrome.ctb');

      // Nothing on the sheet but one floating viewport on VIEWPORT (beside the layout's own
      // paper-space viewport, AutoCAD's number 1): no border, no title block.
      const geoms = model.blockEntities(layout.blockRecord).map((id) => model.entity(id)!);
      const floating = geoms.filter((e) => e.geom.kind === 'VIEWPORT' && e.geom.id !== 1);
      expect(floating, layout.name).toHaveLength(1);
      expect(model.tables.layers.get(floating[0]!.layer)?.name).toBe('VIEWPORT');
      expect(
        geoms.filter((e) => e.geom.kind !== 'VIEWPORT').map((e) => e.geom.kind),
        layout.name,
      ).toEqual([]);
      // Inside the sheet, at 1:1.
      const vp = floating[0]!.geom as ViewportGeometry;
      expect(vp.center.x - vp.width / 2).toBeGreaterThan(0);
      expect(vp.center.y - vp.height / 2).toBeGreaterThan(0);
      expect(vp.center.x + vp.width / 2).toBeLessThan(w);
      expect(vp.center.y + vp.height / 2).toBeLessThan(h);
      expect(vp.viewHeight).toBeCloseTo(vp.height, 9);
    }
  });

  it('keeps the sheet sizes as named page setups, Layout1 and Layout2 on one of them', () => {
    const model = modelOf(bytes);
    const k = t.paperUnits === 'mm' ? 1 : 25.4;
    const setups = namedPageSetups(model, 'layout').map((p) => [
      p.name,
      p.plot.paperSize,
      +(p.plot.paperWidth / k).toFixed(6),
      +(p.plot.paperHeight / k).toFixed(6),
    ]);
    // namedPageSetups lists them by name.
    expect(setups).toEqual([...t.pageSetups].sort((a, b) => a[0].localeCompare(b[0])));
    const applied = t.pageSetups.find(([, m]) => m === t.sheet[0])![0];
    for (const layout of model.layouts.filter((l) => l.name !== 'Model'))
      expect(layout.plot!.pageSetupName).toBe(applied);
  });

  it('has the title block and revision table as blocks to insert, with their attributes', () => {
    const model = modelOf(bytes);
    const attdefs = (name: string) => {
      const block = [...model.blocks.values()].find((b) => b.name === name);
      expect(block, name).toBeDefined();
      return model
        .blockEntities(block!.handle)
        .map((id) => model.entity(id)!.geom)
        .filter((g) => g.kind === 'ATTDEF')
        .map((g) => g.tag);
    };
    expect(attdefs('TRIYA-TITLE-BLOCK')).toEqual(TITLE_TAGS);
    expect(attdefs('TRIYA-REVISION-TABLE')).toEqual(REVISION_TAGS);
    // Not inserted anywhere.
    for (const layout of model.layouts)
      expect(inserts(model, layout.blockRecord), layout.name).toEqual([]);
  });

  it('round-trips with no structural difference', () => {
    const r = roundTrip(bytes);
    expect(r.error).toBeUndefined();
    expect(r.summary?.total ?? 0).toBe(0);
    expect(r.status).toBe('clean');
  });

  it('makes a new drawing that is drawn in, has its title block filled in and saves', async () => {
    writeAuditSave(t.path, 'template', () => bytes);
    const model = modelOf(bytes);
    const bus = new PromptBus({
      model,
      registry: builtinCommands(),
      view: { request: () => Promise.resolve({ ok: false, message: '' }) },
    });
    await bus.script(['LINE', '0,0', '100,50', '']);
    await bus.script(['CLAYER', 'CENTER']);
    await bus.script(['CIRCLE', '50,25', '10']);
    // The title block inserted on Layout1's sheet, its TITLE filled in.
    const first = model.layouts.find((l) => l.name === 'Layout1')!;
    const corner = `${t.sheet[1] - (t.paperUnits === 'mm' ? 10 : 0.5)},${t.paperUnits === 'mm' ? 10 : 0.5}`;
    const paper = new PromptBus({
      model,
      registry: builtinCommands(),
      view: { request: () => Promise.resolve({ ok: false, message: '' }) },
      space: () => first.blockRecord,
    });
    await paper.script([
      '-INSERT',
      'TRIYA-TITLE-BLOCK',
      corner,
      '1',
      '',
      '0',
      ...TITLE_TAGS.map(() => ''),
    ]);
    expect(paper.command).toBeUndefined();
    const title = model.blockEntities(first.blockRecord).find((id) => {
      const g = model.entity(id)!.geom;
      return g.kind === 'INSERT' && recordName(model, g.block) === 'TRIYA-TITLE-BLOCK';
    })!;
    expect(title).toBeDefined();
    const { ChangeSetBuilder } = await import('@triya/engine');
    const b = new ChangeSetBuilder(model);
    const geom = model.entity(title)!.geom as InsertGeometry;
    b.updateEntity(title, {
      geom: {
        ...geom,
        attributes: geom.attributes.map((a) =>
          a.tag === 'TITLE' ? { ...a, value: 'BRACKET ASSEMBLY' } : a,
        ),
      },
    });
    model.apply(b.build());
    expect(bus.command).toBeUndefined();

    const out = saveAc1032Dxf(readCadDocument(bytes), model);
    writeAuditSave(t.path, 'new', () => out);
    const back = modelOf(out);
    const drawn = back.blockEntities(modelSpaceOf(back)).map((id) => back.entity(id)!);
    expect(drawn.map((e) => e.geom.kind)).toEqual(['LINE', 'CIRCLE']);
    const layer = back.tables.layers.get(drawn[1]!.layer)!;
    expect(layer.name).toBe('CENTER');
    const backFirst = back.layouts.find((l) => l.name === 'Layout1')!;
    const filled = inserts(back, backFirst.blockRecord).find(
      (r) => recordName(back, r.geom.block) === 'TRIYA-TITLE-BLOCK',
    )!;
    expect(filled.geom.attributes.find((a) => a.tag === 'TITLE')!.value).toBe('BRACKET ASSEMBLY');
  });
});

/** The drawings "Open with no template - Imperial / Metric" opens (M5-10 part 2). */
const BLANKS = [
  {
    path: 'assets/templates/no-template-imperial.dxf',
    insunits: 1,
    measurement: 0,
    limits: [12, 9],
    dimstyle: 'Standard',
    dimtxt: 0.18,
    paperUnits: 'inches',
    paper: [11, 8.5],
  },
  {
    path: 'assets/templates/no-template-metric.dxf',
    insunits: 4,
    measurement: 1,
    limits: [420, 297],
    dimstyle: 'ISO-25',
    dimtxt: 2.5,
    paperUnits: 'millimeters',
    paper: [297, 210],
  },
] as const;

describe.each(BLANKS)('the drawing with no template $path (M5-10 part 2)', (t) => {
  const bytes = bytesOf(t.path);

  it('is an AC1032 DXF set up with the units’ defaults and nothing else', () => {
    expect(readCadDocument(bytes).header?.version).toBe(ACadVersion.AC1032);
    const model = modelOf(bytes);
    expect(model.header.get('$INSUNITS')).toBe(t.insunits);
    expect(model.header.get('$MEASUREMENT')).toBe(t.measurement);
    const limmax = model.header.get('$LIMMAX') as { x: number; y: number };
    expect([limmax.x, limmax.y]).toEqual(t.limits);
    expect(model.header.get('$DIMSTYLE')).toBe(t.dimstyle);
    expect(model.header.get('$DIMTXT')).toBe(t.dimtxt);
    expect(model.header.get('$CLAYER')).toBe('0');
    // No drafting layers, linetypes, text styles or blocks of a template.
    expect([...model.tables.layers.values()].map((l) => l.name)).toEqual(['0', 'Defpoints']);
    expect([...model.tables.linetypes.values()].map((l) => l.name.toUpperCase())).toEqual([
      'BYBLOCK',
      'BYLAYER',
      'CONTINUOUS',
    ]);
    const styles = [...model.tables.textStyles.values()].map((s) => [s.name, s.font]);
    expect(styles).toEqual([['Standard', 'txt']]);
    expect(SHX_EQUIVALENTS['txt']).toBe('oet-simplex');
    const standard = [...model.tables.dimStyles.values()].find((s) => s.name === t.dimstyle)!;
    expect(standard.vars.DIMTXT).toBe(t.dimtxt);
    expect(model.blockEntities(modelSpaceOf(model))).toEqual([]);
  });

  it('has the layouts Layout1 and Layout2 on the units’ default sheet', () => {
    const model = modelOf(bytes);
    const sheets = model.layouts.filter((l) => l.name !== 'Model');
    expect(sheets.map((l) => l.name)).toEqual(['Layout1', 'Layout2']);
    const k = t.paperUnits === 'millimeters' ? 1 : 25.4;
    for (const layout of sheets) {
      expect(layout.plot!.paperUnits).toBe(t.paperUnits);
      expect(layout.plot!.paperWidth / k).toBeCloseTo(t.paper[0], 6);
      expect(layout.plot!.paperHeight / k).toBeCloseTo(t.paper[1], 6);
    }
  });

  it('round-trips with no structural difference', () => {
    const r = roundTrip(bytes);
    expect(r.error).toBeUndefined();
    expect(r.summary?.total ?? 0).toBe(0);
    expect(r.status).toBe('clean');
  });

  it('makes a new drawing that is drawn in and saves', async () => {
    writeAuditSave(t.path, 'template', () => bytes);
    const model = modelOf(bytes);
    const bus = new PromptBus({
      model,
      registry: builtinCommands(),
      view: { request: () => Promise.resolve({ ok: false, message: '' }) },
    });
    await bus.script(['LINE', '0,0', '10,5', '']);
    await bus.script(['CIRCLE', '5,2.5', '1']);
    expect(bus.command).toBeUndefined();

    const out = saveAc1032Dxf(readCadDocument(bytes), model);
    writeAuditSave(t.path, 'new', () => out);
    const back = modelOf(out);
    const drawn = back.blockEntities(modelSpaceOf(back)).map((id) => back.entity(id)!);
    expect(drawn.map((e) => e.geom.kind)).toEqual(['LINE', 'CIRCLE']);
    expect(back.header.get('$INSUNITS')).toBe(t.insunits);
  });
});
