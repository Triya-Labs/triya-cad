// The help's command reference (M10-04), generated from docs/COMMANDS.md, the normative command
// list, so the reference says what the list says. Each table row is a command (or a family, such
// as `DIMCONSTRAINT / DCLINEAR / …`): its names, aliases and keys, the options the list names, and
// how far it is built (the Status column: `x` or `✓` available, `~` partly, empty not yet). The
// Status column's notes are the developers' log (pull requests, tasks, decisions), so the reference
// leaves them out; what a command does in one line, and where the ribbon has it, come from the
// ribbon's own tooltips (`ribbon/tooltips.ts`), which are written for the drafter.
//
// AutoCAD 2024's help has a page per command ("LINE (Command)") reached from F1 while it runs;
// Triya's has a reference page with an anchor per row, `/help/#commands/<first name>`.
import type { RibbonItem, RibbonTab } from '../ribbon/ribbon.config';

export type Availability = 'available' | 'partial' | 'planned';

export interface ReferenceCommand {
  /** The anchor: the row's first command name, or its title for a row that is not a command. */
  readonly id: string;
  /** The command names the row covers, dash variants included. */
  readonly names: readonly string[];
  /** As the list names the row, without its marks and bracketed notes. */
  readonly title: string;
  /** Marked ᵀ: may be run inside another command with an apostrophe ('ZOOM). */
  readonly transparent: boolean;
  readonly aliases: readonly string[];
  /** Keyboard shortcuts given in the aliases column (Ctrl+…, F-keys). */
  readonly keys: readonly string[];
  /** 1 the markup workflow (M2), 2 v1 complete, 3 should have. */
  readonly tier: number;
  /** The options or notes column, as written (inline code in backticks). */
  readonly options: string;
  readonly availability: Availability;
  /** What it does, in one line, from the ribbon's tooltip. */
  readonly description?: string;
  /** Where the ribbon has it: `Home > Draw > Line`. */
  readonly ribbon: readonly string[];
}

export interface ReferenceSection {
  readonly id: string;
  readonly title: string;
  readonly commands: readonly ReferenceCommand[];
}

export interface CommandReference {
  readonly sections: readonly ReferenceSection[];
  /** The list's "Excluded on purpose" items. */
  readonly excluded: readonly string[];
}

const KEY = /^(Ctrl\+|Shift\+|Alt\+)|^F\d+$/;
const NAME = /^-?[A-Z][A-Z0-9_]*$/;

/** A table row's cells; `\\|` is a pipe inside a cell, as GitHub's tables write it. */
const cellsOf = (line: string): string[] =>
  line
    .split(/(?<!\\)\|/)
    .slice(1, -1)
    .map((c) => c.trim().replaceAll('\\|', '|'));

/** A task, pull request or decision number: the list's references for its developers. */
const REF = String.raw`(?:#\d+|M\d+-\d+(?:\s+part\s+\d+[a-z]?)?|DEC-\d+)`;
const REFS_IN_BRACKETS = new RegExp(String.raw`\s*\((?:${REF}(?:\s*,\s*)?)+\)`, 'g');

/** The options without the bracketed references for developers ("works on tables (DEC-014)"). */
const readable = (options: string): string => options.replace(REFS_IN_BRACKETS, '');

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function availabilityOf(status: string): Availability {
  if (/^(x|✓)/.test(status)) return 'available';
  // `~`, or the word, as a few rows write it (VPORTS: "partial (M1-22 part 4): …").
  if (status.startsWith('~') || /^partial\b/i.test(status)) return 'partial';
  return 'planned';
}

function rowOf(cells: readonly string[]): ReferenceCommand {
  const [first = '', aliasCell = '', tier = '', options = '', status = ''] = cells;
  const transparent = first.includes('ᵀ');
  const title = first
    .replace(/\(.*?\)|ᵀ/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, ' / ')
    .trim();
  const names = title
    .split('/')
    .map((n) => n.trim())
    .filter((n) => NAME.test(n));
  const items = aliasCell
    .split(/[/,]/)
    .map((a) => a.trim().replace(/…$/, ''))
    .filter((a) => a !== '' && a !== '—');
  return {
    id: names[0] ?? slug(title),
    names,
    title,
    transparent,
    aliases: items.filter((a) => !KEY.test(a)),
    keys: items.filter((a) => KEY.test(a)),
    tier: Number(tier) || 3,
    options: readable(options),
    availability: availabilityOf(status),
    ribbon: [],
  };
}

