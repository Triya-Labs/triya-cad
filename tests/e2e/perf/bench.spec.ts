// M10-01: PRD §12 T2, T3's input latency, T5, T6 and T7 in the app, on the generated bench
// drawings (DEC-045), as a user meets them: the production build (`pnpm build`, as the installed
// app runs), each drawing opened through the Open button and saved in place with Ctrl+S, as the
// AC1032 DXFs Triya saves (DEC-047). render.spec.ts times the render worker alone, app.spec.ts
// pan and zoom (T3) and startup.spec.ts the cold start (T1).
//
// - T2: from the open picker handing over the file to the first frame drawn on its canvas: the
//   file read, parsed and mapped in the I/O worker, the engine and render workers started on
//   it and the first frame drawn.
// - T5: from Ctrl+S to the file handle's writable closing: the change log replayed onto the
//   file read again and written as DXF in the I/O worker (M2-13), then written to the handle.
// - T7: the JavaScript heaps of the page and of every worker, used and backing stores (typed
//   arrays), after a garbage collection, through the DevTools protocol (the page is not
//   cross-origin isolated, which `performance.measureUserAgentSpecificMemory` needs).
// - T3, input latency on command prompts (part 3): with bench-100k open, LINE and CIRCLE typed at
//   the command line at a fast typist's pace. A key's latency runs from its event to its result
//   in the page (the character in the field, or for Enter the engine's next prompt or its read of
//   the input done) and then through the main thread's work on the frame that shows it (from
//   that frame's animation callbacks to its end): what decides whether the key shows in the next
//   frame. The wait for the display's next refresh is not the app's, and is left out.
// - T6 (part 3): bench-ga's model space plotted to the Triya PDF plotter on an ISO A1 sheet
//   through a CTB, from the Plot dialog's OK to the PDF's file made for its download.
//
// Where the app does not meet a target yet, the budget is the time measured when M10-01 set it
// plus TESTING.md §5's runner margin, so it cannot get slower, and the target is reported beside
// it; DEC-097 and M10-01's later parts in ROADMAP.md hold what is left to do. Each number is a test annotation.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import {
  BENCH_100K,
  BENCH_GA,
  benchDxf,
  type BenchSpec,
} from '../../../packages/testkit/src/bench/drawing';
import { pdfSummary } from '../../../packages/testkit/src/pdf/read';
import { activeCanvas, expectInputsRead, expectShown, serve } from '../app/page';
import { serveBuild, type StaticApp } from '../app/static';

/** TESTING.md §5: thresholds carry a 20 % margin over PRD §12 for the runner. */
const MARGIN = 1.2;

/**
 * Each budget: PRD §12's target, and the budget asserted (the target with the margin, or, while
 * the app is slower, the slowest time CI's runner measured after M10-01's last part, with the
 * margin; DEC-097). CI's runners differ by up to 1.6× between runs of the same commit, every
 * time scaling alike, so one run is not a budget. The four `performance budgets` runs of
 * M10-01 part 4c (#714, DEC-106): bench-ga 739–1152 ms, bench-100k open 2565–3648 ms, save
 * 1204–2281 ms. M10-01 closed there (owner, 2026-11-30): these budgets guard against
 * regressions; bench-ga's 500 ms target is not chased further on CI's runners (part 4b's five,
 * #711: 1045–1437, 3076–4033 and 1435–2295 ms; part 4's five, #709: 1120–1640, 3026–4655 and 1253–2056 ms; part 2c's five runs: 1161–2050, 3353–5279 and 1124–1881 ms; part 2b's five runs: 1167–2108, 3423–5875 and 1025–1847 ms; part 2's six: 1627–2465,
 * 4831–7896 and 1116–1838 ms; part 1's run: 2499, 8234 and 4944 ms).
 */
