// M11-10, findings D-002 and D-003, in the app. A rectangle drawn with LINE in a new drawing,
// AUTOCONSTRAIN on all of it, then DCHORIZONTAL on its bottom (d1 = 100) and DCVERTICAL on its
// right side (d2 = 50). The status bar's DOF item shows the degrees of freedom left after each
// constraint (PRD FR-X3), the selection's while it holds constrained objects, and the
// Parameters Manager's foot says the same in words. In the manager d2 becomes d1/2 and d1 150,
// then 100: the rectangle grows from its first corner and comes back, never moving off (D-002).
// The solving is unit-tested in packages/constraints/test/dimensional.test.ts and model.test.ts,
// the engine's status in packages/engine/test/commands/constraint-status.test.ts.
import { expect, test, type Page } from '@playwright/test';
import type { ChangeSet } from '@triya/engine';
import fs from 'node:fs';
import path from 'node:path';
import { enterCommand, expectInputsRead, expectShown } from '../app/page';
import { startApp } from '../app/server';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

type Dev = { triyaDev: { changes(): readonly ChangeSet[] } };

/** Screenshots for the PR when TRIYA_SHOTS names a folder. */
async function shot(page: Page, name: string) {
  const dir = process.env['TRIYA_SHOTS'];
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name), animations: 'disabled' });
}

/** The lines drawn, rounded to 4 places, in the order they were made. */
const lines = (page: Page) =>
  page.evaluate(() => {
    const out = new Map<
      string,
      { start: { x: number; y: number }; end: { x: number; y: number } }
    >();
    for (const cs of (window as unknown as Dev).triyaDev.changes()) {
      for (const a of cs.entities?.added ?? [])
        if (a.entity.type === 'LINE') out.set(a.entity.handle, a.entity.geom as never);
      for (const u of cs.entities?.updated ?? [])
        if (out.has(u.after.handle)) out.set(u.after.handle, u.after.geom as never);
    }
    const r = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
    return [...out.values()].map((g) => [r(g.start.x), r(g.start.y), r(g.end.x), r(g.end.y)]);
  });

/** Enters each of `inputs` at the command line in turn. */
async function run(page: Page, ...inputs: string[]) {
  for (const text of inputs) await enterCommand(page, text);
  await expectInputsRead(page);
  await expect(page.getByTestId('command-prompt')).toHaveText('Command:');
}

test('the degrees of freedom show as constraints are added, and expression edits keep the shape in place', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.goto(app.url);
  await page.getByTestId('start').getByRole('button', { name: 'New drawing' }).click();
  await expectShown(page, 'Drawing1.dxf');
  const dof = page.getByTestId('constraint-dof');

  await run(page, 'LINE', '0,0', '100,0', '100,50', '0,50', 'C');
  await run(page, 'ZOOM', 'W', '-60,-60', '220,140');
  // No constraints yet: nothing shows.
  await expect(dof).toHaveCount(0);

  await run(page, 'AUTOCONSTRAIN', 'ALL', '');
  await expect(dof).toHaveText('DOF 4');
  await expect(dof).toHaveAttribute('title', /^Drawing: 4 degrees of freedom, 8 constraints/);
  await run(page, 'DCHORIZONTAL', '0,0', '100,0', '50,-20', '');
  await expect(dof).toHaveText('DOF 3');
  await run(page, 'DCVERTICAL', '100,0', '100,50', '120,25', '');
  await expect(dof).toHaveText('DOF 2');
  await expect(dof).toHaveAttribute('title', /^Drawing: 2 degrees of freedom, 10 constraints/);

  // The selection's groups while it holds constrained objects.
  await page.getByLabel('Command', { exact: true }).click();
  await page.keyboard.press('Control+a');
  await expect(dof).toHaveAttribute('data-scope', 'selection');
  await expect(dof).toHaveAttribute('title', /^Selected objects: 2 degrees of freedom/);
  await shot(page, 'after-1-status-bar-dof.png');
  await page.keyboard.press('Escape');
  await expect(dof).toHaveAttribute('data-scope', 'drawing');

  // A click opens the Parameters Manager, whose foot says the same.
  await dof.click();
  const palette = page.getByRole('complementary', { name: 'Parameters Manager' });
  await expect(palette).toBeVisible();
  await expect(palette.getByTestId('parameters-dof')).toHaveText(
    'Drawing: 2 degrees of freedom, 10 constraints',
  );

  // D-002: d2 = d1/2, then d1 150 and back to 100. The first corner stays at 0,0.
  const d2 = palette.getByRole('textbox', { name: 'Expression of d2' });
  await d2.fill('d1/2');
  await d2.press('Enter');
  await expect(d2).toHaveValue('d1/2');
  const d1 = palette.getByRole('textbox', { name: 'Expression of d1' });
  await d1.fill('150');
  await d1.press('Enter');
  await expect
    .poll(() => lines(page))
    .toEqual([
      [0, 0, 150, 0],
      [150, 0, 150, 75],
      [150, 75, 0, 75],
      [0, 75, 0, 0],
    ]);
  await shot(page, 'after-2-d1-150-held-at-origin.png');
  await d1.fill('100');
  await d1.press('Enter');
  await expect
    .poll(() => lines(page))
    .toEqual([
      [0, 0, 100, 0],
      [100, 0, 100, 50],
      [100, 50, 0, 50],
      [0, 50, 0, 0],
    ]);
  await expect(dof).toHaveText('DOF 2');
});
