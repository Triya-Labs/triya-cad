// M11-13: the ribbon and command line findings of the 1.0.0-beta.1 testing campaign, as a drafter
// meets them in the app. C-006: the Arc and Circle drop-downs list AutoCAD 2024's eleven and six
// methods, each a macro that pauses for the drafter's picks (Start, Center, End picks the start,
// then types C). C-003/C-004: Multiple Points places a point at each click until Esc, as MULTIPLE
// POINT. C-002: Esc in a transparent real-time 'P ends only the pan, and LINE goes on. C-008:
// Ctrl+K finds "zoom extents", "match properties", "elliptical arc" and "dim linear". D-007: a
// selection prompt's history line keeps its options. The engine's rules are unit-tested in
// packages/engine/test/commands (multiple.test.ts, ribbon-macro.test.ts, view.test.ts) and the
// palette's search in apps/web/test/palette.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { ChangeSet, Entity } from '@triya/engine';
import {
  DXF,
  activeCanvas,
  enterCommand,
  expectDrawn,
  expectInputsRead,
  expectShown,
  openWithPicker,
  worldAt,
} from '../app/page';
import { startApp } from '../app/server';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

type Dev = { triyaDev: { changes(): readonly ChangeSet[] } };

/** The types of the entities this test added, in order. */
const added = (page: Page) =>
  page.evaluate(() => {
    const out = new Map<string, Entity>();
    for (const cs of (window as unknown as Dev).triyaDev.changes()) {
      for (const a of cs.entities?.added ?? []) out.set(a.entity.handle, a.entity);
      for (const r of cs.entities?.removed ?? []) out.delete(r.entity.handle);
    }
    return [...out.values()].map((e) => e.type);
  });

const prompt = (page: Page) => page.getByTestId('command-prompt');
const history = (page: Page) => page.getByRole('log', { name: 'Recent command lines' });
const draw = (page: Page) =>
  page.getByTestId('ribbon').getByRole('group', { name: 'Draw', exact: true });
const palette = (page: Page) => page.getByRole('dialog', { name: 'Command palette' });

/** Screenshots for the PR when TRIYA_SHOTS names a folder. */
async function shot(page: Page, name: string) {
  const dir = process.env['TRIYA_SHOTS'];
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name), animations: 'disabled' });
}

async function open(page: Page) {
  await page.goto(app.url);
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
  await expectDrawn(page, { timeout: 15_000 });
}

/** Clicks the canvas at a fraction of its size, once the engine has read what came before. */
async function click(page: Page, fx: number, fy: number): Promise<void> {
  const box = (await activeCanvas(page).boundingBox())!;
  await expectInputsRead(page);
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
}

test.describe.configure({ timeout: 90_000 });

test('Arc and Circle list every method; their macros pause for the picks (C-006)', async ({
  page,
}) => {
  await open(page);
  // AutoCAD's object snaps would pull the picks onto the sample's objects: off for exact prompts.
  await page.keyboard.press('F3');
  await draw(page).getByRole('button', { name: 'Arc options' }).click();
  const arcs = page.getByRole('menu', { name: 'Arc' });
  await expect(arcs.locator('.ribbon-menu-label')).toHaveText([
    '3-Point',
    'Start, Center, End',
    'Start, Center, Angle',
    'Start, Center, Length',
    'Start, End, Angle',
    'Start, End, Direction',
    'Start, End, Radius',
    'Center, Start, End',
    'Center, Start, Angle',
    'Center, Start, Length',
    'Continue',
  ]);
  await shot(page, 'after-arc-menu.png');
  await arcs.getByRole('menuitem', { name: 'Start, Center, End' }).click();
  // The macro waits at the first prompt for the start point, then types C.
  await expect(prompt(page)).toHaveText('Specify start point of arc or [Center]:');
  await click(page, 0.6, 0.6);
  await expect(prompt(page)).toHaveText('Specify center point of arc:');
  await expect(history(page)).toContainText('Specify second point of arc or [Center/End]: C');
  await click(page, 0.7, 0.6);
  await expect(prompt(page)).toHaveText(/^Specify end point of arc/);
  await click(page, 0.7, 0.45);
  await expect(prompt(page)).toHaveText('Command:');
  await expect.poll(() => added(page)).toEqual(['ARC']);

  await draw(page).getByRole('button', { name: 'Circle options' }).click();
  const circles = page.getByRole('menu', { name: 'Circle' });
  await expect(circles.locator('.ribbon-menu-label')).toHaveText([
    'Center, Radius',
    'Center, Diameter',
    '2-Point',
    '3-Point',
    'Tan, Tan, Radius',
    'Tan, Tan, Tan',
  ]);
  await shot(page, 'after-circle-menu.png');
  await circles.getByRole('menuitem', { name: 'Center, Diameter' }).click();
  await expect(prompt(page)).toHaveText(
    'Specify center point for circle or [3P/2P/Ttr (tan tan radius)]:',
  );
  await click(page, 0.3, 0.5);
  await expect(prompt(page)).toHaveText('Specify diameter of circle:');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');
  // Tan, Tan, Tan is 3P with the TAN override at each point: "to" asks for the first.
  await draw(page).getByRole('button', { name: 'Circle options' }).click();
  await circles.getByRole('menuitem', { name: 'Tan, Tan, Tan' }).click();
  await expect(prompt(page)).toHaveText('to');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');
});