const BUDGETS = {
  openGa: { target: 500, budget: 1152 * MARGIN },
  open100k: { target: 3000, budget: 3648 * MARGIN },
  save100k: { target: 2000, budget: 2000 * MARGIN },
  // Part 3: the 95th percentile of the keys' latencies, and the first A1 plot.
  keys100k: { target: 16, budget: 16 * MARGIN },
  plotGaA1: { target: 2000, budget: 2000 * MARGIN },
} as const;

/** PRD §12 T7: memory for bench-100k. A heap measure needs no runner margin. */
const T7_BYTES = 1024 ** 3;
/** PRD §12 T7: no growth across 20 open/close cycles (±5 %). */
const CYCLES = 20;
const GROWTH = 0.05;

let app: StaticApp;
const files = new Map<BenchSpec, string>();

test.beforeAll(async () => {
  app = await serveBuild();
  for (const spec of [BENCH_GA, BENCH_100K]) {
    const file = test.info().outputPath(`${spec.name}.dxf`);
    writeFileSync(file, benchDxf(spec));
    files.set(spec, file);
  }
});

test.afterAll(async () => {
  await app?.close();
});

interface Bench {
  /** Frames the render workers drew (page clock), with their canvas. */
  readonly drawn: { t: number; canvas: EventTarget | null }[];
  /** When a PDF's file was last made for its download (page clock). */
  pdf: number;
  /**
   * The file the open picker hands out next: where the page fetches it, and its bytes fetched
   * already, which the picked handle's first `getFile` gives as a file on disk would.
   */
  next?: { name: string; url: string; file: File };
  /** When the open picker last handed a file over. */
  picked: number;
  /** When Ctrl+S was last pressed. */
  saveKey: number;
  /** Drawings the bench has opened in this page. */
  opens: number;
  /** When each handle's writable closed, by name. */
  readonly written: Record<string, number[]>;
}
type BenchWindow = Window & { __bench: Bench };

/** Counts frames and keys from the first page script on, and stands in for the file pickers. */
async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const b: Bench = { drawn: [], opens: 0, pdf: 0, picked: 0, saveKey: 0, written: {} };
    (window as unknown as BenchWindow).__bench = b;
    document.addEventListener(
      'framedrawn',
      (e) => b.drawn.push({ t: performance.now(), canvas: e.target }),
      true,
    );
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.ctrlKey && e.key === 's') b.saveKey = performance.now();
      },
      true,
    );
    // Chromium's pickers cannot be driven by Playwright (save.spec.ts): a handle that gives the
    // file when asked, as a real one does, is the same entry as another of its name, and notes
    // when what is written to it is closed. Its first `getFile` is the file fetched before the
    // pick (M10-01 part 4): a picked file is on the user's disk, and fetching it from the test
    // route then (the body sent through the DevTools protocol) took 0.24 s of bench-ga's T2 and
    // 0.7 s of bench-100k's. Later ones fetch it again, so the recent list, which keeps the
    // handle, keeps no bytes.
    const handle = (name: string, url: string, picked?: File) => ({
      kind: 'file',
      name,
      getFile: async () => {
        const file = picked;
        picked = undefined;
        return file ?? new File([await (await fetch(url)).arrayBuffer()], name);
      },
      isSameEntry: (other: { name: string }) => Promise.resolve(other.name === name),
      queryPermission: () => Promise.resolve('granted'),
      requestPermission: () => Promise.resolve('granted'),
      createWritable: () =>
        Promise.resolve({
          write: () => Promise.resolve(),
          close: () => {
            (b.written[name] ??= []).push(performance.now());
            return Promise.resolve();
          },
        }),
    });
    // A plot's download is a link to its file's object URL (PlotDialog.tsx).
    const objectUrl = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (o: Blob | MediaSource) => {
      if (o instanceof Blob && o.type === 'application/pdf') b.pdf = performance.now();
      return objectUrl(o);
    };
    Object.assign(window, {
      showOpenFilePicker: () => {
        const n = b.next!;
        delete b.next;
        b.picked = performance.now();
        return Promise.resolve([handle(n.name, n.url, n.file)]);
      },
    });
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(app.url);
}

const bench = (page: Page): Promise<Bench> =>
  page.evaluate(() => (window as unknown as BenchWindow).__bench);

