// A layout viewport's scale and display lock (M11-06, A-003; PRD FR-L3): AutoCAD 2024's
// Properties palette for a viewport lists, under Misc, On, Clipped, Display locked, Standard
// scale and Custom scale ("Properties Palette - Viewport"), and its status bar's Viewport Scale
// list and Lock/Unlock Viewport button set the scale and the lock of the viewport made current,
// or of the viewports selected in paper space.
//
//   - Standard scale is a scale of the drawing's scale list (its ACAD_SCALELIST; AutoCAD's default
//     list when it has none, as MVIEW's scale prompt offers), or Custom when the viewport shows
//     none of them; Custom scale is the paper units per model unit the viewport shows (its frame
//     height over its view height, DXF 41 / 45).
//   - A new scale keeps the model point at the middle of the frame where it is, as ZOOM nXP
//     scales about the view's centre: only the view height (45) changes.
//   - A display-locked viewport (DXF 90 bit 15) keeps its scale: AutoCAD greys its scale rows and
//     the status bar's list ("Viewport display locking ... prevents the scale from being
//     changed"); an edit on several leaves the locked ones out and says so.
//   - On is DXF 90 bit 17 with DXF 68 as MVIEW ON and OFF set them; Clipped (DXF 340, a
//     non-rectangular clip boundary) is shown, VPCLIP changes it.
import { parseViewportScale, viewportScales, type ViewportScale } from '../commands/mview-place';
import { parseNumber } from '../commands/parse';
import {
  VIEWPORT_LOCKED,
  VIEWPORT_NON_RECT_CLIP,
  VIEWPORT_OFF,
  viewportScale,
} from '../layout/viewport';
import type { DocumentModel } from '../model/document';
import type { EntityId } from '../model/entity-ids';
import type { Entity, ViewportGeometry } from '../model/types';
import type { PropertyOption, PropertyValue } from './sheet';

/** The Standard scale value of a viewport showing none of the list's scales. */
export const CUSTOM_SCALE = 'custom';

/** Why a display-locked viewport's scale was left as it was. */
export const VIEWPORT_DISPLAY_LOCKED = 'the viewport display is locked';

/** The viewport keys this module edits. */
export const VIEWPORT_KEYS = new Set(['on', 'displayLocked', 'standardScale', 'customScale']);

/** Whether `a` and `b` are one scale, allowing for the float noise a zoom leaves. */
const sameScale = (a: number, b: number): boolean =>
  Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));

/** The viewport's Standard scale: the first scale of `scales` it shows, else Custom. */
export function standardScaleOf(scales: readonly ViewportScale[], g: ViewportGeometry): string {
  const s = viewportScale(g);
  return scales.find((x) => sameScale(x.value, s))?.name ?? CUSTOM_SCALE;
}

/** The Standard scale row's choices: the drawing's scale list, then Custom. */
export function standardScaleOptions(model: Pick<DocumentModel, 'objects'>): PropertyOption[] {
  return [
    ...viewportScales(model).map((s) => ({ value: s.name, label: s.name })),
    { value: CUSTOM_SCALE, label: 'Custom' },
  ];
}

export const viewportLockedFlag = (g: ViewportGeometry): boolean =>
  (g.flags & VIEWPORT_LOCKED) !== 0;
export const viewportOn = (g: ViewportGeometry): boolean => (g.flags & VIEWPORT_OFF) === 0;
export const viewportClipped = (g: ViewportGeometry): boolean =>
  (g.flags & VIEWPORT_NON_RECT_CLIP) !== 0 && g.clipBoundary !== undefined;

/** A viewport's new geometry for a key of `VIEWPORT_KEYS`. */
export type ViewportChange =
  | { readonly geom: ViewportGeometry }
  | { readonly refuse: string }
  | { readonly skip: true }
  | 'invalid';

const yesNo = (v: PropertyValue): boolean | undefined =>
  typeof v === 'boolean' ? v : v === 'yes' ? true : v === 'no' ? false : undefined;

/** The scale a Custom scale value names: a ratio, `a:b`, `a=b` or `nXP`. */
function typedScale(v: PropertyValue): number | undefined {
  if (typeof v === 'number') return v > 0 && Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const n = parseNumber(v.trim());
  if (n !== undefined) return n > 0 && Number.isFinite(n) ? n : undefined;
  return parseViewportScale(v, [])?.value;
}

