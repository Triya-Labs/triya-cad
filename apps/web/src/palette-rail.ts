// M10-26: how many of the palette rail's buttons fit (PaletteRail.tsx). The rail runs down the
// drawing area's side; on a short window (1366 × 768, 1280 × 720) its ten buttons are taller than
// it, so it shows the first ones that fit and ends in a More Palettes button listing the rest,
// as the ribbon puts the panels that do not fit under More Panels (M10-25).

/**
 * The number of buttons, from the first, the rail shows: every one when their `heights` add up
 * to no more than `room`, else as many as fit above the More button (`more` high), at least none.
 */
export function railFit(heights: readonly number[], room: number, more: number): number {
  const all = heights.reduce((sum, h) => sum + h, 0);
  if (all <= room) return heights.length;
  let used = more;
  let fit = 0;
  for (const h of heights) {
    if (used + h > room) break;
    used += h;
    fit++;
  }
  return fit;
}
