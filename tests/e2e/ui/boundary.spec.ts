// M11-09 (finding C-005): BOUNDARY's Boundary Creation dialog and REGION in the app, as a drafter
// uses them on a new drawing: a plate with a hole, the ribbon's Hatch drop-down > Boundary, Object
// type Region, Pick Points inside the plate; REGION of a circle; saved, the drawing holds the
// three regions with their ACIS data. The commands are unit-tested in packages/engine
// (boundary.test.ts), the save in packages/testkit (boundary-region.test.ts, ezdxf-audited).
// TRIYA_SHOTS=<dir> writes the screenshots the PR shows.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { enterCommand, expectInputsRead, expectNoModalDialog, expectShown } from '../app/page';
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

async function shot(target: Page | Locator, name: string): Promise<void> {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await target.screenshot({ path: path.join(SHOTS, name), animations: 'disabled' });
}

/** Types `text` and Enter at the command line, and waits for `next`. */
async function type(page: Page, text: string, next: string | RegExp = 'Command:'): Promise<void> {
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(prompt(page)).toHaveText(next);
}

test('BOUNDARY makes regions from the Boundary Creation dialog, REGION from a circle; both save', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto(app.url);
  await page.getByTestId('start').getByRole('button', { name: 'New drawing' }).click();
  await expectShown(page, 'Drawing1.dxf');
  await expect(prompt(page)).toHaveText('Command:');
  const log = page.getByRole('log', { name: 'Recent command lines' });

  // A 100 × 60 plate with a hole, and a circle beside it.
  await enterCommand(page, 'RECTANG');
  await type(page, '0,0', /^Specify other corner point/);
  await type(page, '100,60');
  await enterCommand(page, 'CIRCLE');
  await type(page, '30,30', /^Specify radius of circle/);
  await type(page, '10');
  await enterCommand(page, 'CIRCLE');
  await type(page, '150,30', /^Specify radius of circle/);
  await type(page, '15');
  await enterCommand(page, 'ZOOM');
  await type(page, 'E');
  await expectInputsRead(page);

  // Home > Draw > Hatch ▾ > Boundary opens Boundary Creation.
  await page.getByRole('button', { name: 'Hatch options', exact: true }).click();
  await page
    .getByRole('menu', { name: 'Hatch' })
    .getByRole('menuitem', { name: /Boundary/ })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Boundary Creation' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Island detection')).toBeChecked();
  await expect(dialog.getByLabel('Object type:')).toHaveValue('polyline');
  await expect(dialog.getByLabel('Boundary set')).toHaveValue('viewport');
  // Keyboard-operable: the focus is in the dialog.
  await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  await dialog.getByLabel('Object type:').selectOption('region');
  await shot(page, 'after-1-boundary-creation-dialog.png');

  // Pick Points closes it for points inside the plate; Enter makes the regions.
  await dialog.getByRole('button', { name: 'Pick Points' }).click();
  await expectNoModalDialog(page);
  await expect(prompt(page)).toHaveText('Pick internal point:');
  await type(page, '60,10', 'Pick internal point:');
  await type(page, '', 'Command:');
  await expect(log).toContainText('BOUNDARY created 2 regions');
  await shot(page, 'after-2-boundary-regions.png');

  // REGION of the other circle, picked on its edge by a typed point.
  await enterCommand(page, 'REGION');
  await expect(prompt(page)).toHaveText('Select objects:');
  await type(page, '165,30', 'Select objects:');
  await type(page, '', 'Command:');
  await expect(log).toContainText('1 loop extracted.');
  await expect(log).toContainText('1 Region created.');
  await shot(page, 'after-3-region.png');

  // Saved (downloaded, as without File System Access): three regions with ACIS data.
  await page.evaluate(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved = fs.readFileSync((await (await download).path())!, 'latin1');
  expect(saved.match(/\r?\n\s*0\r?\nREGION\r?\n/g)).toHaveLength(3);
  expect(saved).toMatch(/\r?\nACDSDATA\r?\n/);
});
