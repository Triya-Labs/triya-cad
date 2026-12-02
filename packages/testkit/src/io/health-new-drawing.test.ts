// M11-15 (H-004, acceptance): a new drawing made from each of Triya's templates, and from each
// no-template drawing (DEC-109), shows no Health problems, nor once it is drawn in and
// dimensioned (M11-01 made dimensions follow their style). The report is the app's: the file's
// facts set against the bundled fonts and patterns alone, what a fresh install has, and the
// engine's purge counts and drawing checks. Its SHX fonts and Arial are drawn by their planned
// stand-ins (DEC-044, DEC-114), listed as substituted.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  EngineSession,
  PromptBus,
  builtinCommands,
  healthChecks,
  purgeHealth,
} from '@triya/engine';
import { healthProblems, healthReport, openDocument, readCadDocument } from '@triya/io';
import { describe, expect, it } from 'vitest';
import { bundledFontBook } from '../render/bundled-fonts.ts';

const root = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));

const DRAWINGS = [
  'assets/templates/triya-iso.dxf',
  'assets/templates/triya-ansi.dxf',
  'assets/templates/no-template-metric.dxf',
  'assets/templates/no-template-imperial.dxf',
];

describe('a new drawing has no Health problems', () => {
  it.each(DRAWINGS.map((p) => [p]))('%s', async (path) => {
    const opened = openDocument(readCadDocument(new Uint8Array(readFileSync(root(path)))));
    const model = new EngineSession(opened.init).model;
    const fonts = bundledFontBook();
    const problems = () => {
      const checks = healthChecks(model);
      const report = healthReport(opened.facts, { fonts, inlineFonts: checks.inlineFonts });
      return {
        report,
        problems: healthProblems(report, {
          checks,
          purge: purgeHealth(model),
          missingReferences: 0,
        }),
      };
    };
    const fresh = problems();
    expect(fresh.problems).toEqual([]);
    expect(fresh.report.fonts.missing).toEqual([]);
    // Every text style's font is drawn by its own stand-in.
    for (const f of fresh.report.fonts.substituted) expect(f.substitute, f.font).toBeDefined();

    const before = model.entityCount;
    const bus = new PromptBus({
      model,
      registry: builtinCommands(),
      view: { request: () => Promise.resolve({ ok: false, message: '' }) },
    });
    await bus.script(['LINE', '0,0', '100,0', '100,60', '']);
    await bus.script(['DIMLINEAR', '0,0', '100,0', '50,-20']);
    await bus.script(['TEXT', '10,10', '', '', 'Plate']);
    // Two lines, the dimension and the text.
    expect(model.entityCount - before).toBe(4);
    expect(problems().problems).toEqual([]);
  });
});
