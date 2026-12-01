// M10-23: the loading splash. A throttled cold load spent 3–6 s on a blank white page while the
// app's script came down; `apps/web/index.html` now carries a splash (the name, the icon, the
// version and a thin progress bar on the app's dark chrome colour) that paints from the page's
// own bytes, with no script and no other request, under the production build's Content Security
// Policy (M10-05). It is the root element's first content, so React's first render replaces it:
// it goes the moment the start screen shows, with no minimum time.
import { expect, test, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { serveBuild, type StaticApp } from '../app/static';

const { version } = JSON.parse(
  readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
) as { version: string };

let app: StaticApp;
test.beforeEach(async () => {
  app = await serveBuild({ cspReports: true });
});
test.afterEach(async () => {
  await app.close();
});

const splash = (page: Page) => page.getByTestId('splash');
const bar = (page: Page) => page.getByRole('progressbar', { name: 'Loading Triya CAD' });

/** Holds back every request for the app's built files (its scripts and its stylesheet). */
async function holdAssets(page: Page): Promise<{ held: () => number; release: () => void }> {
  const waiting: Route[] = [];
  let released = false;
  await page.route('**/assets/**', async (route) => {
    if (released) await route.continue();
    else waiting.push(route);
  });
  return {
    held: () => waiting.length,
    release: () => {
      released = true;
      for (const r of waiting.splice(0)) void r.continue();
    },
  };
}

/** The splash as it looks: the CSS that paints it comes from the page itself. */
async function looks(page: Page) {
  return splash(page).evaluate((el) => {
    const s = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      position: s.position,
      background: s.backgroundColor,
      covers: box.width === innerWidth && box.height === innerHeight,
    };
  });
}

test('shows while the script is held back and goes when the start screen shows', async ({
  page,
}, info) => {
  const assets = await holdAssets(page);
  await page.goto(app.url, { waitUntil: 'commit' });
  await expect(splash(page)).toBeVisible();
  await expect.poll(assets.held).toBeGreaterThan(0);
  await expect(splash(page)).toContainText('Triya CAD');
  await expect(splash(page)).toContainText(`v${version} beta`);
  await expect(splash(page).getByRole('img', { name: 'Triya CAD' })).toBeVisible();
  await expect(bar(page)).toBeVisible();
  // Dark, over the whole window, before the stylesheet has arrived.
  expect(await looks(page)).toEqual({
    position: 'fixed',
    background: 'rgb(33, 40, 48)',
    covers: true,
  });
  await expect(page.getByTestId('start')).toHaveCount(0);

  assets.release();
  await expect(page.getByTestId('start')).toBeVisible({ timeout: 30_000 });
  await expect(splash(page)).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('2-start-screen.png') });
  expect(app.violations).toEqual([]);
});

test('paints from the page alone, with every other request refused', async ({ page }, info) => {
  await page.route('**/*', (route) =>
    new URL(route.request().url()).pathname === '/'
      ? route.continue()
      : route.abort('blockedbyclient'),
  );
  // The page loads (its script and stylesheet refused) and the splash stays: there is no app.
  await page.goto(app.url, { waitUntil: 'load' });
  await expect(bar(page)).toBeVisible();
  await expect(splash(page).getByRole('img', { name: 'Triya CAD' })).toBeVisible();
  expect(await looks(page)).toEqual({
    position: 'fixed',
    background: 'rgb(33, 40, 48)',
    covers: true,
  });
  // Nothing in it names a file: the icon is drawn in the page, the style is the page's own.
  expect(await splash(page).evaluate((el) => /\b(src|href)=|url\(/.test(el.outerHTML))).toBe(false);
  // (Chromium can capture a page only once it has loaded, so the picture is taken here.)
  await page.screenshot({ path: info.outputPath('1-splash.png') });
});

test('the progress bar stands still under prefers-reduced-motion', async ({ page }) => {
  const assets = await holdAssets(page);
  const animation = () =>
    bar(page)
      .locator('.splash-progress')
      .evaluate((el) => getComputedStyle(el).animationName);
  await page.goto(app.url, { waitUntil: 'commit' });
  await expect(bar(page)).toBeVisible();
  expect(await animation()).not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await animation()).toBe('none');
  await expect(bar(page).locator('.splash-progress')).toBeVisible();
  assets.release();
  await expect(page.getByTestId('start')).toBeVisible({ timeout: 30_000 });
});
