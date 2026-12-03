// M11-12 (F-006): AutoCAD's standard hatch pattern names are aliases of the matching bundled
// TRIYA_ patterns (owner decision, 2026-12-02: names only, nothing copied from acad.pat), so a
// drafter's ANSI31 hatches with TRIYA_LINES45's lines and keeps the name ANSI31.
import { describe, expect, it } from 'vitest';
import { PATTERN_ALIASES, PatternLibrary, bundledPatterns, patternLines } from '../src/index';
import { TRIYA_ISO_PAT } from '../src/bundled';

describe('AutoCAD pattern names (aliases of the bundled patterns)', () => {
  const library = bundledPatterns();

  it('ANSI31 is TRIYA_LINES45 under its own name, case ignored', () => {
    const ansi = library.get('ansi31')!;
    const lines45 = library.get('TRIYA_LINES45')!;
    expect(ansi.name).toBe('ANSI31');
    expect(ansi.lines).toEqual(lines45.lines);
    expect(ansi.description).toBe('Lines at 45 degrees, 3 mm apart (TRIYA_LINES45)');
    expect(patternLines(ansi, { angle: 0, scale: 1 })).toEqual(
      patternLines(lines45, { angle: 0, scale: 1 }),
    );
  });

  it('maps the names the bundled set covers to the matching patterns', () => {
    const target = (n: string) => PATTERN_ALIASES.find((a) => a.name === n)?.target;
    expect(target('ANSI31')).toBe('TRIYA_LINES45');
    expect(target('ANSI32')).toBe('TRIYA_STEEL');
    expect(target('ANSI33')).toBe('TRIYA_BRONZE');
    expect(target('ANSI34')).toBe('TRIYA_PLASTIC');
    expect(target('ANSI37')).toBe('TRIYA_CROSS45');
    expect(target('AR-CONC')).toBe('TRIYA_CONCRETE');
    expect(target('AR-SAND')).toBe('TRIYA_SAND');
    expect(target('NET')).toBe('TRIYA_GRID');
    expect(target('ISO02W100')).toBe('TRIYA_ISO02W100');
    expect(target('ISO15W100')).toBe('TRIYA_ISO15W100');
    // ANSI35, ANSI36 and ANSI38 have no matching Triya pattern: not aliased.
    for (const n of ['ANSI35', 'ANSI36', 'ANSI38']) expect(library.get(n)).toBeUndefined();
  });

  it('every alias names a bundled pattern, and none is a bundled name itself', () => {
    const own = new PatternLibrary(TRIYA_ISO_PAT);
    for (const a of PATTERN_ALIASES) {
      expect(library.get(a.target)?.name, a.name).toBe(a.target);
      expect(own.get(a.name), a.name).toBeUndefined();
      expect(a.target.startsWith('TRIYA_'), a.name).toBe(true);
    }
    expect(new Set(PATTERN_ALIASES.map((a) => a.name)).size).toBe(PATTERN_ALIASES.length);
  });

  it('lists the aliases after the bundled names, in names() and patterns()', () => {
    const names = library.names();
    expect(names.indexOf('ANSI31')).toBeGreaterThan(names.indexOf('TRIYA_LIQUID'));
    expect(names.filter((n) => n === 'ANSI31')).toHaveLength(1);
    expect(library.patterns().find((p) => p.name === 'AR-CONC')?.lines).toEqual(
      library.get('TRIYA_CONCRETE')!.lines,
    );
    expect(library.aliasOf('ar-conc')).toBe('TRIYA_CONCRETE');
    expect(library.aliasOf('TRIYA_CONCRETE')).toBeUndefined();
  });

  it("a user's .pat file defining ANSI31 wins over the alias", () => {
    const mine = bundledPatterns();
    mine.add('*ANSI31, Mine\n45, 0,0, 0,3.175\n');
    expect(mine.get('ANSI31')!.description).toBe('Mine');
    expect(mine.get('ANSI31')!.lines[0]!.delta.y).toBe(3.175);
    expect(mine.aliasOf('ANSI31')).toBeUndefined();
    expect(mine.names().filter((n) => n.toUpperCase() === 'ANSI31')).toHaveLength(1);
  });

  it('a library of the given files alone (the user’s) has no aliases', () => {
    expect(new PatternLibrary(TRIYA_ISO_PAT).get('ANSI31')).toBeUndefined();
  });
});
