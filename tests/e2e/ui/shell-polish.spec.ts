// M11-17 (findings I-002, I-003, I-004, I-008, I-009, I-010, I-012): the beta testers' UI shell
// steps, end to end on a new drawing. The navigation bar is a slim strip of icons that NAVBAR, View
// > Navigation Bar and its own Close turn off and on, and ZOOM Extents leaves the drawing clear of
// it; a hovered button keeps its label in high contrast; Esc on the rail slides a slide-over
// palette away; the UCS icon follows a white model background; F1 opens the help on the dialog
// shown or the command name typed; the Object Grouping list is a named grid; the ribbon is one Tab
// stop per panel. The rest of M11-17 is unit-tested (theme tokens, extents view, NAVBAR, links).
// TRIYA_SHOTS=<dir> writes the screenshots the PR shows.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  activeCanvas,
  enterCommand,
  expectShown,
  openOptions,
  openWithPicker,
  worldAt,
} from '../app/page';
import { CORPUS, startApp } from '../app/server';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

const SHOTS = process.env['TRIYA_SHOTS'];
const prompt = (page: Page) => page.getByTestId('command-prompt');
const navBar = (page: Page) => page.getByRole('toolbar', { name: 'Navigation' });

async function shot(target: Page | Locator, name: string): Promise<void> {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await target.screenshot({ path: path.join(SHOTS, name), animations: 'disabled' });
}

/** Types `text` and Enter at the command line, and waits for `next`. */
async function type(page: Page, text: string, next: string | RegExp = 'Command:'): Promise<void> {
  if (text) await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(prompt(page)).toHaveText(next);
}

async function newDrawing(page: Page): Promise<void> {
  await page.goto(app.url);
  await page.getByTestId('start').getByRole('button', { name: 'New drawing' }).click();
  await expectShown(page, 'Drawing1.dxf');
  await expect(prompt(page)).toHaveText('Command:');
}

test('the navigation bar is a slim icon strip that ZOOM Extents keeps clear and NAVBAR hides (I-002)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await newDrawing(page);
  await enterCommand(page, 'RECTANG');
  await type(page, '0,0', /Specify other corner point/);
  await type(page, '300,100');
  await enterCommand(page, 'CIRCLE');
  await type(page, '290,90', /Specify radius of circle/);
  await type(page, '5');
  await enterCommand(page, 'ZOOM');
  await type(page, 'E');

  // AutoCAD's narrow strip: icons, each named by its tooltip.
  const bar = navBar(page);
  const b = (await bar.boundingBox())!;
  expect(b.width).toBeLessThanOrEqual(40);
  await expect(bar.getByRole('button', { name: 'Zoom Extents', exact: true })).toHaveAttribute(
    'title',
    'Zoom Extents (ZOOM E)',
  );
  await expect(bar.getByText('Zoom Extents', { exact: true })).toHaveCount(0);
  await shot(page, 'after-1-navigation-bar.png');

  // Everything under the bar is right of the drawing: the circle reaches x = 295.
  const canvas = (await activeCanvas(page).boundingBox())!;
  const under = await worldAt(page, b.x - canvas.x, b.y + b.height - canvas.y);
  expect(under.x).toBeGreaterThan(295);

  // NAVBAR OFF hides it; View > Viewport Tools > Navigation Bar shows it again.
  await enterCommand(page, 'NAVBAR');
  await expect(prompt(page)).toHaveText('Enter an option [ON/OFF] <ON>:');
  await type(page, 'OFF');
  await expect(bar).toHaveCount(0);
  await shot(page, 'after-2-navbar-off.png');
  await enterCommand(page, 'NAVBARDISPLAY');
  await expect(prompt(page)).toHaveText(/Enter new value for NAVBARDISPLAY <0>:/);
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  const toggle = page.getByRole('button', { name: 'Navigation Bar', exact: true });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(bar).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  // Its own last button closes it, as AutoCAD's Close Navigation Bar.
  await bar.getByRole('button', { name: 'Close Navigation Bar', exact: true }).click();
  await expect(bar).toHaveCount(0);
  await enterCommand(page, 'NAVBAR');
  await type(page, 'ON');
  await expect(bar).toBeVisible();

  // One Tab stop: the arrow keys move along it.
  const pan = bar.getByRole('button', { name: 'Pan', exact: true });
  await expect(pan).toHaveAttribute('tabindex', '0');
  await expect(bar.getByRole('button', { name: 'Regen', exact: true })).toHaveAttribute(
    'tabindex',
    '-1',
  );
  await pan.focus();
  await page.keyboard.press('ArrowDown');
  await expect(bar.getByRole('button', { name: 'Zoom Extents', exact: true })).toBeFocused();
});

