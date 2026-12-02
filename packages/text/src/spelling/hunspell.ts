// The spelling dictionary SPELL checks with (M4-09 part 4): a Hunspell dictionary (an affix and
// a word file) read by nspell (MIT). The app bundles Hunspell's en_US dictionary from SCOWL
// (`assets/dictionaries/en-US`, permissive licence, ATTRIBUTION.md) and loads it in the engine
// worker when SPELL first runs; tests read the same files.
import nspell from 'nspell';

/** A Hunspell dictionary's files, and the name the Check Spelling dialog lists it by. */
export interface HunspellDictionary {
  readonly name: string;
  readonly aff: string;
  readonly dic: string;
}

/** The suggestions listed for a word: the likeliest first. */
export const SUGGESTIONS_MAX = 12;

/** A spell checker (the engine's `SpellChecker`) over a Hunspell dictionary. */
export function hunspellChecker(d: HunspellDictionary): {
  readonly name: string;
  correct(word: string): boolean;
  suggest(word: string): readonly string[];
} {
  const spell = nspell(d.aff, d.dic);
  return {
    name: d.name,
    correct: (word) => spell.correct(word),
    suggest: (word) => {
      const swapped = swappedNeighbours(word).filter((w) => spell.correct(w));
      return [...new Set([...swapped, ...spell.suggest(word)])].slice(0, SUGGESTIONS_MAX);
    },
  };
}

/**
 * `word` with each pair of neighbouring letters swapped ("Teh" → "eTh", "The"). Hunspell offers
 * these (its swapchar step) before words with a letter replaced, as two keys typed in the wrong
 * order is the likeliest slip; nspell's suggestions do not keep that order and may leave a
 * capitalized one out ("Teh" listed "Ten" and no "The", F-005), so they are listed first. A
 * capital that starts the word stays at the start, as the case of what was typed is kept.
 */
function swappedNeighbours(word: string): string[] {
  const out: string[] = [];
  const chars = [...word];
  const capitalized =
    chars.length > 1 &&
    chars[0] !== chars[0]!.toLowerCase() &&
    chars.slice(1).every((c) => c === c.toLowerCase());
  for (let i = 0; i + 1 < chars.length; i++) {
    const c = [...chars];
    [c[i], c[i + 1]] = [c[i + 1]!, c[i]!];
    if (capitalized && i === 0) {
      c[0] = c[0]!.toUpperCase();
      c[1] = c[1]!.toLowerCase();
    }
    const w = c.join('');
    if (w !== word) out.push(w);
  }
  return out;
}
