// M10-26 (pre-beta QA, BUG-11 and BUG-12): on a 13–15" laptop window the palette rail and the
// Layers palette fit. At 1366 × 768 the rail's ten buttons used to run off the bottom of the
// window (Library cut; Parameters, Compare and Command History out of sight, the rail scrolled
// with no scrollbar), and the Layers palette at its default width showed only Status, Name and
// On. Now the rail shows the buttons that fit and ends in a More Palettes button listing the
// rest, and the Layers palette opens with its filter tree collapsed and On, Freeze, Lock and Plot
// drawn as icon toggles, as AutoCAD draws them, so Name, On, Freeze, Lock and Color show without
// scrolling.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DXF, expectShown, openWithPicker } from '../app/page';
import { startApp } from '../app/server';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

/** The rail's palettes, in its order (palette-stack.ts's PALETTES). */
const PALETTES = [
  'Properties',
  'Layers',
  'Health',
  'Diagnostics',
  'References',
  'DesignCenter',
  'Library',
  'Parameters',
  'Compare',
  'Command History',
];

const WINDOWS = [
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
] as const;

const rail = (page: Page) => page.getByRole('navigation', { name: 'Palettes' });
const tabs = (page: Page) => page.getByRole('tablist', { name: 'Open palettes' });

/** Screenshots for the PR when TRIYA_SHOTS names a folder. */
async function shot(page: Page, name: string) {
  const dir = process.env['TRIYA_SHOTS'];
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name) });
}

type Box = { x: number; y: number; width: number; height: number };
const inside = (b: Box, outer: Box) =>
  b.x >= outer.x - 0.5 &&
  b.y >= outer.y - 0.5 &&
  b.x + b.width <= outer.x + outer.width + 0.5 &&
  b.y + b.height <= outer.y + outer.height + 0.5;

async function boxOf(l: Locator): Promise<Box> {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b!;
}

/** The box of the text in `l` (a header's title, not the header's button, as wide as it). */
async function textBox(l: Locator): Promise<Box> {
  return l.evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e.firstChild ?? e);
    const r = range.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}

/**
 * Opens palette `name` the way a user would: its rail button when the rail shows it, else from
 * the rail's More Palettes list. Every button the rail shows must be wholly inside the rail and
 * the window.
 */
