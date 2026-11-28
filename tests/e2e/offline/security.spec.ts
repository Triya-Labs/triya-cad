// M10-05 (PRD §7, DEC-101): the production build's security headers, Subresource Integrity and
// Content Security Policy, served as Cloudflare Pages serves `_headers` (tests/e2e/app/static.ts).
// The policy allows only what the app itself loads, so a working session must report no
// violation: every page and worker is served with a `report-uri` to the test server, and the
// session touches each kind of resource the policy names (the service worker and its cache,
// the I/O, engine, render, spell-check and pdf.js workers, the PlaneGCS WebAssembly, pictures as
// blob: URLs, Publish's PDF viewer tab, the help pages and the error report's one request).
// What the policy is there for is checked too: an injected inline script, eval, a request to
// another site, a worker from a blob: and a picture from another site are all refused, and the
// browser reports each, which is what makes "no violation" above mean something.
import { expect, test, type BrowserContext, type Download, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { securityHeaders } from '../../../apps/web/security';
import { REPORT_URL } from '../../../apps/web/src/error-report/schema';
import {
  DWG,
  DXF,
  activeCanvas,
  enterCommand,
  expectShown,
  gridOff,
  ink,
  openWithDrop,
  openWithPicker,
} from '../app/page';
import { DIST, serveBuild, type StaticApp } from '../app/static';
import { dependencyClosure } from '../../ci/licenses';

const FIXTURES = path.join(import.meta.dirname, '../../../packages/testkit/fixtures');
const UNDERLAYS = path.join(FIXTURES, 'underlay');
const PAGE_SETUPS = path.join(FIXTURES, 'page-setups/page-setups.dxf');

let app: StaticApp;
test.beforeEach(async () => {
  app = await serveBuild({ cspReports: true });
});
test.afterEach(async () => {
  await app.close();
});

/** Console lines in which the browser says it refused something under the policy. */
function refusals(page: Page, out: string[] = []): string[] {
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to/.test(m.text())) out.push(`${page.url()}: ${m.text()}`);
  });
  return out;
}

/** Answers the error report's POST (the only request allowed to leave), refusing the rest. */
async function routeOrigin(context: BrowserContext): Promise<{ foreign: string[]; sent: number }> {
  const origin = new URL(app.url).origin;
  const seen = { foreign: [] as string[], sent: 0 };
  await context.route('**/*', (route) => {
    const req = route.request();
    const url = req.url();
    // The app's own files, and the browser's own PDF viewer (chrome:, chrome-extension:), which
    // shows Publish's PDF and is no network request.
    if (url.startsWith(`${origin}/`) || /^chrome(-extension)?:/.test(url)) return route.continue();
    if (url === REPORT_URL && req.method() === 'POST') {
      seen.sent++;
      return route.fulfill({
        status: 201,
        headers: { 'access-control-allow-origin': origin, 'content-type': 'application/json' },
        body: '{"ok":true}',
      });
    }
    seen.foreign.push(url);
    return route.abort('blockedbyclient');
  });
  return seen;
}

const prompt = (page: Page) => page.getByTestId('command-prompt');

async function type(page: Page, text: string, next: string | RegExp): Promise<void> {
  if (text) await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(prompt(page)).toHaveText(next);
}

test('serves every path with the security headers and every page with integrity', async ({
  request,
}) => {
  const expected = Object.fromEntries(
    Object.entries(securityHeaders()).map(([k, v]) => [k.toLowerCase(), v]),
  );
  const pages = ['/', '/help/'];
  const assets = new Set<string>();
  for (const p of pages) {
    const html = await (await request.get(new URL(p, app.url).href)).text();
    // Every script and stylesheet the page loads is the app's own and names its bytes' hash.
    const tags = [...html.matchAll(/<(script|link)\b[^>]*>/g)].map((m) => m[0]);
    const loading = tags.filter(
      (t) => t.startsWith('<script') || /rel="(modulepreload|stylesheet)"/.test(t),
    );
    expect(loading.length, p).toBeGreaterThanOrEqual(2);
    for (const tag of loading) {
      const url = /(?:src|href)="([^"]+)"/.exec(tag)?.[1];
      expect(url, tag).toMatch(/^\/assets\/[^/]+\.(js|css)$/);
      const bytes = await (await request.get(new URL(url!, app.url).href)).body();
      const sri = `sha384-${createHash('sha384').update(bytes).digest('base64')}`;
      expect(tag, url).toContain(`integrity="${sri}"`);
      assets.add(url!);
    }
  }
  for (const p of [...pages, ...assets, '/sw.js', '/manifest.webmanifest', '/icons/icon.svg']) {
    const res = await request.get(new URL(p, app.url).href);
    expect(res.status(), p).toBe(200);
    const headers = res.headers();
    for (const [k, v] of Object.entries(expected)) {
      // The test server adds its report-uri to the policy (cspReports).
      if (k === 'content-security-policy')
        expect(headers[k], p).toMatch(
          new RegExp(`^${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}; report-uri `),
        );
      else expect(headers[k], `${p} ${k}`).toBe(v);
    }
  }
  // The host's file is read by the host, never served (Pages answers 404 too).
  expect((await request.get(new URL('/_headers', app.url).href)).status()).toBe(404);
  expect(readFileSync(path.join(DIST, '_headers'), 'utf8')).toContain('Content-Security-Policy:');
});

