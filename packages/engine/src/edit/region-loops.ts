// The loops REGION and BOUNDARY make regions of (M11-09; AutoCAD 2024 Help, "REGION (Command)":
// "Converts an object that encloses an area into a region object … closed polylines, lines,
// curves, circular arcs, circles, elliptical arcs, ellipses, and splines"; "the end points of
// curves must be connected"; "REGION rejects open objects, objects that intersect, and objects
// that self-intersect"). A region's boundary is lines, arcs, circles and elliptical arcs here
// (RegionLoop, as Triya reads ACIS bodies), so a loop with a spline edge makes none.
import { TAU } from '../geom/angle';
import type { BoundedCurve } from '../geom/curves';
import { explodePolyline } from '../geom/eval';
import { flatten } from '../geom/flatten';
import type { Tolerance } from '../geom/tolerance';
import type { Vec2 } from '../geom/types';
import type { HatchLoop, RegionLoop } from '../model/types';
import { hatchEdgeCurve } from './trim-edges';

export type RegionEdge = RegionLoop['edges'][number];

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** A curve as region edges: a polyline by segment; none for a spline (undefined). */
export function regionEdges(c: BoundedCurve): RegionEdge[] | undefined {
  switch (c.kind) {
    case 'LINE':
      return dist(c.start, c.end) > 0 ? [c] : [];
    case 'ARC':
    case 'CIRCLE':
      return [c];
    case 'ELLIPSE': {
      // A whole ellipse runs 0 to 2π, as the reader gives one back.
      let sweep = c.endParam - c.startParam;
      while (sweep <= 0) sweep += TAU;
      return sweep >= TAU - 1e-12 ? [{ ...c, startParam: 0, endParam: TAU }] : [c];
    }
    case 'LWPOLYLINE': {
      const out = explodePolyline(c).flatMap((p) => regionEdges(p) ?? []);
      return out;
    }
    case 'SPLINE':
      return undefined;
  }
}

/** A HATCH loop (what a pick point found) as a region loop; undefined with a spline edge. */
export function regionLoopOf(loop: HatchLoop, face = 0): RegionLoop | undefined {
  const edges: RegionEdge[] = [];
  if (loop.polyline) {
    const e = regionEdges({ kind: 'LWPOLYLINE', vertices: loop.polyline.vertices, closed: true });
    if (!e) return undefined;
    edges.push(...e);
  }
  for (const h of loop.edges ?? []) {
    const c = hatchEdgeCurve(h);
    if (!c) continue;
    if (c.kind === 'RAY' || c.kind === 'XLINE') return undefined;
    const e = regionEdges(c);
    if (!e) return undefined;
    edges.push(...e);
  }
  return edges.length > 0 ? { face, edges } : undefined;
}

/** An edge's two ends, as it runs. */
function ends(e: RegionEdge): [Vec2, Vec2] {
  switch (e.kind) {
    case 'LINE':
      return [e.start, e.end];
    case 'CIRCLE': {
      const p = { x: e.center.x + e.radius, y: e.center.y };
      return [p, p];
    }
    case 'ARC':
      return [
        {
          x: e.center.x + e.radius * Math.cos(e.startAngle),
          y: e.center.y + e.radius * Math.sin(e.startAngle),
        },
        {
          x: e.center.x + e.radius * Math.cos(e.endAngle),
          y: e.center.y + e.radius * Math.sin(e.endAngle),
        },
      ];
    case 'ELLIPSE': {
      const at = (t: number) => {
        const m = e.majorAxis;
        const c = Math.cos(t);
        const s = Math.sin(t) * e.ratio;
        return { x: e.center.x + m.x * c - m.y * s, y: e.center.y + m.y * c + m.x * s };
      };
      return [at(e.startParam), at(e.endParam)];
    }
  }
}

const isClosedEdge = (e: RegionEdge): boolean =>
  e.kind === 'CIRCLE' ||
  (e.kind === 'ELLIPSE' && Math.abs(e.endParam - e.startParam) >= TAU - 1e-12);

/** The loop as a polygon, its edges walked in order (flattened for the crossing test). */
function ring(edges: readonly RegionEdge[], dev: number): Vec2[] {
  const out: Vec2[] = [];
  let at: Vec2 | undefined;
  for (const e of edges) {
    let pts = flatten(e, dev).points;
    if (at && dist(pts[pts.length - 1]!, at) < dist(pts[0]!, at)) pts = [...pts].reverse();
    out.push(...pts.slice(0, -1));
    at = pts[pts.length - 1];
  }
  return out;
}