test('a hovered title-bar button keeps its label in high contrast (I-003)', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(app.url);
  for (const scheme of ['light', 'dark'] as const) {
    const options = await openOptions(page, 'Display');
    await options.getByLabel('Color theme').selectOption(scheme);
    await options.getByLabel('Contrast').selectOption('high');
    await page.keyboard.press('Escape');
    await expect(options).toBeHidden();
    const open = page.getByRole('banner').getByRole('button', { name: 'Open', exact: true });
    await open.hover();
    const [fg, bg] = await open.evaluate((e) => {
      const s = getComputedStyle(e);
      return [s.color, s.backgroundColor];
    });
    expect(fg, scheme).not.toBe(bg);
    if (scheme === 'light') await shot(page.getByRole('banner'), 'after-3-high-contrast-hover.png');
    await page.mouse.move(600, 600);
  }
});

test.describe('slide-over (1280 px)', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('Esc right after a rail click slides the palette away (I-004)', async ({ page }) => {
    test.setTimeout(90_000);
    await newDrawing(page);
    const layers = page.getByRole('navigation', { name: 'Palettes' }).getByRole('button', {
      name: 'Layers',
    });
    await layers.click();
    await expect(page.getByRole('complementary', { name: 'Layers' })).toBeVisible();
    await expect(layers).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('palette-stack')).toHaveCount(0);
  });
});

test('the UCS icon turns dark on a white model background (I-008)', async ({ page }) => {
  test.setTimeout(90_000);
  await newDrawing(page);
  const icon = page.getByTestId('ucs-icon');
  await expect(icon).toBeVisible();
  await expect(icon).toHaveCSS('color', 'rgb(255, 255, 255)');
  const options = await openOptions(page, 'Display');
  await options.getByLabel('Model space background').fill('#ffffff');
  await page.keyboard.press('Escape');
  await expect(options).toBeHidden();
  await expect(icon).toHaveCSS('color', 'rgb(0, 0, 0)');
  await shot(page, 'after-4-ucs-icon-white.png');
});

