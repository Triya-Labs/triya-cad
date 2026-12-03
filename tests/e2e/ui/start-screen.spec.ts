// M7-07 (UI_SPEC.md §10, PRD FR-Z2): the start screen. Smoke: Start (New drawing, Templates...,
// Open drawing..., Open PDF...), Learn (links opening the help's Coming from AutoCAD, keyboard
// card and pages in the help tab, M10-17, and the project's pages), Samples (six drawings made for
// Triya, M10-24), the privacy statement and the version. Each sample opens as a drawing. Open PDF opens the
// PDF in a new drawing, its first page attached at its printed size (the Triya ISO template:
// millimetres, so 25.4 units a page inch), and offers to calibrate its scale: Calibrate scale runs
// SCALE Reference on the underlay about the origin up to the two picks, which the drafter gives,
// then the true distance. The PDF underlay test drawing's page has a black 1 in grid; corners
// (1, 1) and (3, 1) in are 50.8 mm apart, which the drafter says is 50.
// TRIYA_SHOTS=<dir> saves the PR's screenshots.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { ChangeSet, EntityGeometry } from '@triya/engine';
import { expectDrawn, expectInputsRead, expectShown } from '../app/page';
import { startApp } from '../app/server';

// The version as written, its pre-release part included (M10-32: no "beta" of the app's own).
const { version } = JSON.parse(
  readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
) as { version: string };

const PDF = path.join(
  import.meta.dirname,
  '../../../packages/testkit/fixtures/underlay/pdf-underlay.pdf',
);
const SHOTS = process.env['TRIYA_SHOTS'];

let app: { url: string; close(): Promise<void> };
test.beforeAll(async () => {
  app = await startApp();
});
test.afterAll(async () => {
  await app.close();
});

const start = (page: Page) => page.getByTestId('start');
const prompt = (page: Page) => page.getByTestId('command-prompt');

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  // The pointer parked over the drawing area, away from the navigation bar's menus.
  await page.mouse.move(640, 600);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

async function type(page: Page, text: string, next: string | RegExp): Promise<void> {
  if (text) await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(prompt(page)).toHaveText(next);
}

type Underlay = Extract<EntityGeometry, { kind: 'PDFUNDERLAY' }>;

/** Every PDFUNDERLAY added or replaced so far, as it was made. */
async function underlays(page: Page): Promise<Underlay[]> {
  const changes = await page.evaluate(() =>
    (window as unknown as { triyaDev: { changes(): readonly ChangeSet[] } }).triyaDev.changes(),
  );
  const out: Underlay[] = [];
  for (const cs of changes) {
    for (const { entity } of cs.entities?.added ?? [])
      if (entity.geom.kind === 'PDFUNDERLAY') out.push(entity.geom);
    for (const { after } of cs.entities?.updated ?? [])
      if (after.geom.kind === 'PDFUNDERLAY') out.push(after.geom);
  }
  return out;
}