/** The command tables of COMMANDS.md, section by section (`## Draw`, …). */
export function parseCommandReference(md: string): CommandReference {
  const sections: { id: string; title: string; commands: ReferenceCommand[] }[] = [];
  const excluded: string[] = [];
  let inExcluded = false;
  let section: (typeof sections)[number] | undefined;
  let inTable = false;
  for (const line of md.split('\n')) {
    const heading = /^## (.*)$/.exec(line);
    if (heading) {
      const title = heading[1]!.replace(/\s*\(M\d+\)$/, '').trim();
      inExcluded = /^Excluded on purpose/.test(title);
      section = undefined;
      inTable = false;
      if (!inExcluded) sections.push((section = { id: slug(title), title, commands: [] }));
      continue;
    }
    if (inExcluded) {
      if (line.trim() !== '') excluded.push(...line.split('·').map((s) => s.trim()));
      continue;
    }
    if (!section || !line.startsWith('|')) continue;
    const cells = cellsOf(line);
    if (cells[0] === 'Command') {
      inTable = true;
      continue;
    }
    if (!inTable || /^-+$/.test(cells[0] ?? '')) continue;
    section.commands.push(rowOf(cells));
  }
  return { sections: sections.filter((s) => s.commands.length > 0), excluded };
}

/** The command an item runs: a command, or an app window that is a command too (`app:about`). */
function commandOfItem(item: RibbonItem): string | undefined {
  if ('command' in item.run) return item.run.command;
  const app = 'action' in item.run ? /^app:([a-z]+)$/.exec(item.run.action) : null;
  return app ? app[1]!.toUpperCase() : undefined;
}

interface Placed {
  readonly item: RibbonItem;
  readonly path: string;
  /** A split button's entry running a command of its own: its path is where that command is. */
  readonly own?: boolean;
}

/**
 * Every ribbon item with its `Tab > Panel > Label` path, and the entries of a split button that run
 * another command than the button (Circle's entries are all CIRCLE: the button says where).
 */
function ribbonItems(tabs: readonly RibbonTab[]): Placed[] {
  const out: Placed[] = [];
  for (const tab of tabs)
    for (const panel of tab.panels)
      for (const item of panel.items) {
        const at = `${tab.label} > ${panel.label}`;
        out.push({ item, path: `${at} > ${item.label}` });
        for (const entry of item.menu ?? []) {
          const own = commandOfItem(entry) !== commandOfItem(item);
          out.push({ item: entry, path: `${at} > ${item.label} > ${entry.label}`, own });
        }
      }
  return out;
}

/**
 * The reference with each command's line and ribbon places: an item running the command with no
 * keywords typed for it describes it best (CIRCLE's split button before its Center, Radius entry).
 */
export function commandReference(
  md: string,
  tabs: readonly RibbonTab[],
  descriptionOf: (id: string) => string | undefined,
): CommandReference {
  const parsed = parseCommandReference(md);
  const placed = ribbonItems(tabs);
  const byCommand = new Map<string, Placed[]>();
  for (const p of placed) {
    const name = commandOfItem(p.item);
    if (name === undefined) continue;
    byCommand.set(name, [...(byCommand.get(name) ?? []), p]);
  }
  const plain = (p: Placed) => !('keys' in p.item.run && p.item.run.keys?.length);
  return {
    excluded: parsed.excluded,
    sections: parsed.sections.map((s) => ({
      ...s,
      commands: s.commands.map((c) => {
        const at = c.names.flatMap((n) => byCommand.get(n) ?? []);
        const ordered = [...at.filter(plain), ...at.filter((p) => !plain(p))];
        const description = ordered.map((p) => descriptionOf(p.item.id)).find(Boolean);
        const ribbon = [...new Set(at.filter((p) => p.own !== false).map((p) => p.path))];
        return description ? { ...c, description, ribbon } : { ...c, ribbon };
      }),
    })),
  };
}

/** The reference's row for a command name or alias, case aside; a dash form's (-LAYER) its own. */
export function findCommand(
  reference: CommandReference,
  name: string,
): ReferenceCommand | undefined {
  const n = name.trim().toUpperCase();
  const all = reference.sections.flatMap((s) => s.commands);
  const found = all.find((c) => c.names.includes(n)) ?? all.find((c) => c.aliases.includes(n));
  return found ?? (n.startsWith('-') ? findCommand(reference, n.slice(1)) : undefined);
}

/** Where the help lives: the app's own pages, so they open offline as the app does. */
export const HELP_PATH = '/help/';

/**
 * The browser tab the help opens in (M10-17): one, named, so F1 again shows its new topic there,
 * as AutoCAD's help window does. Opened without window features, so it is a tab and not a pop-up
 * window.
 */
export const HELP_TARGET = 'triya-help';

/**
 * The help for `command` (the command running when F1 or 'HELP was pressed): its topic in the
 * command reference, which the help page finds by any name or alias of the row (`topicOf`), or the
 * help's first page for none and for HELP itself. The app builds it without the reference, which
 * only the help page loads.
 */
export function helpUrl(command?: string): string {
  if (command === undefined || command === '' || command.toUpperCase() === 'HELP') return HELP_PATH;
  return `${HELP_PATH}#commands/${encodeURIComponent(command.toUpperCase())}`;
}

/** The row a topic names: its anchor (`DIMCONSTRAINT` for DCLINEAR), or undefined for none. */
export function topicOf(reference: CommandReference, command: string): string | undefined {
  return findCommand(reference, command)?.id;
}
