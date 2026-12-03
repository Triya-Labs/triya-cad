// A unitless drawing inserted or attached (M11-14, B-007; PRD FR-F9 "block/xref insert scales by
// unit ratio with prompt when unitless"). AutoCAD 2024 scales a drawing whose $INSUNITS is 0 by 1
// (its INSUNITSDEFSOURCE and INSUNITSDEFTARGET, which once stood in, are obsolete), so its help
// words no question; Triya asks, after the drawing has become the block or xref:
//
//   Drawing "part" has no units.
//   Specify the units it was drawn in [Inches/Feet/Millimeters/Centimeters/MEters/Unitless]
//     <Millimeters>:
//
// The answer becomes the block's units (BLOCK_RECORD 70, the Block Definition dialog's Block
// unit), so the reference is scaled as one drawn in those units and later inserts ask nothing.
// Enter takes the drawing's own units (scale 1); Unitless leaves it unitless. Nothing is asked in a
// unitless drawing, where nothing is scaled anyway. Settled for the common drafter expectation
// (noted in the PR): the five lengths drafters draw in are offered, not all of INSUNITS' 21.
import type { BlockTableRecord } from '../model/types';
import { insUnitsOf } from '../model/units';
import type { CommandContext } from './command';
import { INSUNITS_NAMES } from './drawing-units';
import type { Prompt, PromptAnswer } from './prompt';

type Sub<T> = AsyncGenerator<Prompt, T, PromptAnswer>;

/** The units offered, by keyword: INSUNITS 1, 2, 4, 5, 6 and 0. */
const OFFERED: readonly (readonly [string, number])[] = [
  ['Inches', 1],
  ['Feet', 2],
  ['Millimeters', 4],
  ['Centimeters', 5],
  ['MEters', 6],
  ['Unitless', 0],
];

/**
 * Asks the units of block `r`, just made from drawing `name` (a block or an xref), when it is
 * unitless and the drawing is not; sets them as its units. Returns the block as it then is, or
 * undefined at Esc.
 */
export async function* askDrawingUnits(
  ctx: CommandContext,
  r: BlockTableRecord,
  name: string,
): Sub<BlockTableRecord | undefined> {
  const own = insUnitsOf(ctx.model);
  if (r.units !== 0 || own === 0) return r;
  ctx.message(`Drawing "${name}" has no units.`);
  const a = yield ctx.prompt.keyword({
    message: 'Specify the units it was drawn in',
    options: OFFERED.map(([k]) => k),
    defaultLabel: INSUNITS_NAMES[own] ?? 'Unitless',
  });
  let units: number;
  if (a.kind === 'enter') units = own;
  else if (a.kind === 'keyword') units = OFFERED.find(([k]) => k === a.keyword)?.[1] ?? 0;
  else return undefined;
  if (units !== 0) ctx.edit((b) => b.updateTableRecord('blockRecords', r.handle, { units }));
  return ctx.model.tables.blockRecords.get(r.handle)!;
}
