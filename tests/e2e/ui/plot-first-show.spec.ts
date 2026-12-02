// M11-02: the Plot dialog and a template layout's first show, from the 1.0.0-beta.1 testing
// campaign's findings (/mnt/project-files/testing/findings/A.md):
//
// - BUG-001 (dialog part): picking a plot style table ticks "Plot with plot styles", as AutoCAD
//   does when a table is chosen, so the table picked is the one plotted; while the box is unticked
//   the dialog says the table is not used. Picking triya-monochrome.ctb plots black on any space.
// - A-002: a new drawing's Layout1 viewport shows the drawing, not the template's fixed corner of
//   model space: AutoCAD initializes a template's layout the first time it is shown, its viewport
//   at the drawing's extents.
// - A-004: a layout's Extents are its drawn objects', without the layout's own paper-space
//   viewport (which frames the paper view, 10 % bigger than the sheet).
//
// G-003 (the red-line card's Plot...) is in pdf-redline.spec.ts. TRIYA_SHOTS=<dir> saves the PR's
// screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { ChangeSet, ViewportGeometry } from '@triya/engine';
import { pdfStrokeColors } from '../../../packages/testkit/src/pdf/read';
import {
  enterCommand,
  expectInputsRead,
  expectNoModalDialog,
  expectShown,
  openWithPicker,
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
const SAMPLE = path.join(
  import.meta.dirname,
  '../../../corpus/public/self-authored/samples/shaft-sheet.dxf',
);

const prompt = (page: Page) => page.getByTestId('command-prompt');
const layoutTab = (page: Page, name: string) =>
  page.getByRole('tablist', { name: 'Model and layouts' }).getByRole('tab', { name });
const plotDialog = (page: Page) => page.getByRole('dialog', { name: /^Plot - / });

async function shot(target: Page | Locator, name: string): Promise<void> {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await target.screenshot({ path: path.join(SHOTS, name), animations: 'disabled' });
}

/** Types `text` and Enter at the command line, and waits for `next`. */
async function type(page: Page, text: string, next: string | RegExp = 'Command:'): Promise<void> {
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(prompt(page)).toHaveText(next);
}

/** A new drawing from the template named, by NEW's Select Template dialog. */
async function newDrawing(page: Page, template: RegExp, name: string): Promise<void> {
  await enterCommand(page, 'NEW');
  const dialog = page.getByRole('dialog', { name: 'Select Template' });
  await dialog
    .getByRole('listbox', { name: 'Templates' })
    .getByRole('option', { name: template })
    .dblclick();
  await expect(dialog).toBeHidden();
  await expectShown(page, name);
  await expect(prompt(page)).toHaveText('Command:');
}

const changes = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { triyaDev: { changes(): readonly ChangeSet[] } }).triyaDev.changes(),
  );

/** The floating viewports' views as the drawing's changes last left them. */
async function floatingViews(page: Page): Promise<ViewportGeometry[]> {
  const out = new Map<string, ViewportGeometry>();
  for (const cs of await changes(page))
    for (const { after } of cs.entities?.updated ?? [])
      if (after.geom.kind === 'VIEWPORT' && after.geom.id !== 1) out.set(after.handle, after.geom);
  return [...out.values()];
}

/** Whether the viewport's view shows the whole of `box` (model space units). */
function shows(
  g: ViewportGeometry,
  box: { minX: number; minY: number; maxX: number; maxY: number },
) {
  const h = g.viewHeight / 2;
  const w = (g.viewHeight * g.width) / g.height / 2;
  const c = { x: g.viewCenter.x + g.viewTarget.x, y: g.viewCenter.y + g.viewTarget.y };
  const e = 1e-6;
  return (
    c.x - w <= box.minX + e &&
    c.x + w >= box.maxX - e &&
    c.y - h <= box.minY + e &&
    c.y + h >= box.maxY - e
  );
}

/** OK in the Plot dialog: the PDF it downloads. */
async function plot(page: Page): Promise<Uint8Array> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    plotDialog(page).getByRole('button', { name: 'OK' }).click(),
  ]);
  await expectNoModalDialog(page);
  return new Uint8Array(fs.readFileSync((await download.path())!));
}

