// Object snap tracking and the EXTension and PARallel snaps (M2-04 part 2, ARCHITECTURE.md
// §5.3): paths followed from points the drafter acquires by pausing the cursor over them.
// AutoCAD 2024 Help, "Use Object Snap Tracking", "Object Snaps" (Extension, Parallel) and
// "POLARMODE":
// - OTRACK: from each acquired object snap point, paths horizontal and vertical (POLARMODE bit
//   2 off, AutoCAD's initial value) or along the polar angles (bit 2 on).
// - EXTension: from a line's acquired end, on along the line (not back over it).
// - PARallel: from the base point, both ways parallel to an acquired line.
// - Polar tracking's paths from the base point take part too, so a path from an acquired point
//   crosses a polar path ("Endpoint: < 90°, Polar: < 0°").
// - Polar paths may count from the last segment drawn (POLARMODE 1, M3-06 part 3): they are then
//   "Relative Polar" and their tooltip gives the angle from that segment; OTRACK's polar paths
//   from acquired points stay absolute, as they are no continuation of that segment.
// The cursor goes onto the path it is within `tolerance` of; where two paths that cross are
// both that near, onto their crossing. What is acquired and when is the front-end's: AutoCAD
// acquires a point the cursor pauses over and drops it when the cursor pauses over it again,
// keeping at most seven.
import type { Vec2 } from '../geom/types';
import type { EntityId } from '../model/entity-ids';
import { OSNAP_MODES, type OsnapMode } from './osnap';
import type { PolarSettings } from './constrain';

// `id` is the object the point or line belongs to, which Infer Constraints reads (M9-05 part 8).
export type Acquired =
  /** An object snap point acquired for OTRACK. */
  | {
      readonly kind: 'point';
      readonly point: Vec2;
      readonly mode: OsnapMode;
      readonly id?: EntityId;
    }
  /**
   * A line's or an arc's end acquired for EXTension; `direction` points out of it. An arc's
   * (`around`) runs on around its circle, the way `direction` turns, for the rest of the circle
   * past the arc's `sweep` (M11-16, E-007).
   */
  | {
      readonly kind: 'extension';
      readonly point: Vec2;
      readonly direction: Vec2;
      readonly around?: ArcAround;
    }
  /** A temporary track point (TT, M11-16 E-007): tracked from as an acquired point. */
  | { readonly kind: 'temporary'; readonly point: Vec2 }
  /** A line acquired for PARallel where the cursor paused on it. */
  | {
      readonly kind: 'parallel';
      readonly point: Vec2;
      readonly direction: Vec2;
      readonly id?: EntityId;
    };

/** The circle an arc's Extension runs on: its centre and the arc's own sweep, radians. */
export interface ArcAround {
  readonly center: Vec2;
  readonly sweep: number;
}

/** AutoCAD's limit on acquired tracking points. */
export const MAX_ACQUIRED = 7;

export interface TrackPath {
  readonly from: Vec2;
  /** Radians in [0, 2π). */
  readonly angle: number;
  /** What the tooltip calls it: "Polar", "Ortho", the acquired point's mode, "Extension"… */
  readonly label: string;
  /** Polar tracking's path from the base point. */
  readonly polar?: true;
  /** POLARMODE 1: the last segment's angle, which the tooltip's angle counts from. */
  readonly relative?: number;
  /** The UCS X axis's angle, which the tooltip's angle counts from otherwise (M3-06 part 7). */
  readonly zero?: number;
  /** The acquired point or line the path follows (OTRACK, PARallel), which Infer reads. */
  readonly source?: Acquired;
  /**
   * An arc's Extension (M11-16): the path runs around this circle from `from`, `angle` being
   * its direction there, not along a straight line.
   */
  readonly around?: ArcAround;
}

export interface TrackLock {
  readonly point: Vec2;
  /** The path the point is on, or the two crossing there, nearest first. */
  readonly paths: readonly TrackPath[];
}

export interface TrackOptions {
  /** The rubber band's start: polar and parallel paths run from it. */
  readonly base?: Vec2;
  /** POLAR on: its paths from the base, and (with `trackPolar`) the angles OTRACK follows. */
  readonly polar?: PolarSettings;
  readonly acquired?: readonly Acquired[];
  /** POLARMODE bit 2: OTRACK follows the polar angles rather than horizontal and vertical. */
  readonly trackPolar?: boolean;
  /**
   * The UCS X axis's world angle (M3-06 part 7): OTRACK's horizontal and vertical paths are the
   * UCS's, and the tooltips count angles from it.
   */
  readonly zero?: number;
  /** How near the cursor must pass a path, drawing units. */
  readonly tolerance: number;
}

const TAU = 2 * Math.PI;
const LABEL = new Map(OSNAP_MODES.map((m) => [m.mode, m.label]));
const ORTHOGONAL = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

const norm = (a: number): number => ((a % TAU) + TAU) % TAU;

