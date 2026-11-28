// M10-04: the help pages and in-app help. Tools > Help > Help, F1 and HELP open the help in a
// tab of its own (the app's /help/ pages, which the service worker keeps offline: the offline
// spec opens them with no connection); F1 or 'HELP while a command runs opens that command's
// topic in the command reference, as AutoCAD's F1 does, and the command goes on. The help has
// the command reference generated from docs/COMMANDS.md, the keyboard card, the Coming from
// AutoCAD guide and the privacy page. Their data is unit-tested in apps/web/test/help.test.ts.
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
  await expect(help).toHaveTitle('Triya CAD 2D Help');
  await expect(help.getByRole('heading', { level: 1 })).toHaveText('Triya CAD 2D Help');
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
  await expect(help.getByRole('heading', { level: 1 })).toHaveText('Triya CAD 2D Help');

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
