// M2-04 part 2: object snap overrides and tracking on the canvas, as AutoCAD 2024 behaves.
// A typed override (`MID`) asks "of" and snaps the next point with its own modes, refusing a
// click it finds nothing at; Shift+right-click opens the same overrides as a menu. Pausing on
// an endpoint acquires it for object snap tracking, and the cursor then runs along the path
// from it ("Endpoint: d < 270°"). Tab steps through the snap points under the cursor. F7
// draws the grid; F11, LWT and TPY toggle on the status bar.
import { expect, test, type Page } from '@playwright/test';
import type { ChangeSet } from '@triya/engine';
import path from 'node:path';
import { NO_NOTICE, DXF, activeCanvas, expectShown, openWithPicker, viewOf } from '../app/page';
import { startApp } from '../app/server';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

const prompt = (page: Page) => page.getByTestId('command-prompt');
const tip = (page: Page) => page.getByTestId('autosnap-tip');
const toggle = (page: Page, name: string) =>
  page.getByRole('contentinfo').getByRole('button', { name, exact: true });

async function type(page: Page, text: string, next: string | RegExp): Promise<void> {
  if (text) await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(prompt(page)).toHaveText(next);
}

/** The LINE entities the drawing's commands added, as [x1, y1, x2, y2] to 4 places. */
async function linesAdded(page: Page): Promise<number[][]> {
  const changes = await page.evaluate(() =>
    (window as unknown as { triyaDev: { changes(): readonly ChangeSet[] } }).triyaDev.changes(),
  );
  const out: number[][] = [];
  for (const cs of changes) {
    for (const { entity } of cs.entities?.added ?? []) {
      if (entity.geom.kind !== 'LINE') continue;
      const { start, end } = entity.geom;
      out.push([start.x, start.y, end.x, end.y].map((v) => Math.round(v * 1e4) / 1e4));
    }
  }
  return out;
}

const X0 = 1_000_000;
const Y0 = 1_000_000;