/**
 * Polar tracking's angles: POLARANG's multiples and the additional angles, counted from the last
 * segment (`relative`, POLARMODE 1) when `fromLast`. AutoCAD 2024 Help says Relative to Last
 * Segment "bases polar tracking angles on the last segment drawn" without excepting the
 * additional angles, so they turn with it too.
 */
export function polarAngles(s: PolarSettings, fromLast = true): number[] {
  const out: number[] = [];
  const turn = (fromLast ? s.relative : undefined) ?? s.zero ?? 0;
  if (s.increment > 1e-9) {
    const n = Math.min(Math.round(TAU / s.increment), 3600);
    for (let k = 0; k < n; k++) out.push(norm(turn + k * s.increment));
  }
  for (const a of s.additional ?? []) out.push(norm(turn + a));
  return out;
}

/** Every path the options give, before looking at the cursor. */
export function trackPaths(o: Omit<TrackOptions, 'tolerance'>): TrackPath[] {
  const paths: TrackPath[] = [];
  const { base, polar } = o;
  const zero = o.zero ?? polar?.zero;
  const z = zero ? { zero } : {};
  if (base && polar) {
    const relative = polar.relative;
    const label = relative === undefined ? 'Polar' : 'Relative Polar';
    for (const a of polarAngles(polar)) {
      paths.push({
        from: base,
        angle: a,
        label,
        polar: true,
        ...(relative !== undefined ? { relative } : z),
      });
    }
  }
  const otrack =
    o.trackPolar && polar
      ? polarAngles(polar, false)
      : ORTHOGONAL.map((a) => (zero ? norm(a + zero) : a));
  for (const q of o.acquired ?? []) {
    if (q.kind === 'point') {
      const label = LABEL.get(q.mode) ?? q.mode;
      for (const a of otrack) paths.push({ from: q.point, angle: a, label, ...z, source: q });
    } else if (q.kind === 'temporary') {
      for (const a of otrack) paths.push({ from: q.point, angle: a, label: TEMPORARY, ...z });
    } else if (q.kind === 'extension') {
      const a = norm(Math.atan2(q.direction.y, q.direction.x));
      const around = q.around && { around: q.around };
      paths.push({ from: q.point, angle: a, label: 'Extension', ...z, ...around });
    } else if (base) {
      const a = norm(Math.atan2(q.direction.y, q.direction.x));
      paths.push({ from: base, angle: a, label: 'Parallel', ...z, source: q });
      paths.push({ from: base, angle: norm(a + Math.PI), label: 'Parallel', ...z, source: q });
    }
  }
  return paths;
}

/** What a temporary track point's paths are called in the tooltip. */
const TEMPORARY = 'Temporary track point';

const unit = (a: number): Vec2 => {
  // Exactly on the axes for 0°, 90°, … so a tracked point has no stray 1e-16.
  const x = Math.cos(a);
  const y = Math.sin(a);
  return { x: Math.abs(x) < 1e-12 ? 0 : x, y: Math.abs(y) < 1e-12 ? 0 : y };
};

interface Near {
  readonly path: TrackPath;
  readonly off: number;
  readonly point: Vec2;
}

/** The crossing of two paths, on both (not behind either start); undefined if parallel. */
function crossing(a: TrackPath, b: TrackPath): Vec2 | undefined {
  const u = unit(a.angle);
  const v = unit(b.angle);
  const den = u.x * v.y - u.y * v.x;
  if (Math.abs(den) < 1e-9) return undefined;
  const dx = b.from.x - a.from.x;
  const dy = b.from.y - a.from.y;
  const t = (dx * v.y - dy * v.x) / den;
  const s = (dx * u.y - dy * u.x) / den;
  if (t < 0 || s < 0) return undefined;
  return { x: a.from.x + u.x * t, y: a.from.y + u.y * t };
}

/** The cursor on the tracking paths near it, or undefined when it is near none. */
export function trackCursor(p: Vec2, o: TrackOptions): TrackLock | undefined {
  return lockOnto(p, trackPaths(o), o.tolerance);
}

function lockOnto(p: Vec2, paths: readonly TrackPath[], tolerance: number): TrackLock | undefined {
  const near: Near[] = [];
  for (const path of paths) {
    if (path.around) {
      const n = nearAround(p, path, tolerance);
      if (n) near.push(n);
      continue;
    }
    const u = unit(path.angle);
    const dx = p.x - path.from.x;
    const dy = p.y - path.from.y;
    const along = dx * u.x + dy * u.y;
    if (along <= 0) continue;
    const off = Math.abs(dx * u.y - dy * u.x);
    if (off > tolerance) continue;
    near.push({ path, off, point: { x: path.from.x + u.x * along, y: path.from.y + u.y * along } });
  }
  if (near.length === 0) return undefined;
  near.sort((a, b) => a.off - b.off);
  for (let i = 0; i < near.length; i++) {
    for (let j = i + 1; j < near.length; j++) {
      const a = near[i]!.path;
      const b = near[j]!.path;
      // Two paths from one point cross there, behind the cursor: no crossing to go to.
      if (a.from.x === b.from.x && a.from.y === b.from.y) continue;
      // An arc's Extension crosses nothing here: the cursor goes onto the nearer path.
      if (a.around || b.around) continue;
      const x = crossing(a, b);
      if (x && Math.hypot(x.x - p.x, x.y - p.y) <= 2 * tolerance) {
        return { point: x, paths: [a, b] };
      }
    }
  }
  const best = near[0]!;
  return { point: best.point, paths: [best.path] };
}

