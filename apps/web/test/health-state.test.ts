// M11-15 (H-002): the Health rail button counts the drawing's problems, and a drawing that opens
// with some says so in a one-line notice.
import { describe, expect, it } from 'vitest';
import type { HealthChecks, PurgeHealth } from '@triya/engine';
import type { HealthReport } from '@triya/io/health';
import { drawingProblems, healthNoticeText, problemsText } from '../src/health-state';
import type { ReferenceRow } from '../src/xrefs';

const report = {
  fonts: {
    missing: [{ font: 'acme.shx', substitute: 'oet-simplex', styles: ['Logo'] }],
    substituted: [{ font: 'romans.shx', substitute: 'oet-simplex', styles: ['Notes'] }],
    errors: [
      { font: 'broken.ttf', source: 'Your fonts', problem: 'unreadable', styles: [] },
      { font: 'used.ttf', source: 'Your fonts', problem: 'unreadable', styles: ['Body'] },
    ],
    installed: [],
  },
  patterns: { missing: [] },
} as unknown as HealthReport;

const checks = {
  duplicates: { duplicates: 0, overlaps: 0 },
  units: { insUnits: 1, measurement: 'metric', problems: [{ kind: 'measurement' }] },
  dimensionOverrides: { dimensions: 0, styles: [], variables: [] },
} as unknown as HealthChecks;

const purge = {
  unused: [{ category: 'layers', title: 'Layers', count: 7 }],
  nested: 0,
  zeroLength: 0,
  emptyText: 0,
  orphaned: 0,
} as unknown as PurgeHealth;

const ref = (status: ReferenceRow['status']): ReferenceRow => ({
  handle: '1F',
  kind: 'image',
  name: 'logo',
  path: 'logo.png',
  status,
  depth: 0,
});

describe('drawing problems', () => {
  it('waits for both engine answers', () => {
    expect(drawingProblems({ report, checks, purge: undefined }, [])).toBeUndefined();
    expect(drawingProblems({ report, checks: undefined, purge }, [])).toBeUndefined();
  });

  it('counts what the drafter can act on, not unused items or substituted fonts', () => {
    const problems = drawingProblems({ report, checks, purge }, [ref('not-found'), ref('loaded')]);
    expect(problems).toEqual([
      { id: 'units', title: 'Units', count: 1 },
      { id: 'fonts', title: 'Missing fonts', count: 1 },
      // Only the font error this drawing's styles name.
      { id: 'font-errors', title: 'Font errors', count: 1 },
      { id: 'references', title: 'References', count: 1 },
    ]);
    expect(problemsText(problems!)).toBe(
      '4 problems: Units, Missing fonts, Font errors, References',
    );
    expect(healthNoticeText(problems!)).toBe(
      'This drawing has 4 health problems: Units, Missing fonts, Font errors, References.',
    );
    expect(healthNoticeText(problems!.slice(0, 1))).toBe(
      'This drawing has a health problem: Units.',
    );
  });
});
