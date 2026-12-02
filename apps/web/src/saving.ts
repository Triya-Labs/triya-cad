// The drawings being saved (M2-13: a second Save while one runs does nothing), and a wait for a
// drawing's save to end: the health report's whole-drawing checks, asked with nobody reading them,
// wait for it (M11-15), as they would hold the engine and the processor the save needs.

const saving = new Set<number>();
const ended = new Map<number, Set<() => void>>();

/** Marks drawing `id` as being saved; false when it already is. */
export function startSave(id: number): boolean {
  if (saving.has(id)) return false;
  saving.add(id);
  return true;
}

/** Marks drawing `id`'s save as ended. */
export function endSave(id: number): void {
  saving.delete(id);
  const waiters = ended.get(id);
  ended.delete(id);
  for (const f of waiters ?? []) f();
}

/** Resolves when drawing `id` is not being saved: at once, or when its save ends. */
export function whenNotSaving(id: number): Promise<void> {
  if (!saving.has(id)) return Promise.resolve();
  return new Promise((resolve) => {
    let waiters = ended.get(id);
    if (!waiters) ended.set(id, (waiters = new Set()));
    waiters.add(resolve);
  });
}
