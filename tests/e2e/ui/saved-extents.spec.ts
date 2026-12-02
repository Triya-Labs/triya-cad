// M11-03 (testing campaign B-004): a save writes the drawing's extents in the header, as AutoCAD
// does (DXF reference, HEADER: $EXTMIN / $EXTMAX "X, Y, and Z drawing extents lower-left / upper-
// right corner (in WCS)"; $PEXTMIN / $PEXTMAX the current layout's paper space). Saves kept the
// values the file was opened with, 1E+20 to -1E+20 in a new drawing, so other programs that frame
// the header's extents showed nothing. The extents are the renderer's measure, text by its glyphs.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  enterCommand,
  expectInputsRead,
  expectShown,
  openWithPicker,
  withFileInput,
} from '../app/page';
import { startApp } from '../app/server';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

/** Saves the drawing shown with Ctrl+S as a download, and returns the DXF it wrote. */
async function saveDownload(page: Page, name: string): Promise<string> {
  await withFileInput(page);
  await page.evaluate(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await expectInputsRead(page);
  const downloading = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(name);
  const file = test.info().outputPath(name);
  await download.saveAs(file);
  return readFileSync(file, 'utf8');
}

/** A header point variable of a DXF's text: its X, Y and Z. */
function headerPoint(dxf: string, name: string): [number, number, number] {
  const m = new RegExp(
    `\\$${name.slice(1)}\\r?\\n *10\\r?\\n(.+)\\r?\\n *20\\r?\\n(.+)\\r?\\n *30\\r?\\n(.+)\\r?\\n`,
  ).exec(dxf);
  expect(m, `${name} in the header`).not.toBeNull();
  return [Number(m![1]), Number(m![2]), Number(m![3])];
}

test('a new drawing saves the extents of what is drawn (B-004)', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(app.url);
  await page.getByTestId('start').getByRole('button', { name: 'New drawing' }).click();
  await expectShown(page, 'Drawing1.dxf');
  // The finding's steps: LINE 0,0 to 100,50; CIRCLE at 50,50 radius 25.
  for (const input of ['LINE', '0,0', '100,50', '']) await enterCommand(page, input);
  for (const input of ['CIRCLE', '50,50', '25']) await enterCommand(page, input);
  const dxf = await saveDownload(page, 'Drawing1.dxf');
  expect(headerPoint(dxf, '$EXTMIN')).toEqual([0, 0, 0]);
  expect(headerPoint(dxf, '$EXTMAX')).toEqual([100, 75, 0]);
  // Layout1, the current layout, is measured too: its sheet's objects, not the empty space's.
  const [minX, minY] = headerPoint(dxf, '$PEXTMIN');
  const [maxX, maxY] = headerPoint(dxf, '$PEXTMAX');
  expect(minX).toBeLessThan(maxX);
  expect(minY).toBeLessThan(maxY);
  expect(Math.max(Math.abs(minX), Math.abs(maxX), Math.abs(minY), Math.abs(maxY))).toBeLessThan(
    1e6,
  );
});

test('a save counts text by its glyphs in the extents', async ({ page }) => {
  // A short LINE at the origin and a TEXT 10 units tall at (100, 50), with no extents stated.
  const file = test.info().outputPath('far-text.dxf');
  writeFileSync(
    file,
    [
      ...['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1015'],
      ...['9', '$HANDSEED', '5', 'FFFF', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'],
      ...['0', 'LINE', '5', '100', '100', 'AcDbEntity', '8', '0', '100', 'AcDbLine'],
      ...['10', '0', '20', '0', '30', '0', '11', '10', '21', '0', '31', '0'],
      ...['0', 'TEXT', '5', '101', '100', 'AcDbEntity', '8', '0', '100', 'AcDbText'],
      ...['10', '100', '20', '50', '30', '0', '40', '10', '1', 'FAR TEXT', '100', 'AcDbText'],
      ...['0', 'ENDSEC', '0', 'EOF', ''],
    ].join('\r\n'),
  );
  await page.goto(app.url);
  await openWithPicker(page, file);
  await expectShown(page, 'far-text.dxf');
  // An R2000 DXF is saved under a new name (M11-08).
  const dxf = await saveDownload(page, 'far-text-2018.dxf');
  const [minX, minY] = headerPoint(dxf, '$EXTMIN');
  const [maxX, maxY] = headerPoint(dxf, '$EXTMAX');
  expect([minX, minY]).toEqual([0, 0]);
  // The text's glyphs reach well right of its insertion point and up to about its height.
  expect(maxX).toBeGreaterThan(150);
  expect(maxX).toBeLessThan(200);
  expect(maxY).toBeGreaterThan(58);
  expect(maxY).toBeLessThan(62);
});
