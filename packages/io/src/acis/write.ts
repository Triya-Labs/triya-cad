// A new planar ACIS body for a REGION Triya makes (M11-09: REGION, BOUNDARY's Region object
// type, a copied REGION), as SAB binary: what an R2013+ DXF keeps in its ACDSDATA section.
//
// The records follow what AutoCAD itself writes for a region (the corpus's AC1032 sample read
// by `records.ts`): save version 21800 with an asmheader, one body → lump → shell, one face per
// face index on a plane-surface with +Z normal, a loop per boundary, a coedge ring per loop, and
// for every edge its vertices, points and a straight-curve or ellipse-curve. The face is
// "forward double out", as AutoCAD's region faces are. ACIS wants a face's outer loop
// counter-clockwise about the face normal and its holes clockwise; each edge here runs
// counter-clockwise about its curve's +Z normal (arcs and ellipses) or along its line, and a
// coedge walking it the other way is reversed. Geometry is WCS, with an identity transform
// record that a later MOVE, ROTATE or SCALE composes into (acis/transform.ts).
//
// Format re-authored from the published SAT/SAB descriptions (Spatial "SAT Save File Format",
// the ODA DWG specification §ACIS) and checked against that sample; no ACIS code is used.

import type { RegionLoop, Vec2 } from '@triya/engine';

type Edge = RegionLoop['edges'][number];
type V3 = readonly [number, number, number];

type Token =
  | { readonly t: 'ptr'; readonly v: number }
  | { readonly t: 'int'; readonly v: number }
  | { readonly t: 'dbl'; readonly v: number }
  | { readonly t: 'str'; readonly v: string }
  | { readonly t: 'bool'; readonly v: boolean }
  | { readonly t: 'loc' | 'dir'; readonly v: V3 };

interface Rec {
  readonly type: string;
  readonly tokens: Token[];
}

const VERSION = 21800;
/** AutoCAD 2018+'s modeler version, as its own saves write it in the header and asmheader. */
const ASM = '230.7.0.65535';
const PRODUCT = 'Triya CAD';
/** A fixed date keeps saves of the same drawing byte for byte the same. */
const DATE = 'Thu Jan  1 00:00:00 1970';

const ptr = (v: number): Token => ({ t: 'ptr', v });
const int = (v: number): Token => ({ t: 'int', v });
const dbl = (v: number): Token => ({ t: 'dbl', v });
const str = (v: string): Token => ({ t: 'str', v });
const bool = (v: boolean): Token => ({ t: 'bool', v });
const loc = (v: V3): Token => ({ t: 'loc', v });
const dir = (v: V3): Token => ({ t: 'dir', v });
/** Forward and reversed, single and double, in and out: SAB writes false for the first. */
const FORWARD = bool(false);
const REVERSED = bool(true);
const NONE = ptr(-1);

/** The 7.0 entity header: attribute, history id, and for all but these two one more pointer. */
const header = (type: string): Token[] =>
  type === 'transform' || type === 'asmheader' ? [NONE, int(-1)] : [NONE, int(-1), NONE];

const TAU = 2 * Math.PI;
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const onArc = (c: Vec2, r: number, a: number): Vec2 => ({
  x: c.x + r * Math.cos(a),
  y: c.y + r * Math.sin(a),
});
/** An ellipse's point at eccentric anomaly `t`. */
function onEllipse(e: Extract<Edge, { kind: 'ELLIPSE' }>, t: number): Vec2 {
  const m = e.majorAxis;
  const c = Math.cos(t);
  const s = Math.sin(t) * e.ratio;
  return { x: e.center.x + m.x * c - m.y * s, y: e.center.y + m.y * c + m.x * s };
}

/** An edge's ends in the direction it runs (counter-clockwise for arcs and ellipses). */
function ends(e: Edge): [Vec2, Vec2] {
  switch (e.kind) {
    case 'LINE':
      return [e.start, e.end];
    case 'ARC':
      return [onArc(e.center, e.radius, e.startAngle), onArc(e.center, e.radius, e.endAngle)];
    case 'CIRCLE': {
      const p = onArc(e.center, e.radius, 0);
      return [p, p];
    }
    case 'ELLIPSE':
      return [onEllipse(e, e.startParam), onEllipse(e, e.endParam)];
  }
}

