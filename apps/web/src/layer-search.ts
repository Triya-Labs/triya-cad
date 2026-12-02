// The Layer Properties Manager's search (M5-05 part 5; M11-15, H-005). AutoCAD 2024's "Search
// for layer" filters the list by name as the drafter types, and takes wild cards (`A-*` for every
// architectural layer). Text with one of AutoCAD's wild-card characters (`*`, `?`, `#`, `~`) is a
// WCMATCH pattern over the whole name, without regard to case; the rest of WCMATCH's syntax
// (`@`, `[...]`, commas, the back quote) then applies too. Plain text finds the names containing
// it, as the search did before, so typing a few letters narrows the list at once.
import { wcmatch } from '@triya/engine';

const WILD = /[*?#~]/;

export interface LayerSearch {
  /** Whether the text is a wild-card pattern (the palette then hides rows by handle). */
  readonly wild: boolean;
  /** The lower-case text a plain search looks for in each name. */
  readonly needle: string;
  readonly matches: (name: string) => boolean;
}

/** The search the text typed asks for; undefined when it asks for none. */
export function layerSearch(text: string): LayerSearch | undefined {
  const t = text.trim();
  if (t === '') return undefined;
  if (WILD.test(t)) return { wild: true, needle: t, matches: (name) => wcmatch(name, t) };
  const needle = t.toLowerCase();
  return { wild: false, needle, matches: (name) => name.toLowerCase().includes(needle) };
}
