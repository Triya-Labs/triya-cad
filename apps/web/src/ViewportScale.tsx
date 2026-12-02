// M11-06 (A-003, PRD FR-L3): the status bar's Viewport Scale list and Lock/Unlock Viewport
// button on a layout, after VPMAX, as AutoCAD 2024's status bar has them (UI_SPEC.md §8). They
// show the viewport made current (MSPACE), or with none the viewports selected in paper space,
// and are not shown while there is neither. The list is the drawing's scale list (AutoCAD's
// default one when it has none) with the viewport's scale checked, then Custom..., which opens
// the Edit Drawing Scales dialog as the annotation scale list's does; a scale picked is set as
// the Properties palette's Standard scale sets it, one undo step. A display-locked viewport's
// list is unavailable, as AutoCAD greys it: the lock button (Fluent's padlock, closed while
// locked) unlocks it first.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { ViewportScaleStatus } from '@triya/engine';
import { ScaleMenu } from './AnnotationScale';
import { inLayout, type OpenDocument } from './documents';
import { engines } from './engine/registry';
import { Icon } from './ribbon/Icon';

/** Each drawing's last `viewport-scale` output, filed by App.tsx while the status bar asks. */
class ViewportScaleStore {
  readonly #byDoc = new Map<number, ViewportScaleStatus | null>();
  readonly #listeners = new Set<() => void>();

  set(doc: number, status: ViewportScaleStatus | null): void {
    this.#byDoc.set(doc, status);
    for (const l of this.#listeners) l();
  }

  get = (doc: number): ViewportScaleStatus | null => this.#byDoc.get(doc) ?? null;

  forget(doc: number): void {
    if (this.#byDoc.delete(doc)) for (const l of this.#listeners) l();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
}

export const viewportScales = new ViewportScaleStore();

/**
 * What the Viewport Scale button reads: the scale's name, a custom scale as paper to model
 * units (`1:3.3333`, `2.5:1`), or VARIES for viewports that differ.
 */
export function viewportScaleText(status: ViewportScaleStatus): string {
  if (status.standard !== undefined && status.standard !== 'custom') return status.standard;
  const v = status.value;
  if (v === undefined || !(v > 0)) return 'VARIES';
  const n = (x: number) => String(Number(x.toFixed(4)));
  return v < 1 ? `1:${n(1 / v)}` : `${n(v)}:1`;
}

export function ViewportScaleControls({ doc }: { doc: OpenDocument }) {
  const shown = inLayout(doc);
  const id = doc.id;
  useEffect(() => {
    if (!shown) return;
    engines.command(id, { kind: 'viewport-scale', open: true });
    return () => engines.command(id, { kind: 'viewport-scale', open: false });
  }, [id, shown]);
  const status = useSyncExternalStore(viewportScales.subscribe, () => viewportScales.get(id));
  const [menu, setMenu] = useState(false);
  const close = useCallback(() => setMenu(false), []);
  if (!shown || !status) return null;
  const locked = status.locked === true;
  const name = viewportScaleText(status);
  const edit = (key: string, value: string) =>
    engines.command(id, { kind: 'viewport-scale-edit', edit: { key, value } });
  return (
    <span className="status-group">
      <button
        type="button"
        className="status-toggle annotation-scale"
        title={
          locked
            ? 'Viewport Scale (the viewport display is locked)'
            : 'Viewport Scale of the selected viewport'
        }
        aria-label="Viewport Scale"
        aria-haspopup="menu"
        aria-expanded={menu}
        data-testid="viewport-scale"
        disabled={locked}
        onClick={() => setMenu((m) => !m)}
      >
        {name} ▴
      </button>
      <button
        type="button"
        className="status-toggle"
        aria-pressed={status.locked === undefined ? 'mixed' : locked}
        title={locked ? 'Unlock Viewport' : 'Lock Viewport'}
        aria-label="Lock/Unlock Viewport"
        onClick={() => {
          close();
          edit('displayLocked', locked ? 'no' : 'yes');
        }}
      >
        <Icon name={locked ? 'lock_closed' : 'lock_open'} size={16} />
      </button>
      {menu && !locked && (
        <ScaleMenu
          label="Viewport scales"
          scales={status.scales.map((s) => s.name)}
          current={status.standard}
          onPick={(s) => {
            close();
            if (s !== status.standard) edit('standardScale', s);
          }}
          onCustom={() => {
            close();
            engines.command(id, { kind: 'invoke', name: 'SCALELISTEDIT' });
          }}
          onClose={close}
        />
      )}
    </span>
  );
}
