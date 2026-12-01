// M10-18: AutoCAD's Delete key erases the objects selected at `Command:` (noun-verb, PICKFIRST),
// as ERASE does. Backspace does the same where nothing is typed, for Mac keyboards, whose
// Delete key sends Backspace (owner, 2026-12-01). Keys typed into a field keep their meaning.
import { describe, expect, it } from 'vitest';
import { erasesSelection, type EraseKeyState } from '../src/delete-key';

const key = (
  k: string,
  mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {},
) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

/** At `Command:` with one object selected and nothing typed. */
const at: EraseKeyState = { idle: true, empty: true, selected: 1 };

describe('erasesSelection', () => {
  it('Delete and Backspace erase what is selected at Command:', () => {
    expect(erasesSelection(key('Delete'), at)).toBe(true);
    expect(erasesSelection(key('Backspace'), at)).toBe(true);
  });

  it('does nothing with nothing selected, as AutoCAD', () => {
    expect(erasesSelection(key('Delete'), { ...at, selected: 0 })).toBe(false);
    expect(erasesSelection(key('Backspace'), { ...at, selected: 0 })).toBe(false);
  });

  it('leaves the keys to a field with text in it, or any other text field', () => {
    expect(erasesSelection(key('Delete'), { ...at, empty: false })).toBe(false);
    expect(erasesSelection(key('Backspace'), { ...at, empty: false })).toBe(false);
  });

  it('acts only at Command:, not while a command prompts or reads typed input', () => {
    expect(erasesSelection(key('Delete'), { ...at, idle: false })).toBe(false);
    expect(erasesSelection(key('Backspace'), { ...at, idle: false })).toBe(false);
  });

  it('leaves chords and other keys alone', () => {
    for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const) {
      expect(erasesSelection(key('Delete', { [mod]: true }), at)).toBe(false);
      expect(erasesSelection(key('Backspace', { [mod]: true }), at)).toBe(false);
    }
    expect(erasesSelection(key('e'), at)).toBe(false);
    expect(erasesSelection(key('Escape'), at)).toBe(false);
  });
});
