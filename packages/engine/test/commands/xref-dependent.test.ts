// M11-04 (bug register G-001, G-002, G-005): what an xref brings in is the xref's, read-only
// (PRD FR-B4), so the drawing never makes it its own by accident and stays saveable.
//
// - G-001: an xref-dependent layer (`PLAN|A-WALL`) cannot be made current, by -LAYER Set or Make,
//   CLAYER, the Properties palette with nothing selected or the ribbon's Layer list, as LAYMCUR
//   and the Layer Properties Manager already refuse ("Cannot set an xref-dependent layer
//   current."); objects cannot be moved onto one either. The other record-naming variables
//   (CELTYPE, TEXTSTYLE, DIMSTYLE, DIMLTYPE...) refuse an xref-dependent record too.
// - G-002: the Insert dialog and -INSERT offer the drawing's own named blocks only: an xref's
//   blocks (`PLAN|LOGO`, `PLAN|*D1`) are inserted after XBIND binds them (AutoCAD 2024 Help,
//   "XBIND (Command)").
// - G-005: a zero scale typed at -INSERT's insertion point prompt (Scale, X, Y, Z) says "Value
//   must be nonzero." and asks again, as the scale prompts after the point already do.
import { describe, expect, it } from 'vitest';
import {
  ChangeSetBuilder,
  DocumentModel,
  PromptBus,
  applyCurrentEdit,
  applyPropertyEdit,
  builtinCommands,
  propertySheet,
  ribbonProperties,
  xrefLoadChange,
  type BusEvent,
  type DocumentInit,
  type Entity,
  type PropertyEdit,
} from '../../src/index';
import { blockRecord, entityInit, layer, lineGeom, linetype, sampleInit } from '../model/fixtures';
import { insertableBlocks } from '../../src/edit/blocks';
import { host } from './edit-harness';

const XREF = '30';
const BLOCK = '40';

/** The xref's drawing: layers 0 and A-WALL, linetype DASHED, block LOGO and a dimension's *D1. */
function planInit(): DocumentInit {
  return {
    meta: { sourceVersion: 'AC1032', codePage: 'ANSI_1252', insUnits: 4, measurement: 'metric' },
    handSeed: '60',
    tables: {
      layers: [layer('10', '0'), layer('11', 'A-WALL')],
      linetypes: [linetype('14', 'Continuous'), linetype('15', 'DASHED')],
      blockRecords: [
        blockRecord('1F', '*Model_Space'),
        blockRecord('1B', '*Paper_Space'),
        blockRecord('20', 'LOGO'),
        { ...blockRecord('21', '*D1'), flags: 1 },
      ],
    },
    blocks: [
      { handle: '1F', name: '*Model_Space', basePoint: { x: 0, y: 0 } },
      { handle: '1B', name: '*Paper_Space', basePoint: { x: 0, y: 0 } },
      { handle: '20', name: 'LOGO', basePoint: { x: 0, y: 0 } },
      { handle: '21', name: '*D1', basePoint: { x: 0, y: 0 } },
    ],
    entities: [
      entityInit('50', lineGeom(0, 0, 10, 0), { owner: '20', layer: '10' }),
      entityInit('51', lineGeom(0, 0, 5, 0), { owner: '21', layer: '10' }),
    ],
    layouts: [{ handle: '22A', name: 'Model', tabOrder: 0, blockRecord: '1F' }],
    objects: [{ handle: 'C', type: 'DICTIONARY', owner: '0' }],
  };
}

/** The sample drawing with xref PLAN loaded, and a block BOX of its own. */
function setup() {
  const s = sampleInit();
  const model = DocumentModel.create({
    ...s,
    tables: {
      ...s.tables,
      blockRecords: [
        ...(s.tables?.blockRecords ?? []),
        { ...blockRecord(XREF, 'PLAN'), flags: 4 },
        blockRecord(BLOCK, 'BOX'),
      ],
    },
    blocks: [
      ...(s.blocks ?? []),
      { handle: XREF, name: 'PLAN', basePoint: { x: 0, y: 0 }, xrefPath: 'plan.dxf' },
      { handle: BLOCK, name: 'BOX', basePoint: { x: 0, y: 0 } },
    ],
    entities: [
      ...(s.entities ?? []),
      entityInit('41', lineGeom(0, 0, 1, 1), {
        owner: BLOCK,
        layer: s.tables!.layers![0]!.handle,
      }),
    ],
  });
  model.apply(xrefLoadChange(model, XREF, planInit()));
  // The header variables a drawing saved by AutoCAD has, which CELTYPE and DIMLTYPE set.
  const b = new ChangeSetBuilder(model);
  b.setHeader('$CELTYPE', 'ByLayer');
  b.setHeader('$DIMLTYPE', '');
  model.apply(b.build());
  const bus = new PromptBus({ model, registry: builtinCommands(), view: host(() => model) });
  const log: string[] = [];
  bus.on((e: BusEvent) => {
    if (e.type === 'log') log.push(e.line);
  });
  const layerNamed = (name: string) =>
    [...model.tables.layers.values()].find((l) => l.name === name)!;
  const clayer = () => model.header.get('$CLAYER');
  return { model, bus, log, layerNamed, clayer };
}

