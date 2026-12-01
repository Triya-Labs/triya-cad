// M10-24: the start screen's sample pictures on a throttled cold load. The pictures were the
// samples' 960 x 600 golden images (about 100 KB each), which on a slow first visit came in
// seconds after the start screen; each is now a 320 x 200 reduction under 40 KB
// (packages/testkit/src/samples/thumbnail.ts), so all six are in within a second of the start
// screen showing. The production build (its Content Security Policy too), gzipped as Pages
// serves it, on a first visit (no service worker yet) over a throttled line: 4 Mbit/s down,
// 1 Mbit/s up, 100 ms round trips.
import { expect, test } from '@playwright/test';
import { serveBuild, type StaticApp } from '../app/static';

let app: StaticApp;
test.beforeEach(async () => {
  app = await serveBuild({ compress: true, cspReports: true });
});
test.afterEach(async () => {
  await app.close();
});

test('every sample picture is in within 1 s of the start screen showing', async ({ page }) => {
  test.setTimeout(120_000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 100,
    downloadThroughput: (4 * 1024 * 1024) / 8,
    uploadThroughput: (1 * 1024 * 1024) / 8,
  });
  await page.goto(app.url, { waitUntil: 'commit' });
  const samples = page.getByTestId('start').getByRole('region', { name: 'Samples' });
  await expect(samples).toBeVisible({ timeout: 60_000 });
  const shown = Date.now();
  await expect
    .poll(
      () =>
        samples
          .locator('img')
          .evaluateAll((imgs) =>
            imgs.length === 6
              ? imgs.every(
                  (i) =>
                    (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0,
                )
              : false,
          ),
      { intervals: [25], timeout: 10_000 },
    )
    .toBe(true);
  const loaded = Date.now() - shown;
  expect(loaded, `the pictures took ${loaded} ms`).toBeLessThan(1000);
  // Each picture is a small file, not a golden image.
  const pictures = app.sent.filter((r) => r.path.endsWith('.png') && !r.path.includes('icon'));
  expect(pictures.length).toBeGreaterThanOrEqual(6);
  for (const p of pictures) expect(p.bytes, p.path).toBeLessThan(40 * 1024);
  expect(app.violations).toEqual([]);
});
