// M11-22: Playwright's WebKit now and then loses a page's first navigation (tests/e2e/app/goto.ts
// says how), and `page.goto` then waits for a load that never comes. The browser specs open the
// app through `gotoApp`, which goes again when a navigation never committed and the page is
// still on about:blank, and only then.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { errors } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';
import { COMMIT_TIMEOUT_MS, gotoApp, type Navigable } from '../e2e/app/goto';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** A page whose navigations do what `outcomes` says, in turn, and that records the calls. */
function fakePage(outcomes: ('commit' | 'lost' | 'refused')[], urlAfterLost = 'about:blank') {
  const calls: string[] = [];
  let url = 'about:blank';
  const page: Navigable = {
    url: () => url,
    goto: vi.fn(async (to: string, o?: { waitUntil?: string; timeout?: number }) => {
      calls.push(`goto ${to} ${o?.waitUntil} ${o?.timeout}`);
      const outcome = outcomes.shift();
      if (outcome === 'lost') {
        url = urlAfterLost;
        throw new errors.TimeoutError(`page.goto: Timeout ${o?.timeout}ms exceeded.`);
      }
      if (outcome === 'refused') throw new Error('page.goto: net::ERR_CONNECTION_REFUSED');
      url = to;
      return null;
    }) as Navigable['goto'],
    waitForLoadState: vi.fn(async (state?: string) => {
      calls.push(`load state ${state}`);
    }) as Navigable['waitForLoadState'],
  };
  return { page, calls };
}

const URL_ = 'http://127.0.0.1:4173/';

describe('gotoApp (M11-22)', () => {
  it('waits for the commit, then the load, as page.goto does', async () => {
    const { page, calls } = fakePage(['commit']);
    await gotoApp(page, URL_);
    expect(calls).toEqual([`goto ${URL_} commit ${COMMIT_TIMEOUT_MS}`, 'load state load']);
  });

  it('goes again when the navigation never committed and the page is still on about:blank', async () => {
    const { page, calls } = fakePage(['lost', 'commit']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await gotoApp(page, URL_);
    expect(calls).toEqual([
      `goto ${URL_} commit ${COMMIT_TIMEOUT_MS}`,
      `goto ${URL_} commit ${COMMIT_TIMEOUT_MS}`,
      'load state load',
    ]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('was lost on about:blank'));
    warn.mockRestore();
  });

  it('goes again once only', async () => {
    const { page } = fakePage(['lost', 'lost']);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(gotoApp(page, URL_)).rejects.toBeInstanceOf(errors.TimeoutError);
    expect(page.goto).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });

  it('throws a timeout that left about:blank: the app was reached and is slow, not lost', async () => {
    const { page } = fakePage(['lost', 'commit'], URL_);
    await expect(gotoApp(page, URL_)).rejects.toBeInstanceOf(errors.TimeoutError);
    expect(page.goto).toHaveBeenCalledTimes(1);
  });

  it('throws any other failure without going again', async () => {
    const { page } = fakePage(['refused', 'commit']);
    await expect(gotoApp(page, URL_)).rejects.toThrow('ERR_CONNECTION_REFUSED');
    expect(page.goto).toHaveBeenCalledTimes(1);
  });

  it('commits in far less time than the test timeouts of the specs that use it', () => {
    // Two tries must leave a 90 s test (degraded.spec.ts) most of its time.
    expect(2 * COMMIT_TIMEOUT_MS).toBeLessThanOrEqual(30_000);
  });
});

describe('the browser specs open the app through gotoApp (M11-22)', () => {
  // Every spec Playwright runs on Firefox and WebKit (playwright.config.ts `crossBrowser`), and the
  // spec bodies they share with the Chromium suites.
  const dir = path.join(ROOT, 'tests/e2e/browsers');
  const files = [
    ...readdirSync(dir)
      .filter((f) => f.endsWith('.ts'))
      .map((f) => path.join('tests/e2e/browsers', f)),
    'tests/e2e/app/first-30-seconds.ts',
  ];

  it('finds the specs', () => {
    expect(files).toContain('tests/e2e/browsers/degraded.spec.ts');
  });

  it.each(files)('%s has no bare page.goto', (file) => {
    const text = readFileSync(path.join(ROOT, file), 'utf8');
    expect(text.match(/\.goto\(/g) ?? []).toEqual([]);
  });
});
