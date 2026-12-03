// GD&T in the library (M11-19, finding G-007; PRD FR-Z1 "GD&T feature-control frames"): a
// feature control frame and a datum feature symbol, made by TOLERANCE's engine. Each is the
// TOLERANCE text the Geometric Tolerance dialog writes (`toleranceText`), so the library's Insert
// places a TOLERANCE as TOLERANCE does (in the current dimension style, which sizes it) and a
// double click edits it with that dialog; a frame never becomes a block, which the dialog could
// not edit. The palette's preview draws the frame as a block of its own in a copy of the drawing.
//
// What the palette asks is the dialog's first row (the characteristic, the first tolerance with
// its diameter symbol and material condition, three datum references) and, for a datum feature
// symbol, the dialog's Datum Identifier, AutoCAD's datum symbol ("Creates a datum-identifying
// symbol consisting of a reference letter"; AutoCAD 2024 Help, "Geometric Tolerance Dialog
// Box"). The rest (a second row, a second tolerance, datum material conditions, a projected
// tolerance zone) is the dialog's, after insertion. The checks are ASME Y14.5's: form tolerances
// (straightness, flatness, circularity, cylindricity) take no datum reference, datum letters are
// capitals other than I, O and Q, and datum references follow in order without repeats.
import {
  EMPTY_GDT_FRAME,
  GDT_CHARACTERISTICS,
  currentDimStyle,
  headerDimensionXdata,
  toleranceText,
  type ChangeSetBuilder,
  type DocumentModel,
  type GdtFrame,
  type GdtMaterial,
  type Handle,
} from '@triya/engine';
import { blockNamed } from '../block';
import type { DrawingUnits } from '../notes/notes';

/** A feature control frame: the Geometric Tolerance dialog's first row. */
export interface FeatureControlSpec {
  /** The characteristic's GDT font letter (`GDT_CHARACTERISTICS`): `j`, position. */
  readonly characteristic: string;
  /** The diameter symbol before the tolerance (a cylindrical tolerance zone). */
  readonly diameter: boolean;
  /** The tolerance, as written: `0.1`, `.005`. */
  readonly tolerance: string;
  readonly material: GdtMaterial;
  /** Primary, secondary and tertiary datum references, '' for none. */
  readonly datums: readonly [string, string, string];
}

/** A datum feature symbol: the dialog's Datum Identifier. */
export interface DatumSymbolSpec {
  /** The datum's letters: `A`. */
  readonly identifier: string;
}

/** The form tolerances, which ASME Y14.5 relates to no datum: straightness, flatness, circularity, cylindricity. */
const FORM = new Set(['u', 'c', 'e', 'g']);

/** The material conditions' letters as a frame shows them. */
const MATERIAL_MARKS: Readonly<Record<GdtMaterial, string>> = { '': '', m: 'M', l: 'L', s: 'S' };
const MATERIAL_WORDS: Readonly<Record<GdtMaterial, string>> = {
  '': '',
  m: ' at MMC',
  l: ' at LMC',
  s: ' RFS',
};

/** A tolerance as written: digits with one decimal point (`0.1`, `.005`, `1`). */
const TOLERANCE = /^(\d+(\.\d*)?|\.\d+)$/;
/** Datum letters: one or two capitals other than I, O and Q (ASME Y14.5). */
const DATUM = /^[A-HJ-NPR-Z]{1,2}$/;

const characteristic = (letter: string) => GDT_CHARACTERISTICS.find((c) => c.letter === letter);

/** Position, ⌀0.1 at MMC to A, B and C in millimetres; ⌀.005 in inches (ASME's inch style). */
export function featureControlDefaults(units: DrawingUnits): FeatureControlSpec {
  return {
    characteristic: 'j',
    diameter: true,
    tolerance: units.metric ? '0.1' : '.005',
    material: 'm',
    datums: ['A', 'B', 'C'],
  };
}

export const DATUM_SYMBOL_DEFAULTS: DatumSymbolSpec = { identifier: 'A' };

function datumProblem(value: string): string | undefined {
  return DATUM.test(value)
    ? undefined
    : `Datum "${value}": use one or two capital letters other than I, O and Q`;
}

/** Why `spec` makes no feature control frame, or undefined when it does. */
export function checkFeatureControl(spec: FeatureControlSpec): string | undefined {
  const c = characteristic(spec.characteristic);
  if (!c) return `"${spec.characteristic}" is not a geometric characteristic`;
  if (!TOLERANCE.test(spec.tolerance) || !(Number(spec.tolerance) > 0))
    return 'The tolerance must be a number greater than 0';
  const datums = spec.datums.filter((d) => d !== '');
  if (FORM.has(spec.characteristic) && datums.length > 0)
    return `${c.name} is a form tolerance and takes no datum reference`;
  for (const d of datums) {
    const problem = datumProblem(d);
    if (problem) return problem;
  }
  if (spec.datums.slice(0, datums.length).some((d) => d === ''))
    return 'Fill in the datum references in order: primary, secondary, tertiary';
  const repeated = datums.find((d, i) => datums.indexOf(d) !== i);
  if (repeated !== undefined) return `Datum ${repeated} is referenced twice`;
  return undefined;
}