test('picking a plot style table plots with it; unticked, the dialog says it is not used (BUG-001)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto(app.url);
  await page.getByTestId('start').getByRole('button', { name: 'New drawing' }).click();
  await expectShown(page, 'Drawing1.dxf');
  await expect(prompt(page)).toHaveText('Command:');
  // A circle on the template's red layer CENTER.
  await enterCommand(page, 'CLAYER');
  await type(page, 'CENTER');
  await enterCommand(page, 'CIRCLE');
  await type(page, '0,0', /^Specify radius of circle/);
  await type(page, '50');
  await expectInputsRead(page);

  for (const space of ['Model', 'Layout1']) {
    if (space !== 'Model') await layoutTab(page, space).click();
    await page.keyboard.press('Control+p');
    const d = plotDialog(page);
    await expect(d.getByRole('heading')).toHaveText(`Plot - ${space}`);
    const styles = d.getByLabel('Plot with plot styles');
    const table = d.getByLabel('Plot style table', { exact: true });
    const note = d.getByRole('note', { name: 'Plot style table not used' });
    // As a drafter left them: no plot styles, the table None.
    await styles.uncheck();
    await table.selectOption('');
    await expect(note).toHaveCount(0);
    // A table picked ticks the box; unticked again, the dialog says the table is not used.
    await table.selectOption('triya-monochrome.ctb');
    await expect(styles).toBeChecked();
    await expect(note).toHaveCount(0);
    await styles.uncheck();
    await expect(note).toHaveText(
      'Plot with plot styles is off: triya-monochrome.ctb is not used, objects plot in their own colours.',
    );
    if (space === 'Model') await shot(d, 'after-table-not-used-note.png');
    await table.selectOption('triya-monochrome.ctb');
    await expect(styles).toBeChecked();
    if (space === 'Model') await shot(d, 'after-table-picked-ticks-plot-styles.png');
    // Plotted: the red circle in black.
    const colours = new Set(await pdfStrokeColors(await plot(page)));
    expect(colours.size).toBeGreaterThan(0);
    expect([...colours]).toEqual(['#000000']);
  }
});

test("a new drawing's Layout1 shows and plots the whole part (A-002)", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto(app.url);
  await page.getByTestId('start').getByRole('button', { name: 'New drawing' }).click();
  await expectShown(page, 'Drawing1.dxf');
  await expect(prompt(page)).toHaveText('Command:');
  // The finding's flange round the origin.
  await enterCommand(page, 'CIRCLE');
  await type(page, '0,0', /^Specify radius of circle/);
  await type(page, '60');
  await enterCommand(page, 'CIRCLE');
  await type(page, '0,0', /^Specify radius of circle/);
  await type(page, '20');
  await enterCommand(page, 'LINE');
  await type(page, '-80,0', /^Specify next point/);
  await type(page, '80,0', /^Specify next point/);
  await type(page, '');
  await expectInputsRead(page);

  await layoutTab(page, 'Layout1').click();
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  await expect.poll(async () => (await floatingViews(page)).length, { timeout: 15_000 }).toBe(1);
  const [view] = await floatingViews(page);
  expect(shows(view!, { minX: -80, minY: -60, maxX: 80, maxY: 60 })).toBe(true);
  await page.waitForTimeout(1000);
  await shot(page, 'after-iso-layout1.png');

  // Plotted on the layout's page setup: the sheet holds the plot area.
  await page.keyboard.press('Control+p');
  const d = plotDialog(page);
  await expect(d.getByRole('heading')).toHaveText('Plot - Layout1');
  await expect(d.getByRole('img', { name: /^Plot area/ })).toHaveAttribute(
    'data-off-paper',
    'false',
  );
  await plot(page);

  // The ANSI template likewise, in inches.
  await newDrawing(page, /Triya ANSI/, 'Drawing2.dxf');
  await enterCommand(page, 'CIRCLE');
  await type(page, '0,0', /^Specify radius of circle/);
  await type(page, '2');
  await enterCommand(page, 'RECTANG');
  await type(page, '-3,-1', /^Specify other corner point/);
  await type(page, '3,1');
  await expectInputsRead(page);
  await layoutTab(page, 'Layout1').click();
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  await expect.poll(async () => (await floatingViews(page)).length, { timeout: 15_000 }).toBe(1);
  const [ansi] = await floatingViews(page);
  expect(shows(ansi!, { minX: -3, minY: -2, maxX: 3, maxY: 2 })).toBe(true);
  await page.waitForTimeout(1000);
  await shot(page, 'after-ansi-layout1.png');
});

test("a layout's Extents are its drawn objects', without its paper-space viewport (A-004)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto(app.url);
  await openWithPicker(page, SAMPLE);
  await expectShown(page, 'shaft-sheet.dxf');
  // Saved on Layout1 (M10-28): it opens there.
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  await page.keyboard.press('Control+p');
  const d = plotDialog(page);
  await expect(d.getByRole('heading')).toHaveText('Plot - Layout1');
  await d.getByLabel('What to plot').selectOption('extents');
  await d.getByLabel('Fit to paper').uncheck();
  await d.getByLabel('Scale', { exact: true }).selectOption('1:1');
  // The border and title block, inside the 420 × 297 sheet: not the 462 × 326.7 overall viewport.
  const preview = d.getByRole('img', { name: /^Plot area/ });
  await expect(preview).toHaveAttribute('data-off-paper', 'false');
  const [, w, h] = /^Plot area ([\d.]+) × ([\d.]+)/.exec(
    (await preview.getAttribute('aria-label'))!,
  )!;
  expect(Number(w)).toBeLessThanOrEqual(420);
  expect(Number(h)).toBeLessThanOrEqual(297);
  await shot(d, 'after-layout-extents-1-1.png');
  await d.getByRole('button', { name: 'Cancel' }).click();
  await expectNoModalDialog(page);
});
