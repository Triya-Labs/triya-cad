// M10-05 licence audit (PRD §9, CLAUDE.md: MIT/BSD/Apache/ISC, LGPL only as a separate module;
// no GPL/AGPL): every npm package the app can ship, which is the app's dependency closure (its
// `dependencies`, the workspace packages it builds from and theirs, transitively), has an
// allowed licence and is named in ATTRIBUTION.md. Dev tooling (`devDependencies`) never reaches
// the build. `optionalDependencies` are licence-checked but need no ATTRIBUTION.md row: the only
// ones are pdf.js's Node canvas (`@napi-rs/canvas` and its per-platform binaries), which the
// browser build never loads (ATTRIBUTION.md says so on pdf.js's row).
//
// The production-build spec (tests/e2e/offline/security.spec.ts) checks the other way round:
// every package in the build's source maps is in this closure.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dependencyClosure, mentions } from './licenses';

const ROOT = path.join(import.meta.dirname, '../..');
const ATTRIBUTION = readFileSync(path.join(ROOT, 'ATTRIBUTION.md'), 'utf8');

/** SPDX identifiers the project allows for shipped npm packages. */
const ALLOWED = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD']);

describe('licence audit of the shipped dependencies', () => {
  const closure = dependencyClosure(path.join(ROOT, 'apps/web'));
  const external = closure.filter((p) => !p.name.startsWith('@triya/'));

  it('finds the packages the app is built from', () => {
    // A sanity floor, so a resolution failure cannot pass as "nothing to check".
    for (const name of ['@node-projects/acad-ts', 'pdfjs-dist', 'react', 'react-dom', 'scheduler'])
      expect(closure.map((p) => p.name)).toContain(name);
    expect(closure.filter((p) => p.name.startsWith('@triya/')).length).toBeGreaterThan(8);
  });

  it('allows the licence of every package', () => {
    const bad = closure
      .filter((p) => !ALLOWED.has(p.license))
      .map((p) => `${p.name}@${p.version}: ${p.license}`);
    expect(bad).toEqual([]);
  });

  it('names every package that ships in ATTRIBUTION.md', () => {
    const missing = external
      .filter((p) => !p.optional)
      // The app's own vendored stand-in for pako (third_party/pako-inflate) is named by its path.
      .filter((p) => !(p.name === 'pako' && p.dir.includes('pako-inflate')))
      .filter((p) => !mentions(ATTRIBUTION, p.name))
      .map((p) => p.name);
    expect(missing).toEqual([]);
    expect(ATTRIBUTION).toContain('third_party/pako-inflate');
  });

  it('matches package names as whole words', () => {
    expect(mentions('React DOM (`react-dom`)', 'react-dom')).toBe(true);
    expect(mentions('`react-dom` only', 'react')).toBe(false);
    expect(mentions('https://github.com/node-projects/acad-ts', '@node-projects/acad-ts')).toBe(
      true,
    );
    expect(mentions('UTIF.js (`utif` 3.1.0)', 'utif')).toBe(true);
  });
});
