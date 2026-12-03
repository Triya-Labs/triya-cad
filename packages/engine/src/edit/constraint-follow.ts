// Dimensional constraints follow their geometry (M11-24, found by M11-10 with finding D-002): a
// constraint's dimension line is placed at an absolute point (`location`, where DIMCONSTRAINT
// put it), so when a value edit, the solver, a grip or a modify command moved what it measures,
// the line stayed behind: after d1 = 150 on D-002's rectangle, d2's line lay inside it. As a
// command ends, the bus hands this its change sets and each dimensional constraint on geometry
// they moved is carried along (`followedLocation`), in the same undo step, so U puts both back.
//
// A constraint the step placed itself is left where it was put: one added (DIMCONSTRAINT, a
// copy, which `carryConstraints` placed with its objects) or one whose location the step set
// (its square grip, a block's constraints carried in or out). The bus may call this more than
// once for one step (a command run inside another ends first); each call works from the step's
// first geometry and locations, so a second call changes nothing.
import type { ChangeSetBuilder } from '../model/builder';
import type { DocumentModel } from '../model/document';
import type { Handle } from '../model/handle';
import type { RecordPatch } from '../model/update';
import {
  isDimensionalConstraint,
  type DimensionalConstraintObject,
  type Entity,
  type NonGraphicalObject,
} from '../model/types';
import type { Vec2 } from '../geom/types';
import { followedLocation } from './constraint-display';

/** The change sets of a step, as much of them as this reads. */
type Changes = readonly {
  readonly entities?: {
    readonly updated?: readonly { readonly before: Entity; readonly after: Entity }[];
  };
  readonly objects?: {
    readonly added?: readonly NonGraphicalObject[];
    readonly updated?: readonly {
      readonly before: NonGraphicalObject;
      readonly after: NonGraphicalObject;
    }[];
  };
}[];

const same = (p: Vec2, q: Vec2) => p.x === q.x && p.y === q.y;

/** Carries the dimension lines of the constraints on geometry `changes` moved. */
export function followConstraintLocations(
  model: DocumentModel,
  edit: (build: (b: ChangeSetBuilder) => void) => void,
  changes: Changes,
): void {
  // Each entity as the step found it: its first `before`.
  const first = new Map<Handle, Entity>();
  const added = new Set<Handle>();
  const was = new Map<Handle, DimensionalConstraintObject>();
  for (const cs of changes) {
    for (const u of cs.entities?.updated ?? []) {
      if (!first.has(u.after.handle)) first.set(u.after.handle, u.before);
    }
    for (const o of cs.objects?.added ?? []) added.add(o.handle);
    for (const u of cs.objects?.updated ?? []) {
      if (isDimensionalConstraint(u.before) && !was.has(u.before.handle)) {
        was.set(u.before.handle, u.before);
      }
    }
  }
  if (first.size === 0) return;
  const moves: [Handle, Vec2][] = [];
  for (const o of model.objects.values()) {
    if (!isDimensionalConstraint(o) || added.has(o.handle)) continue;
    if (!o.refs.some((r) => first.get(r.entity)?.geom !== model.entityByHandle(r.entity)?.geom)) {
      continue;
    }
    const start = was.get(o.handle) ?? o;
    // Its references or location set by the step itself: where the step put it.
    if (start.refs !== o.refs && JSON.stringify(start.refs) !== JSON.stringify(o.refs)) continue;
    const to = followedLocation(
      start,
      (h) => first.get(h) ?? model.entityByHandle(h),
      (h) => model.entityByHandle(h),
    );
    if (!to || !Number.isFinite(to.x) || !Number.isFinite(to.y)) continue;
    if (same(o.location, to)) continue;
    if (!same(o.location, start.location)) continue;
    moves.push([o.handle, to]);
  }
  if (moves.length === 0) return;
  edit((b) => {
    for (const [h, location] of moves) {
      b.updateObject(h, { location } as RecordPatch<NonGraphicalObject>);
    }
  });
}