const REFUSED = 'Cannot set an xref-dependent layer current.';

describe('an xref-dependent layer is never made current (G-001)', () => {
  it('-LAYER Set and Make refuse it and keep the current layer', async () => {
    const t = setup();
    const was = t.clayer();
    expect(t.layerNamed('PLAN|A-WALL')).toBeDefined();
    await t.bus.script(['-LAYER', 'S', 'PLAN|A-WALL']);
    expect(t.log.filter((l) => l === REFUSED)).toHaveLength(1);
    await t.bus.script(['M', 'plan|a-wall', '']);
    expect(t.log.filter((l) => l === REFUSED)).toHaveLength(2);
    expect(t.bus.command).toBeUndefined();
    expect(t.clayer()).toBe(was);
  });

  it('CLAYER and the other current-record variables refuse an xref-dependent record', async () => {
    const t = setup();
    const was = t.clayer();
    await t.bus.script(['CLAYER', 'PLAN|A-WALL']);
    expect(t.log).toContain(REFUSED);
    await t.bus.cancel();
    expect(t.clayer()).toBe(was);
    await t.bus.script(['CELTYPE', 'PLAN|DASHED']);
    expect(t.log).toContain('Cannot set an xref-dependent linetype current.');
    await t.bus.cancel();
    await t.bus.script(['DIMLTYPE', 'PLAN|DASHED']);
    expect(t.log).toContain('DIMLTYPE cannot name an xref-dependent linetype.');
    await t.bus.cancel();
    expect(t.model.header.get('$CELTYPE')).toBe('ByLayer');
    expect(t.model.header.get('$DIMLTYPE')).toBe('');
  });

  it('the Properties palette and the ribbon do not offer it, nor take it', () => {
    const t = setup();
    const wall = t.layerNamed('PLAN|A-WALL').handle;
    const edit: PropertyEdit = { key: 'layer', value: wall };
    // Nothing selected: the current layer.
    const none = propertySheet(t.model, []);
    const general = none.sections.find((s) => s.title === 'General')!;
    const options = general.rows.find((r) => r.key === 'layer')!.options!.map((o) => o.value);
    expect(options).not.toContain(wall);
    expect(options).toContain(t.layerNamed('0').handle);
    expect(ribbonProperties(t.model, []).layers.map((l) => l.name)).not.toContain('PLAN|A-WALL');
    const b = new ChangeSetBuilder(t.model);
    expect(applyCurrentEdit(b, t.model, edit)).toMatchObject({ changed: 0, invalid: REFUSED });
    // Objects selected: not moved onto it.
    const line = [...t.model.entities()].find(
      (e: Entity) => e.geom.kind === 'LINE' && e.owner !== BLOCK && e.owner !== '20',
    );
    if (line) {
      const r = applyPropertyEdit(new ChangeSetBuilder(t.model), t.model, [line], edit);
      expect(r.changed).toBe(0);
      expect(r.invalid).toBeDefined();
    }
  });
});

describe('an xref’s blocks are not inserted (G-002)', () => {
  it('the Insert dialog lists the drawing’s own named blocks only', () => {
    const t = setup();
    expect(t.model.tables.blockRecords.size).toBeGreaterThan(0);
    const names = insertableBlocks(t.model).map((r) => r.name);
    expect(names).toContain('BOX');
    expect(names.filter((n) => n.includes('|'))).toEqual([]);
  });

  it('-INSERT refuses an xref-dependent block, named or anonymous', async () => {
    const t = setup();
    const before = [...t.model.entities()].length;
    for (const name of ['PLAN|LOGO', 'PLAN|*D1']) {
      await t.bus.script(['-INSERT', name]);
      expect(t.log.at(-1)).toBe(`Block "${name}" is xref-dependent: bind it with XBIND first.`);
      await t.bus.cancel();
    }
    expect([...t.model.entities()].length).toBe(before);
  });
});

describe('-INSERT’s preset scale of 0 (G-005)', () => {
  it.each(['S', 'X', 'Y', 'Z'])('%s 0 says "Value must be nonzero." and asks again', async (k) => {
    const t = setup();
    await t.bus.script(['-INSERT', 'BOX', k, '0']);
    expect(t.log).not.toContain('; error: an edit transform must be a similarity');
    expect(t.log.at(-1)).toBe('Value must be nonzero.');
    expect(t.bus.command).toBe('INSERT');
    expect(t.bus.promptText).toMatch(/^Specify (X |Y |Z )?scale factor/);
    await t.bus.script(['2', '5,5', '', '0']);
    expect(t.bus.command).toBeUndefined();
    const insert = [...t.model.entities()].find((e) => e.geom.kind === 'INSERT');
    expect(insert?.geom).toMatchObject({ position: { x: 5, y: 5 } });
  });
});
