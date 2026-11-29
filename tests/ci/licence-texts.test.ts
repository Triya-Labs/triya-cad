// M10-09: the About dialog's licence texts (apps/web/src/third-party-licences.json) are what
// scripts/licence-texts.ts collects from the repository and the installed packages now, and every
// npm package the app ships has its own text among them. Out of date: `pnpm licences:build`.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPONENT_SOURCES, OUTPUT, licenceFile, licenceTexts } from '../../scripts/licence-texts';
import { dependencyClosure } from './licenses';

const ROOT = path.join(import.meta.dirname, '../..');

describe('third-party licence texts', () => {
  it('are up to date (pnpm licences:build)', () => {
    expect(readFileSync(path.join(ROOT, OUTPUT), 'utf8')).toBe(licenceFile(ROOT));
  });

  it('hold the licence file of every npm package the app ships, at the installed version', () => {
    const names = new Set(licenceTexts(ROOT).flatMap((c) => c.texts.map((t) => t.name)));
    const missing = dependencyClosure(path.join(ROOT, 'apps/web'))
      .filter((p) => !p.optional && !p.name.startsWith('@triya/'))
      // The app's own stand-in for pako (third_party/pako-inflate) is under Triya's MIT licence.
      .filter((p) => !(p.name === 'pako' && p.dir.includes('pako-inflate')))
      // acad-ts is vendored: its LICENSE is read from third_party/acad-ts.
      .filter((p) => p.name !== '@node-projects/acad-ts')
      .filter((p) => ![...names].some((n) => n.startsWith(`${p.name} ${p.version} (npm), `)))
      .map((p) => `${p.name}@${p.version}`);
    expect(missing).toEqual([]);
    expect(names).toContain('third_party/acad-ts/LICENSE');
  });

  it("has one source entry for each shipped row, in the table's order", () => {
    const shipped = licenceTexts(ROOT).map((c) => c.component.replaceAll('`', ''));
    expect(shipped).toHaveLength(COMPONENT_SOURCES.length);
    COMPONENT_SOURCES.forEach((c, i) => expect(shipped[i]!.startsWith(c.component)).toBe(true));
  });
});