async function reach(page: Page, name: string, view: Box) {
  const button = rail(page).getByRole('button', { name, exact: true });
  if (await button.isVisible()) {
    const b = await boxOf(button);
    expect(inside(b, await boxOf(rail(page))), `${name} is cut by the rail`).toBe(true);
    expect(inside(b, view), `${name} is outside the window`).toBe(true);
    await button.click();
  } else {
    const more = rail(page).getByRole('button', { name: 'More Palettes', exact: true });
    await expect(more, `${name} is neither on the rail nor under More Palettes`).toBeVisible();
    expect(inside(await boxOf(more), view)).toBe(true);
    await more.click();
    const menu = page.getByRole('menu', { name: 'More Palettes' });
    await expect(menu).toBeVisible();
    const item = menu.getByRole('menuitemcheckbox', { name, exact: true });
    expect(inside(await boxOf(item), view), `${name} is outside the window`).toBe(true);
    await item.click();
    await expect(menu).toBeHidden();
  }
  await expect(tabs(page).getByRole('tab', { name, exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
}

for (const window of WINDOWS) {
  const size = `${window.width} × ${window.height}`;

  test(`every palette is reachable from the rail at ${size} (M10-26)`, async ({ page }) => {
    await page.setViewportSize(window);
    await page.goto(app.url);
    await openWithPicker(page, DXF);
    await expectShown(page, path.basename(DXF));
    const view = { x: 0, y: 0, ...window };

    // The rail never scrolls its buttons out of sight: what does not fit is under More Palettes.
    const r = rail(page);
    const scroll = await r.evaluate((n) => ({ client: n.clientHeight, height: n.scrollHeight }));
    expect(scroll.height).toBeLessThanOrEqual(scroll.client + 1);
    await shot(page, `rail-${window.width}x${window.height}.png`);

    for (const name of PALETTES) await reach(page, name, view);
    // Every palette opened is a tab of the stack.
    await expect(tabs(page).getByRole('tab')).toHaveCount(PALETTES.length);

    // The list is keyboard operable: Enter opens it on the palette shown, Esc closes it.
    const more = r.getByRole('button', { name: 'More Palettes', exact: true });
    if (await more.isVisible()) {
      await more.focus();
      await page.keyboard.press('Enter');
      const menu = page.getByRole('menu', { name: 'More Palettes' });
      await expect(menu.getByRole('menuitemcheckbox', { checked: true })).toBeFocused();
      await shot(page, `more-palettes-${window.width}x${window.height}.png`);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(more).toBeFocused();
    }
  });

  test(`the Layers palette shows Name, On, Freeze, Lock and Color at ${size} (M10-26)`, async ({
    page,
  }) => {
    await page.setViewportSize(window);
    await page.goto(app.url);
    await openWithPicker(page, DXF);
    await expectShown(page, path.basename(DXF));
    await reach(page, 'Layers', { x: 0, y: 0, ...window });
    const palette = page.getByRole('complementary', { name: 'Layers' });
    await expect(palette).toBeVisible();

    // The filter tree opens collapsed, its Expand button in its place.
    await expect(palette.getByRole('tree', { name: 'Layer filters' })).toHaveCount(0);
    await expect(palette.getByRole('button', { name: 'Expand Layer Filter tree' })).toBeVisible();

    const grid = palette.getByRole('grid', { name: 'Layers of the drawing' });
    const wrap = palette.locator('.layer-table-wrap');
    expect(await wrap.evaluate((w) => w.scrollLeft)).toBe(0);
    const shown = await boxOf(wrap);
    // Name, On, Freeze and Lock whole; Color, the column after Plot, at least its title.
    for (const title of ['Name', 'On', 'Freeze', 'Lock']) {
      const header = grid.getByRole('columnheader', { name: title, exact: true });
      expect(inside(await boxOf(header), shown), `${title} is out of sight`).toBe(true);
    }
    const color = grid.getByRole('columnheader', { name: 'Color', exact: true });
    expect(inside(await textBox(color.getByRole('button')), shown), 'Color is out of sight').toBe(
      true,
    );

    // On, Freeze, Lock and Plot are icon toggles: a picture, no words, the state in the name and
    // the tooltip.
    const row = grid.getByRole('row').filter({
      has: page.getByRole('rowheader', { name: '0', exact: true }),
    });
    for (const [label, title] of [
      ['On 0', 'On'],
      ['Freeze 0', 'Thawed'],
      ['Lock 0', 'Unlocked'],
      ['Plot 0', 'Plot'],
    ] as const) {
      const toggle = row.getByRole('button', { name: label, exact: true });
      await expect(toggle).toHaveText('');
      await expect(toggle.locator('svg')).toHaveCount(1);
      await expect(toggle).toHaveAttribute('title', title);
      expect(inside(await boxOf(toggle), shown), `${label} is out of sight`).toBe(true);
    }
    await shot(page, `layers-${window.width}x${window.height}.png`);

    // A toggle still acts, and its picture follows: Lock locks layer 0.
    const lock = row.getByRole('button', { name: 'Lock 0', exact: true });
    await lock.click();
    await expect(lock).toHaveAttribute('aria-pressed', 'true');
    await expect(lock).toHaveAttribute('title', 'Locked');

    // Expanding the tree is remembered as the user's choice.
    await palette.getByRole('button', { name: 'Expand Layer Filter tree' }).click();
    await expect(palette.getByRole('tree', { name: 'Layer filters' })).toBeVisible();
  });
}