const closedEdge = (e: Edge): boolean =>
  e.kind === 'CIRCLE' ||
  (e.kind === 'ELLIPSE' && Math.abs(e.endParam - e.startParam - TAU) < 1e-12);

/** Points along an edge as it runs, for the loop's area. */
function sample(e: Edge): Vec2[] {
  if (e.kind === 'LINE') return [e.start];
  const n = 32;
  const out: Vec2[] = [];
  if (e.kind === 'ELLIPSE') {
    let sweep = e.endParam - e.startParam;
    if (sweep <= 0) sweep += TAU;
    for (let i = 0; i < n; i++) out.push(onEllipse(e, e.startParam + (sweep * i) / n));
    return out;
  }
  const [start, end] = e.kind === 'CIRCLE' ? [0, TAU] : [e.startAngle, e.endAngle];
  let sweep = end - start;
  if (sweep <= 0) sweep += TAU;
  for (let i = 0; i < n; i++) out.push(onArc(e.center, e.radius, start + (sweep * i) / n));
  return out;
}

/**
 * A loop's edges in walking order, each with whether it is walked as it runs (`forward`); the
 * loop given may hold its edges in order without saying which way each goes (RegionLoop).
 */
export function walkLoop(edges: readonly Edge[]): { edge: Edge; forward: boolean }[] | string {
  if (edges.length === 0) return 'an empty loop';
  if (edges.length === 1) {
    return closedEdge(edges[0]!) ? [{ edge: edges[0]!, forward: true }] : 'an open loop';
  }
  if (edges.some(closedEdge)) return 'a closed edge in a loop of several';
  const size = Math.max(
    1,
    ...edges.flatMap(ends).map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))),
  );
  const tol = size * 1e-9;
  const [a0, b0] = ends(edges[0]!);
  const [a1, b1] = ends(edges[1]!);
  // The first edge goes towards the end it shares with the second.
  const firstForward = Math.min(dist(b0, a1), dist(b0, b1)) <= Math.min(dist(a0, a1), dist(a0, b1));
  const out = [{ edge: edges[0]!, forward: firstForward }];
  let at = firstForward ? b0 : a0;
  const start = firstForward ? a0 : b0;
  for (const e of edges.slice(1)) {
    const [a, b] = ends(e);
    if (dist(a, at) <= tol) {
      out.push({ edge: e, forward: true });
      at = b;
    } else if (dist(b, at) <= tol) {
      out.push({ edge: e, forward: false });
      at = a;
    } else return 'a loop whose edges do not meet';
  }
  if (dist(at, start) > tol) return 'an open loop';
  return out;
}

/** Twice the signed area a walked loop encloses (positive counter-clockwise). */
function walkedArea(walk: readonly { edge: Edge; forward: boolean }[]): number {
  const pts: Vec2[] = [];
  for (const { edge, forward } of walk) {
    const s = sample(edge);
    if (forward) pts.push(...s);
    else {
      const [, end] = ends(edge);
      pts.push(end, ...s.slice(1).reverse());
    }
  }
  let a = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  });
  return a;
}

/** Why `loops` cannot be written as a new ACIS body; none when it can. */
export function newRegionProblems(loops: readonly RegionLoop[]): string[] {
  if (loops.length === 0) return ['a REGION without a boundary'];
  const out: string[] = [];
  for (const l of loops) {
    const w = walkLoop(l.edges);
    if (typeof w === 'string') out.push(w);
    else if (Math.abs(walkedArea(w)) === 0) out.push('a loop enclosing no area');
  }
  return [...new Set(out)];
}

/**
 * SAB data for a region bounded by `loops` at WCS Z `elevation`, its faces facing +Z. Each
 * face's largest loop is its outer boundary, the rest its holes.
 */
