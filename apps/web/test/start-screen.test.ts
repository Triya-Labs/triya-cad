// M7-07: the start screen's Samples (drawings made for Triya, M10-24; UI_SPEC.md §10) and its
// "Coming from AutoCAD" guide, whose every command, alias and key must be one Triya has.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { builtinCommands } from '@triya/engine';
import { describe, expect, it } from 'vitest';
import { KEY_ACTIONS } from '../src/keymap';
import { HELP_TARGET } from '../src/help/reference';
import { GUIDE, LEARN_LINKS, SAMPLES } from '../src/start-screen';

const repo = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));

interface CorpusEntry {
  readonly path: string;
  readonly license: string;
  readonly source: string;
  readonly tags?: readonly string[];
}
const corpus = (
  JSON.parse(readFileSync(repo('corpus/corpus.json'), 'utf8')) as { files: CorpusEntry[] }
).files;

describe('start screen samples', () => {
  // M10-24: six drawings made for Triya (scripts/corpus/samples.py), not the ezdxf examples.
  it('are the six drawings made for Triya, public corpus files Triya may ship (MIT)', () => {
    expect(SAMPLES.map((s) => s.file)).toEqual([
      'flanged-shaft.dxf',
      'pressure-vessel.dxf',
      'house-plan.dxf',
      'pipe-rack.dxf',
      'single-line.dxf',
      'shaft-sheet.dxf',
    ]);
    for (const s of SAMPLES) {
      const entry = corpus.find((e) => `corpus/${e.path}` === s.corpus);
      expect(entry, s.corpus).toBeDefined();
      expect(entry!.license).toBe('MIT');
      expect(entry!.source).toBe('self-authored');
      expect(entry!.tags ?? []).toContain('samples');
      expect(s.corpus).toBe(`corpus/public/self-authored/samples/${s.file}`);
    }
  });

  it('are pictured by a small reduction of their golden image (M1-24), under 40 KB', () => {
    for (const s of SAMPLES) {
      // samples/thumbnails.test.ts in the testkit keeps each picture its golden image reduced.
      expect(s.picturePath).toBe(`assets/samples/${s.file.replace(/\.dxf$/, '.png')}`);
      expect(existsSync(repo(s.picturePath)), s.picturePath).toBe(true);
      expect(statSync(repo(s.picturePath)).size, s.picturePath).toBeLessThan(40 * 1024);
    }
  });

  it('open in the space they are pictured in: the plotted sheet saved on a layout', () => {
    // A drawing opens on the tab it was saved on (M10-28): TILEMODE 0 a layout, 1 Model.
    const tileMode = (s: (typeof SAMPLES)[number]) =>
      /\$TILEMODE\r?\n *70\r?\n *(\d)\r?\n/.exec(readFileSync(repo(s.corpus), 'utf8'))?.[1];
    expect(SAMPLES.filter((s) => tileMode(s) === '0').map((s) => s.file)).toEqual([
      'shaft-sheet.dxf',
    ]);
    expect(SAMPLES.filter((s) => tileMode(s) === '1')).toHaveLength(SAMPLES.length - 1);
  });

  it('each have a name, a line on what they show and where they come from', () => {
    const ids = new Set(SAMPLES.map((s) => s.id));
    expect(ids.size).toBe(SAMPLES.length);
    for (const s of SAMPLES) {
      expect(s.name).not.toBe('');
      expect(s.description).toMatch(/\.$/);
      expect(s.source).toBe('Drawn for Triya CAD, MIT licensed');
    }
  });
});

describe('Coming from AutoCAD', () => {
  const registry = builtinCommands();

  it('names only commands Triya has, with their own aliases', () => {
    const named = GUIDE.flatMap((s) => s.items.flatMap((i) => i.commands ?? []));
    expect(named.length).toBeGreaterThan(5);
    for (const c of named) {
      expect(registry.names(), c.name).toContain(c.name);
      for (const a of c.aliases ?? []) expect(registry.aliasesOf(c.name), c.name).toContain(a);
    }
  });

  it("names only keys Triya's keyboard map gives those actions by default", () => {
    const keys = GUIDE.flatMap((s) => s.items.flatMap((i) => i.keys ?? []));
    expect(keys.length).toBeGreaterThan(5);
    for (const k of keys) {
      const action = KEY_ACTIONS.find((a) => a.id === k.action);
      expect(action, k.action).toBeDefined();
      expect(action!.keys, k.action).toContain(k.key);
    }
  });

  it('has the sections a drafter looks for, each with something in it', () => {
    expect(GUIDE.map((s) => s.title)).toEqual([
      'What works as in AutoCAD',
      'Files',
      'What is different',
      'Red-lining a PDF',
    ]);
    for (const s of GUIDE) expect(s.items.length).toBeGreaterThan(0);
  });
});

describe('learn links', () => {
  it("open the app's help pages (M10-04) and the project pages over https", () => {
    expect(LEARN_LINKS.map((l) => [l.label, l.href])).toEqual([
      ['Coming from AutoCAD', '/help/#autocad'],
      ['Keyboard card', '/help/#keys'],
      ['Help', '/help/'],
      ['Command reference', '/help/#commands'],
      ['Source code and issues', 'https://github.com/shubhs650/triya-cad-2d'],
      ['Open Engineering Tools', 'https://openengtools.com/'],
    ]);
  });

  it('open the help in its one browser tab and other sites in a tab of their own (M10-17)', () => {
    for (const l of LEARN_LINKS)
      expect(l.target, l.label).toBe(l.href.startsWith('/help/') ? HELP_TARGET : '_blank');
  });
});