test.describe('start screen', () => {
  test.describe.configure({ timeout: 120_000 });

  test('offers new, open, Open PDF, samples, the guide and the links (smoke)', async ({ page }) => {
    await page.goto(app.url);
    const s = start(page);
    const startNav = s.getByRole('navigation', { name: 'Start' });
    for (const name of ['New drawing', 'Templates…', 'Open drawing…', 'Open PDF…'])
      await expect(startNav.getByRole('button', { name })).toBeVisible();
    // The help pages are the app's own (M10-04), so they open offline too, in the one help tab
    // F1 opens (M10-17); the project's pages each in a tab of their own.
    for (const [name, href] of [
      ['Coming from AutoCAD', /^\/help\/#autocad$/],
      ['Keyboard card', /^\/help\/#keys$/],
      ['Help', /^\/help\/$/],
      ['Command reference', /^\/help\/#commands$/],
      ['Source code and issues', /^https:\/\//],
      ['Open Engineering Tools', /^https:\/\//],
    ] as const) {
      const link = startNav.getByRole('link', { name, exact: true });
      await expect(link).toHaveAttribute('href', href);
      await expect(link).toHaveAttribute(
        'target',
        String(href).includes('help') ? 'triya-help' : '_blank',
      );
    }
    const samples = s.getByRole('region', { name: 'Samples' });
    await expect(samples.getByRole('button')).toHaveCount(6);
    // Every sample's picture loaded.
    await expect
      .poll(() =>
        samples
          .locator('img')
          .evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).naturalWidth > 0)),
      )
      .toBe(true);
    await expect(samples).toContainText('Drawn for Triya CAD, MIT licensed');
    await expect(s.getByText('Drawings never leave this device', { exact: false })).toBeVisible();
    // PRD §7's two exceptions, the update check and the error report sent only on Send Report
    // (M11-17, I-006).
    await expect(s.locator('.privacy')).toHaveText(
      'Drawings never leave this device: Triya works offline and makes no network calls except to check for its own updates and, only when you press Send Report, to send an error report.',
    );
    await expect(s.getByText(`Triya CAD v${version} · MIT licence`)).toBeVisible();
    await shot(page, '1-start-screen');

    // The guide opens in the help tab, not a dialog over the start screen (M10-17).
    const opened = page.waitForEvent('popup');
    await startNav.getByRole('link', { name: 'Coming from AutoCAD' }).click();
    const help = await opened;
    await expect(help).toHaveURL(/\/help\/#autocad$/);
    for (const name of [
      'What works as in AutoCAD',
      'Files',
      'What is different',
      'Red-lining a PDF',
    ])
      await expect(help.getByRole('main').getByRole('region', { name })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await help.close();
  });

  // M10-24: the six drawings made for Triya, each opened from its card as a drawing, in the
  // space its picture shows: the plotted sheet on its layout, the others in model space.
  for (const [name, file, space] of [
    ['Flanged shaft', 'flanged-shaft.dxf', 'Model'],
    ['Pressure vessel', 'pressure-vessel.dxf', 'Model'],
    ['House plan', 'house-plan.dxf', 'Model'],
    ['Pipe rack', 'pipe-rack.dxf', 'Model'],
    ['Single-line diagram', 'single-line.dxf', 'Model'],
    ['Plotted sheet', 'shaft-sheet.dxf', 'Layout1'],
  ] as const) {
    test(`the ${name} sample opens as a drawing`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(app.url);
      await start(page).getByRole('button', { name, exact: true }).click();
      await expectShown(page, file);
      await expect(start(page)).toHaveCount(0);
      await expect(
        page
          .getByRole('tablist', { name: 'Model and layouts' })
          .getByRole('tab', { name: space, exact: true }),
      ).toHaveAttribute('aria-selected', 'true');
      await expectDrawn(page, { timeout: 15_000 });
      await shot(page, `3-sample-${file.replace('.dxf', '')}`);
      // M11-01 (I-001): the sample has AutoCAD's scale list, so the Model tab's status bar shows
      // the Annotation Scale at CANNOSCALE 1:1, with Annotation Visibility and AutoScale.
      if (space !== 'Model') {
        await page
          .getByRole('tablist', { name: 'Model and layouts' })
          .getByRole('tab', { name: 'Model', exact: true })
          .click();
        await expectDrawn(page, { timeout: 15_000 });
      }
      await expect(page.getByRole('button', { name: 'Annotation Scale' })).toContainText('1:1');
      await expect(page.getByRole('button', { name: 'Annotation Visibility' })).toBeVisible();
      // M11-28 (R-001): the sample has no Health problems. The palette asks the engine at once;
      // its checks find no duplicates and no dimension overrides, and the rail has no count, so
      // no notice comes either (the notice and the count are the same problems, M11-15).
      const rail = page
        .getByRole('navigation', { name: 'Palettes' })
        .getByRole('button', { name: 'Health' });
      await rail.click();
      const health = page.getByRole('complementary', { name: 'Health' });
      for (const card of ['Duplicate objects', 'Dimension overrides'])
        await expect(
          health.getByRole('group', { name: new RegExp(`^${card}`) }).locator('summary'),
        ).toHaveText(`${card} (0)`, { timeout: 15_000 });
      await expect(rail).toHaveAccessibleName('Health');
      await expect(rail.locator('.palette-rail-count')).toHaveCount(0);
      await expect(page.locator('.health-notice')).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }

  test('a sample picture shows a placeholder until it has loaded', async ({ page }) => {
    // Every sample picture held back: each card shows its placeholder, then its picture.
    const held: (() => void)[] = [];
    // Only the pictures themselves: the dev server also serves each one's URL as a module the
    // start screen imports.
    await page.route('**/assets/samples/**', (route) => {
      if (route.request().resourceType() === 'image') held.push(() => void route.continue());
      else void route.continue();
    });
    // The page's load waits for the pictures held back.
    await page.goto(app.url, { waitUntil: 'domcontentloaded' });
    const pictures = start(page)
      .getByRole('region', { name: 'Samples' })
      .locator('.sample-picture');
    await expect(pictures).toHaveCount(6);
    await expect.poll(() => held.length).toBe(6);
    for (const p of await pictures.all()) {
      await expect(p).toHaveAttribute('data-loading', '');
      await expect(p.locator('img')).toHaveCSS('opacity', '0');
    }
    for (const go of held.splice(0)) go();
    for (const p of await pictures.all()) {
      await expect(p).not.toHaveAttribute('data-loading');
      await expect(p.locator('img')).toHaveCSS('opacity', '1');
    }
  });

  test('Open PDF opens it in a new drawing and calibrates its scale with two picks', async ({
    page,
  }) => {
    await page.goto(app.url);
    const chooser = page.waitForEvent('filechooser');
    await start(page).getByRole('button', { name: 'Open PDF…' }).click();
    await (await chooser).setFiles(PDF);
    await expectShown(page, 'pdf-underlay.dxf');

    const card = page.getByRole('region', { name: 'Red-line PDF' });
    await expect(card).toContainText('pdf-underlay.pdf is attached at its printed size');
    await expect(prompt(page)).toHaveText('Command:');
    const [attached] = await underlays(page);
    expect(attached).toBeDefined();
    expect(attached!.position.x).toBeCloseTo(0, 9);
    expect(attached!.position.y).toBeCloseTo(0, 9);
    // Millimetres: a page inch is 25.4 units.
    expect(attached!.scale.x).toBeCloseTo(25.4, 9);
    // The page is drawn (pdf.js) before the picture is taken.
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            (window as unknown as { triyaDev: { pdfRenders(): number } }).triyaDev.pdfRenders(),
          ),
        { timeout: 30_000 },
      )
      .toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(1500);
    await shot(page, '4-pdf-opened-calibrate-offer');

    await card.getByRole('button', { name: 'Calibrate scale' }).click();
    await expect(prompt(page)).toHaveText('Specify reference length <1.0000>:');
    await expect(card).toContainText('Pick two points a known distance apart');
    await shot(page, '5-calibrating');
    // The grid corners (1, 1) and (3, 1) in, typed here as the picks would give them.
    await type(page, '25.4,25.4', 'Specify second point:');
    await type(page, '76.2,25.4', 'Specify new length or [Points] <1.0000>:');
    await type(page, '50', 'Command:');
    // On to the markup (M8-04, pdf-redline.spec.ts), once REDLINE is current and the page shown.
    await expect(card).toContainText('Mark up pdf-underlay.pdf');
    await expect(card.getByRole('button', { name: 'Revision Cloud' })).toBeEnabled();
    await expectInputsRead(page);
    await expect(prompt(page)).toHaveText('Command:');

    const after = (await underlays(page)).at(-1)!;
    // 50 / 50.8 of 25.4 units an inch: 25, about the corner at the origin.
    expect(after.scale.x).toBeCloseTo(25, 9);
    expect(after.scale.y).toBeCloseTo(25, 9);
    expect(after.position.x).toBeCloseTo(0, 9);
    expect(after.position.y).toBeCloseTo(0, 9);
    await type(page, 'Z', /^Specify corner of window/);
    await type(page, 'E', 'Command:');
    await page.waitForTimeout(1500);
    await shot(page, '6-calibrated');
  });

  test('Not now withdraws the offer, and a file that is not a PDF is refused', async ({ page }) => {
    await page.goto(app.url);
    let chooser = page.waitForEvent('filechooser');
    await start(page).getByRole('button', { name: 'Open PDF…' }).click();
    await (
      await chooser
    ).setFiles({
      name: 'notes.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('not a PDF'),
    });
    await expect(page.getByRole('alert')).toContainText(
      'notes.pdf is not a PDF file Triya can open.',
    );
    await expect(start(page)).toBeVisible();

    chooser = page.waitForEvent('filechooser');
    await start(page).getByRole('button', { name: 'Open PDF…' }).click();
    await (await chooser).setFiles(PDF);
    await expectShown(page, 'pdf-underlay.dxf');
    const card = page.getByRole('region', { name: 'Red-line PDF' });
    // Not now goes on to the markup at the printed size (M8-04); Done withdraws the card.
    await card.getByRole('button', { name: 'Not now' }).click();
    await expect(card).toContainText('Mark up pdf-underlay.pdf');
    await expect(card.getByRole('button', { name: 'Revision Cloud' })).toBeEnabled();
    await card.getByRole('button', { name: 'Done' }).click();
    await expect(card).toHaveCount(0);
  });
});
