// Pattern lines laid out again at a new angle (M11-29): the Properties palette's Angle, the hatch
// grip's Hatch Angle and HATCHEDIT turn the stored lines by the change. Added in radians, a 45°
// line turned by 30° saved as DXF 53 = 74.99999999999999 (F-009); added in degrees it is 75.
import { describe, expect, it } from 'vitest';
import { userLines } from '../../src/commands/draw/hatch';
import { relaidLines } from '../../src/edit/hatch-lines';
import { degreesToRadians } from '../../src/geom';

/** A typed angle, as the command line parses it. */
const typed = (d: number) => (d * Math.PI) / 180;
const o = { x: 0, y: 0 };

describe('relaidLines', () => {
  it('turns each line’s angle by the change in degrees', () => {
    const line = { angle: degreesToRadians(45), base: o, offset: { x: -1, y: 1 }, dashes: [] };
    for (let h = 0; h < 360; h++) {
      const [l] = relaidLines([line], o, typed(h), 1);
      expect(l!.angle).toBe(degreesToRadians(45 + h));
    }
    const [l] = relaidLines([line], o, typed(30), 2);
    expect(l!.offset.x).toBeCloseTo(-2 * Math.cos(Math.PI / 6) - 2 * Math.sin(Math.PI / 6), 12);
  });
});

describe('userLines', () => {
  it('makes the doubled family 90° from the first in degrees', () => {
    for (let h = 0; h < 360; h++) {
      const [, b] = userLines(typed(h), 2, true, o);
      expect(b!.angle).toBe(degreesToRadians(h + 90));
    }
  });
});
