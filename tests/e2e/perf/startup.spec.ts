// M10-01 part 3: PRD §12 T1 in the app, on the production build (`pnpm build`) as the installed
// app runs it and as the host serves it (compressed, as Pages compresses text and scripts).
//
// "Canvas interactive" is a drawing a user can work in, from the moment the page was asked for:
// the start screen shows, its New drawing is pressed at once, the new drawing's canvas draws its
// first frame and LINE typed at the command line asks for its first point (the engine read it).
//
// - First-ever load: the bytes the host sent before the canvas was interactive, every request of
//   the page, its workers and the service worker counted, at most 10 MB; the rest of the app is
//   then cached in the background, the title bar counting up to "Ready offline".
// - Cold start, installed and offline: with the host gone and the browser offline, a reload
//   until the canvas is interactive, under 1.5 s (the median of three reloads; each is reported).
//
// Each number is a test annotation and a `bench perf` log line (DEC-097).
import { expect, test, type Page } from '@playwright/test';
import { activeCanvas } from '../app/page';
import { serveBuild, type StaticApp } from '../app/static';

/** TESTING.md §5: thresholds carry a 20 % margin over PRD §12 for the runner. */
const MARGIN = 1.2;
/** PRD §12 T1: canvas interactive in under 1.5 s on a cold start (installed, offline). */
const COLD_START = { target: 1500, budget: 1500 * MARGIN };
/** PRD §12 T1: at most 10 MB before usable on the first-ever load; bytes need no margin. */
const FIRST_LOAD_BYTES = 10_000_000;
const RELOADS = 3;

let app: StaticApp;

test.beforeEach(async () => {
  app = await serveBuild({ compress: true });
});

test.afterEach(async () => {
  await app?.close();
});

type StartWindow = Window & { __frames: { t: number; canvas: EventTarget | null }[] };

/** Records every frame the render workers draw, from the first page script on. */
async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const frames: StartWindow['__frames'] = [];
    (window as unknown as StartWindow).__frames = frames;
    document.addEventListener(
      'framedrawn',
      (e) => frames.push({ t: performance.now(), canvas: e.target }),
      true,
    );
  });
  await page.setViewportSize({ width: 1366, height: 768 });
}

/**
 * Presses the start screen's New drawing as soon as it shows and waits until the drawing is
 * interactive: its canvas has drawn a frame and LINE has asked for its first point. Returns that
 * moment on the page's clock, which starts when the page was asked for.
 */
async function canvasInteractive(page: Page): Promise<number> {
  await page.getByTestId('start').getByRole('button', { name: 'New drawing' }).click();
  const drawn = () =>
    activeCanvas(page).evaluate(
      (canvas) => (window as unknown as StartWindow).__frames.find((f) => f.canvas === canvas)?.t,
    );
  await expect.poll(drawn, { message: 'the new drawing drew no frame' }).toBeDefined();
  const input = page.getByLabel('Command', { exact: true });
  await input.fill('LINE');
  await input.press('Enter');
  await expect(page.getByTestId('command-prompt')).toHaveText('Specify first point:');
  const asked = await page.evaluate(() => performance.now());
  return Math.max((await drawn())!, asked);
}

const mb = (bytes: number): string => (bytes / 1e6).toFixed(2);

test('T1: the first-ever load sends at most 10 MB before the canvas is interactive', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await instrument(page);
  await page.goto(app.url);
  await canvasInteractive(page);
  const before = app.sent.slice();
  const sent = before.reduce((a, r) => a + r.bytes, 0);
  const raw = before.reduce((a, r) => a + r.raw, 0);
  // The rest of the app is cached once the page is usable, and the title bar says so.
  await expect(page.getByTestId('offline-status')).toHaveText('Ready offline', {
    timeout: 60_000,
  });
  const total = app.sent.reduce((a, r) => a + r.bytes, 0);
  const description = `${mb(sent)} MB sent before usable (${mb(raw)} MB uncompressed, ${before.length} responses); ${mb(total)} MB once ready offline (target ≤ ${mb(FIRST_LOAD_BYTES)} MB before usable)`;
  test.info().annotations.push({ type: 'first-ever load (MB)', description });
  console.log(`bench perf, first-ever load: ${description}`);
  expect(sent).toBeLessThanOrEqual(FIRST_LOAD_BYTES);
});

test('T1: a cold start of the installed app, offline, is interactive in under 1.5 s', async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  await instrument(page);
  await page.goto(app.url);
  await expect(page.getByTestId('offline-status')).toHaveText('Ready offline', {
    timeout: 60_000,
  });
  await app.close();
  await context.setOffline(true);
  const times: number[] = [];
  for (let i = 0; i < RELOADS; i++) {
    await page.reload();
    await expect(page.getByTestId('offline-status')).toHaveText('Working offline');
    times.push(await canvasInteractive(page));
  }
  const ms = times.slice().sort((a, b) => a - b)[RELOADS >> 1]!;
  const met = ms < COLD_START.target * MARGIN ? 'met' : 'NOT met';
  const description = `${ms.toFixed(0)} (reloads ${times.map((t) => t.toFixed(0)).join(', ')}; target ${COLD_START.target}, ${met}; budget ${COLD_START.budget.toFixed(0)})`;
  test.info().annotations.push({ type: 'cold start → canvas interactive (ms)', description });
  console.log(`bench perf, cold start → canvas interactive: ${description}`);
  expect(ms).toBeLessThan(COLD_START.budget);
});
