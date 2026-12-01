// The start screen's sample pictures (M10-24) are their drawings' reviewed golden images (M1-24),
// reduced (thumbnail.ts), so a picture is what the sample opens as and stays so: a golden image
// that changes fails this test until `TRIYA_UPDATE_FIXTURES=1` (`pnpm samples:thumbnails`)
// writes the picture again. Each is small enough for a throttled cold start (under 40 KB).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { thumbnail } from './thumbnail';

const repo = (p: string) => fileURLToPath(new URL(`../../../../${p}`, import.meta.url));
const GOLDEN = 'corpus/public/refs/golden/self-authored/samples';

/** Each picture and the golden image it is made from: the space the sample opens in. */
const SAMPLE_PICTURES: Readonly<Record<string, string>> = {
  'flanged-shaft.png': `${GOLDEN}/flanged-shaft.dxf/model.png`,
  'house-plan.png': `${GOLDEN}/house-plan.dxf/model.png`,
  'pipe-rack.png': `${GOLDEN}/pipe-rack.dxf/model.png`,
  'pressure-vessel.png': `${GOLDEN}/pressure-vessel.dxf/model.png`,
  'shaft-sheet.png': `${GOLDEN}/shaft-sheet.dxf/layout-Layout1.png`,
  'single-line.png': `${GOLDEN}/single-line.dxf/model.png`,
};

const picture = (name: string) => repo(`assets/samples/${name}`);

if (process.env['TRIYA_UPDATE_FIXTURES'] === '1') {
  for (const [name, golden] of Object.entries(SAMPLE_PICTURES))
    writeFileSync(picture(name), thumbnail(readFileSync(repo(golden))));
}

describe('sample pictures (M10-24)', () => {
  it.each(Object.entries(SAMPLE_PICTURES))('%s is its golden image reduced', (name, golden) => {
    const committed = readFileSync(picture(name));
    expect(Buffer.compare(committed, thumbnail(readFileSync(repo(golden)))), name).toBe(0);
  });

  it.each(Object.keys(SAMPLE_PICTURES))('%s is 320 x 200 and under 40 KB', (name) => {
    const bytes = readFileSync(picture(name));
    const png = PNG.sync.read(bytes);
    expect([png.width, png.height]).toEqual([320, 200]);
    expect(bytes.length).toBeLessThan(40 * 1024);
  });
});