/**
 * How far round an arc's Extension `p` is from where it starts, radians, the way it turns:
 * (0, 2π − sweep] lies on the path, beyond the arc.
 */
export function turnAround(
  path: { from: Vec2; angle: number; around?: ArcAround },
  p: Vec2,
): number {
  const c = path.around!.center;
  const a0 = Math.atan2(path.from.y - c.y, path.from.x - c.x);
  const a = Math.atan2(p.y - c.y, p.x - c.x);
  return norm(ccw(path) ? a - a0 : a0 - a);
}

/** Whether an arc's Extension turns counter-clockwise: its direction is left of the radius. */
function ccw(path: { from: Vec2; angle: number; around?: ArcAround }): boolean {
  const c = path.around!.center;
  const u = unit(path.angle);
  return (path.from.x - c.x) * u.y - (path.from.y - c.y) * u.x > 0;
}

/** The cursor on an arc's Extension, when it is within `tolerance` of the circle past the arc. */
function nearAround(p: Vec2, path: TrackPath, tolerance: number): Near | undefined {
  const c = path.around!.center;
  const r = Math.hypot(path.from.x - c.x, path.from.y - c.y);
  const d = Math.hypot(p.x - c.x, p.y - c.y);
  const off = Math.abs(d - r);
  if (off > tolerance || d === 0) return undefined;
  const turn = turnAround(path, p);
  if (turn <= 0 || turn > TAU - path.around!.sweep) return undefined;
  return { path, off, point: { x: c.x + ((p.x - c.x) / d) * r, y: c.y + ((p.y - c.y) / d) * r } };
}

/** A point `d` along an arc's Extension from where it starts (the length round the circle). */
export function pointAround(
  path: { from: Vec2; angle: number; around?: ArcAround },
  d: number,
): Vec2 {
  const c = path.around!.center;
  const r = Math.hypot(path.from.x - c.x, path.from.y - c.y);
  const a = Math.atan2(path.from.y - c.y, path.from.x - c.x) + ((ccw(path) ? 1 : -1) * d) / r;
  return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
}

/**
 * The crossing of an acquired point's path with ORTHO's axis from `base`: ORTHO keeps the
 * cursor on the axis, and OTRACK says where along it. Undefined when no path is near.
 */
export function orthoTrack(
  base: Vec2,
  axis: number,
  p: Vec2,
  acquired: readonly Acquired[],
  tolerance: number,
  zero = 0,
): TrackLock | undefined {
  const lock = lockOnto(p, trackPaths({ acquired, ...(zero && { zero }) }), tolerance);
  if (!lock) return undefined;
  const ortho: TrackPath = { from: base, angle: norm(axis), label: 'Ortho', ...(zero && { zero }) };
  for (const path of lock.paths) {
    if (path.around) continue;
    const x = crossing(ortho, path);
    if (x) return { point: x, paths: [ortho, path] };
  }
  return undefined;
}

/**
 * The angle a tooltip gives a path: from the last segment for a relative polar path, else from
 * the UCS's X axis.
 */
export const shownAngle = (path: { angle: number; relative?: number; zero?: number }): number =>
  norm(path.angle - (path.relative ?? path.zero ?? 0));

const degrees = (a: number): string => {
  const d = (a * 180) / Math.PI;
  return Math.abs(d - Math.round(d)) < 1e-6 ? String(Math.round(d) % 360) : d.toFixed(2);
};

/**
 * The tracking tooltip, as AutoCAD words it: "Endpoint: 60.0000 < 90°" along one path (the
 * distance from where it starts), "Endpoint: < 90°, Polar: < 0°" where two cross.
 */
export function trackLabel(lock: TrackLock, precision = 4): string {
  if (lock.paths.length === 1) {
    const path = lock.paths[0]!;
    // Along an arc's Extension: the length round its circle (Triya's choice: AutoCAD's help
    // shows no tooltip for it; the distance a typed number goes, as on a straight path).
    if (path.around) {
      const c = path.around.center;
      const r = Math.hypot(path.from.x - c.x, path.from.y - c.y);
      return `${path.label}: ${(r * turnAround(path, lock.point)).toFixed(precision)}`;
    }
    const d = Math.hypot(lock.point.x - path.from.x, lock.point.y - path.from.y);
    return `${path.label}: ${d.toFixed(precision)} < ${degrees(shownAngle(path))}°`;
  }
  return lock.paths.map((path) => `${path.label}: < ${degrees(shownAngle(path))}°`).join(', ');
}
