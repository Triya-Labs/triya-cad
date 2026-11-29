// M10-10: the title bar's buttons stay where they are while the offline status beside the version
// changes. It used to take the width of its label, so the service worker's progress ("Saving for
// offline… 9%" → "… 10%" → "Ready offline", or the status first appearing once the worker
// registers) slid New, Open, Save and the rest sideways. A click that started on Open could then
// end on Save, which is disabled with no drawing: Firefox sends no mouseup to a disabled button and
// clicks the title bar instead, so the Open picker never opened (degraded.spec.ts timed out
// waiting for `filechooser` on CI).
import { expect, type Page } from '@playwright/test';

/** The buttons left of the drawing tabs, in order. */
const BUTTONS = ['New', 'Open', 'Save', 'Save As…', 'Plot…'] as const;

async function boxes(page: Page): Promise<string[]> {
  const out: string[] = [];
  for (const name of BUTTONS) {
    const b = await page.getByRole('button', { name, exact: true }).boundingBox();
    out.push(`${name} ${b ? `${b.x.toFixed(1)},${b.width.toFixed(1)}` : 'missing'}`);
  }
  return out;
}

/** The offline status's labels, posted to the page as the service worker posts its progress. */
const PROGRESS = [
  { cached: 0, total: 120 },
  { cached: 11, total: 120 }, // 9 %
  { cached: 12, total: 120 }, // 10 %
  { cached: 66, total: 120 },
  { cached: 119, total: 120 }, // 99 %, the widest
  { cached: 120, total: 120 }, // Ready offline
] as const;

/**
 * Checks that the title bar's buttons keep their place from before the service worker registers,
 * through every label of the offline status, online and offline. Call it right after `goto`.
 */
export async function expectTitleBarSteady(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Open', exact: true })).toBeVisible();
  const before = await boxes(page);
  const status = page.getByTestId('offline-status');
  // The service worker registers once the page has settled and posts its own progress.
  await expect(status).toHaveText('Ready offline', { timeout: 60_000 });
  expect(await boxes(page)).toEqual(before);
  for (const online of [true, false]) {
    await page.evaluate(
      (online) => dispatchEvent(new Event(online ? 'online' : 'offline')),
      online,
    );
    for (const p of PROGRESS) {
      await page.evaluate(
        (data) =>
          navigator.serviceWorker.dispatchEvent(
            new MessageEvent('message', { data: { type: 'offline', ...data } }),
          ),
        p,
      );
      const pct = Math.floor((100 * p.cached) / p.total);
      const label =
        p.cached >= p.total
          ? online
            ? 'Ready offline'
            : 'Working offline'
          : online
            ? `Saving for offline… ${pct}%`
            : 'Offline';
      await expect(status).toHaveText(label);
      expect(await boxes(page), label).toEqual(before);
      // The slot is wide enough for each label: none is cut short.
      const cut = await status.evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(cut, label).toBe(0);
    }
  }
}
