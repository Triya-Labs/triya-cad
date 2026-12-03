// Angles in radians, counter-clockwise from +X (AutoCAD's ANGBASE 0 / ANGDIR 0 convention;
// commands convert user angles at the prompt, the kernel never sees ANGBASE).

import type { Tolerance } from './tolerance';

export const TAU = 2 * Math.PI;

/** θ in [0, 2π). */
export function normalizeAngle(theta: number): number {
  const r = theta % TAU;
  const n = r < 0 ? r + TAU : r;
  // A tiny negative input rounds up to exactly 2π.
  return n >= TAU ? 0 : n;
}

/**
 * Degrees to radians as a DXF reader turns a file's degrees into radians (acad-ts
 * `MathHelper.degToRad`), so the writer finds the same degrees again for the result. Every
 * typed or shown degree value becomes radians through this (M11-30): `(d · π) / 180` differs
 * in the last bit for 70 of the 360 whole degrees, and a hatch typed at 19° saved 18.999999999999996.
 */
export function degreesToRadians(degrees: number): number {
  return degrees * (Math.PI / 180);
}

/**
 * The degrees an angle stands for: the value of 15 significant digits when it maps back to θ by
 * the reader's conversion (`degreesToRadians`) or by `(d · π) / 180`, which differ in the last
 * bit for some angles (geometry built from degrees, such as a library part's, may still use the
 * latter); otherwise θ's plain degrees.
 */
export function angleDegrees(theta: number): number {
  const degrees = theta * (180 / Math.PI);
  const short = Number(degrees.toPrecision(15));
  return degreesToRadians(short) === theta || (short * Math.PI) / 180 === theta ? short : degrees;
}

/**
 * θ + φ, added in degrees (M11-29): a pattern line's angle and the hatch angle, 45° and a typed
 * 30°, added in radians are not the radians a reader makes of 75°, and the save wrote DXF 53 =
 * 74.99999999999999 (F-009). An angle with nothing added to it stays as it is.
 */
export function addAngles(theta: number, phi: number): number {
  if (phi === 0) return theta;
  return degreesToRadians(angleDegrees(theta) + angleDegrees(phi));
}

/**
 * Counter-clockwise sweep from `start` to `end`, in (0, 2π]. Equal angles mean a full turn:
 * a DXF ARC from 0° to 360° or an ELLIPSE from 0 to 2π is closed, and AutoCAD has no
 * zero-length arcs.
 */
export function ccwSweep(start: number, end: number): number {
  const raw = end - start;
  // start + 2π can round to a hair above or below a full turn; that is still a full turn.
  // (A bound on floating-point rounding of the operands, not a geometric tolerance.)
  if (Math.abs(raw - TAU) <= 8 * Number.EPSILON * (Math.abs(start) + Math.abs(end) + TAU)) {
    return TAU;
  }
  const s = normalizeAngle(raw);
  return s === 0 ? TAU : s;
}

/**
 * If direction θ lies on the sweep [start, start + sweep] (within the angular tolerance),
 * returns it unwrapped into that interval (clamped to the ends); otherwise undefined.
 */
export function angleWithin(
  theta: number,
  start: number,
  sweep: number,
  tol: Tolerance,
): number | undefined {
  const d = normalizeAngle(theta - start);
  if (d <= sweep) return start + d;
  if (d <= sweep + tol.angular) return start + sweep;
  if (d >= TAU - tol.angular) return start;
  return undefined;
}
