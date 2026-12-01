// M10-20: what a right-click on the drawing does, as SHORTCUTMENU says (AutoCAD 2024 Help,
// "SHORTCUTMENU (System Variable)"): the Default menu at `Command:` with nothing selected, the
// Edit menu with a selection, the Command menu in a command; or Enter where its bit is off.
import { describe, expect, it } from 'vitest';
import type { Prompt } from '@triya/engine';
import {
  SHORTCUTMENU_INITIAL,
  commandModeOf,
  recentInput,
  rightClick,
  withBit,
  withCommandMode,
  type CanvasMenuItem,
  type RightClickContext,
} from '../src/canvas-menus';

const LINE_NEXT: Prompt = { kind: 'point', message: 'Specify next point', options: ['Undo'] };
const LINE_FIRST: Prompt = { kind: 'point', message: 'Specify first point' };

const ctx = (o: Partial<RightClickContext> = {}): RightClickContext => ({
  shortcutMenu: SHORTCUTMENU_INITIAL,
  prompt: undefined,
  atCommand: true,
  selected: 0,
  repeat: 'LINE',
  recent: [],
  isCommand: (t) => ['L', 'LINE', 'C', 'CIRCLE', 'MOVE'].includes(t.toUpperCase()),
  ...o,
});

const labels = (items: readonly CanvasMenuItem[]) => items.map((i) => i.label);
const item = (items: readonly CanvasMenuItem[], label: string) => {
  const found = items.find((i) => i.label === label);
  if (!found) throw new Error(`no ${label} in ${labels(items).join(', ')}`);
  return found;
};

describe('rightClick', () => {
  it('starts at 11, the Default and Edit menus and the Command menu where options are', () => {
    expect(SHORTCUTMENU_INITIAL).toBe(11);
  });

  it('shows the Default menu at `Command:` with nothing selected', () => {
    const r = rightClick(ctx());
    expect(r.kind).toBe('menu');
    if (r.kind !== 'menu') return;
    expect(r.title).toBe('Default shortcut menu');
    expect(labels(r.items)).toEqual([
      'Repeat LINE',
      'Recent Input',
      'Clipboard',
      'Undo',
      'Redo',
      'Pan',
      'Zoom',
      'Quick Select...',
      'Find...',
      'Options...',
    ]);
    expect(item(r.items, 'Repeat LINE').action).toEqual({ kind: 'enter' });
    expect(item(r.items, 'Undo').action).toEqual({ kind: 'invoke', name: 'U' });
    expect(item(r.items, 'Zoom').action).toEqual({ kind: 'invoke', name: 'ZOOM', enter: true });
    expect(item(r.items, 'Options...').action).toEqual({ kind: 'invoke', name: 'OPTIONS' });
  });

  it('leaves Repeat out before any command ran, and greys an empty Recent Input', () => {
    const r = rightClick(ctx({ repeat: undefined }));
    if (r.kind !== 'menu') throw new Error(r.kind);
    expect(labels(r.items)[0]).toBe('Recent Input');
    expect(item(r.items, 'Recent Input').disabled).toBe(true);
    expect(item(r.items, 'Recent Input').submenu).toBe(true);
    expect(item(r.items, 'Clipboard').submenu).toBe(true);
  });

  it("greys Cut and Copy in the Default menu's Clipboard, with nothing to take", () => {
    const r = rightClick(ctx());
    if (r.kind !== 'menu') throw new Error(r.kind);
    const clip = item(r.items, 'Clipboard').action;
    if (clip.kind !== 'submenu') throw new Error(clip.kind);
    expect(clip.title).toBe('Clipboard');
    expect(
      clip.items.map((i) => [
        i.label,
        i.disabled === true,
        i.action.kind === 'invoke' && i.action.name,
      ]),
    ).toEqual([
      ['Cut', true, 'CUTCLIP'],
      ['Copy', true, 'COPYCLIP'],
      ['Copy with Base Point', true, 'COPYBASE'],
      ['Paste', false, 'PASTECLIP'],
      ['Paste as Block', false, 'PASTEBLOCK'],
      ['Paste to Original Coordinates', false, 'PASTEORIG'],
    ]);
  });

  it('shows the Edit menu with a selection', () => {
    const r = rightClick(ctx({ selected: 2 }));
    if (r.kind !== 'menu') throw new Error(r.kind);
    expect(r.title).toBe('Edit shortcut menu');
    expect(labels(r.items)).toEqual([
      'Repeat LINE',
      'Recent Input',
      'Clipboard',
      'Erase',
      'Move',
      'Copy Selection',
      'Scale',
      'Rotate',
      'Deselect All',
      'Quick Select...',
      'Find...',
      'Properties',
    ]);
    expect(item(r.items, 'Copy Selection').action).toEqual({ kind: 'invoke', name: 'COPY' });
    expect(item(r.items, 'Deselect All').action).toEqual({ kind: 'cancel' });
    expect(item(r.items, 'Properties').action).toEqual({ kind: 'invoke', name: 'PROPERTIES' });
    const clip = item(r.items, 'Clipboard').action;
    if (clip.kind !== 'submenu') throw new Error(clip.kind);
    expect(clip.items.some((i) => i.disabled)).toBe(false);
  });

  it("shows the Command menu in a command with options: Enter, Cancel, the prompt's options", () => {
    const r = rightClick(ctx({ atCommand: false, prompt: LINE_NEXT }));
    if (r.kind !== 'menu') throw new Error(r.kind);
    expect(r.title).toBe('Command shortcut menu');
    expect(labels(r.items)).toEqual([
      'Enter',
      'Cancel',
      'Recent Input',
      'Undo',
      'Snap Overrides',
      'Pan',
      'Zoom',
    ]);
    expect(item(r.items, 'Enter').action).toEqual({ kind: 'enter' });
    expect(item(r.items, 'Cancel').action).toEqual({ kind: 'cancel' });
    expect(item(r.items, 'Undo').action).toEqual({ kind: 'keyword', keyword: 'Undo' });
    expect(item(r.items, 'Undo').separatorBefore).toBe(true);
    expect(item(r.items, 'Snap Overrides').action).toEqual({ kind: 'snap' });
    // In a command, Pan and Zoom run transparently (`invoke` takes them so).
    expect(item(r.items, 'Pan').action).toEqual({ kind: 'invoke', name: 'PAN' });
  });

  it('offers Snap Overrides at a point prompt only', () => {
    const select: Prompt = { kind: 'selection', message: 'Select objects' } as Prompt;
    const r = rightClick(ctx({ atCommand: false, prompt: select, shortcutMenu: 4 }));
    if (r.kind !== 'menu') throw new Error(r.kind);
    expect(labels(r.items)).not.toContain('Snap Overrides');
  });

  it('is Enter in a command without options at 11, the menu at 4 (always)', () => {
    expect(rightClick(ctx({ atCommand: false, prompt: LINE_FIRST }))).toEqual({ kind: 'enter' });
    const always = rightClick(ctx({ atCommand: false, prompt: LINE_FIRST, shortcutMenu: 4 }));
    expect(always.kind).toBe('menu');
  });

  it('is Enter everywhere at 0: it repeats the last command at `Command:`', () => {
    const off = (o: Partial<RightClickContext>) => rightClick(ctx({ shortcutMenu: 0, ...o }));
    expect(off({})).toEqual({ kind: 'enter' });
    expect(off({ selected: 1 })).toEqual({ kind: 'enter' });
    expect(off({ atCommand: false, prompt: LINE_NEXT })).toEqual({ kind: 'enter' });
  });

  it('follows each bit on its own', () => {
    expect(rightClick(ctx({ shortcutMenu: 2 })).kind).toBe('enter');
    expect(rightClick(ctx({ shortcutMenu: 2, selected: 1 })).kind).toBe('menu');
    expect(rightClick(ctx({ shortcutMenu: 1, selected: 1 })).kind).toBe('enter');
    expect(rightClick(ctx({ shortcutMenu: 3, atCommand: false, prompt: LINE_NEXT })).kind).toBe(
      'enter',
    );
  });

  it('does nothing while a command waits on a dialog', () => {
    expect(rightClick(ctx({ atCommand: false, prompt: undefined }))).toEqual({ kind: 'none' });
  });
});

