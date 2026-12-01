// M10-28: a drawing opens on the tab it was saved on, as AutoCAD opens it. TILEMODE 0 is a
// layout tab, the drawing's current layout (the one *Paper_Space holds); TILEMODE 1, or a drawing
// that leaves it out, the Model tab. shaft-sheet.dxf (M10-24) is saved on Layout1; flanged-shaft.dxf
// and the DXF and DWG every spec opens are saved in model space.
// M10-29: a save records the tab shown (TILEMODE, and the layout shown made the current one), so
// the drawing reopens there: shaft-sheet.dxf saved from Model reopens on Model, flanged-shaft.dxf
// saved from Layout2 on Layout2.
// M10-30: a layout added since the drawing opened (the + tab) and saved on reopens on it too: the
// save writes its new block as *Paper_Space, whose entities a DXF holds in ENTITIES.
// M10-31: a named paper-space UCS goes with its layout: saved on another layout, the drawing
// reopens there, the layout that was current keeping the UCS in its LAYOUT (DXF 345).
// TRIYA_SHOTS=<dir> saves the PR's screenshots.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  DWG,
  DXF,
  enterCommand,
  expectDrawn,
  expectShown,
  openWithPicker,
  withFileInput,
} from '../app/page';
import { CORPUS, startApp } from '../app/server';

const SAMPLES = path.join(CORPUS, '../self-authored/samples');
const SHOTS = process.env['TRIYA_SHOTS'];

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

const tabs = (page: Page) => page.getByRole('tablist', { name: 'Model and layouts' });

