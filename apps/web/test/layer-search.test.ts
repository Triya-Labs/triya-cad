// M11-15 (H-005): the Layer Properties Manager's search takes AutoCAD's wild cards (WCMATCH: `*`,
// `?`, `#`, `~` and the rest), matching the whole name without regard to case; plain text still
// finds the names that contain it, as before.
import { describe, expect, it } from 'vitest';
import { layerSearch } from '../src/layer-search';

const NAMES = ['0', 'Defpoints', 'DIMENSIONS', 'HATCH', 'HIDDEN', 'CENTER', 'A-WALL', 'A-DOOR2'];
const found = (text: string) => {
  const match = layerSearch(text);
  return match ? NAMES.filter(match.matches) : NAMES;
};

describe('layer search', () => {
  it('finds names containing plain text, any case', () => {
    expect(layerSearch('  ')).toBeUndefined();
    expect(found('hid')).toEqual(['HIDDEN']);
    expect(found('EN')).toEqual(['DIMENSIONS', 'HIDDEN', 'CENTER']);
    expect(layerSearch('hid')?.wild).toBe(false);
  });

  it("takes AutoCAD's wild cards over the whole name", () => {
    expect(found('H*')).toEqual(['HATCH', 'HIDDEN']);
    expect(found('*EN*')).toEqual(['DIMENSIONS', 'HIDDEN', 'CENTER']);
    expect(found('D?MENSIONS')).toEqual(['DIMENSIONS']);
    expect(found('a-door#')).toEqual(['A-DOOR2']);
    expect(found('~A-*')).toEqual(['0', 'Defpoints', 'DIMENSIONS', 'HATCH', 'HIDDEN', 'CENTER']);
    expect(found('H*,C*')).toEqual(['HATCH', 'HIDDEN', 'CENTER']);
    expect(layerSearch('H*')?.wild).toBe(true);
    // A wild card matches the whole name: `H?` is two characters.
    expect(found('H?')).toEqual([]);
  });
});
