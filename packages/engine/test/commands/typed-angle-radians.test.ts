// M11-30 (F-009 leftover): a typed angle becomes the radians a DXF reader makes of the same
// degrees (`degreesToRadians`, acad-ts `MathHelper.degToRad`: d · (π / 180)), so the writer finds
// the typed degrees again. The command line used (d · π) / 180, which differs in the last bit for
// 70 of the 360 whole degrees, and a hatch or text typed at 19° saved 18.999999999999996.
import { describe, expect, it } from 'vitest';
import { degreesToRadians, parseAngle, parseAngleValue, parseBearing } from '../../src/index';

const WHOLE = Array.from({ length: 721 }, (_, i) => i - 360);

describe('typed angles convert as the reader does (M11-30)', () => {
  it('every whole degree from -360 to 360', () => {
    const off = WHOLE.filter((d) => parseAngleValue(String(d)) !== degreesToRadians(d));
    expect(off).toEqual([]);
  });

  it('19° is the reader’s 19°', () => {
    expect(parseAngleValue('19')).toBe(19 * (Math.PI / 180));
    expect(parseAngle('19')).toBe(19 * (Math.PI / 180));
  });

  it('decimal degrees and expressions', () => {
    for (const [text, d] of [
      ['12.5', 12.5],
      ['0.1', 0.1],
      ['10+9', 19],
      ['-41', -41],
    ] as const) {
      expect(parseAngleValue(text)).toBe(degreesToRadians(d));
    }
  });

  it('degrees/minutes/seconds', () => {
    expect(parseAngleValue('19d')).toBe(degreesToRadians(19));
    expect(parseAngleValue("45d30'")).toBe(degreesToRadians(45.5));
  });

  it('bearings and cardinal directions', () => {
    // N 71d W is 161°, S 19d E is 289° and W is 180°: each is the reader's radians.
    expect(parseBearing('N 71d W')).toBe(degreesToRadians(161));
    expect(parseBearing('S 19d E')).toBe(degreesToRadians(289));
    expect(parseBearing('N')).toBe(degreesToRadians(90));
    expect(parseBearing('W')).toBe(degreesToRadians(180));
  });
});
