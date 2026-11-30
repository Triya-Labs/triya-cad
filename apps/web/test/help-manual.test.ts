// M10-17: the help's manual. Its topics (getting started, workflows, settings, files and formats,
// privacy) are data written in a small markup, so every command they name is checked against the
// command registry and the command reference, every link against the topics it points at, and
// the search across all of help reads the same text the pages show.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { builtinCommands } from '@triya/engine';
import { describe, expect, it } from 'vitest';
import { GUIDE } from '../src/guide';
import { MANUAL } from '../src/help/manual';
import { commandReference, findCommand } from '../src/help/reference';
import { HELP_PAGES, routeOf, searchHelp, sectionId } from '../src/help/search';
import { plainText, richText } from '../src/help/text';
import { RIBBON_TABS } from '../src/ribbon/ribbon.config';
import { descriptionOf } from '../src/ribbon/tooltips';

const repo = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const reference = commandReference(
  readFileSync(repo('docs/COMMANDS.md'), 'utf8'),
  RIBBON_TABS,
  descriptionOf,
);

describe('richText', () => {
  it('reads code, commands, keys, links and bold, leaving the rest as text', () => {
    expect(
      richText('Type {LINE} or `L`, press [[Enter]]; see [the card](#keys), **always**.'),
    ).toEqual([
      { kind: 'text', text: 'Type ' },
      { kind: 'command', text: 'LINE' },
      { kind: 'text', text: ' or ' },
      { kind: 'code', text: 'L' },
      { kind: 'text', text: ', press ' },
      { kind: 'key', text: 'Enter' },
      { kind: 'text', text: '; see ' },
      { kind: 'link', text: 'the card', href: '#keys' },
      { kind: 'text', text: ', ' },
      { kind: 'bold', text: 'always' },
      { kind: 'text', text: '.' },
    ]);
  });

  it('keeps braces and brackets that are not markup', () => {
    expect(richText('a {lower} b [x] c')).toEqual([{ kind: 'text', text: 'a {lower} b [x] c' }]);
    expect(richText('`{LINE}`')).toEqual([{ kind: 'code', text: '{LINE}' }]);
  });

  it('reads as plain text for the search', () => {
    expect(plainText('{LINE} [[F1]] [help](#) **b** `c`')).toBe('LINE F1 help b c');
  });
});

