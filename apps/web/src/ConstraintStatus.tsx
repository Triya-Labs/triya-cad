// M11-10 (finding D-003, PRD FR-X3 "DOF display", UI_SPEC.md §4 "Constraints: list with DOF,
// conflicts"): how constrained the geometry is, on the status bar and at the foot of the
// Parameters Manager. The engine works it out with the solver while the status bar asks: the
// degrees of freedom the selection's constrained groups have left, or with no constrained
// object selected the drawing's (the Block Editor's block's while it is open). Nothing shows
// for a drawing without constraints. AutoCAD 2024 shows a block's constraint status in the
// Block Editor only (BCONSTATUSMODE); the PRD asks for it in the drawing too.
import { useEffect, useSyncExternalStore } from 'react';
import type { ConstraintStatusShown } from '@triya/engine';
import type { OpenDocument } from './documents';
import { engines } from './engine/registry';

/** Each drawing's last `constraint-status` output, filed by App.tsx while the status bar asks. */
class ConstraintStatusStore {
  readonly #byDoc = new Map<number, ConstraintStatusShown | null>();
  readonly #listeners = new Set<() => void>();

  set(doc: number, status: ConstraintStatusShown | null): void {
    this.#byDoc.set(doc, status);
    for (const l of this.#listeners) l();
  }

  get = (doc: number): ConstraintStatusShown | null => this.#byDoc.get(doc) ?? null;

  forget(doc: number): void {
    if (this.#byDoc.delete(doc)) for (const l of this.#listeners) l();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
}

export const constraintStatuses = new ConstraintStatusStore();

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The status in words: "Fully constrained" or "2 degrees of freedom", then the constraints it
 * counts and any conflicting or redundant ones.
 */
export function constraintStatusText(status: ConstraintStatusShown): string {
  const free =
    status.dofs === 0
      ? 'Fully constrained'
      : plural(status.dofs, 'degree of freedom', 'degrees of freedom');
  const parts = [free, plural(status.constraints, 'constraint')];
  if (status.conflicting > 0) parts.push(`${status.conflicting} conflicting`);
  if (status.redundant > 0) parts.push(`${status.redundant} redundant`);
  const whose = status.scope === 'selection' ? 'Selected objects' : 'Drawing';
  return `${whose}: ${parts.join(', ')}`;
}

/** The status bar's DOF item; a click opens the Parameters Manager. */
export function ConstraintStatusControl({ doc }: { doc: OpenDocument }) {
  const id = doc.id;
  useEffect(() => {
    engines.command(id, { kind: 'constraint-status', open: true });
    return () => engines.command(id, { kind: 'constraint-status', open: false });
  }, [id]);
  const status = useSyncExternalStore(constraintStatuses.subscribe, () =>
    constraintStatuses.get(id),
  );
  if (!status) return null;
  const trouble = status.conflicting > 0 || status.redundant > 0;
  return (
    <button
      type="button"
      className="status-toggle constraint-dof"
      data-testid="constraint-dof"
      data-scope={status.scope}
      data-trouble={trouble ? 'true' : undefined}
      title={`${constraintStatusText(status)} (Parameters Manager)`}
      aria-label={`Degrees of freedom: ${constraintStatusText(status)}`}
      onClick={() => engines.command(id, { kind: 'invoke', name: 'PARAMETERS' })}
    >
      DOF {status.dofs}
      {trouble ? ' ⚠' : ''}
    </button>
  );
}

/** The Parameters Manager's foot: the same status in words, as the status bar has it. */
export function ConstraintStatusLine({ doc }: { doc: OpenDocument }) {
  const status = useSyncExternalStore(constraintStatuses.subscribe, () =>
    constraintStatuses.get(doc.id),
  );
  return (
    <p className="parameters-dof" role="status" data-testid="parameters-dof">
      {status ? constraintStatusText(status) : 'No constraints'}
    </p>
  );
}
