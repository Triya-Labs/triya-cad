// The navigation bar on the canvas (M1-22 part 2), as AutoCAD's: PAN, the ZOOM options
// (Extents, Window, Previous, All, In and Out = Scale 2X and 0.5X), REGEN, and the named views
// (VIEW restore and New). Each button calls the canvas controller of the space on screen; the
// ZOOM, PAN, REGEN and VIEW commands call the same functions through the view host (M2-02).
// M11-17 (I-002): AutoCAD's slim strip of icons at the drawing area's right edge, each named by
// its tooltip, not a box of text over the drawing; one Tab stop, the arrow keys along it (roving
// focus); its last button closes it, as AutoCAD's Close Navigation Bar does, which NAVBAR and View
// > Viewport Tools > Navigation Bar (NAVBARDISPLAY) turn back on. ZOOM Extents keeps the drawing
// clear of it (`NAV_BAR_REACH`, `extentsView`).
import { useLayoutEffect, useRef, useState } from 'react';
import { drafting } from './drafting';
import { Icon } from './ribbon/Icon';
import type { IconName } from './ribbon/icons';
import { rove, roveKey, roveTo } from './roving-focus';
import type { ChangeSet, ViewRecord, ViewState } from '@triya/engine';
import type { CanvasMode } from './canvas/controller';
import { controllerOf } from './canvas/registry';
import type { ViewportSize } from './canvas/navigate';
import { stateOf, type NamedView } from './canvas/view-host';
import { namedView } from './canvas/views';
import { inLayout, type OpenDocument } from './documents';
import { drawingViews } from './saved-views';

/** VIEW table flag 1: a paper-space view. */
const PAPER_VIEW = 1;

/**
 * The drawing's views of the space shown, as its engine has them (M2-29: VIEW Save and Save view
 * write the VIEW table): model-space views on the Model tab, paper-space views in a layout.
 */
function fileViewsOf(doc: OpenDocument, changes: readonly ChangeSet[]): ViewRecord[] {
  const inModel = !inLayout(doc);
  return drawingViews(doc.opened.init, changes).filter((v: ViewRecord) =>
    (v.flags ?? 0) & PAPER_VIEW ? !inModel : inModel,
  );
}

/**
 * The named views of the space shown, as the Views list has them, each with the view a canvas
 * of `size` restores it to: what VIEW lists and restores.
 */
export function namedViewsOf(
  doc: OpenDocument,
  changes: readonly ChangeSet[],
  size: ViewportSize,
): NamedView[] {
  return fileViewsOf(doc, changes).map((v) => ({
    name: v.name,
    inDrawing: true,
    view: namedView(v, size),
  }));
}

/** A button of the bar: its name (the tooltip and the accessible name) and its icon. */
function NavButton({
  name,
  tip,
  icon,
  pressed,
  onClick,
  ...rest
}: {
  name: string;
  tip: string;
  icon: IconName;
  pressed?: boolean;
  onClick: () => void;
  'aria-expanded'?: boolean;
  'aria-controls'?: string;
}) {
  return (
    <button
      type="button"
      aria-label={name}
      title={tip}
      aria-pressed={pressed}
      onClick={onClick}
      {...rest}
    >
      <Icon name={icon} size={16} />
    </button>
  );
}

