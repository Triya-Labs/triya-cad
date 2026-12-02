// M10-29: a save records the tab shown, as AutoCAD saves it (AutoCAD 2024 Help, "TILEMODE";
// "CTAB"): TILEMODE 1 for the Model tab; TILEMODE 0 for a layout tab, whose layout becomes the
// current one (its block takes the name *Paper_Space), so the drawing reopens where it was left
// (M10-28 opens it there). For the saved file only: the drawing itself is not edited.
import { describe, expect, it } from 'vitest';
import {
  ChangeSetBuilder,
  DocumentModel,
  savedTabChange,
  type DocumentInit,
  type HeaderValue,
} from '../../src/index';
import { MODEL_SPACE, PAPER_SPACE, blockRecord, sampleInit } from '../model/fixtures';

const SHEET_2 = '1C';

/** The sample drawing with a second layout, Layout2, and `$TILEMODE` as given. */
function twoLayouts(tileMode?: HeaderValue): DocumentInit {
  const init = sampleInit();
  const header = new Map(init.header);
  if (tileMode !== undefined) header.set('$TILEMODE', tileMode);
  return {
    ...init,
    header,
    tables: {
      ...init.tables,
      blockRecords: [...init.tables!.blockRecords!, blockRecord(SHEET_2, '*Paper_Space0')],
    },
    blocks: [
      ...init.blocks!,
      { handle: SHEET_2, name: '*Paper_Space0', basePoint: { x: 0, y: 0 } },
    ],
    layouts: [
      ...init.layouts!,
      { handle: '1D', name: 'Layout2', tabOrder: 2, blockRecord: SHEET_2 },
    ],
  };
}

const isEmpty = (cs: object) => Object.keys(cs).length === 0;

