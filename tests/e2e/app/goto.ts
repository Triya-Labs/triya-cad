// Opening the app in Playwright's WebKit (M11-22).
//
// Playwright 1.64.1's WebKit now and then loses a page's first navigation. Going from the new
// page's about:blank to the app, WebKit moves the page to a new web process (a provisional page,
// "process swap on navigation"); once in a few hundred navigations it cancels that provisional
// load (`Playwright.provisionalLoadFailed`, "Load request cancelled") before it starts, restarts
// the request in the old about:blank process, and that load never finishes. The page stays on
// about:blank with nothing logged, and `page.goto` waits for a load event that never comes: CI run
// 46859519704 (degraded.spec.ts, 90 s in `page.goto`). `DEBUG=pw:protocol` shows the
// `provisionalLoadFailed` line, which no navigation that loaded ever had.
//
// A navigation commits (its response arrives) within a second or two even on a slow runner, so
// `gotoApp` waits for the commit only `COMMIT_TIMEOUT_MS`; when that times out with the page still
// on about:blank, the navigation was lost before it reached the app, and a second `goto` loads it.
// Any other failure, or a page that left about:blank, is thrown as before.
import { errors, type Page } from '@playwright/test';

/** How long a navigation may take to commit before `gotoApp` counts it as lost. */
export const COMMIT_TIMEOUT_MS = 15_000;

/** What `gotoApp` uses of a page (a fake in tests/ci/goto.test.ts). */
export type Navigable = Pick<Page, 'goto' | 'url' | 'waitForLoadState'>;

/** `page.goto(url)`, waiting for the load event, that retries once a navigation WebKit lost. */
export async function gotoApp(page: Navigable, url: string): Promise<void> {
  try {
    await page.goto(url, { waitUntil: 'commit', timeout: COMMIT_TIMEOUT_MS });
  } catch (e) {
    if (!(e instanceof errors.TimeoutError) || page.url() !== 'about:blank') throw e;
    // Said in the run's output, so a lost navigation that starts happening often is seen.
    console.warn(`gotoApp: the navigation to ${url} was lost on about:blank; going again (M11-22)`);
    await page.goto(url, { waitUntil: 'commit', timeout: COMMIT_TIMEOUT_MS });
  }
  await page.waitForLoadState('load');
}
