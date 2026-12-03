// View maths for real-time zoom and pan (M1-22). Pure functions of a ViewTransform, so the
// canvas controller only feeds them pointer and wheel input.
import type { Box } from '@triya/engine';
import { fitView, screenToWorld, type ViewTransform } from '@triya/render';

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Zoom per wheel notch. AutoCAD's ZOOMFACTOR (3–100, default 60) sets the wheel's step, but
 * its documentation gives no formula from the value to a factor, so 1.25 per notch is our
 * choice for the default (not measured against AutoCAD); ZOOMFACTOR itself comes with the
 * system variables (M2-01).
 */
export const WHEEL_STEP = 1.25;

/** CSS pixels a browser reports for one wheel notch (`deltaMode` 0). */
const PIXELS_PER_NOTCH = 100;
/** Lines a browser reports for one notch (`deltaMode` 1, Firefox). */
const LINES_PER_NOTCH = 3;

/**
 * The zoom factor for a wheel event. Rolling forward (negative `deltaY`) zooms in, as with
 * AutoCAD's default ZOOMWHEEL 0. Pixel deltas from trackpads give fractions of a notch.
 */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const notches =
    deltaMode === 0
      ? deltaY / PIXELS_PER_NOTCH
      : deltaMode === 1
        ? deltaY / LINES_PER_NOTCH
        : Math.sign(deltaY);
  return WHEEL_STEP ** -notches;
}

/** Zooms by `factor` (above 1 zooms in) keeping the world point under `screen` still. */
export function zoomAt(
  view: ViewTransform,
  size: ViewportSize,
  screen: { readonly x: number; readonly y: number },
  factor: number,
): ViewTransform {
  if (!(factor > 0) || !Number.isFinite(factor)) return view;
  const anchor = screenToWorld(view, size.width, size.height, screen);
  const scale = view.scale * factor;
  // The world offset of the screen point from the middle, in a turned view too (M6-02 part 15).
  const off = offsetOf({ ...view, scale }, screen.x - size.width / 2, screen.y - size.height / 2);
  return { ...view, scale, center: { x: anchor.x - off.x, y: anchor.y - off.y } };
}

/** Moves the drawing by a pointer movement of (dx, dy) CSS pixels, y down. */
export function panBy(view: ViewTransform, dx: number, dy: number): ViewTransform {
  const off = offsetOf(view, dx, dy);
  return { ...view, center: { x: view.center.x - off.x, y: view.center.y - off.y } };
}

/** The world vector a screen offset of (dx, dy) CSS pixels (y down) spans in `view`. */
function offsetOf(view: ViewTransform, dx: number, dy: number): { x: number; y: number } {
  return screenToWorld({ ...view, center: { x: 0, y: 0 } }, 0, 0, { x: dx, y: dy });
}

/** The margin Zoom Extents leaves each side, a fraction of the window. */
const EXTENTS_MARGIN = 0.05;

/**
 * How far the navigation bar (M11-17) reaches in from the drawing area's right edge, in CSS
 * pixels, with a gap: `.nav-bar`'s `right` (8) and width (34) in styles.css, and 4 more.
 */
export const NAV_BAR_REACH = 46;

/**
 * Zoom Extents: the extents fitted with a 5 % margin each side. An empty drawing shows the
 * origin at a scale that puts about 100 units across the window. `clearRight` (the navigation
 * bar's reach, I-002) is the least margin left at the sides, so on a narrow window nothing lands
 * under the bar; the margins stay equal, so the extents stay centred.
 */
export function extentsView(
  extents: Box | undefined,
  size: ViewportSize,
  clearRight = 0,
): ViewTransform {
  if (!extents) return { center: { x: 0, y: 0 }, scale: Math.max(size.width, 1) / 100 };
  const side = EXTENTS_MARGIN * size.width;
  if (clearRight <= side) return fitView(extents, size.width, size.height, EXTENTS_MARGIN);
  // fitView keeps the margin's fraction of the width it is given: give it the width that leaves
  // `clearRight` at each side.
  const width = (size.width - 2 * clearRight) / (1 - 2 * EXTENTS_MARGIN);
  return fitView(extents, Math.max(width, 1), size.height, EXTENTS_MARGIN);
}

/**
 * Real-time ZOOM: dragging from the window's middle to its top edge zooms in 2x, to the bottom
 * edge out 2x (AutoCAD 2024 Help, "ZOOM (Command)": "drag from the midpoint of the window to the
 * top edge to zoom in by 100%").
 */
export function realtimeZoomFactor(dy: number, height: number): number {
  return height > 0 ? 2 ** (-dy / (height / 2)) : 1;
}
