// M10-27: pre-beta polish, three things a beta tester sees in the first minute.
//
// 1. The status bar's coordinates show from the moment a drawing opens, before the pointer has
//    been on the drawing: the point under the drawing area's middle, where the crosshairs would
//    be. Once the pointer leaves the drawing they keep its last point, as AutoCAD's do, rather than
//    going blank. A layout tab shown shows its own space's point.
// 2. Insert Table offers only what Triya builds: Start from empty table. AutoCAD's "From a data
//    link" and "From object data in the drawing (Data Extraction)" are not built (data links are
//    passthrough only, FILE_FIDELITY.md; Data Extraction is not in Triya), so they are not shown.
// 3. ZOOM Extents typed straight after DIMLINEAR frames the new dimension whole: the extents
//    the renderer measured before the dimension came must not frame it.
import { expect, test, type Page } from '@playwright/test';
import {
  activeCanvas,
  expectInputsRead,
  expectShown,
  typeAtOnce,
  viewOf,
  worldAt,
} from '../app/page';
import { startApp } from '../app/server';
import fs from 'node:fs';
import path from 'node:path';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

const prompt = (page: Page) => page.getByTestId('command-prompt');
const coords = (page: Page) => page.getByTestId('coords');
const layoutTab = (page: Page, name: string) =>
  page.getByRole('tablist', { name: 'Model and layouts' }).getByRole('tab', { name });

/** Screenshots for the PR when TRIYA_SHOTS names a folder. */
async function shot(page: Page, name: string) {
  const dir = process.env['TRIYA_SHOTS'];
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name), animations: 'disabled' });
}

/** The two numbers of the status bar's coordinates. */
async function shown(page: Page): Promise<{ x: number; y: number }> {
  const [x, y] = (await coords(page).textContent())!.split(',').map((s) => Number(s.trim()));
  return { x: x!, y: y! };
}

/**
 * A new drawing from the start screen, opened with the keyboard so the pointer stays where it
 * is, off the drawing area (the top-left corner of the window, over the title bar).
 */
