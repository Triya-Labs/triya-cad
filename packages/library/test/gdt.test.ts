// M11-19 (finding G-007; PRD FR-Z1): GD&T feature control frames and datum feature symbols in
// the library. Each is the TOLERANCE text the Geometric Tolerance dialog writes for its fields,
// so the frame placed reads back into the dialog unchanged; the checks are ASME Y14.5's; the
// preview block holds one TOLERANCE in the current dimension style; and a TOLERANCE placed from
// the library round-trips through a DXF save.
import { describe, expect, it } from 'vitest';
import {
  ChangeSetBuilder,
  EMPTY_GDT_FRAME,
  toleranceFrame,
  type ToleranceGeometry,
} from '@triya/engine';
import {
  checkDatumSymbol,
  checkFeatureControl,
  datumSymbolText,
  featureControlDefaults,
  featureControlDescription,
  featureControlFrame,
  featureControlName,
  featureControlText,
  libraryBlock,
  libraryContext,
  libraryEntry,
  libraryItemDescription,
  libraryToleranceText,
  type FeatureControlSpec,
  type LibraryItem,
} from '../src/index';
import { DIM_STYLE, drawing } from './fixtures';

const POSITION: FeatureControlSpec = {
  characteristic: 'j',
  diameter: true,
  tolerance: '0.1',
  material: 'm',
  datums: ['A', 'B', 'C'],
};

describe('a feature control frame', () => {
  it("is the dialog's first row as TOLERANCE text, which reads back into the dialog", () => {
    const text = featureControlText(POSITION);
    expect(text).toBe('{\\Fgdt;j}%%v{\\Fgdt;n}0.1{\\Fgdt;m}%%v%%vA%%vB%%vC');
    expect(toleranceFrame(text)).toEqual(featureControlFrame(POSITION));
    const flat: FeatureControlSpec = {
      characteristic: 'c',
      diameter: false,
      tolerance: '0.05',
      material: '',
      datums: ['', '', ''],
    };
    expect(featureControlText(flat)).toBe('{\\Fgdt;c}%%v0.05%%v%%v%%v%%v');
    expect(toleranceFrame(featureControlText(flat))).toEqual(featureControlFrame(flat));
  });

  it('defaults to position ⌀0.1 at MMC to A, B, C in millimetres, ⌀.005 in inches', () => {
    const mm = libraryContext(drawing({ insUnits: 4 }));
    const inches = libraryContext(drawing({ insUnits: 1, measurement: 'imperial' }));
    expect(libraryEntry('gdt-frame')!.defaults(mm)).toEqual({ kind: 'gdt', spec: POSITION });
    expect(featureControlDefaults(inches.units)).toEqual({ ...POSITION, tolerance: '.005' });
    expect(featureControlName(POSITION)).toBe('GD&T Position ⌀0.1(M) A B C');
    expect(featureControlDescription(POSITION)).toBe(
      'Feature control frame: position, ⌀0.1 at MMC, datums A, B and C',
    );
    expect(featureControlDescription({ ...POSITION, datums: ['A', '', ''] })).toBe(
      'Feature control frame: position, ⌀0.1 at MMC, datum A',
    );
  });

  it.each([
    [{ characteristic: 'x' }, '"x" is not a geometric characteristic'],
    [{ tolerance: '' }, 'The tolerance must be a number greater than 0'],
    [{ tolerance: '0' }, 'The tolerance must be a number greater than 0'],
    [{ tolerance: '0.1;' }, 'The tolerance must be a number greater than 0'],
    [{ characteristic: 'c' }, 'Flatness is a form tolerance and takes no datum reference'],
    [{ datums: ['A', 'I', ''] }, 'Datum "I": use one or two capital letters other than I, O and Q'],
    [{ datums: ['a', '', ''] }, 'Datum "a": use one or two capital letters other than I, O and Q'],
    [
      { datums: ['', 'B', ''] },
      'Fill in the datum references in order: primary, secondary, tertiary',
    ],
    [{ datums: ['A', 'B', 'A'] }, 'Datum A is referenced twice'],
  ] as const)('refuses %o: %s', (change, message) => {
    expect(checkFeatureControl({ ...POSITION, ...change } as FeatureControlSpec)).toBe(message);
  });

  it('takes inch tolerances without a leading zero, double datum letters and no datum', () => {
    expect(checkFeatureControl(POSITION)).toBeUndefined();
    expect(checkFeatureControl({ ...POSITION, tolerance: '.005' })).toBeUndefined();
    expect(checkFeatureControl({ ...POSITION, datums: ['AA', 'B', ''] })).toBeUndefined();
    expect(
      checkFeatureControl({ ...POSITION, characteristic: 'd', datums: ['', '', ''] }),
    ).toBeUndefined();
  });
});

describe('a datum feature symbol', () => {
  it("is the dialog's Datum Identifier alone", () => {
    expect(datumSymbolText({ identifier: 'A' })).toBe('A');
    expect(toleranceFrame('A')).toEqual({ ...EMPTY_GDT_FRAME, datumIdentifier: 'A' });
    expect(checkDatumSymbol({ identifier: 'B' })).toBeUndefined();
    expect(checkDatumSymbol({ identifier: 'O' })).toBe(
      'Datum "O": use one or two capital letters other than I, O and Q',
    );
    expect(checkDatumSymbol({ identifier: '1' })).toBeDefined();
    const model = drawing();
    const item = libraryEntry('gdt-datum')!.defaults(libraryContext(model));
    expect(libraryItemDescription(model, item)).toBe('Datum feature symbol A');
  });
});

describe("the library's GD&T block", () => {
  it('previews one TOLERANCE in the current dimension style and says what Insert places', () => {
    const model = drawing();
    const item: LibraryItem = { kind: 'gdt', spec: POSITION };
    const block = libraryBlock(model, item);
    expect(block.error).toBeUndefined();
    expect(block.name).toBe('GD&T Position ⌀0.1(M) A B C');
    expect(block.tolerance).toBe(featureControlText(POSITION));
    expect(libraryToleranceText(item)).toBe(block.tolerance);
    const content = block.content!;
    expect(content.blockEntities.map((e) => e.geom)).toEqual([
      {
        kind: 'TOLERANCE',
        style: expect.any(String),
        position: { x: 0, y: 0 },
        rotation: 0,
        text: block.tolerance,
      } satisfies ToleranceGeometry,
    ]);
    // Its dimension style comes with it, for the preview to size the frame.
    expect(content.tables.dimStyles?.map((s) => s.name)).toEqual(['Standard']);
    // The drawing gets nothing until Insert places the frame.
    expect([...model.blocks.values()].map((b) => b.name)).toEqual(['*Model_Space']);
    expect(model.tables.dimStyles.get(DIM_STYLE)).toBeDefined();
  });

  it('says why it makes nothing: a wrong field, or a drawing with no dimension style', () => {
    const model = drawing();
    expect(libraryBlock(model, { kind: 'datum', spec: { identifier: 'Q' } })).toEqual({
      name: '',
      error: 'Datum "Q": use one or two capital letters other than I, O and Q',
    });
    const b = new ChangeSetBuilder(model);
    b.removeTableRecord('dimStyles', DIM_STYLE);
    model.apply(b.build());
    expect(libraryBlock(model, { kind: 'gdt', spec: POSITION })).toEqual({
      name: '',
      error: 'The drawing has no dimension style',
    });
  });
});
