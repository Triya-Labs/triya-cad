// M11-14 (findings G-004, G-006, B-007): the beta testers' block and reference steps, end to end
// in the app. -BEDIT refuses a dynamic block with REFEDIT's words, since its references draw the
// states AutoCAD saved (PRD non-goal 2); TRANSPARENCY and Properties' Background transparency turn
// a raster image's clear pixels opaque and back; a unitless drawing inserted into a millimetre one
// asks what it was drawn in and is scaled by the answer (PRD FR-F9). The rules are unit-tested in
// packages/engine (block-editor, image-commands, wblock, xref-attach) and the save in
// packages/testkit (raster/image-commands).
// TRIYA_SHOTS=<dir> writes the screenshots the PR shows.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  colourAt,
  enterCommand,
  expectShown,
  openWithDrop,
  openWithPicker,
  viewOf,
} from '../app/page';
import { startApp } from '../app/server';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

const ROOT = path.join(import.meta.dirname, '../../..');
const FIXTURES = path.join(ROOT, 'packages/testkit/fixtures');
const SHOTS = process.env['TRIYA_SHOTS'];
const prompt = (page: Page) => page.getByTestId('command-prompt');
const log = (page: Page) => page.getByRole('log', { name: 'Recent command lines' });

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  // Off the canvas, so no crosshair or tooltip shows.
  await page.mouse.move(640, 752);
  await page.screenshot({ path: path.join(SHOTS, name), animations: 'disabled' });
}

/** Types `text` and Enter at the command line, and waits for `next`. */
async function type(page: Page, text: string, next: string | RegExp = 'Command:'): Promise<void> {
  if (text) await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(prompt(page)).toHaveText(next);
}

test('-BEDIT refuses a dynamic block with REFEDIT’s words (G-004)', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(app.url);
  await openWithPicker(
    page,
    path.join(
      ROOT,
      'corpus/public/third-party/acadsharp/dynamic-blocks/BLOCKVISIBILITYPARAMETER.dxf',
    ),
  );
  await expectShown(page, 'BLOCKVISIBILITYPARAMETER.dxf');
  await enterCommand(page, '-BEDIT');
  await expect(prompt(page)).toHaveText('Enter block name or [?]:');
  await type(page, 'block_visibility_parameter', 'Enter block name or [?]:');
  await expect(log(page)).toContainText(
    '** An anonymous or dynamic block cannot be edited in place **',
  );
  await type(page, '');
  // The Block Editor never opened: the layout tabs are still there.
  await expect(page.getByRole('tab', { name: 'Model' })).toBeVisible();
  await shot(page, 'after-1-bedit-dynamic-refused.png');
});

test('TRANSPARENCY and Background transparency hide and show what lies under an image’s clear pixels (G-006)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto(app.url);
  // Image A: checker.png at 0,0, 0.5 a pixel, transparency on; its lower right quadrant clear.
  await openWithDrop(page, path.join(FIXTURES, 'raster/checker.png'));
  await openWithPicker(page, path.join(FIXTURES, 'raster/raster-images.dxf'));
  await expectShown(page, 'raster-images.dxf');
  await type(page, 'ZOOM', /^Specify corner of window/);
  await type(page, 'W', /^Specify first corner/);
  await type(page, '-1,-1', /^Specify opposite corner/);
  await type(page, '5,5');
  // A wide white polyline behind A's clear quadrant: it shows through while A's background is
  // transparent and is hidden while A is opaque, as AutoCAD's TRANSPARENCY documents.
  await type(page, 'PLINE', 'Specify start point:');
  await type(page, '2.25,1', /^Specify next point/);
  await type(page, 'W', /^Specify starting width/);
  await type(page, '1.5', /^Specify ending width/);
  await type(page, '1.5', /^Specify next point/);
  await type(page, '3.75,1', /^Specify next point/);
  await type(page, '');
  await type(page, 'DRAWORDER', 'Select objects:');
  await type(page, 'L', /^Select objects/);
  await type(page, '', /^Enter object ordering option/);
  await type(page, 'B');
  const v = await viewOf(page);
  const behind = async () => {
    const [r, g, b] = await colourAt(page, v.at(3, 1));
    return r! > 200 && g! > 200 && b! > 200;
  };
  await expect.poll(behind, { timeout: 30_000 }).toBe(true);
  await shot(page, 'before-2-transparency-on.png');

  await enterCommand(page, 'TRANSPARENCY');
  await expect(prompt(page)).toHaveText('Select image(s):');
  // A's bottom edge.
  const edge = v.at(2, 0);
  await page.mouse.click(edge.x, edge.y);
  await type(page, '', 'Enter transparency mode [ON/OFF] <ON>:');
  await type(page, 'OFF');
  await expect.poll(behind, { timeout: 30_000 }).toBe(false);
  await shot(page, 'after-2-transparency-off.png');

  // Properties: Misc > Background transparency, Yes again.
  await page.mouse.click(edge.x, edge.y);
  await page.keyboard.press('Control+1');
  const palette = page.getByRole('complementary', { name: 'Properties' });
  await expect(palette).toBeVisible();
  const row = palette.getByLabel('Background transparency', { exact: true });
  await expect(row).toHaveValue('no');
  await row.selectOption('yes');
  await expect.poll(behind, { timeout: 30_000 }).toBe(true);
  await shot(page, 'after-3-background-transparency-yes.png');
});

test('a unitless drawing inserted into a millimetre drawing asks its units (B-007)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto(app.url);
  // xref-grandchild.dxf has $INSUNITS 0; house-plan.dxf is in millimetres.
  await openWithPicker(page, path.join(FIXTURES, 'xref/xref-grandchild.dxf'));
  await expectShown(page, 'xref-grandchild.dxf');
  await openWithPicker(page, path.join(ROOT, 'corpus/public/self-authored/samples/house-plan.dxf'));
  await expectShown(page, 'house-plan.dxf');
  await enterCommand(page, '-INSERT');
  await expect(prompt(page)).toHaveText(/^Enter block name or \[\?\]/);
  await type(
    page,
    'xref-grandchild',
    'Specify the units it was drawn in [Inches/Feet/Millimeters/Centimeters/MEters/Unitless] <Millimeters>:',
  );
  await expect(log(page)).toContainText('Drawing "xref-grandchild" has no units.');
  await shot(page, 'after-4-unitless-insert-asks.png');
  await type(page, 'I', 'Specify insertion point or [Basepoint/Scale/X/Y/Z/Rotate]:');
  await expect(log(page)).toContainText('Units: Inches   Conversion:  25.4000');
  await type(page, '0,0', /^Enter X scale factor/);
  await type(page, '', /^Enter Y scale factor/);
  await type(page, '', /^Specify rotation angle/);
  await type(page, '');
  await shot(page, 'after-5-unitless-inserted-in-inches.png');
});
