// M10-28: a drawing opens on the tab it was saved on, as AutoCAD opens it. TILEMODE 0 is a
// layout tab, the drawing's current layout (the one *Paper_Space holds); TILEMODE 1, or a drawing
// that leaves it out, the Model tab. shaft-sheet.dxf (M10-24) is saved on Layout1; flanged-shaft.dxf
// and the DXF and DWG every spec opens are saved in model space.
// TRIYA_SHOTS=<dir> saves the PR's screenshots.
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { DWG, DXF, expectDrawn, expectShown, openWithPicker } from '../app/page';
import { CORPUS, startApp } from '../app/server';

const SAMPLES = path.join(CORPUS, '../self-authored/samples');
const SHOTS = process.env['TRIYA_SHOTS'];

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

const tabs = (page: Page) => page.getByRole('tablist', { name: 'Model and layouts' });

async function expectTab(page: Page, name: string): Promise<void> {
  await expect(tabs(page).getByRole('tab', { name, exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
}

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.mouse.move(640, 600);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

test('a drawing saved on a layout opens on it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(app.url);
  await openWithPicker(page, path.join(SAMPLES, 'shaft-sheet.dxf'));
  await expectShown(page, 'shaft-sheet.dxf');
  await expectTab(page, 'Layout1');
  await expect(page.getByTestId('space')).toHaveText('PAPER');
  await expectDrawn(page, { timeout: 15_000 });
  await shot(page, '1-shaft-sheet-on-layout1');
  // The Model tab is a click away, as ever.
  await tabs(page).getByRole('tab', { name: 'Model', exact: true }).click();
  await expectTab(page, 'Model');
  await expect(page.getByTestId('space')).toHaveText('MODEL');
  expect(errors).toEqual([]);
});

for (const file of [path.join(SAMPLES, 'flanged-shaft.dxf'), DXF, DWG])
  test(`a drawing saved in model space opens there: ${path.basename(file)}`, async ({ page }) => {
    await page.goto(app.url);
    await openWithPicker(page, file);
    await expectShown(page, path.basename(file));
    await expectTab(page, 'Model');
    await expect(page.getByTestId('space')).toHaveText('MODEL');
    if (file.endsWith('flanged-shaft.dxf')) {
      await expectDrawn(page, { timeout: 15_000 });
      await shot(page, '2-flanged-shaft-on-model');
    }
  });
