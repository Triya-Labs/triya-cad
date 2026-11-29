// M10-11: how long the page's main thread works on something, measured so that a slow or loaded
// machine does not fail a check the app passes. A long task's duration (PerformanceObserver's
// `longtask`) is wall time: on a CI runner whose cores are shared by the test's other workers, the
// dev server and the app's own workers, the main thread waits for a core inside a task, and a
// tab switch that takes 51–65 ms locally measured 204 ms once (health.spec.ts, run 46138383049).
// Instead this traces the page and takes each task's thread time (the trace's `tdur`: what the
// thread ran, not what it waited), and compares it with a fixed piece of JavaScript timed the same
// way in the same page around it, which is as slow as the machine is.
import { readFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';

interface TraceEvent {
  readonly name: string;
  readonly cat: string;
  readonly ph: string;
  readonly pid: number;
  readonly tid: number;
  readonly ts: number;
  readonly dur?: number;
  readonly tdur?: number;
}

const CALIBRATION = 'triya-calibration';
const START = 'triya-work-start';
const END = 'triya-work-end';

/**
 * The calibration: allocation, strings, property reads, JSON and a sort, as rendering a palette
 * does, in one task. About 25 ms of thread time on a 4-core laptop (11th-gen i7 class).
 */
async function calibrate(page: Page): Promise<void> {
  await page.evaluate((mark) => {
    performance.mark(mark);
    const rows: { id: number; name: string; x: number; tags: string[] }[] = [];
    for (let i = 0; i < 30_000; i++) {
      rows.push({ id: i, name: `row-${i}`, x: (i * 7919) % 10_007, tags: [`t${i % 13}`] });
    }
    const back = JSON.parse(JSON.stringify(rows)) as typeof rows;
    back.sort((a, b) => a.x - b.x || a.name.localeCompare(b.name));
    let sum = 0;
    for (const r of back) sum += r.name.length + r.tags[0]!.length;
    (globalThis as { triyaCalibration?: number }).triyaCalibration = sum;
  }, CALIBRATION);
}

export interface MainThreadWork {
  /** The thread time of the longest main-thread task while `act` ran, in ms. */
  readonly longest: number;
  /** The wall time of the longest main-thread task while `act` ran, in ms (for the record). */
  readonly longestWall: number;
  /** The median thread time of the calibration task, in ms. */
  readonly calibration: number;
  /** Each calibration task's thread time, in ms. */
  readonly calibrations: readonly number[];
}

const ms = (us: number | undefined) => (us ?? 0) / 1000;

/**
 * Runs `act` with the page traced and returns the longest main-thread task it took, with the
 * calibration timed three times before and three times after it. `act` should end once the work
 * has settled (the update shown and a moment after it). Chromium only.
 */
export async function mainThreadWork(
  browser: Browser,
  page: Page,
  tracePath: string,
  act: () => Promise<void>,
): Promise<MainThreadWork> {
  await browser.startTracing(page, {
    path: tracePath,
    categories: ['toplevel', 'blink.user_timing'],
  });
  for (let i = 0; i < 3; i++) await calibrate(page);
  await page.evaluate((mark) => void performance.mark(mark), START);
  await act();
  await page.evaluate((mark) => void performance.mark(mark), END);
  for (let i = 0; i < 3; i++) await calibrate(page);
  await browser.stopTracing();

  const events = (JSON.parse(readFileSync(tracePath, 'utf8')) as { traceEvents: TraceEvent[] })
    .traceEvents;
  const marks = events.filter((e) => e.cat.includes('blink.user_timing'));
  const at = (name: string) => {
    const found = marks.filter((e) => e.name === name);
    if (found.length === 0) throw new Error(`no ${name} mark in the trace`);
    return found;
  };
  const [start] = at(START);
  const [end] = at(END);
  // The page's main thread is the one that made the marks.
  const tasks = events.filter(
    (e) =>
      e.ph === 'X' &&
      e.cat.includes('toplevel') &&
      e.pid === start!.pid &&
      e.tid === start!.tid &&
      e.dur !== undefined,
  );
  const around = (ts: number) =>
    tasks
      .filter((t) => t.ts <= ts && ts <= t.ts + t.dur!)
      .reduce((a, b) => (a.dur! > b.dur! ? a : b));
  const calibrations = at(CALIBRATION).map((m) => ms(around(m.ts).tdur));
  const sorted = [...calibrations].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  const calibration = (sorted[Math.floor(mid - 0.5)]! + sorted[Math.ceil(mid - 0.5)]!) / 2;
  // Every task that ran between the marks, the ones holding the marks left out.
  const during = tasks.filter((t) => t.ts > start!.ts && t.ts + t.dur! < end!.ts);
  const longest = Math.max(0, ...during.map((t) => ms(t.tdur)));
  const longestWall = Math.max(0, ...during.map((t) => ms(t.dur)));
  return { longest, longestWall, calibration, calibrations };
}