test('F1 opens the help on the dialog shown and on the command name typed (I-009)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  // The help tab's address, as F1 asks the browser for it.
  await page.addInitScript(() => {
    const w = window as unknown as { __opened: string[] };
    w.__opened = [];
    window.open = ((url?: string | URL) => {
      w.__opened.push(String(url));
      return { focus() {} } as Window;
    }) as typeof window.open;
  });
  const opened = () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
  await newDrawing(page);

  await enterCommand(page, 'DIMSTYLE');
  const manager = page.getByRole('dialog', { name: 'Dimension Style Manager' });
  await expect(manager).toBeVisible();
  await page.keyboard.press('F1');
  await expect.poll(opened).toEqual([expect.stringMatching(/#commands\/DIMSTYLE$/)]);
  await expect(manager).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(manager).toBeHidden();
  await expect(prompt(page)).toHaveText('Command:');

  // A command name typed and not entered: its page; an alias names its command's.
  const input = page.getByLabel('Command', { exact: true });
  await input.focus();
  await page.keyboard.type('CHAMFER');
  await expect(input).toHaveValue('CHAMFER');
  await page.keyboard.press('F1');
  await expect.poll(async () => (await opened()).at(-1)).toMatch(/#commands\/CHAMFER$/);
  await expect(input).toHaveValue('CHAMFER');
  await page.keyboard.press('Escape');
  await page.keyboard.type('L');
  // Typed with the focus off the field, the key reaches the command line through the page.
  await expect(input).toHaveValue('L');
  await page.keyboard.press('F1');
  await expect.poll(async () => (await opened()).at(-1)).toMatch(/#commands\/LINE$/);
});

test('the Object Grouping list is a named grid (I-010)', async ({ page }) => {
  test.setTimeout(90_000);
  await newDrawing(page);
  await enterCommand(page, 'CLASSICGROUP');
  const dialog = page.getByRole('dialog', { name: 'Object Grouping' });
  await expect(dialog).toBeVisible();
  const list = dialog.getByRole('grid', { name: 'Groups' });
  await expect(list).toHaveAttribute('tabindex', '0');
  await expect(dialog.locator('tbody[tabindex]')).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('the ribbon is one Tab stop per panel, the arrow keys move along it (I-012)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await newDrawing(page);
  const ribbon = page.getByTestId('ribbon');
  // Each panel's stops, and the stops outside any panel: the selected tab and » More Panels.
  const stops = await ribbon.evaluate((r) => {
    const tabbable = [
      ...r.querySelectorAll<HTMLElement>('button, select, input, [tabindex]'),
    ].filter(
      (e) => e.tabIndex >= 0 && !(e as HTMLButtonElement).disabled && e.offsetParent !== null,
    );
    const where = (e: HTMLElement) =>
      e.closest<HTMLElement>('.ribbon-panel')?.dataset['panel'] ??
      `outside: ${e.getAttribute('aria-label') ?? e.textContent}`;
    return tabbable.map(where);
  });
  const panels = await ribbon
    .locator('.ribbon-panel')
    .evaluateAll((ps) => ps.map((p) => (p as HTMLElement).dataset['panel']));
  expect(stops.filter((s) => !s.startsWith('outside: '))).toEqual(panels);
  // At 1280 px the panels that do not fit are under » More Panels.
  expect(stops.filter((s) => s.startsWith('outside: '))).toEqual([
    'outside: Home',
    'outside: More Panels',
  ]);
  const draw = ribbon.getByRole('group', { name: 'Draw', exact: true });
  const line = draw.getByRole('button', { name: 'Line', exact: true });
  await line.focus();
  await page.keyboard.press('ArrowRight');
  await expect(line).not.toBeFocused();
  await expect(draw.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Home');
  await expect(line).toBeFocused();
});

// M11-23: the table cell-style spec clicked one column right in CI because the page had scrolled
// sideways under it. A drawing with missing references puts "2 references not found" on the
// status bar, which then ran past 1280 px; the document grew as wide as the bar, and a focus or
// caret near its end scrolled the whole app left, canvas and all, after the spec had measured it.
test('the page never scrolls sideways: a long status bar shortens and the canvas stays put (M11-23)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const file = path.join(CORPUS, 'acadsharp/sample_AC1032_ascii.dxf');
  await page.goto(app.url);
  await openWithPicker(page, file);
  await expectShown(page, path.basename(file));
  await expect(page.getByRole('button', { name: '2 references not found' })).toBeVisible();
  // Coordinates as long as a drawing far from the origin gives them.
  const canvas = activeCanvas(page);
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await enterCommand(page, 'ZOOM');
  await type(page, 'C', /Specify center point/);
  await type(page, '1000000,1000000', /Enter magnification or height/);
  await type(page, '10');
  await page.mouse.move(box.x + box.width - 10, box.y + 10);
  await expect(page.getByTestId('coords')).toHaveText(
    /^100000\d\.\d{4}, 100000\d\.\d{4}, 0\.0000$/,
  );
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  // Every status bar item is on the window, none covered.
  const items = page.locator('footer.status-bar button');
  expect(await items.count()).toBeGreaterThan(10);
  for (const item of await items.all()) {
    const label = (await item.getAttribute('aria-label')) ?? (await item.textContent()) ?? '';
    const b = (await item.boundingBox())!;
    expect(b.x, label).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, label).toBeLessThanOrEqual(width);
  }
  // A focus at the bar's end leaves the page where it was, the canvas under the same pixels.
  await items.last().focus();
  await page.keyboard.type('x');
  expect(
    await page.evaluate(() => [window.scrollX, document.scrollingElement!.scrollLeft]),
  ).toEqual([0, 0]);
  expect(await canvas.boundingBox()).toEqual(box);
});
