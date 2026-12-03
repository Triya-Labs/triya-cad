// M10-21: the "first 30 seconds" of input, as a drafter coming from AutoCAD tries it, in the ui
// suite (Chromium) and the Firefox and WebKit suite (tests/e2e/browsers). The pre-beta QA report
// called empty Enter and Space broken (BUG-02, BUG-03, BUG-04); they did not reproduce on
// 90001a0, and this spec keeps them working: L, click, click, Space, Space, Esc, a window and
// Delete; ERASE, MOVE and EXPLODE verb-noun and noun-verb, confirmed with an empty Enter; SPLINE
// ended with Enter. Each runs with the keyboard focus left first on a ribbon button, a palette,
// the layer list and the command line: keys typed outside a text field go to the command line,
// as in AutoCAD, wherever the last click left the focus.
//
// And BUG-07's MTEXT part: the click that closes the MTEXT editor, on the "Enter text:" tip by
// the cursor or anywhere else on the drawing, keeps the text and starts no window selection, as
// in AutoCAD, where that click only ends the editor.
//
// Both suites drive the dev server (`startApp`), whose `triyaDev` hooks tell what was drawn; the
// Firefox and WebKit runs also dismiss their first-run compatibility notice.
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { ChangeSet, Entity, EntityId, MTextGeometry } from '@triya/engine';
import fs from 'node:fs';
import path from 'node:path';
import { gotoApp } from './goto';
import { DXF, activeCanvas, expectInputsRead, expectShown, openWithPicker } from './page';
import { startApp } from './server';

interface DevHooks {
  changes(): readonly ChangeSet[];
  selection(): readonly EntityId[];
}
type Dev = { triyaDev: DevHooks };

/** The entities this test added that are in the drawing now, as they are now, by id. */
const drawn = (page: Page): Promise<Entity[]> =>
  page.evaluate(() => {
    const now = new Map<EntityId, Entity>();
    for (const cs of (window as unknown as Dev).triyaDev.changes()) {
      for (const a of cs.entities?.added ?? []) now.set(a.entity.id, a.entity);
      for (const u of cs.entities?.updated ?? [])
        if (now.has(u.after.id)) now.set(u.after.id, u.after);
      for (const r of cs.entities?.removed ?? []) now.delete(r.entity.id);
    }
    return [...now.values()].sort((a, b) => a.id - b.id);
  });
/** How many of each kind this test drew are in the drawing now. */
const kinds = async (page: Page): Promise<Record<string, number>> => {
  const out: Record<string, number> = {};
  for (const e of await drawn(page)) out[e.geom.kind] = (out[e.geom.kind] ?? 0) + 1;
  return out;
};
const selected = (page: Page) =>
  page.evaluate(() => [...(window as unknown as Dev).triyaDev.selection()]);
const prompt = (page: Page) => page.getByTestId('command-prompt');
const commandInput = (page: Page) => page.getByRole('textbox', { name: 'Command' });

/** Screenshots for the PR when TRIYA_SHOTS names a folder. */
async function shot(page: Page, name: string) {
  const dir = process.env['TRIYA_SHOTS'];
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name), animations: 'disabled' });
}

/** Where the keyboard focus is left before the keys are typed. */
export type FocusPlace = 'a ribbon button' | 'a palette' | 'the layer list' | 'the command line';
export const FOCUS_PLACES: readonly FocusPlace[] = [
  'a ribbon button',
  'a palette',
  'the layer list',
  'the command line',
];

function focusTarget(page: Page, place: FocusPlace): Locator {
  switch (place) {
    case 'a ribbon button':
      return page
        .getByTestId('ribbon')
        .getByRole('group', { name: 'Draw', exact: true })
        .getByRole('button', { name: 'Line', exact: true });
    case 'a palette':
      // The Properties palette's button on the palettes' rail, as a click there leaves it.
      return page
        .getByRole('navigation', { name: 'Palettes' })
        .getByRole('button', { name: 'Properties' });
    case 'the layer list':
      return page
        .getByRole('complementary', { name: 'Layers' })
        .getByRole('grid', { name: 'Layers of the drawing' })
        .locator('tbody tr')
        .first();
    case 'the command line':
      return commandInput(page);
  }
}

/** Leaves the keyboard focus on `place`, as a click there would. */
async function focusOn(page: Page, place: FocusPlace): Promise<void> {
  const target = focusTarget(page, place);
  await target.focus();
  await expect(target).toBeFocused();
}

/** Presses `key` and waits for the prompt it leads to. */
async function press(page: Page, key: string, next: string | RegExp): Promise<void> {
  await page.keyboard.press(key);
  await expect(prompt(page)).toHaveText(next);
}

/** Types `text` then Enter on the keyboard (wherever the focus is) and waits for `next`. */
async function type(page: Page, text: string, next: string | RegExp): Promise<void> {
  await page.keyboard.type(text);
  await press(page, 'Enter', next);
}