test('typed and menu overrides, OTRACK from an acquired endpoint, Tab, GRID and the toggles', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto(app.url);
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
  await expect(toggle(page, 'OTRACK')).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle(page, 'GRID')).toHaveAttribute('aria-pressed', 'false');

  // An empty part of the plan, with one line typed across it.
  await type(
    page,
    'Z',
    'Specify corner of window, enter a scale factor (nX or nXP), or [All/Center/Dynamic/Extents/Previous/Scale/Window/Object] <real time>:',
  );
  await type(page, `${X0},${Y0 - 50}`, 'Specify opposite corner:');
  await type(page, `${X0 + 160},${Y0 + 50}`, 'Command:');
  await type(page, 'L', 'Specify first point:');
  await type(page, `${X0},${Y0}`, 'Specify next point or [Undo]:');
  await type(page, `${X0 + 100},${Y0}`, 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');

  const view = await viewOf(page);
  const box = view.box;
  const move = (x: number, y: number, dx = 0, dy = 0) => {
    const p = view.at(x, y);
    return page.mouse.move(box.x + p.x + dx, box.y + p.y + dy);
  };
  const click = (x: number, y: number, dx = 0, dy = 0) => {
    const p = view.at(x, y);
    return page.mouse.click(box.x + p.x + dx, box.y + p.y + dy);
  };

  // MID typed: "of", the Midpoint marker (not a running mode), and the click takes it.
  await type(page, 'L', 'Specify first point:');
  await type(page, 'mid', 'of');
  await move(X0 + 50, Y0, 6, 3);
  await expect(tip(page)).toHaveText('Midpoint');
  await click(X0 + 50, Y0, 6, 3);
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  // END typed, then a click on empty paper: refused, and "of" asked again.
  await type(page, 'end', 'of');
  await click(X0 + 130, Y0 + 40);
  await expect(page.getByRole('region', { name: 'Command line' })).toContainText('Invalid point.');
  await expect(prompt(page)).toHaveText('of');
  await type(page, '@0,20', 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  expect((await linesAdded(page)).at(-1)).toEqual([X0 + 50, Y0, X0 + 50, Y0 + 20]);

  // Shift+right-click: the override menu; Midpoint asks "of".
  await type(page, 'L', 'Specify first point:');
  await move(X0 + 120, Y0 + 30);
  await page.keyboard.down('Shift');
  await page.mouse.click(
    box.x + view.at(X0 + 120, Y0 + 30).x,
    box.y + view.at(X0 + 120, Y0 + 30).y,
    {
      button: 'right',
    },
  );
  await page.keyboard.up('Shift');
  const menu = page.getByRole('menu', { name: 'Object snap overrides' });
  await expect(menu.getByRole('menuitem')).toHaveCount(18);
  await menu.getByRole('menuitem', { name: 'Midpoint' }).click();
  await expect(menu).toBeHidden();
  await expect(prompt(page)).toHaveText('of');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');

  // OTRACK: rest on the line's end to acquire it, then run straight down from it.
  await type(page, 'L', 'Specify first point:');
  await move(X0 + 100, Y0, -3, 2);
  await expect(tip(page)).toHaveText('Endpoint');
  await page.waitForTimeout(800);
  await move(X0 + 100, Y0 - 30, 4, 0);
  await expect(tip(page)).toHaveText(/^Endpoint: \d+\.\d{4} < 270°$/);
  await expect(tip(page)).toHaveAttribute('data-mode', 'track');
  await click(X0 + 100, Y0 - 30, 4, 0);
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  // `#`: Dynamic Input reads a next point typed at the cursor relative to the last (M2-71).
  await type(page, `#${X0 + 100},${Y0}`, 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  const tracked = (await linesAdded(page)).at(-1)!;
  expect(tracked[0]).toBe(X0 + 100);
  expect(tracked[1]!).toBeLessThan(Y0 - 20);

  // Tab: where that line meets the first, Endpoint and Intersection; Tab steps to the other.
  await type(page, 'L', 'Specify first point:');
  await move(X0 + 100, Y0, -3, -3);
  // The tip may still show the Endpoint the cursor was at when L started; wait for the corner's
  // two candidates before Tab.
  await expect(tip(page)).toHaveAttribute('data-candidates', '2');
  await expect(tip(page)).toHaveText('Endpoint');
  await page.keyboard.press('Tab');
  await expect(tip(page)).toHaveText('Intersection');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');

  // F7 draws the grid; F11 turns OTRACK off; LWT and TPY toggle.
  const before = await activeCanvas(page).screenshot(NO_NOTICE);
  await page.keyboard.press('F7');
  await expect(toggle(page, 'GRID')).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(async () => (await activeCanvas(page).screenshot(NO_NOTICE)).equals(before))
    .toBe(false);
  await page.keyboard.press('F7');
  await page.keyboard.press('F11');
  await expect(toggle(page, 'OTRACK')).toHaveAttribute('aria-pressed', 'false');
  const lwt = await toggle(page, 'LWT').getAttribute('aria-pressed');
  await toggle(page, 'LWT').click();
  await expect(toggle(page, 'LWT')).toHaveAttribute('aria-pressed', String(lwt !== 'true'));
  await expect(toggle(page, 'TPY')).toHaveAttribute('aria-pressed', 'true');
  await toggle(page, 'TPY').click();
  await expect(toggle(page, 'TPY')).toHaveAttribute('aria-pressed', 'false');
});

// M11-16 (E-002): EXT and PAR typed as one-shot overrides give the point on their path, as the
// running modes do, by a click and by a distance typed; END typed still refuses a click on
// nothing.
test('EXT and PAR overrides give points on their paths', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(app.url);
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
  await type(
    page,
    'Z',
    'Specify corner of window, enter a scale factor (nX or nXP), or [All/Center/Dynamic/Extents/Previous/Scale/Window/Object] <real time>:',
  );
  await type(page, `${X0 - 20},${Y0 - 20}`, 'Specify opposite corner:');
  await type(page, `${X0 + 240},${Y0 + 120}`, 'Command:');
  await type(page, 'L', 'Specify first point:');
  await type(page, `${X0 + 130},${Y0 + 10}`, 'Specify next point or [Undo]:');
  await type(page, `${X0 + 190},${Y0 + 40}`, 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  const view = await viewOf(page);
  const box = view.box;
  const move = (x: number, y: number) => {
    const p = view.at(x, y);
    return page.mouse.move(box.x + p.x, box.y + p.y, { steps: 4 });
  };
  const click = (x: number, y: number) => {
    const p = view.at(x, y);
    return page.mouse.click(box.x + p.x, box.y + p.y);
  };
  const slope = 0.5;

  // PAR: rest on the line to acquire it, then along the parallel from 0,50 and click.
  await type(page, 'L', 'Specify first point:');
  await type(page, `${X0},${Y0 + 50}`, 'Specify next point or [Undo]:');
  await type(page, 'PAR', 'of');
  await move(X0 + 160, Y0 + 25);
  await page.waitForTimeout(800);
  await move(X0 + 60, Y0 + 50 + 60 * slope);
  await expect(tip(page)).toHaveText(/^Parallel: \d+\.\d{4} < 26\.57°$/);
  await click(X0 + 60, Y0 + 50 + 60 * slope);
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  const par = (await linesAdded(page)).at(-1)!;
  expect(par.slice(0, 2)).toEqual([X0, Y0 + 50]);
  expect(par[3]! - (Y0 + 50)).toBeCloseTo((par[2]! - X0) * slope, 3);

  // PAR again, with a distance typed: 20,60 from 0,50 for √500 (22.3607).
  await type(page, 'L', 'Specify first point:');
  await type(page, `${X0},${Y0 + 50}`, 'Specify next point or [Undo]:');
  await type(page, 'PAR', 'of');
  await move(X0 + 160, Y0 + 25);
  await page.waitForTimeout(800);
  await move(X0 + 60, Y0 + 50 + 60 * slope);
  await expect(tip(page)).toHaveText(/^Parallel: /);
  await type(page, '22.360679775', 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  expect((await linesAdded(page)).at(-1)).toEqual([X0, Y0 + 50, X0 + 20, Y0 + 60]);

  // EXT: rest on the line's end 190,40, then out along its extension and click.
  await type(page, 'L', 'Specify first point:');
  await type(page, `${X0 + 200},${Y0}`, 'Specify next point or [Undo]:');
  await type(page, 'EXT', 'of');
  await move(X0 + 189, Y0 + 39.5);
  await page.waitForTimeout(800);
  await move(X0 + 220, Y0 + 40 + 30 * slope);
  await expect(tip(page)).toHaveText(/^Extension: \d+\.\d{4} < 26\.57°$/);
  await click(X0 + 220, Y0 + 40 + 30 * slope);
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  const ext = (await linesAdded(page)).at(-1)!;
  expect(ext[2]!).toBeGreaterThan(X0 + 190);
  expect(ext[3]! - (Y0 + 40)).toBeCloseTo((ext[2]! - (X0 + 190)) * slope, 3);
});

// M11-16 (E-007): TT, the Temporary track point override, asks for a point and tracks from it
// for the next point; EXT runs on round an arc's circle past its end.
test('TT tracks from a temporary point; EXT runs round an arc', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(app.url);
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
  await type(page, 'Z', /^Specify corner of window/);
  await type(page, `${X0 - 20},${Y0 - 20}`, 'Specify opposite corner:');
  await type(page, `${X0 + 240},${Y0 + 120}`, 'Command:');
  await type(page, 'ARC', /^Specify start point of arc/);
  await type(page, 'C', /^Specify center point of arc/);
  await type(page, `${X0 + 40},${Y0 + 80}`, /^Specify start point of arc/);
  await type(page, `${X0 + 55},${Y0 + 80}`, /^Specify end point of arc/);
  await type(page, `${X0 + 40},${Y0 + 95}`, 'Command:');
  const view = await viewOf(page);
  const box = view.box;
  const move = (x: number, y: number) => {
    const p = view.at(x, y);
    return page.mouse.move(box.x + p.x, box.y + p.y, { steps: 4 });
  };
  const click = (x: number, y: number) => {
    const p = view.at(x, y);
    return page.mouse.click(box.x + p.x, box.y + p.y);
  };

  // TT at the next point: the temporary point, then straight up from it.
  await type(page, 'L', 'Specify first point:');
  await type(page, `${X0 + 150},${Y0 + 10}`, 'Specify next point or [Undo]:');
  await type(page, 'TT', 'Specify temporary OTRACK point:');
  // `#`: absolute, as Dynamic Input reads a point at a rubber band as relative (M2-71).
  await type(page, `#${X0 + 200},${Y0 + 10}`, 'Specify next point or [Undo]:');
  await move(X0 + 200.5, Y0 + 60);
  await expect(tip(page)).toHaveText(/^Temporary track point: \d+\.\d{4} < 90°$/);
  await type(page, '50', 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  expect((await linesAdded(page)).at(-1)).toEqual([X0 + 150, Y0 + 10, X0 + 200, Y0 + 60]);

  // The Shift+right-click menu offers it first, as AutoCAD's does.
  await type(page, 'L', 'Specify first point:');
  await page.keyboard.down('Shift');
  const p = view.at(X0 + 120, Y0 + 30);
  await page.mouse.click(box.x + p.x, box.y + p.y, { button: 'right' });
  await page.keyboard.up('Shift');
  const menu = page.getByRole('menu', { name: 'Object snap overrides' });
  await expect(menu.getByRole('menuitem').first()).toHaveText('Temporary track point');
  await menu.getByRole('menuitem', { name: 'Temporary track point' }).click();
  await expect(prompt(page)).toHaveText('Specify temporary OTRACK point:');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');

  // EXT: rest on the arc's end at 40,95, then round its circle to 180° and click.
  await type(page, 'L', 'Specify first point:');
  await type(page, `${X0 + 100},${Y0 + 110}`, 'Specify next point or [Undo]:');
  await type(page, 'EXT', 'of');
  await move(X0 + 40.5, Y0 + 94.5);
  await page.waitForTimeout(800);
  await move(X0 + 33, Y0 + 93.3);
  await move(X0 + 25.3, Y0 + 80);
  await expect(tip(page)).toHaveText(/^Extension: \d+\.\d{4}$/);
  await click(X0 + 25.3, Y0 + 80);
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  const [, , ex, ey] = (await linesAdded(page)).at(-1)!;
  expect(Math.hypot(ex! - (X0 + 40), ey! - (Y0 + 80))).toBeCloseTo(15, 3);
  expect(ex!).toBeLessThan(X0 + 30);
});

// M11-16 (E-003): INT or APP typed, a click on one object that meets nothing there asks "and";
// a click on a second gives where the two would meet if extended (AutoCAD's Extended
// Intersection and Extended Apparent Intersection).
test('INT and APP find where two objects meet when extended', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(app.url);
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
  await type(page, 'Z', /^Specify corner of window/);
  await type(page, `${X0 - 20},${Y0 - 20}`, 'Specify opposite corner:');
  await type(page, `${X0 + 240},${Y0 + 120}`, 'Command:');
  await type(page, 'L', 'Specify first point:');
  await type(page, `${X0},${Y0}`, 'Specify next point or [Undo]:');
  await type(page, `#${X0 + 100},${Y0}`, 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  await type(page, 'L', 'Specify first point:');
  await type(page, `${X0 + 130},${Y0 + 10}`, 'Specify next point or [Undo]:');
  await type(page, `#${X0 + 190},${Y0 + 40}`, 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  const view = await viewOf(page);
  const click = (x: number, y: number) => {
    const p = view.at(x, y);
    return page.mouse.click(view.box.x + p.x, view.box.y + p.y);
  };
  const history = page.getByRole('region', { name: 'Command line' });

  for (const mode of ['INT', 'APP']) {
    await type(page, 'L', 'Specify first point:');
    await type(page, `${X0 + 200},${Y0 + 100}`, 'Specify next point or [Undo]:');
    await type(page, mode, 'of');
    await click(X0 + 50, Y0);
    await expect(prompt(page)).toHaveText('and');
    // Nothing under the cursor: refused, and "and" asked again.
    await click(X0 + 60, Y0 + 90);
    await expect(history).toContainText('Invalid point.');
    await expect(prompt(page)).toHaveText('and');
    await click(X0 + 160, Y0 + 25);
    await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
    await type(page, '', 'Command:');
    expect((await linesAdded(page)).at(-1)).toEqual([X0 + 200, Y0 + 100, X0 + 110, Y0]);
  }
});