/** Whether two segments cross or touch, other than at a shared end. */
function segmentsMeet(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const cross = (o: Vec2, p: Vec2, q: Vec2) =>
    (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** Whether the loop crosses itself ("REGION rejects … objects that self-intersect"). */
export function selfIntersects(edges: readonly RegionEdge[], tol: Tolerance): boolean {
  if (edges.length === 1 && isClosedEdge(edges[0]!)) return false;
  let size = 0;
  for (const e of edges)
    for (const p of ends(e)) size = Math.max(size, Math.abs(p.x), Math.abs(p.y));
  const pts = ring(edges, Math.max(tol.linear * 10, size * 1e-5));
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsMeet(pts[i]!, pts[(i + 1) % n]!, pts[j]!, pts[(j + 1) % n]!)) return true;
    }
  }
  return false;
}

/** What REGION finds among the objects chosen. */
export interface ExtractedLoops {
  /** Each loop, with the objects (indices into those given) it is made of. */
  readonly loops: readonly { readonly edges: RegionEdge[]; readonly sources: number[] }[];
  /** Objects in no loop: open, crossing, a spline, or nothing a region is made of. */
  readonly rejected: number[];
}

/**
 * The closed loops `objects` make (each entry one object's curves, as objectEdgeCurves gives
 * them): an object closed on its own is a loop; open ones whose ends meet end to end, every end
 * shared by exactly two, are chained into loops; the rest are rejected.
 */
export function extractLoops(
  objects: readonly (readonly BoundedCurve[])[],
  tol: Tolerance,
): ExtractedLoops {
  const loops: { edges: RegionEdge[]; sources: number[] }[] = [];
  const rejected = new Set<number>();
  /** Open pieces: an edge and its object. */
  const pieces: { edge: RegionEdge; source: number }[] = [];
  objects.forEach((curves, i) => {
    const edges: RegionEdge[] = [];
    for (const c of curves) {
      const e = regionEdges(c);
      if (!e) {
        rejected.add(i);
        return;
      }
      edges.push(...e);
    }
    if (edges.length === 0) {
      rejected.add(i);
      return;
    }
    const closedObject =
      curves.length === 1 &&
      (curves[0]!.kind === 'CIRCLE' ||
        (curves[0]!.kind === 'ELLIPSE' && isClosedEdge(edges[0]!)) ||
        (curves[0]!.kind === 'LWPOLYLINE' && curves[0]!.closed));
    if (closedObject) loops.push({ edges, sources: [i] });
    else edges.forEach((edge) => pieces.push({ edge, source: i }));
  });

  // Nodes: piece ends merged within the tolerance.
  const nodes: Vec2[] = [];
  const nodeOf = (p: Vec2): number => {
    const k = nodes.findIndex((q) => dist(p, q) <= tol.linear);
    if (k >= 0) return k;
    nodes.push(p);
    return nodes.length - 1;
  };
  const at = pieces.map((p) => ends(p.edge).map(nodeOf) as [number, number]);
  const touching = new Map<number, number[]>();
  at.forEach(([a, b], i) => {
    touching.set(a, [...(touching.get(a) ?? []), i]);
    touching.set(b, [...(touching.get(b) ?? []), i]);
  });
  const used = new Set<number>();
  for (let first = 0; first < pieces.length; first++) {
    if (used.has(first)) continue;
    // The component of pieces sharing ends with this one.
    const component: number[] = [];
    const stack = [first];
    used.add(first);
    while (stack.length > 0) {
      const i = stack.pop()!;
      component.push(i);
      for (const n of at[i]!) {
        for (const j of touching.get(n)!) {
          if (!used.has(j)) {
            used.add(j);
            stack.push(j);
          }
        }
      }
    }
    const simple = component.every((i) => at[i]!.every((n) => touching.get(n)!.length === 2));
    // A closed piece alone (an arc of a whole turn would be a circle) is not a chain.
    if (!simple || component.some((i) => at[i]![0] === at[i]![1])) {
      component.forEach((i) => rejected.add(pieces[i]!.source));
      continue;
    }
    // Walk the ring in order.
    const order: number[] = [component[0]!];
    let node = at[component[0]!]![1];
    while (order.length < component.length) {
      const next = touching.get(node)!.find((j) => j !== order[order.length - 1]);
      if (next === undefined || order.includes(next)) break;
      order.push(next);
      node = at[next]![0] === node ? at[next]![1] : at[next]![0];
    }
    loops.push({
      edges: order.map((i) => pieces[i]!.edge),
      sources: [...new Set(order.map((i) => pieces[i]!.source))],
    });
  }
  // A loop that crosses itself is rejected whole, with its objects.
  const kept = loops.filter((l) => {
    if (!selfIntersects(l.edges, tol)) return true;
    l.sources.forEach((s) => rejected.add(s));
    return false;
  });
  // An object both in a loop and rejected (part of a branching chain) is rejected.
  const out = kept.filter((l) => !l.sources.some((s) => rejected.has(s)));
  return { loops: out, rejected: [...rejected].sort((a, b) => a - b) };
}