const NEXT_POINT = /^Specify next point or \[/;
const SELECT = 'Select objects:';

/**
 * Opens a drawing with the Layers palette docked (the layer list), zooms to an empty part of the
 * plan, 160 × 100 units from (1000000, 1000000), and returns a click at canvas fractions.
 */
async function open(page: Page, url: string, notice: boolean) {
  await gotoApp(page, url);
  if (notice) {
    const n = page.getByRole('region', { name: 'Browser compatibility' });
    await n.getByRole('button', { name: 'OK' }).click();
    await expect(n).toHaveCount(0);
  }
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
  await page
    .getByRole('navigation', { name: 'Palettes' })
    .getByRole('button', { name: 'Layers' })
    .click();
  await expect(page.getByRole('complementary', { name: 'Layers' })).toBeVisible();
  await commandInput(page).focus();
  await type(
    page,
    'Z',
    'Specify corner of window, enter a scale factor (nX or nXP), or [All/Center/Dynamic/Extents/Previous/Scale/Window/Object] <real time>:',
  );
  await type(page, '1000000,1000000', 'Specify opposite corner:');
  await type(page, '1000160,1000100', 'Command:');
  const box = (await activeCanvas(page).boundingBox())!;
  return async (x: number, y: number) =>
    page.mouse.click(box.x + box.width * x, box.y + box.height * y);
}

type Click = (x: number, y: number) => Promise<void>;

/** Draws a line by clicks from (x0, y) to (x1, y), started with L and Space, ended with Space. */
async function line(page: Page, click: Click, y: number, x0 = 0.1, x1 = 0.4): Promise<void> {
  await page.keyboard.type('L');
  await press(page, 'Space', 'Specify first point:');
  await click(x0, y);
  await expect(prompt(page)).toHaveText(NEXT_POINT);
  await click(x1, y);
  await expect(prompt(page)).toHaveText(NEXT_POINT);
  await press(page, 'Space', 'Command:');
}

/** Draws a rectangle by clicks between two corners, as RECTANG's polyline. */
async function rectangle(page: Page, click: Click, a: [number, number], b: [number, number]) {
  await type(page, 'REC', /^Specify first corner point or \[/);
  await click(...a);
  await expect(prompt(page)).toHaveText(/^Specify other corner point or \[/);
  await click(...b);
  await expect(prompt(page)).toHaveText('Command:');
}

const ids = async (page: Page, kind: string) =>
  (await drawn(page)).filter((e) => e.geom.kind === kind).map((e) => e.id);
const startOf = async (page: Page, id: EntityId) => {
  const e = (await drawn(page)).find((d) => d.id === id)!;
  return (e.geom as { start: { x: number; y: number } }).start;
};

/**
 * Checks that no selection window is open: a click on empty drawing then begins one (where an open
 * window would end at it), which Esc cancels. A prompt read straight after the click that closed
 * the editor could still show `Command:` from before the window the click began.
 */
async function expectNoWindow(page: Page, click: Click): Promise<void> {
  await expectInputsRead(page);
  await click(0.45, 0.9);
  await expect(prompt(page)).toHaveText('Specify opposite corner:');
  await press(page, 'Escape', 'Command:');
  expect(await selected(page)).toEqual([]);
}

export function firstThirtySeconds(options: { notice: boolean }): void {
  let app: { url: string; close(): Promise<void> };
  test.beforeAll(async () => {
    app = await startApp();
  });
  test.afterAll(async () => {
    await app.close();
  });

  for (const place of FOCUS_PLACES) {
    test(`L, Space, Esc, a window, Delete, ERASE, MOVE, EXPLODE and SPLINE with the focus left on ${place}`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      const click = await open(page, app.url, options.notice);

      // L, click, click, Space ends LINE; Space at `Command:` repeats it; Esc cancels.
      await focusOn(page, place);
      await line(page, click, 0.2);
      expect(await kinds(page)).toEqual({ LINE: 1 });
      await press(page, 'Space', 'Specify first point:');
      await press(page, 'Escape', 'Command:');
      // A window around the line picks it; Delete erases it.
      await click(0.05, 0.1);
      await expect(prompt(page)).toHaveText('Specify opposite corner:');
      await click(0.45, 0.3);
      await expect.poll(() => selected(page)).toEqual(await ids(page, 'LINE'));
      await page.keyboard.press('Delete');
      await expect.poll(() => kinds(page)).toEqual({});

      // ERASE verb-noun: the command, the pick, an empty Enter.
      await focusOn(page, place);
      await line(page, click, 0.2);
      await focusOn(page, place);
      await type(page, 'ERASE', SELECT);
      await click(0.25, 0.2);
      await expect(prompt(page)).toHaveText(SELECT);
      await press(page, 'Enter', 'Command:');
      await expect.poll(() => kinds(page)).toEqual({});
      // ERASE noun-verb: the pick, then the command.
      await line(page, click, 0.2);
      await click(0.25, 0.2);
      await expect.poll(() => selected(page)).toEqual(await ids(page, 'LINE'));
      await focusOn(page, place);
      await type(page, 'ERASE', 'Command:');
      await expect.poll(() => kinds(page)).toEqual({});

      // MOVE verb-noun, then noun-verb, each by a typed displacement.
      await line(page, click, 0.2);
      const [moved] = (await ids(page, 'LINE')) as [EntityId];
      const from = await startOf(page, moved);
      await focusOn(page, place);
      await type(page, 'MOVE', SELECT);
      await click(0.25, 0.2);
      await expect(prompt(page)).toHaveText(SELECT);
      await press(page, 'Enter', /^Specify base point or \[Displacement\]/);
      await type(page, '0,0', /^Specify second point or/);
      await type(page, '10,0', 'Command:');
      await expect.poll(() => startOf(page, moved)).toEqual({ x: from.x + 10, y: from.y });
      await click(0.3, 0.2);
      await expect.poll(() => selected(page)).toEqual([moved]);
      await focusOn(page, place);
      await type(page, 'MOVE', /^Specify base point or \[Displacement\]/);
      await type(page, '0,0', /^Specify second point or/);
      await type(page, '0,-10', 'Command:');
      await expect.poll(() => startOf(page, moved)).toEqual({ x: from.x + 10, y: from.y - 10 });
      await shot(page, `${place.replace(/\W+/g, '-')}-moved.png`);

      // EXPLODE verb-noun, then noun-verb: each rectangle's polyline becomes four lines.
      await rectangle(page, click, [0.1, 0.4], [0.4, 0.5]);
      await focusOn(page, place);
      await type(page, 'EXPLODE', SELECT);
      await click(0.25, 0.4);
      await expect(prompt(page)).toHaveText(SELECT);
      await press(page, 'Enter', 'Command:');
      await expect.poll(() => kinds(page)).toEqual({ LINE: 5 });
      await rectangle(page, click, [0.1, 0.6], [0.4, 0.7]);
      await click(0.25, 0.6);
      await expect.poll(async () => (await selected(page)).length).toBe(1);
      await focusOn(page, place);
      await type(page, 'EXPLODE', 'Command:');
      await expect.poll(() => kinds(page)).toEqual({ LINE: 9 });

      // SPLINE ended with Enter.
      await focusOn(page, place);
      await type(page, 'SPLINE', /^Specify first point or \[/);
      await click(0.1, 0.8);
      await click(0.2, 0.9);
      await click(0.3, 0.8);
      await expect(prompt(page)).toHaveText(/^Enter next point or \[/);
      await press(page, 'Enter', 'Command:');
      await expect.poll(() => kinds(page)).toEqual({ LINE: 9, SPLINE: 1 });
      await shot(page, `${place.replace(/\W+/g, '-')}-done.png`);
    });
  }

  test('the click that closes the MTEXT editor keeps the text and starts no window', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const click = await open(page, app.url, options.notice);
    const editor = page.getByRole('textbox', { name: 'Multiline text' });
    const mtexts = async () =>
      (await drawn(page))
        .filter((e) => e.geom.kind === 'MTEXT')
        .map((e) => (e.geom as MTextGeometry).contents);

    // A click on the drawing away from the editor.
    await type(page, 'MT', /^Specify first corner/);
    await click(0.1, 0.2);
    await expect(prompt(page)).toHaveText(/^Specify opposite corner or \[/);
    await click(0.4, 0.35);
    await expect(editor).toBeFocused();
    await page.keyboard.type('first');
    await shot(page, '1-mtext-editing.png');
    await click(0.6, 0.6);
    await expect(editor).toHaveCount(0);
    await expect(prompt(page)).toHaveText('Command:');
    await expect.poll(mtexts).toEqual(['first']);
    await shot(page, '2-mtext-closed.png');
    await expectNoWindow(page, click);

    // A click on the "Enter text:" tip by the cursor.
    await type(page, 'MT', /^Specify first corner/);
    await click(0.1, 0.5);
    await expect(prompt(page)).toHaveText(/^Specify opposite corner or \[/);
    await click(0.4, 0.65);
    await expect(editor).toBeFocused();
    await page.keyboard.type('second');
    const box = (await activeCanvas(page).boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.2);
    const tip = page.getByTestId('dyn');
    await expect(tip).toContainText('Enter text');
    const at = (await tip.boundingBox())!;
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expect(editor).toHaveCount(0);
    await expect.poll(mtexts).toEqual(['first', 'second']);
    // The pointer moved on: a window begun at the click would show its band.
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.45);
    await expectInputsRead(page);
    await shot(page, '3-mtext-closed-on-tip.png');
    await expect(prompt(page)).toHaveText('Command:');
    await expectNoWindow(page, click);
  });
}
