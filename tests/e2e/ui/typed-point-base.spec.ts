// M11-05: what a typed point counts from, in the app as a drafter types it (testing campaign
// findings E-001, C-001, D-001). AutoCAD 2024: with an object snap tracking or Extension path
// shown, a distance typed goes along the path from the acquired point ("Use Object Snap
// Tracking"); a typed `@` counts from LASTPOINT, which follows LINE's last vertex and is the
// hot grip once a grip is picked. Each case is typed both ways: keys on the canvas (Dynamic
// Input) and in the command line. The bus's rules are unit-tested in packages/engine
// (bus.test.ts, line.test.ts, pline.test.ts, grips.test.ts).
import { expect, test, type Page } from '@playwright/test';
import type { ChangeSet } from '@triya/engine';
import path from 'node:path';
import { DXF, expectInputsRead, expectShown, openWithPicker, viewOf } from '../app/page';
import { startApp } from '../app/server';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

const prompt = (page: Page) => page.getByTestId('command-prompt');
const tip = (page: Page) => page.getByTestId('autosnap-tip');
/** Focus to the command line, as a drafter clicks into it to type there. */
const commandLine = (page: Page) => page.locator('#command-input').click();

/**
 * Keys typed where the focus is (the canvas's Dynamic Input, or the command line), then Enter;
 * waits for the engine to read them (TESTING.md §7), so the prompt before cannot pass for `next`.
 */
async function type(page: Page, text: string, next: string): Promise<void> {
  if (text) await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expectInputsRead(page);
  await expect(prompt(page)).toHaveText(next);
}

/** Every LINE in the drawing as the changes left it, as [x1, y1, x2, y2] less the offset, 4 dp. */
async function lines(page: Page): Promise<number[][]> {
  const changes = await page.evaluate(() =>
    (window as unknown as { triyaDev: { changes(): readonly ChangeSet[] } }).triyaDev.changes(),
  );
  const byId = new Map<string, number[]>();
  const of = (geom: {
    kind: string;
    start?: { x: number; y: number };
    end?: { x: number; y: number };
  }) =>
    geom.kind === 'LINE'
      ? [geom.start!.x - X0, geom.start!.y - Y0, geom.end!.x - X0, geom.end!.y - Y0].map(
          (v) => Math.round(v * 1e4) / 1e4 + 0,
        )
      : undefined;
  for (const cs of changes) {
    for (const { entity } of cs.entities?.added ?? []) {
      const l = of(entity.geom);
      if (l) byId.set(String(entity.id), l);
    }
    for (const { after } of cs.entities?.updated ?? []) {
      const l = of(after.geom);
      if (l) byId.set(String(after.id), l);
    }
    for (const { entity } of cs.entities?.removed ?? []) byId.delete(String(entity.id));
  }
  return [...byId.values()];
}

// An empty part of the sample plan, far from its objects.
const X0 = 1_000_000;
const Y0 = 1_000_000;

async function setUp(page: Page) {
  await page.goto(app.url);
  await openWithPicker(page, DXF);
  await expectShown(page, path.basename(DXF));
  await type(
    page,
    'Z',
    'Specify corner of window, enter a scale factor (nX or nXP), or [All/Center/Dynamic/Extents/Previous/Scale/Window/Object] <real time>:',
  );
  await type(page, `${X0 - 10},${Y0 - 30}`, 'Specify opposite corner:');
  await type(page, `${X0 + 250},${Y0 + 130}`, 'Command:');
  const view = await viewOf(page);
  const box = view.box;
  const move = async (x: number, y: number) => {
    const p = view.at(X0 + x, Y0 + y);
    await page.mouse.move(box.x + p.x, box.y + p.y, { steps: 3 });
  };
  const click = async (x: number, y: number) => {
    const p = view.at(X0 + x, Y0 + y);
    await page.mouse.click(box.x + p.x, box.y + p.y);
  };
  const at = (x: number, y: number) => `${X0 + x},${Y0 + y}`;
  // Typed in the command line from here, the cursor having left the drawing for it: over the
  // drawing, Dynamic Input would take the keys and read a second point as relative.
  await move(120, 100);
  await commandLine(page);
  return { move, click, at };
}

