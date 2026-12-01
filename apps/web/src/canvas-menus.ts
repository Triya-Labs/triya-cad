// AutoCAD's shortcut menus on the drawing (M10-20; AutoCAD 2024 Help, "Shortcut Menus" and
// "SHORTCUTMENU (System Variable)"): a right-click at `Command:` with nothing selected shows the
// Default menu, with objects selected the Edit menu, in a command the Command menu. SHORTCUTMENU,
// a per-user bitcode (Options > User Preferences > Right-click Customization), turns each one off,
// and a right-click is then Enter, which at `Command:` repeats the last command, as AutoCAD's
// "Repeat Last Command" and "ENTER" choices are. The menus a prompt has of its own (the grip
// modes', a table cell's) and a constraint bar's come first; Shift+right-click is the object snap
// menu. Nothing here reaches the DOM: App decides what each action runs.
import type { Prompt, ShortcutMenuItem } from '@triya/engine';

/** SHORTCUTMENU's bits: 1 the Default menu, 2 the Edit menu, 4 the Command menu always, 8 the
 * Command menu where the prompt has options, 16 time-sensitive right-click. */
export const SHORTCUTMENU_DEFAULT = 1;
export const SHORTCUTMENU_EDIT = 2;
export const SHORTCUTMENU_COMMAND = 4;
export const SHORTCUTMENU_OPTIONS = 8;
export const SHORTCUTMENU_TIMED = 16;
/** AutoCAD 2024's initial value: the Default, Edit and (with options) Command menus. */
export const SHORTCUTMENU_INITIAL = SHORTCUTMENU_DEFAULT | SHORTCUTMENU_EDIT | SHORTCUTMENU_OPTIONS;
/** A right-click held at least this long shows the menu with time-sensitive right-click on;
 * a quicker one is Enter (AutoCAD's SHORTCUTMENUDURATION, initially 250 ms). */
export const SHORTCUTMENU_DURATION_MS = 250;

/** Right-Click Customization's Command Mode (`RightClickDialog`). */
export type CommandMode = 'enter' | 'always' | 'options';

/** Command Mode's choice in a SHORTCUTMENU value: 4 wins over 8, as AutoCAD reads them. */
export function commandModeOf(value: number): CommandMode {
  if (value & SHORTCUTMENU_COMMAND) return 'always';
  return value & SHORTCUTMENU_OPTIONS ? 'options' : 'enter';
}

/** `value` with Command Mode set to `mode`. */
export function withCommandMode(value: number, mode: CommandMode): number {
  const rest = value & ~(SHORTCUTMENU_COMMAND | SHORTCUTMENU_OPTIONS);
  if (mode === 'always') return rest | SHORTCUTMENU_COMMAND;
  return mode === 'options' ? rest | SHORTCUTMENU_OPTIONS : rest;
}

/** `value` with `bit` on or off. */
export const withBit = (value: number, bit: number, on: boolean): number =>
  on ? value | bit : value & ~bit;

/** What a menu item does. */
export type CanvasMenuAction =
  /** Enter, as typed: ends the input, or repeats the last command at `Command:`. */
  | { readonly kind: 'enter' }
  /** Esc: cancels the command, or deselects at `Command:`. */
  | { readonly kind: 'cancel' }
  /**
   * A command, as picked from the ribbon: transparently in a command where it may run so (PAN,
   * ZOOM); `enter` answers its first prompt with Enter (ZOOM's `<real time>`).
   */
  | { readonly kind: 'invoke'; readonly name: string; readonly enter?: true }
  /** One of the prompt's options, as clicked on the command line. */
  | { readonly kind: 'keyword'; readonly keyword: string }
  /** Recent Input: typed again as it was entered. */
  | { readonly kind: 'submit'; readonly text: string }
  /** The object snap menu at the same place (Snap Overrides). */
  | { readonly kind: 'snap' }
  /** A submenu, shown in the menu's place (Recent Input, Clipboard). */
  | {
      readonly kind: 'submenu';
      readonly title: string;
      readonly items: readonly CanvasMenuItem[];
    };

export interface CanvasMenuItem extends ShortcutMenuItem {
  readonly action: CanvasMenuAction;
  /** It opens a submenu (shown with an arrow, `aria-haspopup`). */
  readonly submenu?: true;
}

export interface RightClickContext {
  /** SHORTCUTMENU. */
  readonly shortcutMenu: number;
  /** The prompt a command waits at; undefined at `Command:` and while it waits on a dialog. */
  readonly prompt: Prompt | undefined;
  readonly atCommand: boolean;
  /** Objects (and constraints) selected at `Command:`. */
  readonly selected: number;
  /** What Enter at `Command:` repeats ("LINE"), if anything. */
  readonly repeat: string | undefined;
  /** Typed input, oldest first (the command line's Up/Down list). */
  readonly recent: readonly string[];
  /** Whether typed text names a command (or its alias). */
  readonly isCommand: (text: string) => boolean;
}

export type RightClick =
  | { readonly kind: 'menu'; readonly title: string; readonly items: readonly CanvasMenuItem[] }
  | { readonly kind: 'enter' }
  | { readonly kind: 'none' };

const RECENT_MAX = 10;

/**
 * Recent Input: at `Command:` the commands typed, in a command the values typed (points,
 * distances, options), newest first, each once, the last ten.
 */