describe('the manual', () => {
  const sections = MANUAL.flatMap((t) => t.sections.map((s) => ({ topic: t, section: s })));
  const texts = sections.flatMap(({ topic, section }) =>
    [section.intro ?? '', ...section.items].map((text) => ({
      where: `${topic.id}/${section.id}`,
      text,
    })),
  );

  it('has the topics of a full manual, each with sections', () => {
    expect(MANUAL.map((t) => t.title)).toEqual([
      'Getting started',
      'Workflows',
      'Settings',
      'Files and formats',
      'Privacy',
    ]);
    for (const t of MANUAL) expect(t.sections.length, t.id).toBeGreaterThan(1);
    const workflows = MANUAL.find((t) => t.id === 'workflows')!;
    expect(workflows.sections.map((s) => s.title)).toEqual([
      'Drawing',
      'Modifying',
      'Selecting and inquiry',
      'Text and tables',
      'Dimensions and leaders',
      'Hatches',
      'Layers and properties',
      'Blocks and attributes',
      'References: xrefs, images and PDFs',
      'Layouts and viewports',
      'Plotting and publishing',
      'Red-lining a PDF',
      'Parametric constraints',
      'Comparing drawings and the library',
    ]);
  });

  it('gives every section an id unique in its topic', () => {
    for (const t of MANUAL) {
      const ids = t.sections.map((s) => s.id);
      expect(new Set(ids).size, t.id).toBe(ids.length);
      for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('names only commands Triya has, each with a row in the command reference', () => {
    const registry = builtinCommands();
    const named = texts.flatMap(({ where, text }) =>
      richText(text)
        .filter((t) => t.kind === 'command')
        .map((t) => ({ where, name: t.text })),
    );
    expect(named.length).toBeGreaterThan(150);
    for (const { where, name } of named) {
      expect(registry.resolve(name), `${where}: ${name}`).toBeDefined();
      // Built, at least in part: the manual never sends a drafter to a command not yet there.
      expect(['available', 'partial'], `${where}: ${name}`).toContain(
        findCommand(reference, name)?.availability,
      );
    }
  });

  it('links only to topics and sections that are there', () => {
    const links = texts.flatMap(({ where, text }) =>
      richText(text)
        .filter((t) => t.kind === 'link')
        .map((t) => ({ where, href: t.href! })),
    );
    expect(links.length).toBeGreaterThan(10);
    for (const { where, href } of links) {
      if (/^https:\/\//.test(href)) continue;
      const route = routeOf(href);
      // An anchor no page has reads as the first page: only `#` and `#home/…` may.
      if (route.page === 'home') expect(href, where).toMatch(/^#(home\/.*)?$/);
      if (route.page === 'commands' && route.sub)
        expect(findCommand(reference, route.sub), `${where}: ${href}`).toBeDefined();
      const topic = MANUAL.find((t) => t.id === route.page);
      if (topic && route.sub)
        expect(
          topic.sections.some((s) => s.id === route.sub),
          `${where}: ${href}`,
        ).toBe(true);
    }
  });
});

describe('routeOf', () => {
  it('reads the page and the section or command an anchor names', () => {
    expect(routeOf('')).toEqual({ page: 'home' });
    expect(routeOf('#')).toEqual({ page: 'home' });
    expect(routeOf('#home/open-and-save')).toEqual({ page: 'home', sub: 'open-and-save' });
    expect(routeOf('#workflows')).toEqual({ page: 'workflows' });
    expect(routeOf('#workflows/layers')).toEqual({ page: 'workflows', sub: 'layers' });
    expect(routeOf('#commands/LINE')).toEqual({ page: 'commands', sub: 'LINE' });
    expect(routeOf('#commands/-LAYER')).toEqual({ page: 'commands', sub: '-LAYER' });
    expect(routeOf('#autocad/files')).toEqual({ page: 'autocad', sub: 'files' });
    expect(routeOf('#search/layer%20states')).toEqual({ page: 'search', sub: 'layer states' });
    expect(routeOf('#nothing')).toEqual({ page: 'home' });
  });

  it('lists the pages in the order of the contents', () => {
    expect(HELP_PAGES.map((p) => p.label)).toEqual([
      'Getting started',
      'Workflows',
      'Command reference',
      'Keyboard card',
      'Settings',
      'Files and formats',
      'Coming from AutoCAD',
      'Privacy',
    ]);
  });
});

describe('searchHelp', () => {
  it('finds sections of every topic and commands, best matches first', () => {
    const found = searchHelp('layer states', reference);
    expect(found[0]).toMatchObject({ href: '#workflows/layers', title: 'Layers and properties' });
    expect(found.map((r) => r.href)).toContain('#commands/LAYERSTATE');
    expect(found.map((r) => r.href)).toContain('#files/kept-on-this-device');
  });

  it('finds a command by its alias and the guide by its words', () => {
    expect(searchHelp('co', reference).map((r) => r.href)).toContain('#commands/COPY');
    const dwg = searchHelp('dwg', reference).map((r) => r.href);
    expect(dwg).toContain('#files/opening');
    expect(dwg).toContain(`#autocad/${sectionId(GUIDE.find((s) => s.title === 'Files')!.title)}`);
  });

  it('gives a snippet of the words found and nothing for an empty query', () => {
    const [first] = searchHelp('ctb', reference);
    expect(first!.snippet.toLowerCase()).toContain('ctb');
    expect(searchHelp('  ', reference)).toEqual([]);
    expect(searchHelp('zzzqqq', reference)).toEqual([]);
  });
});
