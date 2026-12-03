// Angles added in degrees (M11-29): a hatch's pattern lines are its pattern's angles plus the
// hatch angle. Added in radians, 45° + 30° is not the radians a reader makes of 75°, so the
// save wrote DXF 53 = 74.99999999999999 (F-009). The writer's degrees are acad-ts's
// `radians * (180 / π)` searched for the value its reader, `degrees * (π / 180)`, maps back.
import { describe, expect, it } from 'vitest';
import { addAngles, angleDegrees, degreesToRadians } from '../../src/geom';

/** A typed angle, as the command line parses it (`parseAngleValue`). */
const typed = (d: number) => (d * Math.PI) / 180;

describe('angleDegrees', () => {
  it('finds the degrees typed or read, by either conversion', () => {
    for (let d = -360; d <= 720; d += 0.5) {
      expect(angleDegrees(degreesToRadians(d))).toBe(d);
      expect(angleDegrees(typed(d))).toBe(d);
    }
    expect(angleDegrees(degreesToRadians(33.3))).toBe(33.3);
    expect(angleDegrees(0)).toBe(0);
  });

  it('keeps the plain degrees of an angle no short value stands for', () => {
    const a = 1;
    expect(angleDegrees(a)).toBe(a * (180 / Math.PI));
  });
});

describe('addAngles', () => {
  it('adds a pattern line’s angle to the hatch angle as a reader makes the sum’s degrees', () => {
    expect(addAngles(degreesToRadians(45), typed(30))).toBe(degreesToRadians(75));
    // Every whole-degree hatch angle with the bundled patterns' line angles.
    for (let h = 0; h < 360; h++) {
      for (const l of [0, 45, 90, 135, 30, 60, 120, 150]) {
        expect(addAngles(degreesToRadians(l), typed(h))).toBe(degreesToRadians(l + h));
        expect(addAngles(degreesToRadians(l), degreesToRadians(h))).toBe(degreesToRadians(l + h));
      }
    }
  });

  it('leaves an angle as it is when nothing is added to it', () => {
    // A typed 19° is not the radians a reader makes of 19°: turned by nothing it stays as typed,
    // but a 0° line at it is the reader's 19°, so the save writes 53 = 19.
    expect(addAngles(typed(19), 0)).toBe(typed(19));
    expect(typed(19)).not.toBe(degreesToRadians(19));
    expect(addAngles(0, typed(19))).toBe(degreesToRadians(19));
  });

  it('adds angles no short degrees stand for within a rounding of their sum', () => {
    expect(addAngles(1, 0.25)).toBeCloseTo(1.25, 14);
  });
});