async function newDrawing(page: Page): Promise<void> {
  await page.goto(app.url);
  await page.mouse.move(1, 1);
  const button = page.getByTestId('start').getByRole('button', { name: 'New drawing' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expectShown(page, 'Drawing1.dxf');
}

test('the status bar shows coordinates from the moment a drawing opens', async ({ page }) => {
  test.setTimeout(120_000);
  await newDrawing(page);
  const canvas = activeCanvas(page);
  expect(await canvas.evaluate((c) => c.matches(':hover'))).toBe(false);
  // Before the pointer has been on the drawing: the point under its middle.
  await expect(coords(page)).not.toHaveText('');
  const resting = await shown(page);
  await shot(page, '1-opened-coordinates.png');
  const box = (await canvas.boundingBox())!;
  const middle = await worldAt(page, box.width / 2, box.height / 2);
  const pixel = Math.abs((await worldAt(page, box.width / 2 + 100, box.height / 2)).x - middle.x);
  expect(Math.abs(resting.x - middle.x)).toBeLessThanOrEqual(pixel / 100 + 1e-3);
  expect(Math.abs(resting.y - middle.y)).toBeLessThanOrEqual(pixel / 100 + 1e-3);

  // The pointer leaves the drawing for the ribbon: the last point stays shown.
  const last = await worldAt(page, box.width * 0.25, box.height * 0.3);
  await page.mouse.move(box.x + box.width / 2, box.y - 40);
  expect(await canvas.evaluate((c) => c.matches(':hover'))).toBe(false);
  await page.waitForTimeout(100);
  expect(await shown(page)).toEqual(last);
  await shot(page, '2-pointer-on-ribbon.png');

  // A layout shown with the pointer on its tab: the layout's own point, on its sheet.
  await layoutTab(page, 'Layout1').click();
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  await expect(coords(page)).not.toHaveText('');
  await expect.poll(async () => JSON.stringify(await shown(page))).not.toBe(JSON.stringify(last));
  const paper = await shown(page);
  // The middle of an A3 sheet (420 x 297 mm) shown whole.
  expect(paper.x).toBeGreaterThan(0);
  expect(paper.x).toBeLessThan(420);
  expect(paper.y).toBeGreaterThan(0);
  expect(paper.y).toBeLessThan(297);
  await shot(page, '3-layout-coordinates.png');
});

test('Insert Table offers only Start from empty table', async ({ page }) => {
  test.setTimeout(120_000);
  await newDrawing(page);
  await page.getByLabel('Command', { exact: true }).click();
  await page.keyboard.type('TABLE');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Insert Table' });
  await expect(dialog).toBeVisible();
  const options = dialog.getByRole('group', { name: 'Insert options' });
  await expect(options.getByRole('radio')).toHaveCount(1);
  await expect(options.getByRole('radio', { name: 'Start from empty table' })).toBeChecked();
  await expect(dialog.getByText('From a data link')).toHaveCount(0);
  await expect(dialog.getByText(/From object data/)).toHaveCount(0);
  await shot(page, '4-insert-table.png');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(prompt(page)).toHaveText('Command:');
});

/**
 * Holds the render worker's replies back `window.triyaRenderDelay` ms while it is set, in order:
 * a renderer busy with a large drawing, as when the QA run saw the dimension cut off (the
 * technique of M10-13). The engine's own worker is left alone.
 */
function slowRenderer() {
  const Base = window.Worker;
  const w = window as unknown as { triyaRenderDelay: number };
  w.triyaRenderDelay = 0;
  window.Worker = class extends Base {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      if (!String(url).includes('render')) return;
      const add = this.addEventListener.bind(this);
      let queue: Promise<void> = Promise.resolve();
      let waiting = 0;
      this.addEventListener = ((type: string, fn: EventListener, o?: AddEventListenerOptions) => {
        if (type !== 'message') return add(type, fn, o);
        add(
          type,
          (e) => {
            const delay = w.triyaRenderDelay;
            if (!delay && waiting === 0) return fn(e);
            waiting++;
            queue = queue
              .then(() => new Promise((r) => setTimeout(r, delay)))
              .then(() => {
                waiting--;
                fn(e);
              });
          },
          o,
        );
      }) as typeof this.addEventListener;
    }
  };
}

const renderDelay = (page: Page, ms: number) =>
  page.evaluate(
    (d) => ((window as unknown as { triyaRenderDelay: number }).triyaRenderDelay = d),
    ms,
  );

test('ZOOM Extents typed straight after an edit frames what the edit drew', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(slowRenderer);
  await newDrawing(page);
  const canvas = activeCanvas(page);
  const box = (await canvas.boundingBox())!;
  await page.getByLabel('Command', { exact: true }).click();
  // A line along X, zoomed to: the extents measured are the line's, 100 wide and 0 high.
  await typeAtOnce(page, 'LINE\n0,0\n100,0\n\nZ\nE\n');
  await expectInputsRead(page);
  await expect(prompt(page)).toHaveText('Command:');
  await page.waitForTimeout(500);

  // A dimension 80 above the line and ZOOM Extents typed straight after, the renderer slow to
  // answer: the QA run's case. DIMLINEAR waits for the renderer's text widths, which it answers
  // after the measure it was asked for first, so this frames the dimension on main as well.
  await renderDelay(page, 400);
  await typeAtOnce(page, 'DIMLINEAR\n0,0\n100,0\n50,80\nZ\nE\n');
  await expectInputsRead(page);
  await expect(prompt(page)).toHaveText('Command:');
  await renderDelay(page, 0);
  await page.waitForTimeout(1500);
  await shot(page, '5-zoom-extents-after-dimlinear.png');

  // A line up to 300 and ZOOM Extents typed straight after, the renderer slow to answer: no
  // text to measure, so the ZOOM comes while the renderer is still measuring the new line. On
  // main this framed the extents from before the line and stayed there.
  await renderDelay(page, 800);
  await typeAtOnce(page, 'LINE\n0,0\n0,300\n\nZ\nE\n');
  await expectInputsRead(page);
  await expect(prompt(page)).toHaveText('Command:');
  await renderDelay(page, 0);
  await page.waitForTimeout(2000);
  await shot(page, '6-zoom-extents-after-line.png');

  // The pointer goes back on the drawing to read the view from the coordinates.
  const view = await viewOf(page);
  for (const [x, y] of [
    [0, 0],
    [100, 0],
    // The dimension line, and its extension lines' ends past it (DIMEXE).
    [0, 80],
    [100, 81],
    [0, 300],
  ] as const) {
    const at = view.at(x, y);
    expect(at.x, `${x},${y} across`).toBeGreaterThanOrEqual(0);
    expect(at.x, `${x},${y} across`).toBeLessThanOrEqual(box.width);
    expect(at.y, `${x},${y} up`).toBeGreaterThanOrEqual(0);
    expect(at.y, `${x},${y} up`).toBeLessThanOrEqual(box.height);
  }
});
