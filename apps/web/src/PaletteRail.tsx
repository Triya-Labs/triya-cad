// The Palettes rail (M7-03, UI_SPEC.md §4): a button for each palette down the palette dock's
// outer edge, showing the palette or closing it. M10-26: a short window (1366 × 768) is shorter
// than the ten buttons, so the rail shows the first ones that fit and ends in a More Palettes
// button (») whose menu lists the rest, as the ribbon's More Panels (M10-25); the rail never
// scrolls a button out of sight. The buttons that do not fit stay in the page, out of the flow
// and unseen, so that their heights are known when the window grows again.
// M11-15 (H-002, PRD FR-Z4 "on open"): the Health button counts the drawing's health problems,
// their kinds in its description, so a drawing's problems show without opening the palette.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { PALETTES, type PaletteName } from './palette-stack';
import { railFit } from './palette-rail';
import { problemsText, type HealthProblem } from './health-state';

export function PaletteRail({
  navRef,
  shown,
  side,
  problems,
  onToggle,
}: {
  /** The rail's element: the dock moves the focus to its buttons. */
  navRef: RefObject<HTMLElement | null>;
  /** The palette the stack shows, if any. */
  shown: PaletteName | undefined;
  /** The dock's edge the rail is on: the menu opens towards the drawing area. */
  side: 'left' | 'right';
  /** The drawing's health problems: their count shows on the Health button. */
  problems?: readonly HealthProblem[] | undefined;
  onToggle: (p: PaletteName) => void;
}) {
  const problemCount = problems?.length ?? 0;
  const [fit, setFit] = useState(PALETTES.length);
  const [menu, setMenu] = useState<{ x: number; bottom: number } | undefined>();
  const more = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const overflow = PALETTES.slice(fit);

  // Measured before paint, and again whenever the rail or a button changes size (a resized
  // window, a font that loads late).
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const measure = () => {
      const buttons = [...nav.querySelectorAll<HTMLElement>('button[data-palette]')];
      const heights = buttons.map((b) => b.getBoundingClientRect().height);
      const moreHeight = more.current?.getBoundingClientRect().height ?? 0;
      setFit(railFit(heights, nav.clientHeight, moreHeight));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    for (const b of nav.querySelectorAll('button')) observer.observe(b);
    return () => observer.disconnect();
  }, [navRef]);

  // The menu goes when nothing is under More any more.
  useEffect(() => {
    if (overflow.length === 0) setMenu(undefined);
  }, [overflow.length]);

  // A press outside the menu and its button closes it.
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (list.current?.contains(t) || more.current?.contains(t)) return;
      setMenu(undefined);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [menu]);

  // The menu opens on the palette shown, or its first item.
  useEffect(() => {
    if (!menu) return;
    const l = list.current;
    (
      l?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      l?.querySelector<HTMLElement>('[role="menuitemcheckbox"]')
    )?.focus();
  }, [menu]);

  const open = () => {
    const r = more.current?.getBoundingClientRect();
    if (!r) return;
    // Beside the button, towards the drawing area, its bottom level with the button's.
    setMenu({
      x: side === 'right' ? window.innerWidth - r.left + 2 : r.right + 2,
      bottom: Math.max(4, window.innerHeight - r.bottom),
    });
  };

  const close = (refocus: boolean) => {
    setMenu(undefined);
    if (refocus) more.current?.focus();
  };

  const menuKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to =
      e.key === 'ArrowDown'
        ? (at + 1) % items.length
        : e.key === 'ArrowUp'
          ? (at - 1 + items.length) % items.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : undefined;
    if (to !== undefined) {
      e.preventDefault();
      items[to]?.focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      e.stopPropagation();
      close(e.key === 'Escape');
    }
  };

  return (
    <>
      <nav ref={navRef} className="palette-rail" aria-label="Palettes">
        {PALETTES.map(({ name, title }, i) => (
          <button
            key={name}
            type="button"
            data-palette={name}
            data-overflow={i >= fit || undefined}
            aria-expanded={shown === name}
            {...(name === 'health' &&
              problemCount > 0 && {
                title: `Health: ${problemsText(problems!)}`,
                'data-problems': problemCount,
              })}
            onClick={() => onToggle(name)}
          >
            {title}
            {name === 'health' && problemCount > 0 && (
              // Only the count in the name: the kinds are in the description, so a button named
              // after one of them ("References") is not matched by this one too.
              <span
                className="palette-rail-count"
                aria-label={`${problemCount} ${problemCount === 1 ? 'problem' : 'problems'}`}
              >
                {problemCount}
              </span>
            )}
          </button>
        ))}
        <button
          ref={more}
          type="button"
          className="palette-rail-more"
          data-overflow={overflow.length === 0 || undefined}
          data-active={overflow.some((p) => p.name === shown) || undefined}
          aria-label="More Palettes"
          title="More Palettes"
          aria-haspopup="menu"
          aria-expanded={menu !== undefined}
          onClick={() => (menu ? close(false) : open())}
        >
          »
        </button>
      </nav>
      {menu && (
        <div
          ref={list}
          className="palette-menu palette-rail-menu"
          role="menu"
          aria-label="More Palettes"
          style={{
            [side === 'right' ? 'right' : 'left']: `${menu.x}px`,
            bottom: `${menu.bottom}px`,
          }}
          onKeyDown={menuKey}
        >
          {overflow.map(({ name, title }) => (
            <button
              key={name}
              type="button"
              role="menuitemcheckbox"
              aria-checked={shown === name}
              tabIndex={-1}
              onClick={() => {
                close(false);
                onToggle(name);
              }}
            >
              {title}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
