// M11-12 (findings F-006, H-003): the beta testers' steps, end to end in the app on a new
// drawing (the ISO template, MEASUREMENT 1).
// - F-006: `-HATCH` Properties takes AutoCAD's ANSI31, hatching with TRIYA_LINES45's lines and
//   keeping the name ANSI31; the Hatch Pattern Palette has ANSI and ISO tabs of AutoCAD's names.
// - H-003: the Load or Reload Linetypes dialog opens on triya-drafting-iso.lin, which lists
//   HIDDEN; `-LINETYPE` Load DASHED loads from it by Enter; with MEASUREMENT 0 the default file
//   is triya-drafting.lin.
// The rules are unit-tested in packages/hatch (aliases), apps/web (hatch-patterns) and
// packages/engine (linetype). TRIYA_SHOTS=<dir> writes the screenshots the PR shows.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { ChangeSet, HatchGeometry } from '@triya/engine';
import { enterCommand, expectDrawn, expectShown } from '../app/page';
import { startApp } from '../app/server';

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

const SHOTS = process.env['TRIYA_SHOTS'];
const prompt = (page: Page) => page.getByTestId('command-prompt');
const log = (page: Page) => page.getByRole('log', { name: 'Recent command lines' });

async function shot(target: Page | Locator, name: string): Promise<void> {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await target.screenshot({ path: path.join(SHOTS, name), animations: 'disabled' });
}

/** Types `text` and Enter at the command line, and waits for `next`. */
async function type(page: Page, text: string, next: string | RegExp = 'Command:'): Promise<void> {
  if (text) await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(prompt(page)).toHaveText(next);
}

async function newDrawing(page: Page): Promise<void> {
  await page.goto(app.url);
  await page.getByTestId('start').getByRole('button', { name: 'New drawing' }).click();
  await expectShown(page, 'Drawing1.dxf');
  await expect(prompt(page)).toHaveText('Command:');
}

type Dev = { triyaDev: { changes(): readonly ChangeSet[] } };

/** The hatches made in this test: pattern, scale and the first line's angle and spacing. */
const hatches = (page: Page) =>
  page.evaluate(() => {
    const out = new Map<string, HatchGeometry>();
    for (const cs of (window as unknown as Dev).triyaDev.changes())
      for (const a of cs.entities?.added ?? [])
        if (a.entity.geom.kind === 'HATCH') out.set(a.entity.handle, a.entity.geom);
    return [...out.values()].map((g) => ({
      pattern: g.pattern,
      type: g.patternType,
      lines: g.patternLines.map((l) => ({
        degrees: Math.round((l.angle * 180) / Math.PI),
        spacing: Math.round(Math.hypot(l.offset.x, l.offset.y) * 1e6) / 1e6,
      })),
    }));
  });