test('E-001: a distance typed on an OTRACK or Extension path goes along it from the acquired point', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { move, click, at } = await setUp(page);
  await type(page, 'L', 'Specify first point:');
  await type(page, at(0, 0), 'Specify next point or [Undo]:');
  await type(page, at(100, 0), 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  await type(page, 'L', 'Specify first point:');
  await type(page, at(130, 10), 'Specify next point or [Undo]:');
  await type(page, at(190, 40), 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');

  // Track up from the end 100,0 and type 40 on the canvas (Dynamic Input): the line ends at
  // 100,40, not 40 from about 20,40 (clicked, which gives the canvas the keys) to the cursor.
  await type(page, 'L', 'Specify first point:');
  await click(20, 40);
  await expect(prompt(page)).toHaveText('Specify next point or [Undo]:');
  await move(99.6, 0.5);
  await expect(tip(page)).toHaveText('Endpoint');
  await page.waitForTimeout(900);
  await move(100.4, 20);
  await move(100.5, 30);
  await expect(tip(page)).toHaveText(/^Endpoint: 30\.\d{4} < 90°$/);
  await page.screenshot({ path: test.info().outputPath('1-otrack-path-before-typing.png') });
  await type(page, '40', 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  await page.screenshot({ path: test.info().outputPath('2-otrack-line-drawn.png') });
  expect((await lines(page)).at(-1)!.slice(2)).toEqual([100, 40]);

  // On the Extension of 130,10-190,40, typed in the command line: 210,50.
  await type(page, 'L', 'Specify first point:');
  await type(page, at(0, 80), 'Specify next point or [Undo]:');
  await move(189.6, 39.9);
  await expect(tip(page)).toHaveText('Endpoint');
  await page.waitForTimeout(900);
  await move(200, 45.3);
  await move(205, 47.8);
  await expect(tip(page)).toHaveText(/^Extension: \d+\.\d{4} < 26\.57°$/);
  await page.screenshot({ path: test.info().outputPath('3-extension-path-before-typing.png') });
  await commandLine(page);
  await type(page, '22.36067977', 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  await page.screenshot({ path: test.info().outputPath('4-extension-line-drawn.png') });
  expect((await lines(page)).at(-1)).toEqual([0, 80, 210, 50]);
});

test('C-001 and D-001: a typed @ counts from the last vertex and from the hot grip', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { click, at } = await setUp(page);
  // LINE Undo then @10,0 in the command line: from the vertex the rubber band is at.
  await type(page, 'L', 'Specify first point:');
  await type(page, at(0, 0), 'Specify next point or [Undo]:');
  await type(page, at(100, 0), 'Specify next point or [Undo]:');
  await type(page, '@0,50', 'Specify next point or [Close/Undo]:');
  await type(page, 'U', 'Specify next point or [Undo]:');
  await type(page, '@10,0', 'Specify next point or [Close/Undo]:');
  await type(page, '', 'Command:');
  expect(await lines(page)).toEqual([
    [0, 0, 100, 0],
    [100, 0, 110, 0],
  ]);
  // Close, then a new LINE from @5,5: from the point closed to.
  await type(page, 'L', 'Specify first point:');
  await type(page, at(150, 0), 'Specify next point or [Undo]:');
  await type(page, at(200, 0), 'Specify next point or [Undo]:');
  await type(page, '@0,50', 'Specify next point or [Close/Undo]:');
  await type(page, 'C', 'Command:');
  await type(page, 'L', 'Specify first point:');
  await type(page, '@5,5', 'Specify next point or [Undo]:');
  await type(page, '@1,0', 'Specify next point or [Undo]:');
  await type(page, '', 'Command:');
  expect((await lines(page)).at(-1)).toEqual([155, 5, 156, 5]);

  // A grip picked, @0,50 typed in the command line: from the hot grip (100,0 → 110,0's end).
  await type(page, 'ID', 'Specify point:');
  await type(page, at(240, 120), 'Command:');
  // Running object snaps would pull the clicks onto other points; off.
  await page.keyboard.press('F3');
  await click(105, 0);
  await click(110, 0);
  await expect(prompt(page)).toHaveText('Specify stretch point or [Base point/Copy/Undo/eXit]:');
  await page.screenshot({ path: test.info().outputPath('5-hot-grip.png') });
  await commandLine(page);
  await type(page, '@0,50', 'Command:');
  await page.screenshot({ path: test.info().outputPath('6-grip-stretched-from-hot-grip.png') });
  expect((await lines(page))[1]).toEqual([100, 0, 110, 50]);
});
