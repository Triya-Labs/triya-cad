// The Library parts the start screen's sample drawings use (M10-24): scripts/corpus/samples.py
// draws its flanges, saddle, nozzle and surface texture symbols from Triya's own Library
// (@triya/library), not from parts of its own, so a sample's blocks are the ones the Library
// palette inserts, under the same names. The script runs in Python (the pinned ezdxf of
// scripts/dxf-audit/requirements.txt), so the parts reach it as a committed JSON file this test
// keeps in step: `TRIYA_UPDATE_FIXTURES=1` (`pnpm samples:library`) rewrites it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  NOZZLE_SET_ON,
  SADDLE,
  b165Flange,
  checkDetail,
  checkSurfaceFinish,
  detailBlockName,
  detailDescription,
  flangeBlockName,
  flangeDescription,
  flangeParts,
  surfaceFinishDescription,
  surfaceFinishName,
  surfaceFinishParts,
  type B165Spec,
  type FlangeView,
  type LibraryPart,
  type SurfaceFinishSpec,
} from '../src/index';
import { describe, expect, it } from 'vitest';

const FILE = fileURLToPath(
  new URL('../../../scripts/corpus/samples/library-parts.json', import.meta.url),
);

/** Millimetres: the samples are drawn on the Triya ISO template. */
const MM = 25.4;

/** The pressure vessel's flanges: Class 150 weld necks, raised face. */
const FLANGES: readonly (readonly [B165Spec, FlangeView])[] = [
  [{ flangeClass: 150, nps: 4, type: 'WN' }, 'side'],
  [{ flangeClass: 150, nps: 4, type: 'WN' }, 'section'],
  [{ flangeClass: 150, nps: 3, type: 'WN' }, 'side'],
  [{ flangeClass: 150, nps: 2, type: 'WN' }, 'side'],
  [{ flangeClass: 150, nps: 20, type: 'WN' }, 'side'],
];

/** The vessel (OD 1200 mm, 12 mm shell) on two 120° saddles. */
const SADDLE_SPEC = {
  vesselOD: 1200,
  height: 900,
  contactAngle: 120,
  baseLength: 1050,
  baseThickness: 16,
  topPlateThickness: 12,
  wearPlateThickness: 10,
  wearPlateAngle: 132,
  boltSpacing: 900,
  holeDiameter: 28,
};

/** Its inlet, N1: NPS 4 Schedule 40 (114.3 x 6.02) set on the shell with a pad. */
const NOZZLE_SPEC = {
  neckOD: 114.3,
  neckThickness: 6.02,
  shellThickness: 12,
  projection: 150,
  padDiameter: 230,
  padThickness: 12,
  weldLeg: 8,
  shellLength: 400,
};

/** The shaft's surface textures, ISO 1302 in millimetres. */
const SURFACES: readonly SurfaceFinishSpec[] = [
  {
    standard: 'ISO',
    process: 'removal-required',
    requirement: 'Ra 0.8',
    method: 'ground',
    height: 2.5,
    extensionLength: 14,
  },
  {
    standard: 'ISO',
    process: 'removal-required',
    requirement: 'Ra 3.2',
    height: 2.5,
    extensionLength: 14,
  },
];

interface LibraryBlockJson {
  readonly name: string;
  readonly description: string;
  readonly parts: readonly LibraryPart[];
}

/** Every number to nine decimals, so the file does not change with the last bit of a sine. */
const rounded = (parts: readonly LibraryPart[]): LibraryPart[] =>
  JSON.parse(
    JSON.stringify(parts, (_k, v: unknown) =>
      typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : v,
    ),
  ) as LibraryPart[];

function blocks(): LibraryBlockJson[] {
  const out: LibraryBlockJson[] = [];
  for (const [spec, view] of FLANGES) {
    const d = b165Flange(spec)!;
    out.push({
      name: flangeBlockName(spec, view),
      description: flangeDescription(d, view),
      parts: rounded(flangeParts(d, view, MM)),
    });
  }
  for (const [g, spec] of [
    [SADDLE, SADDLE_SPEC],
    [NOZZLE_SET_ON, NOZZLE_SPEC],
  ] as const) {
    expect(checkDetail<string>(g, spec)).toBeUndefined();
    out.push({
      name: detailBlockName<string>(g, spec),
      description: detailDescription<string>(g, spec),
      parts: rounded(g.parts(spec as never)),
    });
  }
  for (const spec of SURFACES) {
    expect(checkSurfaceFinish(spec)).toBeUndefined();
    // The texts' style is the drawing's current one, which the script names.
    out.push({
      name: surfaceFinishName(spec),
      description: surfaceFinishDescription(spec),
      parts: rounded(surfaceFinishParts(spec, '')),
    });
  }
  return out;
}

const json = () => `${JSON.stringify({ blocks: blocks() }, null, 1)}\n`;

if (process.env['TRIYA_UPDATE_FIXTURES'] === '1') writeFileSync(FILE, json());

describe('sample drawings: Library parts (M10-24)', () => {
  it('commits the parts @triya/library draws', () => {
    expect(existsSync(FILE)).toBe(true);
    expect(readFileSync(FILE, 'utf8')).toBe(json());
  });

  it('holds only what the script draws: lines, circles, polylines, hatches and texts', () => {
    const drawn = new Set(['CIRCLE', 'HATCH', 'LINE', 'LWPOLYLINE', 'TEXT']);
    for (const b of blocks()) for (const p of b.parts) expect(drawn, b.name).toContain(p.geom.kind);
  });
});