const fileName = (spec: BenchSpec): string => `${spec.name}.dxf`;

/** Opens `spec`'s DXF with the Open button; returns picker → first frame in ms. */
async function openBench(page: Page, spec: BenchSpec): Promise<number> {
  const url = await serve(page, files.get(spec)!);
  await page.evaluate(
    async ({ url, name }) => {
      const file = new File([await (await fetch(url)).blob()], name);
      (window as unknown as BenchWindow).__bench.next = { url, name, file };
    },
    { url, name: fileName(spec) },
  );
  await sparesWarmed(page);
  await page.evaluate(() => (window as unknown as BenchWindow).__bench.opens++);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expectShown(page, fileName(spec));
  const first = () =>
    activeCanvas(page).evaluate((canvas) => {
      const b = (window as unknown as BenchWindow).__bench;
      return b.drawn.find((d) => d.canvas === canvas && d.t > b.picked)?.t;
    });
  await expect.poll(first, { timeout: 60_000, message: 'no frame was drawn' }).toBeDefined();
  return (await first())! - (await bench(page)).picked;
}

/**
 * Waits until each spare I/O worker the app has started, and the render worker started with it,
 * has ended its warm-up (DEC-105, DEC-106): the ones started once the page settled and the ones
 * after each open's first frame. A pick then meets warmed workers, and memory is measured with no
 * warm-up drawing in a worker's heap (#711's first CI run measured T7's last cycle while that
 * cycle's spare was reading one: 5.8 % growth).
 */
async function sparesWarmed(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    ['triya:io-worker-warmed', 'triya:render-worker-warmed'].every(
      (mark) =>
        performance.getEntriesByName(mark).length >
        (window as unknown as BenchWindow).__bench.opens,
    ),
  );
}

async function closeBench(page: Page, spec: BenchSpec): Promise<void> {
  await page.getByTitle(`Close ${fileName(spec)}`, { exact: true }).click();
  await expect(page.locator('.doc-tab', { hasText: fileName(spec) })).toHaveCount(0);
}

type HeapUsage = { usedSize: number; backingStorageSize?: number };

/**
 * The page's and its workers' JavaScript memory after a garbage collection in each, in bytes:
 * heap used and the backing stores of typed arrays (a drawing's file bytes and render buffers).
 * Workers are reached through the DevTools protocol's target messages.
 */
