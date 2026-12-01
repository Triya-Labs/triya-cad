// M10-26: the palette rail shows the buttons that fit and puts the rest under More Palettes.
import { describe, expect, it } from 'vitest';
import { railFit } from '../src/palette-rail';

describe('railFit (M10-26)', () => {
  const heights = [84, 62, 61, 93, 91, 105, 64, 91, 77, 132];

  it('shows every button when they all fit, with no More button', () => {
    expect(railFit(heights, 860, 24)).toBe(10);
    expect(railFit(heights, 2000, 24)).toBe(10);
  });

  it('keeps room for the More button once one does not fit', () => {
    // 1366 × 768: 524 px. 84+62+61+93+91 = 391; +105 = 496, +24 = 520 fits; +64 does not.
    expect(railFit(heights, 524, 24)).toBe(6);
    // 1280 × 720: 476 px. 391 + 24 = 415 fits; +105 = 520 does not.
    expect(railFit(heights, 476, 24)).toBe(5);
    // One short of all: the last button goes under More rather than squeezing past the edge.
    expect(railFit(heights, 859, 24)).toBe(9);
  });

  it('shows none when even the first does not fit beside the More button', () => {
    expect(railFit(heights, 100, 24)).toBe(0);
    expect(railFit([], 0, 24)).toBe(0);
  });
});