async function expectTab(page: Page, name: string): Promise<void> {
  await expect(tabs(page).getByRole('tab', { name, exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
}

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.mouse.move(640, 600);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

test('a drawing saved on a layout opens on it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(app.url);
  await openWithPicker(page, path.join(SAMPLES, 'shaft-sheet.dxf'));
  await expectShown(page, 'shaft-sheet.dxf');
  await expectTab(page, 'Layout1');
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  await expectDrawn(page, { timeout: 15_000 });
  await shot(page, '1-shaft-sheet-on-layout1');
  // The Model tab is a click away, as ever.
  await tabs(page).getByRole('tab', { name: 'Model', exact: true }).click();
  await expectTab(page, 'Model');
  await expect(page.getByTestId('space')).toHaveText('MODEL');
  expect(errors).toEqual([]);
});

for (const file of [path.join(SAMPLES, 'flanged-shaft.dxf'), DXF, DWG])
  test(`a drawing saved in model space opens there: ${path.basename(file)}`, async ({ page }) => {
    await page.goto(app.url);
    await openWithPicker(page, file);
    await expectShown(page, path.basename(file));
    await expectTab(page, 'Model');
    await expect(page.getByTestId('space')).toHaveText('MODEL');
    if (file.endsWith('flanged-shaft.dxf')) {
      await expectDrawn(page, { timeout: 15_000 });
      await shot(page, '2-flanged-shaft-on-model');
    }
  });

/**
 * Saves the drawing shown with Ctrl+S as a download (no File System Access), and returns the
 * file it wrote.
 */
async function saveDownload(page: Page, name: string): Promise<string> {
  await page.evaluate(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  const downloading = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(name);
  const file = test.info().outputPath(name);
  await download.saveAs(file);
  return file;
}

for (const [sample, from, to] of [
  ['shaft-sheet.dxf', 'Layout1', 'Model'],
  ['flanged-shaft.dxf', 'Model', 'Layout2'],
] as const)
  test(`a save records the tab shown: ${sample} saved on ${to}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(app.url);
    await openWithPicker(page, path.join(SAMPLES, sample));
    await expectShown(page, sample);
    await expectTab(page, from);
    await tabs(page).getByRole('tab', { name: to, exact: true }).click();
    await expectTab(page, to);
    await expectDrawn(page, { timeout: 15_000 });
    await shot(page, `${sample === 'shaft-sheet.dxf' ? 3 : 5}-${sample}-saved-on-${to}`);
    await withFileInput(page);
    const saved = await saveDownload(page, sample);
    // Showing a tab is no edit: the save leaves nothing unsaved.
    await expect(page.locator('.doc-tab', { hasText: sample })).toHaveAttribute(
      'data-dirty',
      'false',
    );

    await page.goto(app.url);
    await openWithPicker(page, saved);
    await expectShown(page, sample);
    await expectTab(page, to);
    await expect(page.getByTestId('space')).toHaveText(to === 'Model' ? 'MODEL' : 'PAPER');
    await expectDrawn(page, { timeout: 15_000 });
    await shot(page, `${sample === 'shaft-sheet.dxf' ? 4 : 6}-${sample}-reopened-on-${to}`);
    expect(errors).toEqual([]);
  });

test('a save on a layout added since the drawing opened reopens on it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(app.url);
  await openWithPicker(page, path.join(SAMPLES, 'shaft-sheet.dxf'));
  await expectShown(page, 'shaft-sheet.dxf');
  await expectTab(page, 'Layout1');
  await page
    .getByRole('navigation', { name: 'Layouts' })
    .getByRole('button', { name: 'New Layout' })
    .click();
  // Waits for the new tab: read at once, the last tab can still be Layout2.
  const name = 'Layout3';
  await expect(tabs(page).getByRole('tab')).toHaveText(['Model', 'Layout1', 'Layout2', name]);
  const sheet = tabs(page).getByRole('tab', { name, exact: true });
  await sheet.click();
  await expectTab(page, name);
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  // A circle on the new sheet, by a radius no other circle in the drawing has.
  await enterCommand(page, 'CIRCLE');
  await enterCommand(page, '100,100');
  await enterCommand(page, '12.345');
  await expectDrawn(page, { timeout: 15_000 });
  await shot(page, '7-shaft-sheet-saved-on-new-layout');
  await withFileInput(page);
  const saved = await saveDownload(page, 'shaft-sheet.dxf');
  // The new sheet is the current layout, so its circle is in ENTITIES, not in a block.
  const dxf = readFileSync(saved, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim());
  const section = (title: string) => {
    const at = dxf.findIndex(
      (l, i) => l === title && dxf[i - 1] === '2' && dxf[i - 2] === 'SECTION',
    );
    return dxf.slice(at, dxf.indexOf('ENDSEC', at));
  };
  expect(section('ENTITIES')).toContain('12.345');
  expect(section('BLOCKS')).not.toContain('12.345');

  await page.goto(app.url);
  await openWithPicker(page, saved);
  await expectShown(page, 'shaft-sheet.dxf');
  await expectTab(page, name);
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  await expectDrawn(page, { timeout: 15_000 });
  await shot(page, '8-shaft-sheet-reopened-on-new-layout');
  expect(errors).toEqual([]);
});

test('a save on another layout carries a named paper-space UCS with its layout', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(app.url);
  await openWithPicker(page, path.join(SAMPLES, 'shaft-sheet.dxf'));
  await expectShown(page, 'shaft-sheet.dxf');
  await expectTab(page, 'Layout1');
  // A UCS of Layout1's paper space, saved under a name: $PUCSNAME names it.
  await enterCommand(page, 'UCS');
  await enterCommand(page, '20,10');
  await enterCommand(page, '');
  await enterCommand(page, 'UCS');
  await enterCommand(page, 'NA');
  await enterCommand(page, 'S');
  await enterCommand(page, 'SHEET');
  await expectDrawn(page, { timeout: 15_000 });
  await shot(page, '1-named-ucs-on-layout1');
  await tabs(page).getByRole('tab', { name: 'Layout2', exact: true }).click();
  await expectTab(page, 'Layout2');
  await expectDrawn(page, { timeout: 15_000 });
  await shot(page, '2-saved-on-layout2');
  await withFileInput(page);
  const saved = await saveDownload(page, 'shaft-sheet.dxf');
  const dxf = readFileSync(saved, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim());
  // Layout2 has no named UCS, so the header names none; Layout1 keeps SHEET's record in its 345.
  // Group codes are at even lines, values at odd ones.
  const code = (at: number, wanted: string, step: number): string | undefined => {
    for (let i = at - 1; i > 0 && i < dxf.length && dxf[i] !== '0'; i += 2 * step)
      if (dxf[i] === wanted) return dxf[i + 1];
    return undefined;
  };
  const value = (v: string, c: string) =>
    dxf.findIndex((l, i) => i % 2 === 1 && l === v && dxf[i - 1] === c);
  expect(dxf[value('$PUCSNAME', '9') + 2]).toBe('');
  const ucs = code(value('SHEET', '2'), '5', -1);
  expect(ucs).toMatch(/^[0-9A-F]+$/);
  expect(code(value('Layout1', '1'), '345', 1)).toBe(ucs);

  await page.goto(app.url);
  await openWithPicker(page, saved);
  await expectShown(page, 'shaft-sheet.dxf');
  await expectTab(page, 'Layout2');
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  await expectDrawn(page, { timeout: 15_000 });
  await shot(page, '3-reopened-on-layout2');
  expect(errors).toEqual([]);
});
