// The help's keyboard card (M10-04): the keyboard map's default keys (`KEY_ACTIONS`, AutoCAD's
// acad.cuix Shortcut Keys and Temporary Overrides) by group, as the Keyboard Shortcuts dialog lists
// them, and the aliases of the markup workflow's commands (COMMANDS.md's Tier 1), the two things
// AutoCAD's printed keyboard reference holds. The card shows the defaults: the drafter's own keys
// are in Keyboard Shortcuts and their aliases in Edit Aliases.
import type { Chord, KeyAction } from '../keymap';
import type { CommandReference } from './reference';

export interface CardKey {
  readonly key: Chord;
  /** A key a browser tab keeps for itself: it reaches Triya in the installed app (†). */
  readonly browser: boolean;
}

export interface CardRow {
  readonly label: string;
  readonly keys: readonly CardKey[];
  /** Acts while held (a temporary override). */
  readonly hold: boolean;
}

export interface CardGroup {
  readonly group: KeyAction['group'];
  readonly rows: readonly CardRow[];
}

const ORDER: readonly KeyAction['group'][] = [
  'File',
  'Edit',
  'View',
  'Drafting',
  'Temporary Override',
  'Command',
];

export function keyboardCard(
  actions: readonly KeyAction[],
  browserKeys: ReadonlySet<Chord>,
): CardGroup[] {
  return ORDER.map((group) => ({
    group,
    rows: actions
      .filter((a) => a.group === group && a.keys.length > 0)
      .map((a) => ({
        label: a.label,
        keys: a.keys.map((key) => ({ key, browser: browserKeys.has(key) })),
        hold: a.hold === true,
      })),
  })).filter((g) => g.rows.length > 0);
}

export interface AliasRow {
  readonly command: string;
  readonly aliases: readonly string[];
}

/**
 * The markup workflow's commands (COMMANDS.md's Tier 1) that have aliases, in the reference's
 * order: each row's first name with every alias.
 */
export function aliasCard(reference: CommandReference): AliasRow[] {
  return reference.sections
    .flatMap((s) => s.commands)
    .filter(
      (c) =>
        c.tier === 1 && c.availability !== 'planned' && c.names.length > 0 && c.aliases.length > 0,
    )
    .map((c) => ({ command: c.names[0]!, aliases: c.aliases }));
}
