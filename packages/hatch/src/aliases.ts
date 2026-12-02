// AutoCAD's standard hatch pattern names as aliases of the bundled patterns (M11-12, finding
// F-006; owner decision 2026-12-02). Drafters type ANSI31, AR-CONC or NET by habit, and drawings
// from elsewhere name them. Triya ships no Autodesk file, so it has no acad.pat or acadiso.pat:
// each name below that a bundled TRIYA_ pattern matches in kind (the same lines, or the same
// material symbol) is accepted as that pattern. Only the names are AutoCAD's (from AutoCAD 2024
// Help, "Hatch Pattern Palette" and the pattern names listed there); the lines, sizes and
// descriptions are Triya's own, so ANSI31 is TRIYA_LINES45's 3 mm lines, not acad.pat's 1/8 in.
// A hatch made with an alias keeps the name typed, as AutoCAD saves the pattern name it used,
// with the bundled pattern's lines stored in it (DXF 53–49), so any program draws it from them.
// Names with no matching Triya pattern (ANSI35, ANSI36, ANSI38, the AR- roofing and paving
// patterns and the rest) are not aliased and stay "not in the pattern library".

/** One alias: AutoCAD's pattern name and the bundled pattern it stands for. */
export interface PatternAlias {
  readonly name: string;
  readonly target: string;
}

/** The aliases, ANSI first, then ISO (acadiso.pat's names), then the others, by name. */
export const PATTERN_ALIASES: readonly PatternAlias[] = [
  // ANSI Y14.2 section lining: iron (general use), steel, bronze, plastic, lead/insulation.
  { name: 'ANSI31', target: 'TRIYA_LINES45' },
  { name: 'ANSI32', target: 'TRIYA_STEEL' },
  { name: 'ANSI33', target: 'TRIYA_BRONZE' },
  { name: 'ANSI34', target: 'TRIYA_PLASTIC' },
  { name: 'ANSI37', target: 'TRIYA_CROSS45' },
  // ISO 128 line types as hatch lines, 5 mm apart (pen width 1.00).
  ...['02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15'].map(
    (n) => ({ name: `ISO${n}W100`, target: `TRIYA_ISO${n}W100` }),
  ),
  // Lines, grids and architectural and material symbols.
  { name: 'AR-B816', target: 'TRIYA_BLOCK' },
  { name: 'AR-BRSTD', target: 'TRIYA_BRICK' },
  { name: 'AR-CONC', target: 'TRIYA_CONCRETE' },
  { name: 'AR-SAND', target: 'TRIYA_SAND' },
  { name: 'BRICK', target: 'TRIYA_BRICK' },
  { name: 'DASH', target: 'TRIYA_DASH' },
  { name: 'DOTS', target: 'TRIYA_DOTS' },
  { name: 'EARTH', target: 'TRIYA_EARTH' },
  { name: 'GRAVEL', target: 'TRIYA_GRAVEL' },
  { name: 'INSUL', target: 'TRIYA_INSULATION' },
  { name: 'LINE', target: 'TRIYA_LINES0' },
  { name: 'NET', target: 'TRIYA_GRID' },
  { name: 'NET3', target: 'TRIYA_TRIANGLES' },
  { name: 'STEEL', target: 'TRIYA_STEEL' },
];
