// Roving focus (M11-17, I-012; WAI-ARIA Authoring Practices, "Toolbar" and "Developing a
// Keyboard Interface: Managing Focus Within Components Using a Roving tabindex"): a group of
// controls is one Tab stop, and the arrow keys move along it. The ribbon makes each panel such a
// group and the navigation bar is one: the ribbon was 60 Tab stops between the title bar and the
// drawing, so a keyboard user Tabbed through every button to reach the canvas.
//
// It works on the DOM the group renders, after React has rendered it: the controls carry no
// tabIndex of their own, so React never sets one back. The stop is the control focused last in the
// group (a click or an arrow key), else the first.

/** The keys that move along a group, by its orientation. */
const KEYS = {
  horizontal: { next: 'ArrowRight', previous: 'ArrowLeft' },
  vertical: { next: 'ArrowDown', previous: 'ArrowUp' },
} as const;

export type RovingOrientation = keyof typeof KEYS;

/** Marks the group's Tab stop between renders. */
const STOP = 'data-roving-stop';

/** The group's controls a keyboard can reach, in document order. */
export function rovingControls(group: HTMLElement): HTMLElement[] {
  return [
    ...group.querySelectorAll<HTMLElement>('button, select, input, [role="combobox"]'),
  ].filter(
    (c) =>
      !(c as HTMLButtonElement).disabled &&
      !c.hidden &&
      // A drop-down's list or a menu opened from the group keeps its own keys and Tab stops.
      c.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-roving-skip]') === null,
  );
}

/**
 * Makes `group` one Tab stop: its stop (the one marked, else the first control) takes tabindex 0,
 * every other control -1. Call it after each render of the group.
 */
export function rove(group: HTMLElement): void {
  const controls = rovingControls(group);
  const stop = controls.find((c) => c.hasAttribute(STOP)) ?? controls[0];
  for (const c of controls) {
    if (c === stop) {
      c.tabIndex = 0;
      c.setAttribute(STOP, '');
    } else {
      c.tabIndex = -1;
      c.removeAttribute(STOP);
    }
  }
}

/** The control focused becomes its group's Tab stop (a `focusin` inside the group). */
export function roveTo(group: HTMLElement, target: EventTarget | null): void {
  const controls = rovingControls(group);
  if (!(target instanceof HTMLElement) || !controls.includes(target)) return;
  for (const c of controls) {
    c.tabIndex = c === target ? 0 : -1;
    if (c === target) c.setAttribute(STOP, '');
    else c.removeAttribute(STOP);
  }
}

/**
 * The arrow keys, Home and End along `group`: true when the key moved the focus (the caller
 * prevents its default). A field keeps its own arrow keys.
 */
export function roveKey(
  group: HTMLElement,
  e: { readonly key: string; readonly target: EventTarget | null },
  orientation: RovingOrientation,
): boolean {
  const t = e.target;
  if (!(t instanceof HTMLElement) || t.closest('input, select, textarea, [role="combobox"]'))
    return false;
  const controls = rovingControls(group);
  const at = controls.indexOf(t);
  if (at < 0) return false;
  const keys = KEYS[orientation];
  const to =
    e.key === keys.next
      ? (at + 1) % controls.length
      : e.key === keys.previous
        ? (at - 1 + controls.length) % controls.length
        : e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? controls.length - 1
            : undefined;
  if (to === undefined) return false;
  const next = controls[to]!;
  roveTo(group, next);
  next.focus();
  return true;
}