test('ships no package the licence audit did not read', () => {
  // The build's source maps name every file bundled: each one from node_modules belongs to a
  // package of the app's dependency closure, whose licences tests/ci/licenses.test.ts audits.
  const closure = new Set(dependencyClosure(path.join(DIST, '..')).map((p) => p.name));
  const bundled = new Set<string>();
  for (const f of readdirSync(DIST, { recursive: true, encoding: 'utf8' })) {
    if (!f.endsWith('.map')) continue;
    const { sources } = JSON.parse(readFileSync(path.join(DIST, f), 'utf8')) as {
      sources: string[];
    };
    for (const s of sources) {
      const at = s.lastIndexOf('node_modules/');
      if (at < 0) continue;
      const [scope, name] = s.slice(at + 'node_modules/'.length).split('/');
      bundled.add(scope!.startsWith('@') ? `${scope}/${name}` : scope!);
    }
  }
  expect(bundled.size).toBeGreaterThan(5);
  expect([...bundled].filter((n) => !closure.has(n))).toEqual([]);
});

test('a working session breaks no rule of the policy', async ({ context, page }) => {
  test.setTimeout(240_000);
  const refused = refusals(page);
  const routed = await routeOrigin(context);
  const shots = process.env['TRIYA_SHOTS'];
  const shot = (name: string, p: Page = page) =>
    p.screenshot({ path: shots ? path.join(shots, name) : test.info().outputPath(name) });

  // The service worker installs under the policy and caches the app (connect-src 'self').
  await page.goto(app.url);
  await expect(page.getByTestId('offline-status')).toHaveText('Ready offline', {
    timeout: 60_000,
  });

  // The I/O worker reads a DWG and a DXF, the render worker draws them.
  await openWithPicker(page, DWG);
  await expectShown(page, path.basename(DWG));
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
  const box = (await activeCanvas(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -300);

  // pdf.js and its worker draw a PDF underlay: its pages add ink (as offline/pwa.spec.ts).
  await openWithPicker(page, path.join(UNDERLAYS, 'pdf-underlay.dxf'));
  await expectShown(page, 'pdf-underlay.dxf');
  await expect.poll(() => ink(page), { timeout: 15_000 }).toBeGreaterThan(50);
  const nav = page.getByRole('toolbar', { name: 'Navigation' });
  await nav.getByRole('button', { name: 'Zoom Extents', exact: true }).click();
  await nav.getByRole('button', { name: 'Zoom Out', exact: true }).click();
  await page.waitForTimeout(500);
  const before = await ink(page);
  await openWithDrop(page, path.join(UNDERLAYS, 'pdf-underlay.pdf'));
  await expect.poll(() => ink(page), { timeout: 30_000 }).toBeGreaterThan(before + 1000);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await shot('1-underlay-under-csp.png');

  // The engine worker compiles the PlaneGCS solver's WebAssembly ('wasm-unsafe-eval'):
  // Auto Constrain on four lines a little off square, far off in the underlay's drawing.
  await gridOff(page);
  await type(page, 'Z', /^Specify corner of window/);
  await type(page, '1000000,1000000', 'Specify opposite corner:');
  await type(page, '1000160,1000100', 'Command:');
  const O = 1000000;
  for (const [x1, y1, x2, y2] of [
    [20, 20, 80, 20.3],
    [80.03, 20.3, 80, 60],
    [80, 60, 20, 60],
    [20, 60, 20, 20],
  ] as const) {
    await type(page, 'L', 'Specify first point:');
    await type(page, `${O + x1},${O + y1}`, 'Specify next point or [Undo]:');
    await type(page, `${O + x2},${O + y2}`, 'Specify next point or [Undo]:');
    await type(page, '', 'Command:');
  }
  await type(page, 'AUTOCONSTRAIN', 'Select objects or [Settings]:');
  await type(page, 'W', /first corner/);
  await type(page, `${O + 10},${O + 10}`, /opposite corner/);
  await type(page, `${O + 90},${O + 70}`, /^Select objects/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('log', { name: 'Recent command lines' })).toContainText(
    /constraints? applied to 4 objects\./,
    { timeout: 30_000 },
  );
  expect(app.served.some((p) => /^\/assets\/planegcs-.*\.wasm$/.test(p))).toBe(true);

  // The spelling worker underlines a word as it is typed.
  await type(page, 'DT', 'Specify start point of text or [Justify/Style]:');
  await type(page, `${O + 20},${O + 80}`, /Specify height/);
  await type(page, '5', /Specify rotation angle of text/);
  await type(page, '', 'Enter text:');
  await page.keyboard.type('SEE DIMENSON NOTE ');
  await expect(page.locator('.text-line-spelling .spell-error')).toHaveText(['DIMENSON']);
  await page.keyboard.press('Enter');
  await type(page, '', 'Command:');

  // Publish opens its PDF in a tab of the app's own (an <embed> of a blob:, object-src).
  await openWithPicker(page, PAGE_SETUPS);
  await expectShown(page, path.basename(PAGE_SETUPS));
  await enterCommand(page, 'PUBLISH');
  const publish = page.getByRole('dialog', { name: 'Publish' });
  await publish.getByRole('checkbox', { name: 'page-setups-Model' }).uncheck();
  await publish.getByLabel('Open in viewer when done').check();
  const downloads: Download[] = [];
  page.on('download', (d) => downloads.push(d));
  const viewing = page.waitForEvent('popup');
  await publish.getByRole('button', { name: 'Publish', exact: true }).click();
  const viewer = await viewing;
  refusals(viewer, refused);
  await expect(publish).toBeHidden({ timeout: 60_000 });
  await expect(viewer).toHaveTitle('page-setups.pdf');
  await expect(viewer.locator('embed')).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => downloads.length).toBe(1);
  await viewer.close();

  // The help pages, in a tab of their own.
  const opened = page.waitForEvent('popup');
  await page.keyboard.press('F1');
  const help = await opened;
  refusals(help, refused);
  await expect(help.getByRole('heading', { level: 1 })).toHaveText('Triya CAD 2D Help');
  await help.close();

  // The error report: the one request that leaves, on Send Report (connect-src).
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('A check of the security policy');
    });
  });
  const report = page.getByRole('dialog', { name: 'Triya CAD 2D Error Report' });
  await report.getByRole('button', { name: 'Send Report' }).click();
  await expect(report.getByRole('status')).toHaveText('Report sent. Thank you.');
  expect(routed.sent).toBe(1);

  // Reports are posted as they happen: give the last ones time to arrive.
  await page.waitForTimeout(1000);
  expect(app.violations).toEqual([]);
  expect(refused).toEqual([]);
  expect(routed.foreign).toEqual([]);
});