async function memory(cdp: CDPSession): Promise<{ total: number; parts: Record<string, number> }> {
  const bytes = (u: HeapUsage) => u.usedSize + (u.backingStorageSize ?? 0);
  await cdp.send('HeapProfiler.collectGarbage');
  const parts: Record<string, number> = {
    page: bytes((await cdp.send('Runtime.getHeapUsage')) as HeapUsage),
  };
  // A worker can end while it is asked (a closed drawing's engine and render workers end
  // after its tab goes): its session then detaches without answering, and it holds nothing.
  // Unhandled, that left the test waiting until its timeout (#696's first run).
  const pending = new Map<number, { session: string; resolve: (r: unknown) => void }>();
  const answered = (e: { message: string }) => {
    const m = JSON.parse(e.message) as { id: number; result?: unknown };
    pending.get(m.id)?.resolve(m.result);
    pending.delete(m.id);
  };
  const detached = (e: { sessionId: string }) => {
    for (const [id, p] of pending)
      if (p.session === e.sessionId) {
        p.resolve(undefined);
        pending.delete(id);
      }
  };
  cdp.on('Target.receivedMessageFromTarget', answered);
  cdp.on('Target.detachedFromTarget', detached);
  let id = 0;
  try {
    const { targetInfos } = await cdp.send('Target.getTargets');
    for (const t of targetInfos.filter((t) => t.type === 'worker')) {
      const attached = await cdp
        .send('Target.attachToTarget', { targetId: t.targetId, flatten: false })
        .catch(() => undefined);
      if (!attached) continue; // ended since it was listed
      const session = attached.sessionId;
      const call = (method: string) =>
        new Promise<unknown>((resolve, reject) => {
          const n = ++id;
          // A live worker answers in milliseconds; say which did not rather than hang.
          const timer = setTimeout(() => {
            pending.delete(n);
            clearInterval(gone);
            reject(new Error(`worker ${t.url} did not answer ${method}`));
          }, 15_000);
          // A worker that ends while it is asked does not always detach its session first
          // (#709's fifth CI run: a closed drawing's render worker, asked just as it went). Once
          // its target is no longer listed it has ended and holds nothing.
          const gone = setInterval(() => {
            void cdp
              .send('Target.getTargets')
              .then(({ targetInfos }) => {
                if (pending.has(n) && !targetInfos.some((i) => i.targetId === t.targetId)) {
                  console.log(`bench perf, ${t.url.split('/').pop()} ended while asked`);
                  pending.delete(n);
                  done(undefined);
                }
              })
              .catch(() => undefined);
          }, 500);
          const done = (r: unknown) => {
            clearTimeout(timer);
            clearInterval(gone);
            resolve(r);
          };
          pending.set(n, { session, resolve: done });
          cdp
            .send('Target.sendMessageToTarget', {
              sessionId: session,
              message: JSON.stringify({ id: n, method }),
            })
            .catch(() => {
              pending.delete(n);
              done(undefined);
            });
        });
      await call('HeapProfiler.collectGarbage');
      const usage = (await call('Runtime.getHeapUsage')) as HeapUsage | undefined;
      await cdp.send('Target.detachFromTarget', { sessionId: session }).catch(() => undefined);
      if (usage) parts[`${t.url.split('/').pop()} ${t.targetId.slice(0, 6)}`] = bytes(usage);
    }
  } finally {
    cdp.off('Target.receivedMessageFromTarget', answered);
    cdp.off('Target.detachedFromTarget', detached);
  }
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}

const mb = (bytes: number): string => (bytes / 1024 ** 2).toFixed(0);

/** T3: the pause between a fast typist's keys, and after each answer before the next. */
const TYPING_MS = 120;
const ANSWER_MS = 400;

interface KeyLatency {
  readonly key: string;
  /** The key event's time (page clock). */
  readonly t: number;
  /** Event → its result in the page, then the result's frame's main-thread work, in ms. */
  latency?: number;
}
type KeysWindow = Window & { __keys: KeyLatency[] };

/**
 * Times each key (T3), from the first page script on: from its event to its result in the page, the typed
 * character (an `input` event, or the page's text changing where the app draws what was typed)
 * or for Enter the prompt the engine answers with (the command line's `data-reading` clearing),
 * and then the main-thread work of the frame that shows it: from its animation callbacks to the
 * first task after it, which runs once the frame's style, layout and paint are done.
 */
function measureKeys(): void {
  const keys: (KeyLatency & { enter: boolean; shown?: number })[] = [];
  (window as unknown as KeysWindow).__keys = keys;
  const after = new MessageChannel();
  const queued: (() => void)[] = [];
  after.port1.onmessage = () => {
    for (const f of queued.splice(0)) f();
  };
  const shown = (k: (typeof keys)[number]) => {
    if (k.shown !== undefined) return;
    k.shown = performance.now();
    requestAnimationFrame(() => {
      const frame = performance.now();
      queued.push(() => (k.latency = k.shown! - k.t + (performance.now() - frame)));
      after.port2.postMessage(0);
    });
  };
  addEventListener(
    'keydown',
    (e) => keys.push({ key: e.key, t: e.timeStamp, enter: e.key === 'Enter' }),
    true,
  );
  const typed = () => {
    const k = keys.at(-1);
    if (k && !k.enter) shown(k);
  };
  // After React's own handling of the event, which runs in a microtask queued before this one.
  addEventListener('input', () => queueMicrotask(typed));
  addEventListener('DOMContentLoaded', () =>
    new MutationObserver((records) => {
      if (records.some((r) => r.target instanceof Element && r.target.closest('canvas'))) return;
      typed();
      const k = keys.at(-1);
      if (k?.enter && !document.querySelector('[data-reading="true"]')) shown(k);
    }).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    }),
  );
}