export function recentInput(
  recent: readonly string[],
  atCommand: boolean,
  isCommand: (text: string) => boolean,
): string[] {
  const out: string[] = [];
  for (let i = recent.length - 1; i >= 0 && out.length < RECENT_MAX; i--) {
    const t = recent[i]!;
    if (isCommand(t) === atCommand && !out.includes(t)) out.push(t);
  }
  return out;
}

const invoke = (
  label: string,
  name: string,
  more: Partial<CanvasMenuItem> = {},
): CanvasMenuItem => ({
  label,
  action: { kind: 'invoke', name },
  ...more,
});

function recentItem(c: RightClickContext): CanvasMenuItem {
  const items = recentInput(c.recent, c.atCommand, c.isCommand).map((text): CanvasMenuItem => ({
    label: text,
    action: { kind: 'submit', text },
  }));
  return {
    label: 'Recent Input',
    submenu: true,
    action: { kind: 'submenu', title: 'Recent Input', items },
    ...(items.length === 0 && { disabled: true }),
  };
}

/** Clipboard: Cut and the Copies greyed with nothing selected, as AutoCAD's are. */
function clipboardItem(selected: boolean): CanvasMenuItem {
  const none = selected ? {} : { disabled: true as const };
  const items = [
    invoke('Cut', 'CUTCLIP', none),
    invoke('Copy', 'COPYCLIP', none),
    invoke('Copy with Base Point', 'COPYBASE', none),
    invoke('Paste', 'PASTECLIP'),
    invoke('Paste as Block', 'PASTEBLOCK'),
    invoke('Paste to Original Coordinates', 'PASTEORIG'),
  ];
  return {
    label: 'Clipboard',
    separatorBefore: true,
    submenu: true,
    action: { kind: 'submenu', title: 'Clipboard', items },
  };
}

const ZOOM: CanvasMenuAction = { kind: 'invoke', name: 'ZOOM', enter: true };

/** The Default menu (nothing selected) or the Edit menu (a selection), at `Command:`. */
function idleMenu(c: RightClickContext, edit: boolean): RightClick {
  const head: CanvasMenuItem[] = [
    ...(c.repeat ? [{ label: `Repeat ${c.repeat}`, action: { kind: 'enter' } } as const] : []),
    recentItem(c),
    clipboardItem(edit),
  ];
  const find: CanvasMenuItem[] = [
    invoke('Quick Select...', 'QSELECT', { separatorBefore: true }),
    invoke('Find...', 'FIND'),
  ];
  if (!edit) {
    return {
      kind: 'menu',
      title: 'Default shortcut menu',
      items: [
        ...head,
        invoke('Undo', 'U', { separatorBefore: true }),
        invoke('Redo', 'REDO'),
        invoke('Pan', 'PAN', { separatorBefore: true }),
        { label: 'Zoom', action: ZOOM },
        ...find,
        invoke('Options...', 'OPTIONS', { separatorBefore: true }),
      ],
    };
  }
  return {
    kind: 'menu',
    title: 'Edit shortcut menu',
    items: [
      ...head,
      invoke('Erase', 'ERASE', { separatorBefore: true }),
      invoke('Move', 'MOVE'),
      invoke('Copy Selection', 'COPY'),
      invoke('Scale', 'SCALE'),
      invoke('Rotate', 'ROTATE'),
      { label: 'Deselect All', separatorBefore: true, action: { kind: 'cancel' } },
      ...find,
      invoke('Properties', 'PROPERTIES', { separatorBefore: true }),
    ],
  };
}

/** Prompts a picked point answers, where an object snap override applies. */
const takesPoint = (p: Prompt) => p.kind === 'point' || p.kind === 'distance' || p.kind === 'angle';

/** The Command menu: Enter, Cancel, Recent Input, the prompt's options, Snap Overrides, Pan, Zoom. */
function commandMenu(c: RightClickContext, prompt: Prompt): RightClick {
  const options = (prompt.options ?? []).map((keyword, i): CanvasMenuItem => ({
    label: keyword,
    action: { kind: 'keyword', keyword },
    ...(i === 0 && { separatorBefore: true }),
  }));
  return {
    kind: 'menu',
    title: 'Command shortcut menu',
    items: [
      { label: 'Enter', action: { kind: 'enter' } },
      { label: 'Cancel', action: { kind: 'cancel' } },
      recentItem(c),
      ...options,
      ...(takesPoint(prompt)
        ? [{ label: 'Snap Overrides', separatorBefore: true, action: { kind: 'snap' } } as const]
        : []),
      invoke('Pan', 'PAN', { separatorBefore: true }),
      { label: 'Zoom', action: ZOOM },
    ],
  };
}

/** What a plain right-click on the drawing does, its prompt's own menu aside. */
export function rightClick(c: RightClickContext): RightClick {
  const on = (bit: number) => (c.shortcutMenu & bit) !== 0;
  if (c.atCommand) {
    const edit = c.selected > 0;
    return on(edit ? SHORTCUTMENU_EDIT : SHORTCUTMENU_DEFAULT)
      ? idleMenu(c, edit)
      : { kind: 'enter' };
  }
  // A command waits on a dialog of the app's: the dialog has the keyboard.
  if (!c.prompt) return { kind: 'none' };
  const menu =
    on(SHORTCUTMENU_COMMAND) || (on(SHORTCUTMENU_OPTIONS) && (c.prompt.options?.length ?? 0) > 0);
  return menu ? commandMenu(c, c.prompt) : { kind: 'enter' };
}
