// M10-18: AutoCAD's Delete key erases the objects selected at `Command:` (noun-verb with
// PICKFIRST), as ERASE does, in one undo step. Backspace does the same while nothing is typed, for Mac keyboards, whose Delete
// key sends Backspace (owner, 2026-12-01). Keys typed into a field keep their editing meaning.

/** The key pressed, as a KeyboardEvent has it. */
export interface EraseKey {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
}

/** Where the key is pressed. */
export interface EraseKeyState {
  /** At `Command:`, with every input sent read: no command prompts. */
  readonly idle: boolean;
  /** Nothing typed: the command line is empty with the focus, or no text field has it. */
  readonly empty: boolean;
  /** The objects and dimensional constraints selected. */
  readonly selected: number;
}

/** Whether `e` erases the selection (runs ERASE on it). */
export function erasesSelection(e: EraseKey, at: EraseKeyState): boolean {
  if (e.key !== 'Delete' && e.key !== 'Backspace') return false;
  // A chord is another key: Shift+Delete, Ctrl+Backspace and Alt+Backspace edit text elsewhere.
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
  // With nothing selected AutoCAD's Delete does nothing, rather than ask "Select objects".
  return at.idle && at.empty && at.selected > 0;
}
