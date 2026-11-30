// M10-04: the help pages and in-app help. Tools > Help > Help, F1 and HELP open the help in a
// tab of its own (the app's /help/ pages, which the service worker keeps offline: the offline
// spec opens them with no connection); F1 or 'HELP while a command runs opens that command's
// topic in the command reference, as AutoCAD's F1 does, and the command goes on. The help has
// the command reference generated from docs/COMMANDS.md, the keyboard card, the Coming from
// AutoCAD guide and the privacy page. Their data is unit-tested in apps/web/test/help.test.ts.
// M10-17: every entry point opens a browser tab, never a pop-up window or a dialog; the manual's
// topics (workflows, settings, files and formats) and the search across all of help.
// TRIYA_SHOTS=<dir> writes screenshots there.
import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { DXF, enterCommand, expectShown, openWithPicker } from '../app/page';
import { startApp } from '../app/server';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

const prompt = (page: Page) => page.getByTestId('command-prompt');

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env['TRIYA_SHOTS'];
  if (dir) await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

/**
 * Whether `help` is a browser tab rather than a pop-up window: a window opened with features (a
 * size, `popup`) is a pop-up, whose menu bar and toolbar the page reads as hidden (HTML's BarProp).
 */
const isTab = (help: Page) => help.evaluate(() => window.menubar.visible && window.toolbar.visible);

test('every Help entry point opens the help in a browser tab, not a pop-up or a dialog', async ({
  page,
}) => {
  // M10-17 (owner, 2026-11-30): the help opens in a new tab, not a pop-up. Each entry point opens
  // its topic in the help tab, and nothing is left open over the app.
  await page.goto(app.url);
  const learn = page.getByRole('navigation', { name: 'Start' });
  const entries: readonly [string, () => Promise<unknown>, RegExp][] = [
    ['Help', () => learn.getByRole('link', { name: 'Help', exact: true }).click(), /\/help\/$/],
    [
      'Coming from AutoCAD',
      () => learn.getByRole('link', { name: 'Coming from AutoCAD' }).click(),
      /\/help\/#autocad$/,
    ],
    [
      'Keyboard card',
      () => learn.getByRole('link', { name: 'Keyboard card' }).click(),
      /\/help\/#keys$/,
    ],
    [
      'Command reference',
      () => learn.getByRole('link', { name: 'Command reference' }).click(),
      /\/help\/#commands$/,
    ],
    [
      'Tools > Help > Help',
      async () => {
        await page.getByRole('tab', { name: 'Tools', exact: true }).click();
        await page
          .getByRole('group', { name: 'Help' })
          .getByRole('button', { name: 'Help', exact: true })
          .click();
      },
      /\/help\/$/,
    ],
    ['F1', () => page.keyboard.press('F1'), /\/help\/$/],
  ];
  // The first opens the help tab; the others show their topic in it, as F1 again does, so the
  // tab is parked on another topic before each. (Closing the tab after each and pressing F1 just
  // after opened no tab in 3 runs of 12 under load, the name likely still held by the tab being
  // closed; a drafter does not close a tab and press F1 within milliseconds.)
  let help: Page | undefined;
  for (const [entry, open, url] of entries) {
    // Back to the app, as the drafter goes: the help tab took the focus as it opened.
    await page.bringToFront();
    if (help === undefined) {
      const opened = page.waitForEvent('popup');
      await open();
      help = await opened;
    } else {
      await help.goto(new URL('/help/#privacy', app.url).href);
      await expect(help.getByRole('heading', { name: 'Privacy', level: 2 })).toBeVisible();
      await page.bringToFront();
      await open();
    }
    await expect(help, entry).toHaveURL(url);
    await expect(help.getByRole('heading', { level: 1 }), entry).toHaveText('Triya CAD Help');
    expect(await isTab(help), entry).toBe(true);
    expect(page.context().pages(), entry).toHaveLength(2);
    await expect(page.getByRole('dialog'), entry).toHaveCount(0);
  }
});

