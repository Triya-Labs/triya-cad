// M10-20: a right-click on the drawing shows AutoCAD's shortcut menus, never the browser's. At
// `Command:` with nothing selected the Default menu (Repeat, Recent Input, Clipboard, Undo, Pan,
// Zoom, Quick Select, Find, Options); with a selection the Edit menu (Erase, Move, Copy
// Selection, Scale, Rotate, Deselect All, Properties); in a command with options the Command menu
// (Enter, Cancel, Recent Input, the prompt's options, Snap Overrides, Pan, Zoom). Options > User
// Preferences > Right-click Customization (SHORTCUTMENU) makes a right-click Enter instead, which
// ends LINE in a command and repeats it at `Command:`. The rules are unit-tested in apps/web
// (canvas-menus.test.ts, system-variables.test.ts) and packages/engine (bus.test.ts,
// setvar.test.ts); the grip and constraint bar menus keep their own specs.
import { expect, test, type Page } from '@playwright/test';
import type { ChangeSet, EntityId } from '@triya/engine';
import { DXF, activeCanvas, expectShown, openOptions, openWithPicker } from '../app/page';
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
type Probe = { triyaDev: DevHooks; contextMenus: boolean[] };

const selected = (page: Page) =>
  page.evaluate(() => [...(window as unknown as Probe).triyaDev.selection()]);
/** The lines this test drew that are in the drawing now, by id, sorted. */
const lines = (page: Page) =>
  page.evaluate(() => {
    const now = new Set<EntityId>();
    for (const cs of (window as unknown as Probe).triyaDev.changes()) {
      for (const a of cs.entities?.added ?? [])
        if (a.entity.geom.kind === 'LINE') now.add(a.entity.id);
      for (const r of cs.entities?.removed ?? []) now.delete(r.entity.id);
    }
    return [...now].sort((a, b) => a - b);
  });
/** Whether each `contextmenu` event so far had its default (the browser's menu) prevented. */
const contextMenus = (page: Page) => page.evaluate(() => (window as unknown as Probe).contextMenus);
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
 * Opens the sample, records every `contextmenu` event's `defaultPrevented` once the canvas has
 * handled it, and zooms to an empty part of the plan, 160 × 100 units from (1000000, 1000000).
 * Returns clicks at canvas fractions, kept to its left part, clear of a palette floating over
 * the right.
 */
async function open(page: Page) {
  await page.goto(app.url);
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
  await page.evaluate(() => {
    const w = window as unknown as Probe;
    w.contextMenus = [];
    // A listener on the window runs after the canvas's own, as the event bubbles up.
    window.addEventListener('contextmenu', (e) => w.contextMenus.push(e.defaultPrevented));
  });
  const box = (await activeCanvas(page).boundingBox())!;
  const at = (x: number, y: number) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
  await commandInput(page).focus();
  await type(
    page,
    'Z',
    'Specify corner of window, enter a scale factor (nX or nXP), or [All/Center/Dynamic/Extents/Previous/Scale/Window/Object] <real time>:',
  );
  await type(page, '1000000,1000000', 'Specify opposite corner:');
  await type(page, '1000160,1000100', 'Command:');
  return {
    click: async (x: number, y: number) => {
      const p = at(x, y);
      await page.mouse.click(p.x, p.y);
    },
    right: async (x: number, y: number) => {
      const p = at(x, y);
      await page.mouse.click(p.x, p.y, { button: 'right' });
    },
  };
}

// A submenu's item (Recent Input, Clipboard) shows an arrow after its name, hidden from its
// accessible name.
const menuItems = (page: Page, name: string) =>
  page.getByRole('menu', { name }).getByRole('menuitem');