test('-HATCH takes ANSI31 as TRIYA_LINES45 and keeps its name (F-006)', async ({ page }) => {
  test.setTimeout(120_000);
  await newDrawing(page);
  await enterCommand(page, 'RECTANG');
  await type(page, '0,0', /^Specify other corner point/);
  await type(page, '100,60');
  await enterCommand(page, 'ZOOM');
  await type(page, 'E');

  await enterCommand(page, '-HATCH');
  await expect(prompt(page)).toHaveText(/^Specify internal point or \[/);
  await type(page, 'P', /^Enter a pattern name or \[/);
  await type(page, 'ANSI31', /^Specify a scale for the pattern/);
  await expect(log(page)).not.toContainText('is not in the pattern library');
  await type(page, '', /^Specify an angle for the pattern/);
  await type(page, '', /^Specify internal point or \[/);
  await type(page, '50,30', /^Specify internal point or \[/);
  await type(page, '');
  await expect
    .poll(() => hatches(page))
    .toEqual([{ pattern: 'ANSI31', type: 1, lines: [{ degrees: 45, spacing: 3 }] }]);
  await expectDrawn(page, { timeout: 15_000 });
  await shot(page, 'after-1-ansi31-hatched.png');

  // -HATCH ? lists the alias with the pattern it stands for.
  await enterCommand(page, '-HATCH');
  await type(page, 'P', /^Enter a pattern name or \[/);
  await type(page, '?', /^Pattern\(s\) to list/);
  await type(page, 'ANSI31', /^Enter a pattern name or \[/);
  await expect(log(page)).toContainText('ANSI31 - Lines at 45 degrees, 3 mm apart (TRIYA_LINES45)');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');

  // The Hatch Pattern Palette: ANSI and ISO tabs of AutoCAD's names.
  await enterCommand(page, 'HATCH');
  const dialog = page.getByRole('dialog', { name: 'Hatch and Gradient' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Pattern:')).toHaveValue('ANSI31');
  await dialog.getByRole('button', { name: 'Hatch Pattern Palette' }).click();
  const palette = page.getByRole('dialog', { name: 'Hatch Pattern Palette' });
  await expect(palette.getByRole('tab', { name: 'ANSI', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  for (const name of ['ANSI31', 'ANSI32', 'ANSI37'])
    await expect(palette.getByRole('option', { name: new RegExp(`${name}$`) })).toBeVisible();
  await shot(page, 'after-2-palette-ansi.png');
  await palette.getByRole('tab', { name: 'ISO', exact: true }).click();
  await expect(palette.getByRole('option', { name: /ISO02W100$/ }).first()).toBeVisible();
  await palette.getByRole('tab', { name: 'Other Predefined' }).click();
  await expect(palette.getByRole('option', { name: /AR-CONC$/ })).toBeVisible();
  await palette.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(prompt(page)).toHaveText('Command:');
});

test('the default linetype file follows MEASUREMENT and holds HIDDEN and DASHED (H-003)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await newDrawing(page);

  // LINETYPE > Load... opens on the millimetre drafting file in this metric drawing.
  await enterCommand(page, 'LINETYPE');
  const manager = page.getByRole('dialog', { name: 'Linetype Manager' });
  await expect(manager).toBeVisible();
  await manager.getByRole('button', { name: 'Load...' }).click();
  const loader = page.getByRole('dialog', { name: 'Load or Reload Linetypes' });
  await expect(loader.getByLabel('File', { exact: true })).toHaveValue('triya-drafting-iso.lin');
  const hidden = loader
    .getByRole('listbox')
    .getByRole('option')
    .filter({ has: page.getByText('HIDDEN', { exact: true }) });
  await expect(hidden).toBeVisible();
  await hidden.click();
  await shot(page, 'after-3-load-dialog-metric.png');
  await loader.getByRole('button', { name: 'OK' }).click();
  await expect(loader).toBeHidden();
  await expect(
    manager
      .getByRole('listbox')
      .getByRole('option')
      .filter({ has: page.getByText('HIDDEN', { exact: true }) }),
  ).toBeVisible();
  await manager.getByRole('button', { name: 'OK' }).click();
  await expect(prompt(page)).toHaveText('Command:');

  // -LINETYPE Load DASHED with the default file.
  await enterCommand(page, '-LINETYPE');
  await expect(prompt(page)).toHaveText(/^Enter an option \[/);
  await type(page, 'L', /^Enter linetype\(s\) to load/);
  await type(page, 'DASHED', 'Enter name of linetype file <triya-drafting-iso.lin>:');
  await type(page, '', /^Enter an option \[/);
  await expect(log(page)).toContainText('Linetype DASHED loaded.');
  await shot(page, 'after-4-dashed-loaded.png');
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveText('Command:');

  // An imperial drawing offers the inch file.
  await enterCommand(page, 'MEASUREMENT');
  await type(page, '0');
  await enterCommand(page, '-LINETYPE');
  await type(page, 'L', /^Enter linetype\(s\) to load/);
  await type(page, 'CENTER', 'Enter name of linetype file <triya-drafting.lin>:');
  await type(page, '', /^Enter an option \[/);
  await expect(log(page)).toContainText('Linetype CENTER loaded.');
  await page.keyboard.press('Escape');
});