test('Tools > Help opens the help: command reference, keyboard card, guide and privacy', async ({
  page,
}) => {
  await page.goto(app.url);
  await page.getByRole('tab', { name: 'Tools', exact: true }).click();
  await shot(page, '0-tools-help-panel');
  const opened = page.waitForEvent('popup');
  await page
    .getByRole('group', { name: 'Help' })
    .getByRole('button', { name: 'Help', exact: true })
    .click();
  const help = await opened;
  await help.setViewportSize({ width: 1280, height: 800 });
  await expect(help).toHaveURL(/\/help\/$/);
  await expect(help).toHaveTitle('Triya CAD Help');
  await expect(help.getByRole('heading', { level: 1 })).toHaveText('Triya CAD Help');
  const nav = help.getByRole('navigation', { name: 'Help topics' });
  await shot(help, '1-help-home');

  // The command reference: every section of COMMANDS.md, searchable by name, alias or words.
  await nav.getByRole('link', { name: 'Command reference' }).click();
  await expect(help).toHaveURL(/#commands$/);
  const main = help.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Command reference', level: 2 })).toBeVisible();
  for (const section of ['Draw', 'Modify', 'Annotation', 'Output and file'])
    await expect(main.getByRole('region', { name: section })).toBeVisible();
  const line = main.getByRole('article', { name: 'LINE', exact: true });
  await expect(line).toContainText('Creates straight line segments');
  await expect(line).toContainText('Home > Draw > Line');
  await expect(line).toContainText('Available');
  await shot(help, '2-command-reference');
  const search = main.getByRole('searchbox', { name: 'Search commands' });
  await search.fill('fillet');
  await expect(main.getByRole('article', { name: 'FILLET', exact: true })).toBeVisible();
  await expect(main.getByRole('article', { name: 'LINE', exact: true })).toHaveCount(0);
  await search.fill('co');
  // An alias finds its command.
  await expect(main.getByRole('article', { name: 'COPY', exact: true })).toBeVisible();
  await search.fill('');
  await expect(main.getByRole('article', { name: 'LINE', exact: true })).toBeVisible();

  // The keyboard card, printable.
  await nav.getByRole('link', { name: 'Keyboard card' }).click();
  await expect(help).toHaveURL(/#keys$/);
  const keys = main.getByRole('region', { name: 'Drafting' });
  await expect(keys.getByRole('row', { name: /F3.*Object Snap on\/off/ })).toBeVisible();
  await expect(main.getByRole('row', { name: /F1.*Help/ })).toBeVisible();
  await expect(main.getByRole('region', { name: 'Command aliases' })).toContainText('LINE');
  await expect(main.getByRole('button', { name: 'Print' })).toBeVisible();
  await shot(help, '3-keyboard-card');

  await nav.getByRole('link', { name: 'Coming from AutoCAD' }).click();
  await expect(help).toHaveURL(/#autocad$/);
  for (const name of ['What works as in AutoCAD', 'Files', 'What is different'])
    await expect(main.getByRole('region', { name })).toBeVisible();
  await shot(help, '4-coming-from-autocad');

  await nav.getByRole('link', { name: 'Privacy' }).click();
  await expect(help).toHaveURL(/#privacy$/);
  await expect(main).toContainText('Drawings never leave this device');
  await expect(main).toContainText('Clear all local data');
  await shot(help, '5-privacy');

  // Back goes to the topic before, as a site's pages do.
  await help.goBack();
  await expect(help).toHaveURL(/#autocad$/);
  await expect(main.getByRole('region', { name: 'Files' })).toBeVisible();
});

test('the manual: workflows, settings, files and formats, and a search across all of help', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(new URL('/help/#workflows/layers', app.url).href);
  const nav = page.getByRole('navigation', { name: 'Help topics' });
  for (const name of ['Workflows', 'Settings', 'Files and formats'])
    await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Workflows', level: 2 })).toBeVisible();
  // The section an anchor names is scrolled to.
  const layers = main.getByRole('region', { name: 'Layers and properties' });
  await expect(layers.getByRole('heading', { level: 3 })).toBeInViewport();
  await expect(page).toHaveTitle('Workflows - Triya CAD Help');
  await shot(page, '7-workflows');

  // A command the manual names links to its row in the command reference.
  await layers.getByRole('link', { name: 'LAYERSTATE', exact: true }).first().click();
  await expect(page).toHaveURL(/#commands\/LAYERSTATE$/);
  await expect(main.getByRole('article', { name: /^LAYERSTATE/ })).toHaveAttribute(
    'aria-current',
    'true',
  );

  await nav.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/#settings$/);
  for (const name of ['Options', 'Drafting Settings', 'System variables'])
    await expect(main.getByRole('region', { name })).toBeVisible();
  await shot(page, '8-settings');
  await nav.getByRole('link', { name: 'Files and formats', exact: true }).click();
  await expect(page).toHaveURL(/#files$/);
  await expect(main.getByRole('region', { name: 'Saving' })).toContainText('AC1032');
  await shot(page, '9-files');

  // The search finds sections of every topic and the commands, and a result opens its place.
  const search = page.getByRole('searchbox', { name: 'Search help' });
  await search.fill('plot style');
  const results = main.getByRole('list', { name: 'Search results' });
  await expect(results.getByRole('link', { name: /Plotting and publishing/ })).toBeVisible();
  await expect(results.getByRole('link', { name: /PLOTSTYLE/ })).toBeVisible();
  await shot(page, '10-search');
  await results.getByRole('link', { name: /Plotting and publishing/ }).click();
  await expect(page).toHaveURL(/#workflows\/plotting$/);
  await expect(search).toHaveValue('');
  await expect(
    main
      .getByRole('region', { name: 'Plotting and publishing' })
      .getByRole('heading', { level: 3 }),
  ).toBeInViewport();
});

test("F1 and 'HELP open the topic of the command running, which goes on", async ({ page }) => {
  await page.goto(app.url);
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
  await expect(prompt(page)).toHaveText('Command:');

  // F1 at Command: opens the help's first page.
  const opened = page.waitForEvent('popup');
  await page.keyboard.press('F1');
  const help = await opened;
  await expect(help).toHaveURL(/\/help\/$/);
  await expect(help.getByRole('heading', { level: 1 })).toHaveText('Triya CAD Help');

  // F1 inside LINE: LINE's topic in the same help tab; LINE still asks for its point.
  await page.bringToFront();
  await enterCommand(page, 'LINE');
  await expect(prompt(page)).toHaveText(/^Specify first point/);
  await page.keyboard.press('F1');
  await expect(help).toHaveURL(/#commands\/LINE$/);
  const line = help.getByRole('main').getByRole('article', { name: 'LINE', exact: true });
  await expect(line).toHaveAttribute('aria-current', 'true');
  await expect(line).toBeInViewport();
  await expect(prompt(page)).toHaveText(/^Specify first point/);
  await shot(help, '6-f1-in-line');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');

  // 'HELP typed inside CIRCLE, and HELP at Command:.
  await enterCommand(page, 'CIRCLE');
  await expect(prompt(page)).toHaveText(/^Specify center point/);
  await page.keyboard.type("'HELP");
  await page.keyboard.press('Enter');
  await expect(help).toHaveURL(/#commands\/CIRCLE$/);
  await expect(
    help.getByRole('main').getByRole('article', { name: 'CIRCLE', exact: true }),
  ).toHaveAttribute('aria-current', 'true');
  await expect(prompt(page)).toHaveText(/^Specify center point/);
  await page.keyboard.press('Escape');
  await enterCommand(page, 'HELP');
  await expect(help).toHaveURL(/\/help\/$/);
  await expect(prompt(page)).toHaveText('Command:');
});
