// M10-18: AutoCAD's Delete key erases the objects selected at `Command:` (noun-verb, PICKFIRST),
// as ERASE does, in one undo step. Backspace does the same while the command line is empty, for
// Mac keyboards, whose Delete key sends Backspace (owner, 2026-12-01). Typed into the command line
// with text in it, a palette's field or the MTEXT editor, both keys keep their editing meaning.
import { expect, test, type Page } from '@playwright/test';
import type { ChangeSet, EntityId, MTextGeometry } from '@triya/engine';
import { DXF, activeCanvas, expectDrawn, expectShown, openWithPicker } from '../app/page';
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

interface DevHooks {
  changes(): readonly ChangeSet[];
  selection(): readonly EntityId[];
}
type Dev = { triyaDev: DevHooks };

const selected = (page: Page) =>
  page.evaluate(() => [...(window as unknown as Dev).triyaDev.selection()].sort((a, b) => a - b));
/** The lines this test drew that are in the drawing now, by id, sorted. */
const lines = (page: Page) =>
  page.evaluate(() => {
    const now = new Set<EntityId>();
    for (const cs of (window as unknown as Dev).triyaDev.changes()) {
      for (const a of cs.entities?.added ?? [])
        if (a.entity.geom.kind === 'LINE') now.add(a.entity.id);
      for (const r of cs.entities?.removed ?? []) now.delete(r.entity.id);
    }
    return [...now].sort((a, b) => a - b);
  });
/** The MTEXT added in this test, by contents. */
const mtexts = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Dev).triyaDev
      .changes()
      .flatMap((cs) => cs.entities?.added ?? [])
      .filter((a) => a.entity.geom.kind === 'MTEXT')
      .map((a) => (a.entity.geom as MTextGeometry).contents),
  );
const prompt = (page: Page) => page.getByTestId('command-prompt');
const commandInput = (page: Page) => page.getByRole('textbox', { name: 'Command' });

/** Screenshots for the PR when TRIYA_SHOTS names a folder. */
async function shot(page: Page, name: string) {
  const dir = process.env['TRIYA_SHOTS'];
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name), animations: 'disabled' });
}

/** Types a line at the command line and waits for the prompt that follows. */
async function type(page: Page, text: string, next: string | RegExp): Promise<void> {
  if (text) await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(prompt(page)).toHaveText(next);
}

/**
 * Zooms to an empty part of the plan, 160 × 100 units from (1000000, 1000000), and draws a line
 * across its left part (clear of a palette floating over the right) at each height given as a
 * fraction of the canvas; returns a click at canvas fractions.
 */
async function drawLines(page: Page, ys: readonly number[]) {
  const box = (await activeCanvas(page).boundingBox())!;
  const click = async (x: number, y: number) =>
    page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await commandInput(page).focus();
  await type(
    page,
    'Z',
    'Specify corner of window, enter a scale factor (nX or nXP), or [All/Center/Dynamic/Extents/Previous/Scale/Window/Object] <real time>:',
  );
  await type(page, '1000000,1000000', 'Specify opposite corner:');
  await type(page, '1000160,1000100', 'Command:');
  for (const y of ys) {
    await type(page, 'L', 'Specify first point:');
    await click(0.1, y);
    await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
    await click(0.45, y);
    await type(page, '', 'Command:');
  }
  await expect.poll(async () => (await lines(page)).length).toBe(ys.length);
  return click;
}

async function open(page: Page): Promise<void> {
  await page.goto(app.url);
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
}

test('Delete erases the selection in one undo step, Backspace too on an empty command line', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await open(page);
  const click = await drawLines(page, [0.3, 0.7]);
  const [a, b] = (await lines(page)) as [EntityId, EntityId];

  // Both lines, taken by a crossing window at `Command:`, then Delete: both erased.
  await click(0.35, 0.8);
  await expect(prompt(page)).toHaveText('Specify opposite corner:');
  await click(0.25, 0.2);
  await expect.poll(() => selected(page)).toEqual([a, b]);
  await shot(page, '1-selected.png');
  await page.keyboard.press('Delete');
  await expect.poll(() => lines(page)).toEqual([]);
  await expect.poll(() => selected(page)).toEqual([]);
  await expect(prompt(page)).toHaveText('Command:');
  await shot(page, '2-after-delete.png');

  // One undo step brings both back, as one ERASE erased them.
  await page.keyboard.press('Control+z');
  await expect.poll(() => lines(page)).toEqual([a, b]);
  await shot(page, '3-after-undo.png');

  // Backspace with the command line focused and empty erases what is selected.
  await click(0.3, 0.3);
  await expect.poll(() => selected(page)).toEqual([a]);
  await commandInput(page).focus();
  await expect(commandInput(page)).toHaveValue('');
  await page.keyboard.press('Backspace');
  await expect.poll(() => lines(page)).toEqual([b]);
  await shot(page, '4-after-backspace.png');
  await expect(prompt(page)).toHaveText('Command:');

  // With nothing selected, Delete and Backspace do nothing: no ERASE asks for objects.
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('REDRAW');
  await type(page, '', 'Command:');
  expect(await lines(page)).toEqual([b]);
});

test('Delete and Backspace edit text in the command line, a palette field and the MTEXT editor', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await open(page);
  // The Layers palette docked first: the canvas keeps the size it then has.
  await page
    .getByRole('navigation', { name: 'Palettes' })
    .getByRole('button', { name: 'Layers' })
    .click();
  const palette = page.getByRole('complementary', { name: 'Layers' });
  await expect(palette).toBeVisible();
  await expectDrawn(page, { timeout: 15_000 });
  const click = await drawLines(page, [0.5]);
  const [a] = (await lines(page)) as [EntityId];

  // The command line with text in it: the keys edit the text; the selection stays.
  await click(0.3, 0.5);
  await expect.poll(() => selected(page)).toEqual([a]);
  await page.keyboard.type('LINX');
  await expect(commandInput(page)).toHaveValue('LINX');
  await page.keyboard.press('Backspace');
  await expect(commandInput(page)).toHaveValue('LIN');
  await page.keyboard.press('Home');
  await page.keyboard.press('Delete');
  await expect(commandInput(page)).toHaveValue('IN');
  expect(await lines(page)).toEqual([a]);
  expect(await selected(page)).toEqual([a]);
  await page.keyboard.press('Escape');
  await expect(commandInput(page)).toHaveValue('');

  // A palette's field: the same.
  await click(0.3, 0.5);
  await expect.poll(() => selected(page)).toEqual([a]);
  const search = palette.getByRole('searchbox', { name: 'Search for layer' });
  await search.click();
  await page.keyboard.type('abc');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Backspace');
  await expect(search).toHaveValue('ac');
  await page.keyboard.press('Delete');
  await expect(search).toHaveValue('a');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(search).toHaveValue('');
  expect(await lines(page)).toEqual([a]);
  expect(await selected(page)).toEqual([a]);

  // The MTEXT editor: the keys edit its text.
  await commandInput(page).focus();
  await type(page, 'MT', 'Specify first corner:');
  await type(
    page,
    '1000020,1000080',
    'Specify opposite corner or [Height/Justify/Line spacing/Rotation/Style/Width/Columns]:',
  );
  await type(page, '1000140,1000060', 'Enter text:');
  const editor = page.getByRole('textbox', { name: 'Multiline text' });
  await expect(editor).toBeFocused();
  await page.keyboard.type('abcd');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+Enter');
  await expect(prompt(page)).toHaveText('Command:');
  await expect.poll(() => mtexts(page)).toEqual(['ad']);
  expect(await lines(page)).toEqual([a]);
});