describe('savedTabChange', () => {
  it('changes nothing when the tab shown is the one the drawing was saved on', () => {
    expect(isEmpty(savedTabChange(DocumentModel.create(twoLayouts(true)), MODEL_SPACE))).toBe(true);
    // A drawing that leaves TILEMODE out is on the Model tab (its initial value is 1).
    expect(isEmpty(savedTabChange(DocumentModel.create(twoLayouts()), MODEL_SPACE))).toBe(true);
    expect(isEmpty(savedTabChange(DocumentModel.create(twoLayouts(false)), PAPER_SPACE))).toBe(
      true,
    );
    expect(isEmpty(savedTabChange(DocumentModel.create(twoLayouts(0)), PAPER_SPACE))).toBe(true);
  });

  it('saves the Model tab as TILEMODE 1, as the drawing spells it', () => {
    const model = DocumentModel.create(twoLayouts(false));
    const cs = savedTabChange(model, MODEL_SPACE);
    expect(cs.header).toEqual([{ name: '$TILEMODE', before: false, after: true }]);
    expect(cs.blocks).toBeUndefined();
    expect(savedTabChange(DocumentModel.create(twoLayouts(0)), MODEL_SPACE).header).toEqual([
      { name: '$TILEMODE', before: 0, after: 1 },
    ]);
    // Not applied: looking at a tab is not an edit.
    expect(model.header.get('$TILEMODE')).toBe(false);
  });

  it('saves the current layout shown as TILEMODE 0', () => {
    const cs = savedTabChange(DocumentModel.create(twoLayouts(true)), PAPER_SPACE);
    expect(cs.header).toEqual([{ name: '$TILEMODE', before: true, after: false }]);
    expect(cs.blocks).toBeUndefined();
    // A drawing that leaves TILEMODE out says 0 as a number.
    expect(savedTabChange(DocumentModel.create(twoLayouts()), PAPER_SPACE).header).toEqual([
      { name: '$TILEMODE', before: undefined, after: 0 },
    ]);
  });

  it('makes another layout shown the current one, as clicking its tab does in AutoCAD', () => {
    const model = DocumentModel.create(twoLayouts(true));
    const cs = savedTabChange(model, SHEET_2);
    const expected = new ChangeSetBuilder(model);
    expected.setCurrentLayout('1D');
    expected.setHeader('$TILEMODE', false);
    expect(cs).toEqual(expected.build());
    // Not applied until the saved file is written from it.
    expect(model.tables.blockRecords.get(SHEET_2)?.name).toBe('*Paper_Space0');
    const after = model;
    after.apply(cs);
    expect(after.tables.blockRecords.get(SHEET_2)?.name).toBe('*Paper_Space');
    expect(after.tables.blockRecords.get(PAPER_SPACE)?.name).toBe('*Paper_Space0');
    expect(after.header.get('$TILEMODE')).toBe(false);
  });

  it('makes a layout added since the drawing opened the current one (M10-30)', () => {
    const model = DocumentModel.create(twoLayouts(true));
    const add = new ChangeSetBuilder(model);
    const sheet = add.addLayout({ name: 'Layout3' });
    model.apply(add.build());
    const cs = savedTabChange(model, sheet.blockRecord);
    const expected = new ChangeSetBuilder(model);
    expected.setCurrentLayout(sheet.handle);
    expected.setHeader('$TILEMODE', false);
    expect(cs).toEqual(expected.build());
  });

  it('makes the layout shown current with a named paper UCS, which goes with it (M10-31)', () => {
    // $PUCSNAME names the current layout's UCS, and each layout's DXF 345 its own: the switch
    // moves them as AutoCAD does (setCurrentLayout), so the save no longer keeps the old layout.
    const init = twoLayouts(true);
    const frame = {
      origin: { x: 0, y: 0, z: 0 },
      xAxis: { x: 1, y: 0, z: 0 },
      yAxis: { x: 0, y: 1, z: 0 },
      elevation: 0,
      orthographic: 0,
    };
    const model = DocumentModel.create({
      ...init,
      header: new Map([...init.header!, ['$PUCSNAME', 'FRONT']]),
      tables: {
        ...init.tables,
        ucs: [
          { handle: '30', name: 'FRONT', ...frame },
          { handle: '31', name: 'TOP', ...frame },
        ],
      },
      layouts: init.layouts!.map((l) => (l.handle === '1D' ? { ...l, namedUcs: '31' } : l)),
    });
    const cs = savedTabChange(model, SHEET_2);
    const expected = new ChangeSetBuilder(model);
    expected.setCurrentLayout('1D');
    expected.setHeader('$TILEMODE', false);
    expect(cs).toEqual(expected.build());
    model.apply(cs);
    expect(model.header.get('$PUCSNAME')).toBe('TOP');
    expect(model.layouts.find((l) => l.handle === '1E')?.namedUcs).toBe('30');
  });

  it('writes the extents measured of model space and of the current layout (M11-03)', () => {
    // B-004: saves kept $EXTMIN/$EXTMAX and $PEXTMIN/$PEXTMAX as the file was opened (1E+20 to
    // -1E+20 in a new drawing). AutoCAD writes the model space's extents and the current
    // layout's paper space extents (DXF reference, HEADER: "X, Y, and Z drawing extents
    // lower-left corner (in WCS)"); the app measures them, text by its glyphs.
    const box = (minX: number, minY: number, maxX: number, maxY: number) => ({
      minX,
      minY,
      maxX,
      maxY,
    });
    const extents = {
      [MODEL_SPACE]: box(0, 0, 100, 75),
      [PAPER_SPACE]: box(-1, -2, 300, 200),
      [SHEET_2]: box(5, 5, 50, 40),
    };
    const v = (x: number, y: number) => ({ x, y, z: 0 });
    const read = (cs: ReturnType<typeof savedTabChange>, model: DocumentModel) => {
      model.apply(cs);
      return ['$EXTMIN', '$EXTMAX', '$PEXTMIN', '$PEXTMAX'].map((n) => model.header.get(n));
    };
    // On the Model tab, the paper extents are the current layout's.
    let model = DocumentModel.create(twoLayouts(true));
    expect(read(savedTabChange(model, MODEL_SPACE, extents), model)).toEqual([
      v(0, 0),
      v(100, 75),
      v(-1, -2),
      v(300, 200),
    ]);
    // A layout shown becomes current: its extents go in the header, after the switch.
    model = DocumentModel.create(twoLayouts(true));
    expect(read(savedTabChange(model, SHEET_2, extents), model)).toEqual([
      v(0, 0),
      v(100, 75),
      v(5, 5),
      v(50, 40),
    ]);
    // A space with nothing of known extent is AutoCAD's empty one, 1E+20 to -1E+20.
    model = DocumentModel.create(twoLayouts(true));
    const empty = [
      { x: 1e20, y: 1e20, z: 1e20 },
      { x: -1e20, y: -1e20, z: -1e20 },
    ];
    expect(
      read(savedTabChange(model, MODEL_SPACE, { [MODEL_SPACE]: null, [PAPER_SPACE]: null }), model),
    ).toEqual([...empty, ...empty]);
    // A space not measured keeps what the drawing says.
    model = DocumentModel.create(twoLayouts(true));
    const was = model.header.get('$PEXTMIN');
    expect(
      read(savedTabChange(model, MODEL_SPACE, { [MODEL_SPACE]: box(1, 2, 3, 4) }), model)[2],
    ).toEqual(was);
    // A drawing with no LAYOUT objects (a minimal DXF) still saves its model space's.
    model = DocumentModel.create({ ...twoLayouts(), layouts: [] });
    expect(read(savedTabChange(model, MODEL_SPACE, extents), model).slice(0, 2)).toEqual([
      v(0, 0),
      v(100, 75),
    ]);
    // Extents the drawing already states change nothing.
    model = DocumentModel.create(twoLayouts(true));
    model.apply(savedTabChange(model, MODEL_SPACE, extents));
    expect(isEmpty(savedTabChange(model, MODEL_SPACE, extents))).toBe(true);
  });

  it('does nothing for a block that is no tab', () => {
    expect(isEmpty(savedTabChange(DocumentModel.create(twoLayouts(true)), '99'))).toBe(true);
  });
});