export function regionSab(loops: readonly RegionLoop[], elevation = 0): Uint8Array {
  const problems = newRegionProblems(loops);
  if (problems.length > 0) throw new Error(`REGION: ${problems.join(', ')}`);
  const recs: Rec[] = [];
  const add = (type: string, ...tokens: Token[]): number => {
    recs.push({ type, tokens: [...header(type), ...tokens] });
    return recs.length - 1;
  };
  /** Fills a record's tokens once the pointers it needs exist. */
  const set = (i: number, ...tokens: Token[]) => {
    recs[i] = { type: recs[i]!.type, tokens: [...header(recs[i]!.type), ...tokens] };
  };
  const p3 = (p: Vec2): V3 => [p.x, p.y, elevation];

  add('asmheader', str(ASM));
  const body = add('body');
  const lump = add('lump');
  const xf = add(
    'transform',
    dir([1, 0, 0]),
    dir([0, 1, 0]),
    dir([0, 0, 1]),
    dir([0, 0, 0]),
    dbl(1),
    bool(false),
    bool(false),
    bool(false),
  );
  const shell = add('shell');
  set(body, ptr(lump), NONE, ptr(xf));
  set(lump, NONE, ptr(shell), ptr(body));

  const byFace = new Map<number, RegionLoop[]>();
  for (const l of loops) byFace.set(l.face, [...(byFace.get(l.face) ?? []), l]);
  const faces = [...byFace.values()];
  const faceIds = faces.map(() => add('face'));
  set(shell, NONE, NONE, ptr(faceIds[0]!), NONE, ptr(lump));

  faces.forEach((faceLoops, f) => {
    const walks = faceLoops.map((l) => walkLoop(l.edges) as { edge: Edge; forward: boolean }[]);
    const areas = walks.map(walkedArea);
    const outer = areas.reduce((m, a, i) => (Math.abs(a) > Math.abs(areas[m]!) ? i : m), 0);
    // The outer loop first, counter-clockwise; holes clockwise.
    const order = [outer, ...walks.keys()].filter((i, k, all) => all.indexOf(i) === k);
    const first = walks[outer]![0]!;
    const origin = ends(first.edge)[0];
    const surface = add(
      'plane-surface',
      loc(p3(origin)),
      dir([0, 0, 1]),
      dir([1, 0, 0]),
      FORWARD,
      bool(false),
      bool(false),
      bool(false),
      bool(false),
    );
    const loopIds = order.map(() => add('loop'));
    set(
      faceIds[f]!,
      f + 1 < faceIds.length ? ptr(faceIds[f + 1]!) : NONE,
      ptr(loopIds[0]!),
      ptr(shell),
      NONE,
      ptr(surface),
      FORWARD,
      REVERSED, // double sided
      FORWARD, // out
    );
    order.forEach((li, k) => {
      let walk = walks[li]!;
      const ccw = areas[li]! > 0;
      if (ccw !== (k === 0)) {
        walk = walk.map((w) => ({ edge: w.edge, forward: !w.forward })).reverse();
      }
      const coedges = walk.map(() => add('coedge'));
      // Vertices are shared by neighbouring edges: the vertex where walk step i starts.
      const vertexAt = walk.map(() => -1);
      const points: Vec2[] = walk.map((w) => (w.forward ? ends(w.edge)[0] : ends(w.edge)[1]));
      walk.forEach((w, i) => {
        const e = w.edge;
        const edgeId = add('edge');
        const startStep = w.forward ? i : (i + 1) % walk.length;
        const endStep = w.forward ? (i + 1) % walk.length : i;
        // A vertex names the first edge made at it, and which end of that edge it is (0 the
        // start, 1 the end), as AutoCAD's sample writes them.
        const vertex = (step: number, end: 0 | 1) => {
          if (vertexAt[step]! < 0) {
            const point = add('point', loc(p3(points[step]!)));
            vertexAt[step] = add('vertex', ptr(edgeId), int(end), ptr(point));
          }
          return vertexAt[step]!;
        };
        const sv = vertex(startStep, 0);
        const ev = walk.length === 1 ? sv : vertex(endStep, 1);
        let curve: number;
        let t0: number;
        let t1: number;
        if (e.kind === 'LINE') {
          const d = { x: e.end.x - e.start.x, y: e.end.y - e.start.y };
          const len = Math.hypot(d.x, d.y);
          curve = add(
            'straight-curve',
            loc(p3(e.start)),
            dir([d.x / len, d.y / len, 0]),
            bool(true),
            dbl(0),
            bool(true),
            dbl(len),
          );
          [t0, t1] = [0, len];
        } else if (e.kind === 'ELLIPSE') {
          curve = add(
            'ellipse-curve',
            loc(p3(e.center)),
            dir([0, 0, 1]),
            dir([e.majorAxis.x, e.majorAxis.y, 0]),
            dbl(e.ratio),
            bool(false),
            bool(false),
          );
          t0 = e.startParam;
          t1 = e.endParam;
        } else {
          curve = add(
            'ellipse-curve',
            loc(p3(e.center)),
            dir([0, 0, 1]),
            dir([e.radius, 0, 0]),
            dbl(1),
            bool(false),
            bool(false),
          );
          [t0, t1] = e.kind === 'CIRCLE' ? [0, TAU] : [e.startAngle, e.endAngle];
        }
        if (e.kind !== 'LINE') {
          // Parameters increase along the edge: the end at or past the start, within a turn.
          t0 = ((t0 % TAU) + TAU) % TAU;
          while (t1 <= t0) t1 += TAU;
          while (t1 - t0 > TAU + 1e-12) t1 -= TAU;
        }
        set(
          edgeId,
          ptr(sv),
          dbl(t0),
          ptr(ev),
          dbl(t1),
          ptr(coedges[i]!),
          ptr(curve),
          FORWARD,
          str('unknown'),
        );
        set(
          coedges[i]!,
          ptr(coedges[(i + 1) % walk.length]!),
          ptr(coedges[(i - 1 + walk.length) % walk.length]!),
          NONE,
          ptr(edgeId),
          w.forward ? FORWARD : REVERSED,
          ptr(loopIds[k]!),
          int(0),
          NONE,
        );
      });
      set(
        loopIds[k]!,
        k + 1 < loopIds.length ? ptr(loopIds[k + 1]!) : NONE,
        ptr(coedges[0]!),
        ptr(faceIds[f]!),
      );
    });
  });
  return encode(recs);
}