test('Multiple Points and MULTIPLE repeat until Esc (C-003, C-004)', async ({ page }) => {
  await open(page);
  await page.keyboard.press('F3');
  await draw(page).getByRole('button', { name: 'Point options' }).click();
  await page
    .getByRole('menu', { name: 'Point' })
    .getByRole('menuitem', { name: 'Multiple Points' })
    .click();
  await expect(prompt(page)).toHaveText('Specify a point:');
  for (const [i, x] of [0.4, 0.5, 0.6].entries()) {
    await click(page, x, 0.3);
    await expect.poll(() => added(page)).toHaveLength(i + 1);
    await expect(prompt(page)).toHaveText('Specify a point:');
  }
  await shot(page, 'after-multiple-points.png');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');
  expect(await added(page)).toEqual(['POINT', 'POINT', 'POINT']);

  await enterCommand(page, 'MULTIPLE');
  await expect(prompt(page)).toHaveText('Enter command name to repeat:');
  await enterCommand(page, 'POINT');
  await expect(prompt(page)).toHaveText('Specify a point:');
  await click(page, 0.4, 0.4);
  await expect.poll(() => added(page)).toHaveLength(4);
  await expect(prompt(page)).toHaveText('Specify a point:');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');
});

test("Esc in a transparent real-time 'P resumes LINE (C-002)", async ({ page }) => {
  await open(page);
  await page.keyboard.press('F3');
  await enterCommand(page, 'LINE');
  await click(page, 0.3, 0.7);
  await expect(prompt(page)).toHaveText(/^Specify next point/);
  await click(page, 0.4, 0.7);
  await enterCommand(page, "'P");
  await expect(prompt(page)).toHaveText('>>Press ESC or ENTER to exit:');
  await expectInputsRead(page);
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  await expect(history(page)).toContainText('Resuming LINE command.');
  await shot(page, 'after-transparent-pan-esc.png');
  await click(page, 0.4, 0.6);
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');
  await expect.poll(() => added(page)).toEqual(['LINE', 'LINE']);
});

test('Ctrl+K finds the ribbon’s words and several words (C-008)', async ({ page }) => {
  await open(page);
  const first = palette(page).getByRole('option').first();
  for (const [query, top] of [
    ['zoom extents', 'Zoom: Extents'],
    ['match properties', 'MATCHPROP'],
    ['elliptical arc', 'Ellipse: Elliptical Arc'],
    ['dim linear', 'DIMLINEAR'],
  ] as const) {
    await page.keyboard.press('Control+k');
    await expect(palette(page)).toBeVisible();
    await page.keyboard.type(query);
    await expect(first.locator('.label')).toHaveText(top);
    if (query === 'zoom extents') await shot(page, 'after-palette-zoom-extents.png');
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
  }
  // The entry runs as its ribbon button: ZOOM, then E typed.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('zoom extents');
  await page.keyboard.press('Enter');
  await expect(history(page)).toContainText('Command: ZOOM');
  await expect(history(page)).toContainText('<real time>: E');
  await expect(prompt(page)).toHaveText('Command:');
});

test('a selection prompt’s history line keeps its options (D-007)', async ({ page }) => {
  await open(page);
  await page.keyboard.press('F3');
  // The sample's own objects (a hatch under the pick) out of the way.
  await enterCommand(page, 'ERASE');
  await enterCommand(page, 'ALL');
  await enterCommand(page, '');
  await expect(prompt(page)).toHaveText('Command:');
  const box = (await activeCanvas(page).boundingBox())!;
  const a = await worldAt(page, box.width * 0.3, box.height * 0.8);
  const b = await worldAt(page, box.width * 0.5, box.height * 0.8);
  const xy = (p: { x: number; y: number }) => `${p.x},${p.y}`;
  await enterCommand(page, 'LINE');
  await enterCommand(page, xy(a));
  await enterCommand(page, xy(b));
  await enterCommand(page, '');
  await enterCommand(page, 'OFFSET');
  await enterCommand(page, '5');
  await expect(prompt(page)).toHaveText('Select object to offset or [Exit/Undo] <Exit>:');
  await click(page, 0.4, 0.8);
  await expect(history(page)).toContainText(
    'Select object to offset or [Exit/Undo] <Exit>: 1 found',
  );
  await expect(history(page)).not.toContainText(' or: ');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');
});
