// M10-04: the help site's data. The command reference is generated from docs/COMMANDS.md (the
// normative command list) with each command's one line and ribbon place from the ribbon's own
// tooltips; the keyboard card from the keyboard map's defaults; F1 and HELP open the topic of the
// command running.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ALIASES, builtinCommands } from '@triya/engine';
import { describe, expect, it } from 'vitest';
import {
  commandReference,
  findCommand,
  helpUrl,
  parseCommandReference,
  topicOf,
} from '../src/help/reference';
import { keyboardCard, aliasCard } from '../src/help/keyboard';
import { KEY_ACTIONS, BROWSER_KEYS } from '../src/keymap';
import { RIBBON_TABS } from '../src/ribbon/ribbon.config';
import { descriptionOf } from '../src/ribbon/tooltips';

const repo = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const COMMANDS_MD = readFileSync(repo('docs/COMMANDS.md'), 'utf8');
const reference = commandReference(COMMANDS_MD, RIBBON_TABS, descriptionOf);
const all = reference.sections.flatMap((s) => s.commands);

describe('the command reference', () => {
  it("has every section and row of COMMANDS.md's command tables", () => {
    expect(reference.sections.map((s) => s.title)).toEqual([
      'Draw',
      'Modify',
      'Selection and inquiry',
      'Annotation',
      'Blocks and references',
      'Layers and properties',
      'View and navigation',
      'Output and file',
      'Parametric',
      'Differentiators',
    ]);
    const rows = COMMANDS_MD.split('\n').filter(
      (l) => l.startsWith('| ') && !l.startsWith('| Command |'),
    );
    expect(all).toHaveLength(rows.length);
    expect(reference.excluded).toContain('3D commands');
    expect(reference.excluded).toContain('LISP/VBA/NETLOAD/CUI');
  });

  it('reads names, aliases, keys, options and how far each command is built', () => {
    const line = findCommand(reference, 'LINE')!;
    expect(line.names).toEqual(['LINE']);
    expect(line.aliases).toEqual(['L']);
    expect(line.options).toMatch(/^Undo, Close/);
    expect(line.availability).toBe('available');
    expect(line.description).toBe('Creates straight line segments, each one a separate object.');
    expect(line.ribbon).toContain('Home > Draw > Line');
    // An alias finds its command, and a transparent command says so.
    expect(findCommand(reference, 'l')).toBe(line);
    const options = findCommand(reference, 'OPTIONS')!;
    expect(options.transparent).toBe(true);
    expect(options.aliases).toEqual(['OP']);
    const quit = findCommand(reference, 'QUIT')!;
    expect(quit.aliases).toEqual(['EXIT']);
    expect(quit.keys).toEqual(['Ctrl+Q']);
    // Several commands in a row, each found by name; a note in brackets is not a name.
    const library = findCommand(reference, 'LIBRARYCLOSE')!;
    expect(library.names).toEqual(['LIBRARY', 'LIBRARYCLOSE']);
    expect(library.title).toBe('LIBRARY / LIBRARYCLOSE');
    expect(findCommand(reference, 'ZOOM')!.availability).toBe('partial');
    expect(findCommand(reference, 'POINT')!.availability).toBe('available');
    expect(findCommand(reference, 'DBLIST')!.availability).toBe('planned');
    expect(findCommand(reference, 'HELP')!.availability).toBe('available');
    expect(findCommand(reference, 'NOSUCHCOMMAND')).toBeUndefined();
  });

  it('lists as built only rows with a command Triya has, with the aliases it has', () => {
    // A row's names are commands, aliases (DTEXT), variables typed at `Command:` (CELTSCALE) or
    // the not yet built of a family (XOPEN beside XREF): each row built has a command it names.
    const registry = builtinCommands();
    const known = (n: string) => registry.resolve(n) !== undefined;
    const none = all
      .filter((c) => c.availability !== 'planned' && c.names.length > 0)
      .filter((c) => !c.names.some(known))
      .map((c) => c.title);
    // Rows the list keeps for a feature that is not typed as a command.
    expect(none).toEqual([
      'CETRANSPARENCY', // a variable, set in the Properties palette
      'DXFOUT / DXFIN', // through SAVEAS and OPEN
      'HEALTH', // the Health palette, on the palette rail
    ]);
    for (const c of all) {
      for (const a of c.aliases) {
        if (c.availability === 'planned' || a.includes('→')) continue;
        expect(Object.hasOwn(ALIASES, a) || c.names.includes(a), `${c.title}: ${a}`).toBe(true);
      }
    }
  });

  it('gives most commands built a line on what they do and where the ribbon has them', () => {
    const built = all.filter((c) => c.availability !== 'planned' && c.names.length > 0);
    const described = built.filter((c) => c.description);
    expect(described.length / built.length).toBeGreaterThan(0.6);
    for (const c of described) expect(c.description).toMatch(/^[A-Z].*\.$/);
    expect(findCommand(reference, 'ABOUT')!.ribbon).toEqual(['Tools > Help > About']);
  });

  it('reads a status written as the word partial as partly available (M10-17)', () => {
    expect(findCommand(reference, 'MVIEW')?.availability).toBe('partial');
  });

  it('keeps the options readable: no task or pull request numbers', () => {
    for (const c of all) expect(c.options, c.title).not.toMatch(/#\d+|\bM\d+-\d+|DEC-\d+/);
  });

  it('parses a minimal table too', () => {
    const md = [
      '## Draw (M2)',
      '',
      '| Command | Aliases | Tier | Options / notes | Status |',
      '|---|---|---|---|---|',
      '| ZAP ᵀ / -ZAP | Z, Ctrl+Z | 1 | `Command:` only | x (#1) |',
      '| NOPE | — | 3 | | |',
      '',
      '## Excluded on purpose (do not implement)',
      '',
      'A · B/C',
    ].join('\n');
    const r = parseCommandReference(md);
    expect(r.sections).toHaveLength(1);
    expect(r.sections[0]!.title).toBe('Draw');
    expect(r.sections[0]!.commands[0]).toMatchObject({
      id: 'ZAP',
      names: ['ZAP', '-ZAP'],
      title: 'ZAP / -ZAP',
      transparent: true,
      aliases: ['Z'],
      keys: ['Ctrl+Z'],
      options: '`Command:` only',
      availability: 'available',
    });
    expect(r.sections[0]!.commands[1]!.availability).toBe('planned');
    expect(r.excluded).toEqual(['A', 'B/C']);
  });
});

describe('helpUrl and topicOf', () => {
  it("opens the command's topic, the help's first page for none or HELP", () => {
    expect(helpUrl()).toBe('/help/');
    expect(helpUrl('LINE')).toBe('/help/#commands/LINE');
    expect(helpUrl('-layer')).toBe('/help/#commands/-LAYER');
    expect(helpUrl('HELP')).toBe('/help/');
  });

  it("finds the topic's row by any of its names or aliases", () => {
    expect(topicOf(reference, 'LINE')).toBe('LINE');
    expect(topicOf(reference, 'DCLINEAR')).toBe('DIMCONSTRAINT');
    expect(topicOf(reference, '-LAYER')).toBe('LAYER');
    expect(topicOf(reference, 'NOSUCHCOMMAND')).toBeUndefined();
  });
});

describe('the keyboard card', () => {
  it("lists every default key of the keyboard map by group, marking the browser's own", () => {
    const card = keyboardCard(KEY_ACTIONS, BROWSER_KEYS);
    expect(card.map((g) => g.group)).toEqual([
      'File',
      'Edit',
      'View',
      'Drafting',
      'Temporary Override',
      'Command',
    ]);
    const keys = card.flatMap((g) => g.rows.flatMap((r) => r.keys.map((k) => k.key)));
    expect(keys.sort()).toEqual(KEY_ACTIONS.flatMap((a) => a.keys).sort());
    const help = card.flatMap((g) => g.rows).find((r) => r.label === 'Help')!;
    expect(help.keys).toEqual([{ key: 'F1', browser: false }]);
    const next = card.flatMap((g) => g.rows).find((r) => r.label === 'Next Drawing')!;
    expect(next.keys[0]).toEqual({ key: 'Ctrl+Tab', browser: true });
    // Actions without a key are left off the card.
    expect(card.flatMap((g) => g.rows).every((r) => r.keys.length > 0)).toBe(true);
  });

  it("lists the markup workflow's commands with their aliases", () => {
    const aliases = aliasCard(reference);
    expect(aliases.find((a) => a.command === 'LINE')).toEqual({ command: 'LINE', aliases: ['L'] });
    expect(aliases.find((a) => a.command === 'COPY')?.aliases).toContain('CO');
    expect(aliases.every((a) => a.aliases.length > 0)).toBe(true);
    expect(aliases.length).toBeGreaterThan(20);
  });
});