test('the Default, Edit and Command menus on the drawing, never the browser menu', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { click, right } = await open(page);

  // At `Command:` with nothing selected: the Default menu, its Repeat naming the ZOOM just run.
  await right(0.3, 0.5);
  const defaultMenu = page.getByRole('menu', { name: 'Default shortcut menu' });
  await expect(defaultMenu).toBeVisible();
  await expect(menuItems(page, 'Default shortcut menu')).toHaveText([
    'Repeat ZOOM',
    /^Recent Input/,
    /^Clipboard/,
    'Undo',
    'Redo',
    'Pan',
    'Zoom',
    'Quick Select...',
    'Find...',
    'Options...',
  ]);
  await shot(page, '1-default-menu.png');
  // Recent Input lists the commands typed, Z among them.
  await expect(
    defaultMenu.getByRole('menuitem', { name: 'Recent Input', exact: true }),
  ).toHaveAttribute('aria-haspopup', 'menu');
  await defaultMenu.getByRole('menuitem', { name: 'Recent Input', exact: true }).click();
  await expect(menuItems(page, 'Recent Input')).toHaveText(['Z']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  // In LINE, at a prompt with options: the Command menu, whose Enter ends LINE.
  await commandInput(page).focus();
  await type(page, 'L', 'Specify first point:');
  await click(0.1, 0.5);
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  await click(0.45, 0.5);
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  await right(0.3, 0.7);
  await expect(menuItems(page, 'Command shortcut menu')).toHaveText([
    'Enter',
    'Cancel',
    /^Recent Input/,
    'Undo',
    'Snap Overrides',
    'Pan',
    'Zoom',
  ]);
  await shot(page, '2-command-menu.png');
  await page
    .getByRole('menu', { name: 'Command shortcut menu' })
    .getByRole('menuitem', { name: 'Enter' })
    .click();
  await expect(prompt(page)).toHaveText('Command:');
  await expect.poll(async () => (await lines(page)).length).toBe(1);
  const [line] = (await lines(page)) as [EntityId];

  // The line picked at `Command:`: the Edit menu, whose Erase erases it (noun-verb).
  await click(0.3, 0.5);
  await expect.poll(() => selected(page)).toEqual([line]);
  await right(0.3, 0.7);
  const edit = page.getByRole('menu', { name: 'Edit shortcut menu' });
  await expect(menuItems(page, 'Edit shortcut menu')).toHaveText([
    'Repeat LINE',
    /^Recent Input/,
    /^Clipboard/,
    'Erase',
    'Move',
    'Copy Selection',
    'Scale',
    'Rotate',
    'Deselect All',
    'Quick Select...',
    'Find...',
    'Properties',
  ]);
  await shot(page, '3-edit-menu.png');
  await edit.getByRole('menuitem', { name: 'Erase' }).click();
  await expect.poll(() => lines(page)).toEqual([]);
  await expect(prompt(page)).toHaveText('Command:');

  // The Default menu's Undo brings it back.
  await right(0.3, 0.7);
  await defaultMenu.getByRole('menuitem', { name: 'Undo' }).click();
  await expect.poll(() => lines(page)).toEqual([line]);

  // Every right-click on the drawing had the browser's menu prevented.
  const events = await contextMenus(page);
  expect(events.length).toBeGreaterThanOrEqual(4);
  expect(events.every(Boolean)).toBe(true);
});

test('with right-click as Enter, a right-click ends LINE and repeats it at Command:', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { click, right } = await open(page);

  // Options > User Preferences > Right-click Customization: Repeat Last Command when nothing is
  // selected, ENTER in a command.
  const options = await openOptions(page, 'User Preferences');
  await options.getByRole('button', { name: 'Right-click Customization...' }).click();
  const dialog = page.getByRole('dialog', { name: 'Right-Click Customization' });
  await expect(dialog).toBeVisible();
  const defaultMode = dialog.getByRole('group', { name: 'Default Mode' });
  await expect(defaultMode.getByLabel('Shortcut Menu')).toBeChecked();
  await expect(
    dialog.getByLabel('Shortcut Menu: enabled when command options are present'),
  ).toBeChecked();
  await defaultMode.getByLabel('Repeat Last Command').check();
  await dialog.getByLabel('ENTER', { exact: true }).check();
  await shot(page, '4-right-click-customization.png');
  await dialog.getByRole('button', { name: 'Apply & Close' }).click();
  await expect(dialog).toHaveCount(0);
  await options.getByRole('button', { name: 'Close' }).click();
  await expect(options).toHaveCount(0);

  await commandInput(page).focus();
  await type(page, 'SHORTCUTMENU', 'Enter new value for SHORTCUTMENU <2>:');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');

  await type(page, 'L', 'Specify first point:');
  await click(0.1, 0.4);
  await click(0.45, 0.4);
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  // Enter: LINE ends with its one segment, and no menu shows.
  await right(0.3, 0.7);
  await expect(prompt(page)).toHaveText('Command:');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect.poll(async () => (await lines(page)).length).toBe(1);
  // At `Command:`, Enter repeats LINE.
  await right(0.3, 0.7);
  await expect(prompt(page)).toHaveText('Specify first point:');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');

  const events = await contextMenus(page);
  expect(events.length).toBe(2);
  expect(events.every(Boolean)).toBe(true);
});

test('time-sensitive right-click: a quick click is Enter, a held one the menu', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { click, right } = await open(page);
  // SHORTCUTMENU 27: 11 and 16, time-sensitive right-click.
  await type(page, 'SHORTCUTMENU', 'Enter new value for SHORTCUTMENU <11>:');
  await type(page, '27', 'Command:');

  await type(page, 'L', 'Specify first point:');
  await click(0.1, 0.4);
  await click(0.45, 0.4);
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  // Held past 250 ms: the Command menu, whose Cancel ends LINE.
  const box = (await activeCanvas(page).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.7);
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(400);
  await page.mouse.up({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Command shortcut menu' });
  await menu.getByRole('menuitem', { name: 'Cancel', exact: true }).click();
  await expect(prompt(page)).toHaveText('Command:');
  // A quick click at `Command:`: Enter, which repeats LINE, and no menu shows.
  await right(0.3, 0.7);
  await expect(prompt(page)).toHaveText('Specify first point:');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');
  expect((await contextMenus(page)).every(Boolean)).toBe(true);
});