export function NavBar({
  doc,
  changes,
  mode,
  onSaveView,
}: {
  doc: OpenDocument;
  /** The drawing's change log, which holds the views saved since it opened. */
  changes: readonly ChangeSet[];
  mode: CanvasMode;
  /** Save view: the view shown kept in the drawing as `name` (an engine edit, M2-29). */
  onSaveView: (name: string, view: ViewState) => void;
}) {
  const [viewsOpen, setViewsOpen] = useState(false);
  const [naming, setNaming] = useState('');
  const bar = useRef<HTMLDivElement>(null);
  const c = () => controllerOf(doc.id, doc.block);
  const toggle = (m: CanvasMode) => {
    const ctl = c();
    if (ctl) ctl.setMode(ctl.mode === m ? 'none' : m);
  };
  // One Tab stop (I-012): the button focused last, else Pan.
  useLayoutEffect(() => {
    if (bar.current) rove(bar.current);
  });

  const fileViews = fileViewsOf(doc, changes);

  return (
    <div
      ref={bar}
      className="nav-bar"
      role="toolbar"
      aria-label="Navigation"
      aria-orientation="vertical"
      onFocus={(e) => bar.current && roveTo(bar.current, e.target)}
      onKeyDown={(e) => {
        if (bar.current && roveKey(bar.current, e, 'vertical')) e.preventDefault();
        else if (e.key === 'Escape' && viewsOpen) {
          e.preventDefault();
          setViewsOpen(false);
        }
      }}
    >
      <NavButton
        name="Pan"
        tip="Pan (PAN)"
        icon="hand_left"
        pressed={mode === 'pan'}
        onClick={() => toggle('pan')}
      />
      <NavButton
        name="Zoom Extents"
        tip="Zoom Extents (ZOOM E)"
        icon="zoom_fit"
        onClick={() => c()?.zoomExtents()}
      />
      <NavButton
        name="Zoom Window"
        tip="Zoom Window (ZOOM W)"
        icon="search_square"
        pressed={mode === 'window'}
        onClick={() => toggle('window')}
      />
      <NavButton
        name="Zoom Previous"
        tip="Zoom Previous (ZOOM P)"
        icon="arrow_previous"
        onClick={() => c()?.zoomPrevious()}
      />
      <NavButton
        name="Zoom All"
        tip="Zoom All (ZOOM A)"
        icon="full_screen_maximize"
        onClick={() => c()?.zoomAll()}
      />
      <NavButton
        name="Zoom In"
        tip="Zoom In (ZOOM 2X)"
        icon="zoom_in"
        onClick={() => c()?.zoomScale(2)}
      />
      <NavButton
        name="Zoom Out"
        tip="Zoom Out (ZOOM 0.5X)"
        icon="zoom_out"
        onClick={() => c()?.zoomScale(0.5)}
      />
      <NavButton
        name="Regen"
        tip="Regen (REGEN)"
        icon="arrow_clockwise"
        onClick={() => c()?.regen()}
      />
      <NavButton
        name="Views"
        tip="Named views (VIEW)"
        icon="camera"
        aria-expanded={viewsOpen}
        aria-controls="views-menu"
        onClick={() => setViewsOpen((o) => !o)}
      />
      <NavButton
        name="Close Navigation Bar"
        tip="Close Navigation Bar (NAVBAR OFF)"
        icon="dismiss_circle"
        onClick={() => drafting.configure({ navBar: false })}
      />
      {viewsOpen && (
        <div
          className="views-menu"
          id="views-menu"
          role="group"
          aria-label="Named views"
          data-roving-skip=""
        >
          <ul>
            {fileViews.map((v) => {
              const ctl = c();
              const target = ctl ? namedView(v, ctl.size) : undefined;
              return (
                <li key={v.handle}>
                  <button
                    type="button"
                    disabled={!target}
                    title={target ? undefined : 'Not a plan view; 3D and twisted views come later'}
                    onClick={() => {
                      const now = c();
                      const t = now && namedView(v, now.size);
                      if (now && t) now.show(t);
                    }}
                  >
                    {v.name}
                  </button>
                </li>
              );
            })}
            {fileViews.length === 0 && <li className="empty">No named views</li>}
          </ul>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = naming.trim();
              const ctl = c();
              const view = ctl && stateOf(ctl);
              if (!name || !view) return;
              onSaveView(name, view);
              setNaming('');
            }}
          >
            <label>
              New view name
              <input value={naming} onChange={(e) => setNaming(e.currentTarget.value)} />
            </label>
            <button type="submit">Save view</button>
          </form>
        </div>
      )}
    </div>
  );
}
