// A new REGION's ACIS body (M11-09): the SAB `acis/write.ts` makes reads back, through the same
// reader the corpus's AutoCAD regions go through, as the boundary it was made from; the
// records are laid out as AutoCAD's own AC1032 sample lays them out.
import type { RegionLoop } from '@triya/engine';
import { describe, expect, it } from 'vitest';
import { readSab } from '../src/acis/records';
import { regionBoundary } from '../src/acis/region';
import { moveBody } from '../src/acis/transform';
import { newRegionProblems, regionSab, walkLoop } from '../src/acis/write';

const P = (x: number, y: number) => ({ x, y });
const line = (a: [number, number], b: [number, number]) =>
  ({ kind: 'LINE', start: P(...a), end: P(...b) }) as const;

/** A 10 × 10 square whose top bulges up as a half circle, walked clockwise, with a round hole. */
const bulged: RegionLoop[] = [
  {
    face: 0,
    edges: [
      line([0, 10], [0, 0]),
      { kind: 'ARC', center: P(5, 10), radius: 5, startAngle: 0, endAngle: Math.PI },
      line([10, 0], [10, 10]),
      line([0, 0], [10, 0]),
    ],
  },
  { face: 0, edges: [{ kind: 'CIRCLE', center: P(3, 4), radius: 1 }] },
];

/** Each loop as a set of edges, ends rounded, whatever way the reader runs its lines. */
function shape(loops: readonly RegionLoop[]): string[][] {
  const r = (v: number) => Math.round(v * 1e9) / 1e9 + 0;
  return loops.map((l) =>
    l.edges
      .map((e) => {
        const n = (a: number) => r(((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
        if (e.kind === 'LINE') {
          const [a, b] = [e.start, e.end].map((p) => `${r(p.x)},${r(p.y)}`).sort();
          return `L ${a} ${b}`;
        }
        if (e.kind === 'ARC') {
          return `A ${r(e.center.x)},${r(e.center.y)} ${r(e.radius)} ${n(e.startAngle)} ${n(e.endAngle)}`;
        }
        if (e.kind === 'CIRCLE') return `C ${r(e.center.x)},${r(e.center.y)} ${r(e.radius)}`;
        return `E ${r(e.center.x)},${r(e.center.y)} ${r(e.ratio)} ${n(e.startParam)} ${n(e.endParam)}`;
      })
      .sort(),
  );
}

describe('a new REGION body (M11-09)', () => {
  it('reads back as the boundary it was made from: lines, an arc and a hole', () => {
    const b = regionBoundary(readSab(regionSab(bulged)));
    if (typeof b === 'string') throw new Error(b);
    expect(b.elevation).toBe(0);
    expect(b.down).toBe(false);
    expect(b.loops.map((l) => l.face)).toEqual([0, 0]);
    expect(shape(b.loops)).toEqual(shape(bulged));
  });

  it('runs the outer loop counter-clockwise and a hole clockwise, as ACIS faces need', () => {
    const m = readSab(regionSab(bulged));
    const loops = m.records.flatMap((r, i) => (r.type === 'loop' ? [i] : []));
    expect(loops).toHaveLength(2);
    // The hole's coedge on its circle walks it against the curve: reversed (SAB true).
    const coedges = m.records.filter((r) => r.type === 'coedge');
    expect(coedges).toHaveLength(5);
    const senses = coedges.map((c) => c.fields.find((v) => typeof v === 'boolean'));
    expect(senses.at(-1)).toBe(true);
    // The outer square, given clockwise, is walked counter-clockwise: each edge as it runs.
    expect(senses.slice(0, 4)).toEqual([false, false, false, false]);
  });

  it('writes AutoCAD sample layout: header, asmheader first, one body, an identity transform', () => {
    const data = regionSab([{ face: 0, edges: [{ kind: 'CIRCLE', center: P(0, 0), radius: 2 }] }]);
    expect(String.fromCharCode(...data.subarray(0, 15))).toBe('ACIS BinaryFile');
    const m = readSab(data);
    expect(m.version).toBe(21800);
    expect(m.records.map((r) => r.type).slice(0, 5)).toEqual([
      'asmheader',
      'body',
      'lump',
      'transform',
      'shell',
    ]);
    expect(m.records[0]!.fields).toEqual(['230.7.0.65535']);
    expect(m.records[3]!.fields).toEqual([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [0, 0, 0],
      1,
      false,
      false,
      false,
    ]);
    // Ends with AutoCAD's marker, no record end after it.
    expect(String.fromCharCode(...data.subarray(data.length - 20))).toBe(
      '\x0e\x03End\x0e\x02of\x0e\x03ASM\x0d\x04data',
    );
    // Saves of the same region are byte for byte the same (no clock in the header).
    const again = regionSab([{ face: 0, edges: [{ kind: 'CIRCLE', center: P(0, 0), radius: 2 }] }]);
    expect([...again]).toEqual([...data]);
  });

  it('keeps an ellipse, a full one and an elliptical arc closed by a line, and an elevation', () => {
    const full = regionSab(
      [
        {
          face: 0,
          edges: [
            {
              kind: 'ELLIPSE',
              center: P(5, 5),
              majorAxis: P(4, 0),
              ratio: 0.5,
              startParam: 0,
              endParam: 2 * Math.PI,
            },
          ],
        },
      ],
      7,
    );
    const b = regionBoundary(readSab(full));
    if (typeof b === 'string') throw new Error(b);
    expect(b.elevation).toBe(7);
    expect(b.loops[0]!.edges[0]).toMatchObject({ kind: 'ELLIPSE', ratio: 0.5, center: P(5, 5) });
    const half: RegionLoop = {
      face: 0,
      edges: [
        {
          kind: 'ELLIPSE',
          center: P(0, 0),
          majorAxis: P(0, 3),
          ratio: 0.5,
          startParam: 0,
          endParam: Math.PI,
        },
        line([0, -3], [0, 3]),
      ],
    };
    const h = regionBoundary(readSab(regionSab([half])));
    if (typeof h === 'string') throw new Error(h);
    expect(shape(h.loops)).toEqual(shape([half]));
  });

  it('takes the MOVE, ROTATE and SCALE edits an AutoCAD region takes, in its transform', () => {
    const data = regionSab(bulged);
    const moved = moveBody(data, {
      rotation: 0,
      scale: 2,
      offset: P(100, 0),
      from: 0,
      to: 0,
    });
    if (typeof moved === 'string') throw new Error(moved);
    const b = regionBoundary(readSab(moved));
    if (typeof b === 'string') throw new Error(b);
    expect(b.loops[1]!.edges[0]).toMatchObject({ kind: 'CIRCLE', center: P(106, 8), radius: 2 });
  });

  it('refuses a loop that is open or whose edges do not meet', () => {
    expect(
      newRegionProblems([{ face: 0, edges: [line([0, 0], [1, 0]), line([1, 0], [1, 1])] }]),
    ).toEqual(['an open loop']);
    expect(
      newRegionProblems([
        { face: 0, edges: [line([0, 0], [1, 0]), line([2, 0], [2, 1]), line([2, 1], [0, 0])] },
      ]),
    ).toEqual(['a loop whose edges do not meet']);
    expect(newRegionProblems([])).toEqual(['a REGION without a boundary']);
    expect(walkLoop([line([0, 0], [1, 0]), line([0, 1], [1, 0]), line([0, 1], [0, 0])])).toEqual([
      { edge: line([0, 0], [1, 0]), forward: true },
      { edge: line([0, 1], [1, 0]), forward: false },
      { edge: line([0, 1], [0, 0]), forward: true },
    ]);
  });
});