/** The viewport showing model space at `scale` paper units per model unit, its centre kept. */
function scaled(g: ViewportGeometry, scale: number): ViewportGeometry {
  return { ...g, viewHeight: Math.abs(g.height) / scale };
}

/**
 * `e`'s change for the viewport row `key` set to `v`, or undefined for a key that is not one of
 * them.
 */
export function viewportChange(
  model: DocumentModel,
  e: Entity,
  key: string,
  v: PropertyValue,
): ViewportChange | undefined {
  const g = e.geom;
  if (g.kind !== 'VIEWPORT' || !VIEWPORT_KEYS.has(key)) return undefined;
  switch (key) {
    case 'displayLocked': {
      const b = yesNo(v);
      if (b === undefined) return 'invalid';
      return { geom: { ...g, flags: b ? g.flags | VIEWPORT_LOCKED : g.flags & ~VIEWPORT_LOCKED } };
    }
    case 'on': {
      const b = yesNo(v);
      if (b === undefined) return 'invalid';
      if (viewportOn(g) === b) return { skip: true };
      // DXF 68: 0 for a viewport that is off; one turned on in the current layout (the one
      // `*Paper_Space` holds) goes on top of its stack, as MVIEW ON puts it.
      const current = model.blocks.get(e.owner)?.name.toUpperCase() === '*PAPER_SPACE';
      const top = Math.max(
        0,
        ...model.blockEntities(e.owner).map((id) => {
          const o = model.entity(id)?.geom;
          return o?.kind === 'VIEWPORT' ? o.status : 0;
        }),
      );
      return {
        geom: {
          ...g,
          flags: b ? g.flags & ~VIEWPORT_OFF : g.flags | VIEWPORT_OFF,
          status: b ? (current ? top + 1 : g.status) : 0,
        },
      };
    }
    case 'standardScale': {
      if (v === CUSTOM_SCALE) return { skip: true };
      const s = viewportScales(model).find((x) => x.name === v);
      if (!s) return 'invalid';
      return viewportLockedFlag(g)
        ? { refuse: VIEWPORT_DISPLAY_LOCKED }
        : { geom: scaled(g, s.value) };
    }
    case 'customScale': {
      const s = typedScale(v);
      if (s === undefined) return 'invalid';
      return viewportLockedFlag(g) ? { refuse: VIEWPORT_DISPLAY_LOCKED } : { geom: scaled(g, s) };
    }
    default:
      return undefined;
  }
}

/** What the status bar's Viewport Scale list and Lock/Unlock Viewport button show. */
export interface ViewportScaleStatus {
  /** The viewports shown: the one made current (MSPACE), else the ones selected. */
  readonly count: number;
  /** The drawing's scale list (AutoCAD's default one when it has none). */
  readonly scales: readonly ViewportScale[];
  /** Their Standard scale (a scale's name or `custom`); undefined when they differ. */
  readonly standard?: string;
  /** Their scale, paper units per model unit; undefined when they differ. */
  readonly value?: number;
  /** Whether their display is locked; undefined when some are and some are not. */
  readonly locked?: boolean;
}

/** The status of `ids`' viewports, or undefined when none of them is one. */
export function viewportScaleStatus(
  model: DocumentModel,
  ids: readonly EntityId[],
): ViewportScaleStatus | undefined {
  const shown = ids
    .map((id) => model.entity(id)?.geom)
    .filter((g): g is ViewportGeometry => g?.kind === 'VIEWPORT' && g.id !== 1);
  if (shown.length === 0) return undefined;
  const scales = viewportScales(model);
  const one = <T>(values: readonly T[], same: (a: T, b: T) => boolean): T | undefined =>
    values.every((x) => same(x, values[0]!)) ? values[0] : undefined;
  const standard = one(
    shown.map((g) => standardScaleOf(scales, g)),
    (a, b) => a === b,
  );
  const value = one(shown.map(viewportScale), sameScale);
  const locked = one(shown.map(viewportLockedFlag), (a, b) => a === b);
  return {
    count: shown.length,
    scales: scales.map((s) => ({ name: s.name, value: s.value })),
    ...(standard !== undefined && { standard }),
    ...(value !== undefined && { value }),
    ...(locked !== undefined && { locked }),
  };
}
