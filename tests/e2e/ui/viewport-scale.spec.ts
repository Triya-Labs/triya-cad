// M11-06 (A-003, PRD FR-L3): a layout viewport's scale and display lock set without typing, as
// AutoCAD 2024's status bar (Viewport Scale, Lock/Unlock Viewport) and Properties palette
// (Misc: Display locked, Standard scale, Custom scale) set them. A new metric drawing's 1000 mm
// circle, shown in Layout1's viewport made current by a double click, is set to 1:50 from the
// status bar's list and locked by its padlock button; Properties shows both; the plot at 1:1 draws
// the circle 20 mm across; the save reopens with the viewport at 1:50 and locked.
// TRIYA_SHOTS=<dir> saves the PR's screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { pdfPathWidths } from '../../../packages/testkit/src/pdf/read';
import {
  activeCanvas,
  enterCommand,
  expectDrawn,
  expectInputsRead,
  expectNoModalDialog,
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

const SHOTS = process.env['TRIYA_SHOTS'];
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: 'disabled' });
};

const prompt = (page: Page) => page.getByTestId('command-prompt');
const layoutTab = (page: Page, name: string) =>
  page.getByRole('tablist', { name: 'Model and layouts' }).getByRole('tab', { name, exact: true });
const scaleButton = (page: Page) => page.getByRole('button', { name: 'Viewport Scale' });
const lockButton = (page: Page) => page.getByRole('button', { name: 'Lock/Unlock Viewport' });

/** Types `text` and Enter at the command line, and waits for `next`. */
async function type(page: Page, text: string, next: string | RegExp = 'Command:'): Promise<void> {
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(prompt(page)).toHaveText(next);
}

/** Double-clicks the middle of the sheet, inside Layout1's viewport: it is made current. */
async function intoViewport(page: Page): Promise<void> {
  const box = (await activeCanvas(page).boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId('space')).toHaveText('MODEL');
  await expect(activeCanvas(page)).not.toHaveAttribute('data-viewport', '');
}

/**
 * The status bar holds all its items at 1280 px with the viewport's controls in it: none cut off
 * at its end, none wrapped onto a second line.
 */
async function expectStatusBarFits(page: Page): Promise<void> {
  const bar = page.locator('footer.status-bar');
  const fit = await bar.evaluate((e) => ({
    overflow: e.scrollWidth - e.clientWidth,
    tallest: Math.max(...[...e.children].map((c) => c.getBoundingClientRect().height)),
  }));
  expect(fit.overflow).toBeLessThanOrEqual(0);
  expect(fit.tallest).toBeLessThan(24);
}

/** Saves the drawing shown with Ctrl+S as a download, and returns the file it wrote. */
async function saveDownload(page: Page, name: string): Promise<string> {
  await page.evaluate(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  const downloading = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const download = await downloading;
  const file = test.info().outputPath(name);
  await download.saveAs(file);
  return file;
}

/** The Properties palette for the viewport selected (Ctrl+A in paper space). */
async function viewportProperties(page: Page) {
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+1');
  const palette = page.getByRole('complementary', { name: 'Properties' });
  await expect(palette).toBeVisible();
  // The new drawing's Layout1 holds its viewport alone.
  await expect(palette.getByRole('combobox', { name: 'Objects selected' })).toHaveText(
    'Viewport (1)',
  );
  return palette;
}

test('a layout viewport is set to 1:50 and locked without typing, plots at 1:50 and keeps both', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(app.url);
  await page.getByTestId('start').getByRole('button', { name: 'New drawing' }).click();
  await expectShown(page, 'Drawing1.dxf');
  await expect(prompt(page)).toHaveText('Command:');
  // A part 1000 mm across, around the origin.
  await enterCommand(page, 'CIRCLE');
  await type(page, '0,0', /^Specify radius of circle/);
  await type(page, '500');
  await expectInputsRead(page);

  await layoutTab(page, 'Layout1').click();
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  await expectDrawn(page, { timeout: 15_000 });
  // Nothing selected in paper space: no viewport scale to show.
  await expect(scaleButton(page)).toHaveCount(0);

  // The viewport made current: its scale (fitted to the part on first show, not a listed one).
  await intoViewport(page);
  await expect(scaleButton(page)).toBeVisible();
  await expect(scaleButton(page)).not.toHaveText(/^1:50 /);
  await expect(lockButton(page)).toHaveAttribute('aria-pressed', 'false');

  // 1:50 picked from the status bar's list.
  await scaleButton(page).click();
  const menu = page.getByRole('menu', { name: 'Viewport scales' });
  await expect(menu).toBeVisible();
  await shot(page, 'after-1-viewport-scale-list');
  await menu.getByRole('menuitemradio', { name: '1:50', exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(scaleButton(page)).toHaveText('1:50 ▴');
  // Locked: the list is unavailable until it is unlocked.
  await lockButton(page).click();
  await expect(lockButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(scaleButton(page)).toBeDisabled();
  await expectStatusBarFits(page);
  await shot(page, 'after-2-viewport-1-50-locked');

  // Back on the sheet: Properties shows the viewport's scale and lock, its scale rows read only.
  await enterCommand(page, 'PSPACE');
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  const palette = await viewportProperties(page);
  await expect(palette.getByLabel('Standard scale', { exact: true })).toHaveText(/1:50/);
  await expect(palette.getByLabel('Display locked', { exact: true })).toHaveValue('yes');
  await expect(palette.getByLabel('Custom scale', { exact: true })).toHaveText(/0\.02/);
  // The selected viewport is what the status bar shows in paper space.
  await expect(scaleButton(page)).toHaveText('1:50 ▴');
  await expectStatusBarFits(page);
  await shot(page, 'after-3-viewport-properties');
  await page.keyboard.press('Control+1');
  await page.keyboard.press('Escape');

  // Plotted on the layout's page setup (1:1): the circle is 1000 / 50 = 20 mm across.
  await page.keyboard.press('Control+p');
  const dialog = page.getByRole('dialog', { name: /^Plot - / });
  await expect(dialog.getByRole('heading')).toHaveText('Plot - Layout1');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'OK' }).click(),
  ]);
  await expectNoModalDialog(page);
  const widths = await pdfPathWidths(new Uint8Array(fs.readFileSync((await download.path())!)));
  expect(widths.some((w) => Math.abs(w - 20) < 0.05)).toBe(true);

  // Saved and opened again: the viewport keeps 1:50 and its lock.
  await withFileInput(page);
  const saved = await saveDownload(page, 'Drawing1.dxf');
  await page.goto(app.url);
  await openWithPicker(page, saved);
  await expectShown(page, 'Drawing1.dxf');
  await layoutTab(page, 'Layout1').click();
  await expectDrawn(page, { timeout: 15_000 });
  await intoViewport(page);
  await expect(scaleButton(page)).toHaveText('1:50 ▴');
  await expect(lockButton(page)).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'after-4-reopened-1-50-locked');
  expect(errors).toEqual([]);
});