function report(name: string, ms: number, b: { target: number; budget: number }): void {
  const met = ms < b.target * MARGIN ? 'met' : 'NOT met';
  test.info().annotations.push({
    type: `${name} (ms)`,
    description: `${ms.toFixed(0)} (target ${b.target}, ${met}; budget ${b.budget.toFixed(0)})`,
  });
  console.log(`bench perf, ${name}: ${ms.toFixed(0)} ms (target ${b.target} ms, ${met})`);
}

test.describe('T2, T5 and T7 in the app on the generated bench drawings', () => {
  test.describe.configure({ timeout: 300_000 });
  // A click that cannot happen (a dialog over the button) fails with what it waited for, not at
  // the test's timeout.
  test.use({ actionTimeout: 30_000 });

  test('T2: bench-ga opens to its first frame', async ({ page }) => {
    await instrument(page);
    const ms = await openBench(page, BENCH_GA);
    report('bench-ga open → first frame', ms, BUDGETS.openGa);
    expect(ms).toBeLessThan(BUDGETS.openGa.budget);
  });

  test('T2 and T5: bench-100k opens to its first frame and saves in place', async ({ page }) => {
    await instrument(page);
    const open = await openBench(page, BENCH_100K);
    report('bench-100k open → first frame', open, BUDGETS.open100k);
    await page.screenshot({ path: test.info().outputPath('bench-100k-open.png') });

    await activeCanvas(page).hover();
    await page.keyboard.press('Control+s');
    const name = fileName(BENCH_100K);
    await expect(page.getByRole('status')).toHaveText(new RegExp(`Saved ${name}\\.`), {
      timeout: 60_000,
    });
    const b = await bench(page);
    expect(b.written[name]).toHaveLength(1);
    const save = b.written[name]![0]! - b.saveKey;
    report('bench-100k save in place', save, BUDGETS.save100k);

    expect(open).toBeLessThan(BUDGETS.open100k.budget);
    expect(save).toBeLessThan(BUDGETS.save100k.budget);
  });

  test('T3: keys at the command prompts show within a frame with bench-100k open', async ({
    page,
  }) => {
    // Before the page's own scripts: the app routes keys typed at a prompt from a capturing
    // listener of its own, which the keys' listener must precede to see them.
    await page.addInitScript(measureKeys);
    await instrument(page);
    await openBench(page, BENCH_100K);
    await expect(page.getByTestId('command-prompt')).toHaveText('Command:');
    await activeCanvas(page).hover();
    await page.getByLabel('Command', { exact: true }).focus();
    await page.evaluate(() => ((window as unknown as KeysWindow).__keys.length = 0));
    for (let round = 0; round < 2; round++) {
      for (const answer of ['LINE', '0,0', '100,100', '@50<30', '', 'CIRCLE', '50,50', '20']) {
        for (const key of [...answer, 'Enter']) {
          await page.keyboard.press(key);
          await page.waitForTimeout(TYPING_MS);
        }
        await expectInputsRead(page);
        await page.waitForTimeout(ANSWER_MS);
      }
    }
    const keys = await page.evaluate(() => (window as unknown as KeysWindow).__keys);
    const unanswered = keys.filter((k) => k.latency === undefined).map((k) => k.key);
    expect(unanswered, 'keys whose result never showed').toEqual([]);
    const sorted = keys.map((k) => k.latency!).sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]!;
    const p95 = at(0.95);
    report('bench-100k key → shown, 95th percentile', p95, BUDGETS.keys100k);
    test.info().annotations.push({
      type: 'bench-100k keys at the command prompts (ms)',
      description: `${keys.length} keys: median ${at(0.5).toFixed(1)}, 95th percentile ${p95.toFixed(1)}, slowest ${sorted.at(-1)!.toFixed(1)}`,
    });
    expect(p95).toBeLessThan(BUDGETS.keys100k.budget);
  });

  test('T6: bench-ga plots on an A1 sheet through a CTB to a vector PDF', async ({ page }) => {
    await instrument(page);
    await openBench(page, BENCH_GA);
    await activeCanvas(page).click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+p');
    const d = page.getByRole('dialog', { name: /^Plot - / });
    await expect(d.getByRole('heading')).toHaveText('Plot - Model');
    await d.getByLabel('Paper size').selectOption('ISO A1');
    await d.getByLabel('What to plot').selectOption('extents');
    await d.getByLabel('Plot style table').selectOption('triya-monochrome.ctb');
    await d.getByRole('radio', { name: 'Landscape' }).check();
    const ok = d.getByRole('button', { name: 'OK' });
    await ok.evaluate((button) =>
      button.addEventListener(
        'click',
        () => ((window as unknown as { __ok: number }).__ok = performance.now()),
        { capture: true, once: true },
      ),
    );
    const [download] = await Promise.all([page.waitForEvent('download'), ok.click()]);
    const ms = await page.evaluate(
      () =>
        (window as unknown as BenchWindow).__bench.pdf -
        (window as unknown as { __ok: number }).__ok,
    );
    report('bench-ga A1 plot through a CTB → PDF', ms, BUDGETS.plotGaA1);
    const bytes = new Uint8Array(readFileSync((await download.path())!));
    const pdf = await pdfSummary(bytes);
    expect(pdf.pages).toBe(1);
    expect(pdf.width).toBeCloseTo(841, 0);
    expect(pdf.height).toBeCloseTo(594, 0);
    // Vectors, one path or more for each of the drawing's entities.
    expect(pdf.paths).toBeGreaterThan(BENCH_GA.entities);
    expect(ms).toBeGreaterThan(0);
    expect(ms).toBeLessThan(BUDGETS.plotGaA1.budget);
  });

  test('T7: bench-100k in memory, and no growth over 20 opens and closes', async ({ page }) => {
    test.setTimeout(600_000);
    await instrument(page);
    const cdp = await page.context().newCDPSession(page);
    await openBench(page, BENCH_100K);
    await sparesWarmed(page);
    const open = await memory(cdp);
    test.info().annotations.push({
      type: 'bench-100k open, memory (MB)',
      description: `${mb(open.total)} (${Object.entries(open.parts)
        .map(([k, v]) => `${k} ${mb(v)}`)
        .join(', ')})`,
    });
    console.log(`bench perf, bench-100k open: ${mb(open.total)} MB`, open.parts);
    expect(open.total).toBeLessThan(T7_BYTES);
    await closeBench(page, BENCH_100K);

    // bench-ga's cycles (each opens it to its first frame and closes it): what a closed drawing
    // leaves behind shows after any number of them, and 20 of bench-100k would take minutes.
    let first: number | undefined;
    let last = 0;
    for (let i = 0; i < CYCLES; i++) {
      await openBench(page, BENCH_GA);
      await closeBench(page, BENCH_GA);
      console.log(`bench perf, cycle ${i + 1} of ${CYCLES} opened and closed`);
      if (i === 0 || i === CYCLES - 1) {
        // Closing a drawing ends its workers; they may take a moment to go.
        await sparesWarmed(page);
        const m = await memory(cdp);
        console.log(`bench perf, after cycle ${i + 1}: ${mb(m.total)} MB`, m.parts);
        last = m.total;
        first ??= last;
      }
    }
    const growth = last / first! - 1;
    test.info().annotations.push({
      type: `memory after ${CYCLES} opens and closes of bench-ga (MB)`,
      description: `${mb(first!)} after the first, ${mb(last)} after the last (${(growth * 100).toFixed(1)} %)`,
    });
    console.log(
      `bench perf, ${CYCLES} cycles: ${mb(first!)} MB → ${mb(last)} MB (${(growth * 100).toFixed(1)} %)`,
    );
    expect(growth).toBeLessThanOrEqual(GROWTH);
  });
});
