// M11-11 (findings F-004, F-005, F-007, F-008, F-010): the beta testers' annotation steps, end to
// end in the app on a new drawing. DIMSTYLE's Tolerances tab keeps Deviation chosen with equal
// limits; SPELL passes over part codes such as M10 and offers "The" first for "Teh"; -HATCH draW
// boundary takes Close; DIMORDINATE, DIMARC and DIMJOGGED say "Dimension text =", and DIMANGULAR's
// history line keeps its `<specify vertex>`; Align TEXT lists the height it is drawn at. The rules
// are unit-tested in packages/engine (dimstyle-fields, spelling, hatch-options, dimension-commands,
// text), packages/dims (parts) and packages/testkit (hunspell).
// TRIYA_SHOTS=<dir> writes the screenshots the PR shows.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { enterCommand, expectInputsRead, expectShown } from '../app/page';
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

test('DIMSTYLE Tolerances: Deviation stays chosen with its Lower value free (F-004)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await newDrawing(page);
  await enterCommand(page, 'D');
  const manager = page.getByRole('dialog', { name: 'Dimension Style Manager' });
  await expect(manager).toBeVisible();
  await manager.getByRole('button', { name: 'Modify...' }).click();
  const modify = page.getByRole('dialog', { name: /^Modify Dimension Style: / });
  await expect(modify).toBeVisible();
  await modify.getByRole('tab', { name: 'Tolerances', exact: true }).click();
  const method = modify.getByLabel('Method:');
  const upper = modify.getByLabel('Upper value:');
  const lower = modify.getByLabel('Lower value:');
  await method.selectOption('deviation');
  await expect(method).toHaveValue('deviation');
  await expect(lower).toBeEnabled();
  await upper.fill('0.05');
  await expect(method).toHaveValue('deviation');
  await expect(lower).toHaveValue('0');
  await lower.fill('0.02');
  await expect(upper).toHaveValue('0.05');
  await lower.fill('0.05');
  await expect(method).toHaveValue('deviation');
  await shot(page, 'after-1-dimstyle-deviation.png');
  // Symmetrical makes Lower follow Upper again.
  await method.selectOption('symmetrical');
  await expect(lower).toBeDisabled();
  await modify.getByRole('button', { name: 'Cancel' }).click();
  await expect(modify).toBeHidden();
});

