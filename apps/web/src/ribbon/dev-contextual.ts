// The browser tests' way to show any contextual tab (M10-25), on the dev server only (App.tsx's
// `triyaDev.contextualTab`): `ribbon.spec.ts` checks every tab's panel titles and buttons at
// 1280 and 1366 px, and some contextual tabs need a drawing with an image, a PDF underlay or an
// xref selected to come up for real. Unset, the ribbon shows the tab its context calls for.
let forced: string | undefined;
const listeners = new Set<() => void>();

export const devContextualTab = {
  get: (): string | undefined => forced,
  set(id: string | undefined): void {
    forced = id;
    for (const l of listeners) l();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
