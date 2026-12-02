// The patterns a drawing's hatches can name (M1-16 part 3): the bundled set, and .pat files
// the user adds, which win over a bundled pattern of the same name. AutoCAD matches pattern
// names without regard to case.
//
// A HATCH read from a file draws from the pattern lines it stores (DXF 53–49), which is what
// AutoCAD shows even when the pattern file differs; the library supplies lines only for a
// hatch stored without them (`hatchLines`) and for hatches made in Triya (M4).

import type { HatchGeometry, HatchLinesOf, HatchPatternLine } from '@triya/engine';
import { PATTERN_ALIASES, type PatternAlias } from './aliases';
import { TRIYA_ISO_PAT } from './bundled';
import { TRIYA_MATERIALS_PAT } from './materials';
import { hatchPattern, type HatchPatternOptions } from './pattern';
import { parsePat, patternLines, userDefinedLines, type PatFile, type PatPattern } from './pat';

export class PatternLibrary {
  readonly #patterns = new Map<string, PatPattern>();
  /** Other names for patterns (M11-12): AutoCAD's names for the bundled ones. */
  readonly #aliases = new Map<string, PatternAlias>();

  /** A library of the given .pat sources, later ones winning on a shared name. */
  constructor(...sources: string[]) {
    for (const s of sources) this.add(s);
  }

  /** Adds a .pat file's patterns (replacing any of the same name); returns what was read. */
  add(source: string): PatFile {
    const file = parsePat(source);
    for (const p of file.patterns) this.#patterns.set(p.name.toUpperCase(), p);
    return file;
  }

  /**
   * Makes `alias.name` another name for the pattern `alias.target`. A pattern a file defines
   * under that name wins over it, as a later file wins over an earlier one.
   */
  alias(alias: PatternAlias): void {
    this.#aliases.set(alias.name.toUpperCase(), alias);
  }

  /**
   * The pattern `name` names: one a file defines, else the one it is an alias of, under the
   * alias's name, its description naming the pattern it stands for.
   */
  get(name: string): PatPattern | undefined {
    const key = name.toUpperCase();
    return this.#patterns.get(key) ?? this.#aliased(key);
  }

  /** The pattern `name` is an alias of, or undefined (no alias, or a file defines `name`). */
  aliasOf(name: string): string | undefined {
    const key = name.toUpperCase();
    if (this.#patterns.has(key)) return undefined;
    return this.#aliased(key) && this.#aliases.get(key)!.target;
  }

  /** The pattern names, as their files spell them, then the aliases. */
  names(): string[] {
    return this.patterns().map((p) => p.name);
  }

  /** The patterns, a later file's winning on a shared name, then the aliases'. */
  patterns(): PatPattern[] {
    const aliased: PatPattern[] = [];
    for (const key of this.#aliases.keys()) {
      const p = this.#patterns.has(key) ? undefined : this.#aliased(key);
      if (p) aliased.push(p);
    }
    return [...this.#patterns.values(), ...aliased];
  }

  #aliased(key: string): PatPattern | undefined {
    const a = this.#aliases.get(key);
    const p = a && this.#patterns.get(a.target.toUpperCase());
    return p && { name: a.name, description: `${p.description} (${p.name})`, lines: p.lines };
  }
}

/**
 * The bundled patterns: `assets/patterns/triya-iso.pat`, then the material and architectural
 * patterns of `triya-materials.pat` (M4-12), and AutoCAD's names for them (M11-12).
 */
export const bundledPatterns = (): PatternLibrary => {
  const library = new PatternLibrary(TRIYA_ISO_PAT, TRIYA_MATERIALS_PAT);
  for (const a of PATTERN_ALIASES) library.alias(a);
  return library;
};

/**
 * The pattern lines a pattern hatch draws: the ones it stores, or else its user-defined
 * lines (DXF 76 = 0: the angle, the spacing in DXF 41 and the double flag) or its predefined
 * or custom pattern from `library` at its angle and scale. Empty when the pattern is unknown;
 * the health report lists missing patterns (M1-25).
 */
export function hatchLines(
  g: Pick<
    HatchGeometry,
    'patternLines' | 'pattern' | 'patternType' | 'patternAngle' | 'patternScale' | 'double'
  >,
  library: PatternLibrary,
): readonly HatchPatternLine[] {
  if (g.patternLines.length > 0) return g.patternLines;
  if (g.patternType === 0) {
    return g.patternScale > 0 ? userDefinedLines(g.patternAngle, g.patternScale, g.double) : [];
  }
  const p = library.get(g.pattern);
  return p ? patternLines(p, { angle: g.patternAngle, scale: g.patternScale }) : [];
}

/**
 * What EXPLODE turns a pattern hatch into (M3-12 part 3, the engine's `HatchLinesOf`): every
 * dash and dot its pattern draws inside its boundary, or undefined when it draws none (an
 * unknown pattern) or more lines than HPMAXLINES, which AutoCAD would not generate either.
 */
export function explodedHatchLines(
  library: PatternLibrary,
  options: HatchPatternOptions = {},
): HatchLinesOf {
  return (g) => {
    const p = hatchPattern({ ...g, patternLines: hatchLines(g, library) }, options);
    if (p.kind !== 'lines' || p.families.length === 0) return undefined;
    return {
      segments: p.families.flatMap((f) => f.segments),
      dots: p.families.flatMap((f) => f.dots),
    };
  };
}