test('SPELL passes over M10 and offers "The" first for "Teh" (F-005)', async ({ page }) => {
  test.setTimeout(120_000);
  await newDrawing(page);
  await enterCommand(page, 'TEXT');
  await expect(prompt(page)).toHaveText(/^Specify start point of text/);
  await type(page, '0,20', /^Specify height/);
  await type(page, '3', /^Specify rotation angle of text/);
  await type(page, '', 'Enter text:');
  await type(page, 'BOLT M10 GRADE 8.8', 'Enter text:');
  await type(page, 'Use BOLT M10 with nut. Teh bolt is zinc plated.', 'Enter text:');
  await type(page, '', 'Command:');
  await enterCommand(page, 'ZOOM');
  await type(page, 'E');
  await expectInputsRead(page);

  await enterCommand(page, 'SPELL');
  const dialog = page.getByRole('dialog', { name: 'Check Spelling' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Start' }).click();
  // The first word stopped on is "Teh": no part code before it.
  await expect(dialog.getByLabel('Not in dictionary:')).toHaveValue('Teh');
  await expect(dialog.getByLabel('Suggestions:', { exact: true })).toHaveValue('The');
  await expect(dialog.getByLabel('Suggestion list').getByRole('option').first()).toHaveText('The');
  await shot(page, 'after-2-spell-teh.png');
  await dialog.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveText('Spelling check complete.');
  await dialog.getByRole('button', { name: 'Settings...' }).click();
  const settings = page.getByRole('dialog', { name: 'Check Spelling Settings' });
  await expect(settings.getByLabel('Ignore words with numbers')).toBeChecked();
  await settings.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('-HATCH draW boundary takes Close after two segments (F-007)', async ({ page }) => {
  test.setTimeout(90_000);
  await newDrawing(page);
  await enterCommand(page, '-HATCH');
  await expect(prompt(page)).toHaveText(/^Specify internal point or \[/);
  await type(page, 'W', 'Retain polyline boundary? [Yes/No] <N>:');
  await type(page, '', 'Specify start point:');
  await type(page, '0,0', 'Specify next point or [Arc/Length/Undo]:');
  await type(page, '100,0', 'Specify next point or [Arc/Length/Undo]:');
  await type(page, '100,60', 'Specify next point or [Arc/Close/Length/Undo]:');
  await type(page, 'C', 'Specify start point for new island boundary or <apply hatch>:');
  await type(page, '', 'Command:');
  await expect(log(page)).not.toContainText('Point or option keyword required.');
  await enterCommand(page, 'ZOOM');
  await type(page, 'E');
  await expectInputsRead(page);
  await shot(page, 'after-3-hatch-close.png');
});

test('DIMORDINATE, DIMARC and DIMJOGGED say what they measure; DIMANGULAR keeps its prompt (F-008)', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await newDrawing(page);
  // The testers' drawing: a triangle, a circle and an arc.
  await enterCommand(page, 'LINE');
  await type(page, '0,0', /^Specify next point/);
  await type(page, '100,0', /^Specify next point/);
  await type(page, '100,60', /^Specify next point/);
  await type(page, '0,0', /^Specify next point/);
  await type(page, '');
  await enterCommand(page, 'CIRCLE');
  await type(page, '200,30', /^Specify radius of circle/);
  await type(page, '25');
  await enterCommand(page, 'ARC');
  await type(page, 'C', /^Specify center point of arc/);
  await type(page, '300,0', /^Specify start point of arc/);
  await type(page, '340,0', /^Specify end point of arc/);
  await type(page, '300,40');
  await enterCommand(page, 'ZOOM');
  await type(page, 'E');
  await expectInputsRead(page);

  await enterCommand(page, 'DOR');
  await expect(prompt(page)).toHaveText('Specify feature location:');
  await type(page, '100,60', /^Specify leader endpoint or/);
  await type(page, '120,60');
  await expect(log(page)).toContainText('Dimension text = 60');

  // Objects picked by typed points on them.
  await enterCommand(page, 'DAR');
  await expect(prompt(page)).toHaveText('Select arc or polyline arc segment:');
  await type(page, '328.2843,28.2843', /^Specify arc length dimension location or/);
  await type(page, '350,50');
  // ISO-25 writes a decimal comma.
  await expect(log(page)).toContainText(/Dimension text = 62[.,]83/);

  await enterCommand(page, 'DJO');
  await expect(prompt(page)).toHaveText('Select arc or circle:');
  await type(page, '200,5', 'Specify center location override:');
  await type(page, '150,-20', /^Specify dimension line location or/);
  await expect(log(page)).toContainText('Dimension text = 25');
  await type(page, '170,-10', 'Specify jog location:');
  await type(page, '165,0');

  await enterCommand(page, 'DAN');
  await expect(prompt(page)).toHaveText('Select arc, circle, line, or <specify vertex>:');
  await type(page, '50,0', 'Select second line:');
  await expect(log(page)).toContainText('Select arc, circle, line, or <specify vertex>: 1 found');
  await type(page, '50,30', /^Specify dimension arc line location or/);
  await type(page, '60,10');
  await shot(page, 'after-4-dimension-echo.png');
});

test('Align TEXT lists the height it is drawn at (F-010)', async ({ page }) => {
  test.setTimeout(90_000);
  await newDrawing(page);
  await enterCommand(page, 'TEXT');
  await expect(prompt(page)).toHaveText(/^Specify start point of text/);
  await type(page, 'J', /^Enter an option/);
  await type(page, 'A', 'Specify first endpoint of text baseline:');
  await type(page, '0,-40', 'Specify second endpoint of text baseline:');
  await type(page, '100,-40', 'Enter text:');
  await type(page, 'Aligned', 'Enter text:');
  await type(page, '', 'Command:');
  await enterCommand(page, 'ZOOM');
  await type(page, 'E');
  await enterCommand(page, 'LIST');
  await expect(prompt(page)).toHaveText('Select objects:');
  await type(page, 'L', 'Select objects:');
  await type(page, '');
  // The whole listing is in the Command History (F2).
  await page.keyboard.press('F2');
  const history = page.getByRole('complementary', { name: 'Command History' });
  await expect(history).toContainText('text Aligned');
  // Not TEXTSIZE (2.5): about 14 units, as the text is drawn.
  const listed = (await history.innerText()).match(/height (\d+[.,]\d+)/);
  expect(listed).not.toBeNull();
  const height = Number(listed![1]!.replace(',', '.'));
  expect(height).toBeGreaterThan(10);
  expect(height).toBeLessThan(20);
  await shot(page, 'after-5-aligned-text-list.png');
});