test('refuses inline script, eval, other sites and blob: workers, and reports each', async ({
  context,
  page,
}) => {
  const routed = await routeOrigin(context);
  await page.goto(app.url);
  await expect(page.getByTestId('offline-status')).toBeVisible();
  const outcome = await page.evaluate(async () => {
    const w = window as unknown as Record<string, unknown>;
    const script = document.createElement('script');
    script.textContent = 'window.injected = true';
    document.head.append(script);
    // Later, from the page's own task: code DevTools runs (this evaluate) may eval.
    const evaluated = await new Promise<boolean>((resolve) =>
      setTimeout(() => {
        try {
          (0, eval)('1');
          resolve(true);
        } catch {
          resolve(false);
        }
      }),
    );
    const fetched = await fetch('https://example.com/').then(
      () => true,
      () => false,
    );
    // Refused as it starts: the worker's error event, never its message.
    const worker = await new Promise<boolean>((resolve) => {
      try {
        const w = new Worker(
          URL.createObjectURL(new Blob(['postMessage(1)'], { type: 'text/javascript' })),
        );
        w.onmessage = () => resolve(true);
        w.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    const img = new Image();
    const loaded = await new Promise<boolean>((resolve) => {
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = 'https://example.com/picture.png';
    });
    return { injected: w['injected'] === true, evaluated, fetched, worker, loaded };
  });
  expect(outcome).toEqual({
    injected: false,
    evaluated: false,
    fetched: false,
    worker: false,
    loaded: false,
  });
  await expect
    .poll(() => new Set(app.violations.map((v) => v['effective-directive'])), { timeout: 10_000 })
    .toEqual(new Set(['script-src-elem', 'script-src', 'connect-src', 'worker-src', 'img-src']));
  // The policy refused them before any request was made.
  expect(routed.foreign).toEqual([]);
});