describe('recentInput', () => {
  const recent = ['L', '10,10', 'CIRCLE', '@5<0', '10,10', 'move', 'L'];
  const isCommand = ctx().isCommand;

  it('lists the commands typed at `Command:`, newest first, once each', () => {
    expect(recentInput(recent, true, isCommand)).toEqual(['L', 'move', 'CIRCLE']);
  });

  it('lists the values typed in a command, newest first, once each', () => {
    expect(recentInput(recent, false, isCommand)).toEqual(['10,10', '@5<0']);
  });

  it('keeps the last ten', () => {
    const many = Array.from({ length: 15 }, (_, i) => `${i},0`);
    expect(recentInput(many, false, isCommand)).toHaveLength(10);
    expect(recentInput(many, false, isCommand)[0]).toBe('14,0');
  });

  it('becomes the Recent Input submenu, each item typed as entered', () => {
    const r = rightClick(ctx({ recent }));
    if (r.kind !== 'menu') throw new Error(r.kind);
    const sub = item(r.items, 'Recent Input').action;
    if (sub.kind !== 'submenu') throw new Error(sub.kind);
    expect(sub.items.map((i) => [i.label, i.action])).toEqual([
      ['L', { kind: 'submit', text: 'L' }],
      ['move', { kind: 'submit', text: 'move' }],
      ['CIRCLE', { kind: 'submit', text: 'CIRCLE' }],
    ]);
  });
});

describe('Right-Click Customization', () => {
  it('reads Command Mode from SHORTCUTMENU, 4 before 8', () => {
    expect(commandModeOf(11)).toBe('options');
    expect(commandModeOf(15)).toBe('always');
    expect(commandModeOf(4)).toBe('always');
    expect(commandModeOf(3)).toBe('enter');
  });

  it('sets Command Mode keeping the other bits', () => {
    expect(withCommandMode(11, 'always')).toBe(7);
    expect(withCommandMode(15, 'enter')).toBe(3);
    expect(withCommandMode(16 + 3, 'options')).toBe(27);
  });

  it('sets a bit on and off', () => {
    expect(withBit(11, 1, false)).toBe(10);
    expect(withBit(10, 16, true)).toBe(26);
  });
});
