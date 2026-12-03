// M11-28 (R-001, acceptance): each bundled sample drawing opens with no Health problems, so a
// first-session drafter who opens one is not greeted by a count on the rail and a notice. Since
// M11-15 a drawing with problems opens with both; the samples drew overlapping segments that
// OVERKILL deletes and gave toleranced dimensions their tolerance as DSTYLE overrides. The report
// is the app's, worked out as in health-new-drawing.test.ts: the file's facts set against the
// bundled fonts and patterns, and the engine's purge counts and drawing checks.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EngineSession, healthChecks, purgeHealth } from '@triya/engine';
import { healthProblems, healthReport, openDocument, readCadDocument } from '@triya/io';
import { describe, expect, it } from 'vitest';
import { bundledFontBook } from '../render/bundled-fonts.ts';

const SAMPLES = 'corpus/public/self-authored/samples';
const root = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));

const samples = readdirSync(root(SAMPLES))
  .filter((f) => f.endsWith('.dxf'))
  .sort();

describe('a bundled sample opens with no Health problems', () => {
  it('finds all six samples', () => {
    expect(samples).toHaveLength(6);
  });

  it.each(samples.map((f) => [f]))('%s', (file) => {
    const bytes = new Uint8Array(readFileSync(root(`${SAMPLES}/${file}`)));
    const opened = openDocument(readCadDocument(bytes));
    const model = new EngineSession(opened.init).model;
    const checks = healthChecks(model);
    const report = healthReport(opened.facts, {
      fonts: bundledFontBook(),
      inlineFonts: checks.inlineFonts,
    });
    const problems = healthProblems(report, {
      checks,
      purge: purgeHealth(model),
      missingReferences: 0,
    });
    // The checks' own counts first, so a failure names what the sample still draws wrong.
    expect(checks.duplicates).toEqual({ duplicates: 0, overlaps: 0 });
    expect(checks.dimensionOverrides.dimensions).toBe(0);
    expect(problems).toEqual([]);
  });
});