export function checkDatumSymbol(spec: DatumSymbolSpec): string | undefined {
  return datumProblem(spec.identifier);
}

/** The Geometric Tolerance dialog's fields for `spec`. */
export function featureControlFrame(spec: FeatureControlSpec): GdtFrame {
  const datum = (value: string) => ({ value, material: '' as const });
  const [d1, d2, d3] = spec.datums;
  return {
    ...EMPTY_GDT_FRAME,
    rows: [
      {
        ...EMPTY_GDT_FRAME.rows[0],
        symbol: spec.characteristic,
        tolerance1: { diameter: spec.diameter, value: spec.tolerance, material: spec.material },
        datum1: datum(d1),
        datum2: datum(d2),
        datum3: datum(d3),
      },
      EMPTY_GDT_FRAME.rows[1],
    ],
  };
}

export const datumSymbolFrame = (spec: DatumSymbolSpec): GdtFrame => ({
  ...EMPTY_GDT_FRAME,
  datumIdentifier: spec.identifier,
});

/** The frame as a line of text: `Position ⌀0.1(M) A B C`. */
function frameLabel(spec: FeatureControlSpec): string {
  const tolerance = `${spec.diameter ? '⌀' : ''}${spec.tolerance}${spec.material ? `(${MATERIAL_MARKS[spec.material]})` : ''}`;
  return [characteristic(spec.characteristic)?.name ?? '', tolerance, ...spec.datums]
    .filter((s) => s !== '')
    .join(' ');
}

/**
 * The name the palette shows the item by, and its preview block's: `GD&T Position ⌀0.1(M) A B
 * C`, `GD&T Datum A`. Checked specs hold no character a block name may not.
 */
export const featureControlName = (spec: FeatureControlSpec): string => `GD&T ${frameLabel(spec)}`;
export const datumSymbolName = (spec: DatumSymbolSpec): string => `GD&T Datum ${spec.identifier}`;

/** What the frame is, in words. */
export function featureControlDescription(spec: FeatureControlSpec): string {
  const c = characteristic(spec.characteristic)?.name.toLowerCase() ?? spec.characteristic;
  const datums = spec.datums.filter((d) => d !== '');
  const to =
    datums.length === 0
      ? ''
      : `, datum${datums.length > 1 ? 's' : ''} ${datums.length > 1 ? `${datums.slice(0, -1).join(', ')} and ${datums.at(-1)}` : datums[0]}`;
  return `Feature control frame: ${c}, ${spec.diameter ? '⌀' : ''}${spec.tolerance}${MATERIAL_WORDS[spec.material]}${to}`;
}

export const datumSymbolDescription = (spec: DatumSymbolSpec): string =>
  `Datum feature symbol ${spec.identifier}`;

/**
 * The palette's preview block `name`: the TOLERANCE `text` at its origin, in the current
 * dimension style with the header's DIMVAR overrides, as TOLERANCE makes it. Undefined, with
 * nothing added, when the drawing has no dimension style.
 */
export function addToleranceBlock(
  b: ChangeSetBuilder,
  model: DocumentModel,
  name: string,
  description: string,
  text: string,
): Handle | undefined {
  const found = blockNamed(model, name);
  if (found) return found;
  const style = currentDimStyle(model);
  if (!style) return undefined;
  const xdata = headerDimensionXdata(model, style);
  const zero = [...model.tables.layers.values()].find((l) => l.name === '0')!.handle;
  const block = b.addBlock({ name, basePoint: { x: 0, y: 0 }, description }).handle;
  b.addEntity({
    owner: block,
    layer: zero,
    color: { kind: 'byBlock' },
    linetype: 'ByBlock',
    lineweight: 'ByBlock',
    ...(xdata && { xdata }),
    geom: { kind: 'TOLERANCE', style: style.handle, position: { x: 0, y: 0 }, rotation: 0, text },
  });
  return block;
}

/** The TOLERANCE text of a frame and of a datum symbol. */
export const featureControlText = (spec: FeatureControlSpec): string =>
  toleranceText(featureControlFrame(spec));
export const datumSymbolText = (spec: DatumSymbolSpec): string =>
  toleranceText(datumSymbolFrame(spec));