/** The SAB bytes: signature, header, records, end marker. */
function encode(recs: readonly Rec[]): Uint8Array {
  const out: number[] = [];
  const i32 = (v: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v, true);
    out.push(...b);
  };
  const f64 = (v: number) => {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, v, true);
    out.push(...b);
  };
  const text = (tag: number, s: string) =>
    out.push(tag, s.length, ...[...s].map((c) => c.charCodeAt(0)));
  out.push(...[...'ACIS BinaryFile'].map((c) => c.charCodeAt(0)));
  // Version, record count (0: not given), entity count (the body and its asmheader), flags.
  [VERSION, 0, 2, 12].forEach(i32);
  text(7, PRODUCT);
  text(7, `ASM ${ASM} NT`);
  text(7, DATE);
  // Millimetres per unit, then the resolution and normal tolerances.
  for (const d of [1, 1e-6, 1e-10]) {
    out.push(6);
    f64(d);
  }
  for (const r of recs) {
    const parts = r.type.split('-');
    parts.slice(0, -1).forEach((p) => text(14, p));
    text(13, parts[parts.length - 1]!);
    for (const tok of r.tokens) {
      switch (tok.t) {
        case 'ptr':
          out.push(12);
          i32(tok.v);
          break;
        case 'int':
          out.push(4);
          i32(tok.v);
          break;
        case 'dbl':
          out.push(6);
          f64(tok.v);
          break;
        case 'str':
          text(7, tok.v);
          break;
        case 'bool':
          out.push(tok.v ? 10 : 11);
          break;
        case 'loc':
        case 'dir':
          out.push(tok.t === 'loc' ? 19 : 20);
          tok.v.forEach(f64);
          break;
      }
    }
    out.push(17);
  }
  for (const p of ['End', 'of', 'ASM']) text(14, p);
  text(13, 'data');
  return new Uint8Array(out);
}
