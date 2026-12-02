// BOUNDARY, -BOUNDARY and REGION (M11-09, finding C-005; PRD FR-D1), with AutoCAD 2024's prompts
// (AutoCAD 2024 Help, "BOUNDARY (Command)", "Boundary Creation Dialog Box", "-BOUNDARY
// (Command)", "REGION (Command)"):
//   BOUNDARY (BO): the Boundary Creation dialog: Pick Points, Island detection, Object type
//     (Polyline/Region), Boundary set (Current viewport / Existing set, New). Pick Points closes
//     it for "Pick internal point:"; Enter makes the boundaries.
//   -BOUNDARY: Specify internal point or [Advanced options]:
//     Enter an option [Boundary set/Island detection/Object type]:
//     Specify candidate set for boundary [New/Everything] <Everything>:   (Boundary set)
//     Do you want island detection? [Yes/No] <Y>:                          (Island detection)
//     Enter type of boundary object [Region/Polyline] <Polyline>:          (Object type)
//   REGION (REG): Select objects:, then "n loops extracted." and "n Regions created.", and
//     "n closed, degenerate or unsupported objects rejected." for the rest.
//
// A pick point finds its area as HATCH's does (edit/hatch-boundary.ts, through HatchRun): the
// smallest area the boundary set's objects enclose around it, and with Island detection the
// closed areas inside it. Each loop found becomes an object on the current layer with the current
// properties ("creates a region or a polyline … from an enclosed area"): a closed polyline of its
// lines and arcs (edit/hatch-retain.ts), or a region. A loop with an elliptical edge cannot be
// one polyline, so it is a region, as AutoCAD makes it; one with a spline edge, which a Triya
// region cannot hold (RegionLoop), keeps its edges as objects of their own, as HATCH's Retain
// boundary does. The objects are made when Enter ends the picks, as one undo step; until then
// they are previewed.
//
// REGION turns each closed object (a closed polyline, circle, whole ellipse) and each chain of
// open ones joined end to end (lines, arcs, open polylines, elliptical arcs) into a region with
// the properties of the loop's first object, as AutoCAD's keeps its source's layer; AutoCAD's
// help does not say which properties a region made of several objects takes, so the first's is
// our reading. Splines, loops that cross themselves and chains that branch are rejected. The
// objects a region is made of are erased as DELOBJ says (0 keeps them; negative asks; the
// default, 3, erases them). The Object type and Island detection a drawing used are kept for
// its next BOUNDARY this session (AutoCAD's HPBOUND and the dialog's state).
import { eraseObjects } from '../../edit/edit';
import { retainedBoundary } from '../../edit/hatch-retain';
import { extractLoops, regionLoopOf } from '../../edit/region-loops';
import { objectEdgeCurves } from '../../edit/trim-edges';
import type { BoundedCurve } from '../../geom/curves';
import type { DocumentModel } from '../../model/document';
import type { EntityId } from '../../model/entity-ids';
import type { EntityGeometry, HatchLoop, RegionGeometry } from '../../model/types';
import { currentProps } from '../../properties/current';
import type { CommandContext, CommandDef, CommandGenerator } from '../command';
import type { BoundarySettings, Prompt, PromptAnswer } from '../prompt';
import { HatchRun, NOT_BOUNDARIES, initialSettings, tolerance } from './hatch';
import { keyword, yesNo } from './hatch-options';

type Sub<T> = AsyncGenerator<Prompt, T, PromptAnswer>;

const NOT_FOUND = 'Valid boundary not found.';
const DEFAULTS: BoundarySettings = {
  islands: true,
  objectType: 'polyline',
  boundarySet: 'viewport',
};

/** Each drawing's last settings this session. */
const lastSettings = new WeakMap<DocumentModel, BoundarySettings>();

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The objects that keep a loop's outline: a polyline or a region, as `objectType` says. */
export function boundaryObjects(
  loop: HatchLoop,
  objectType: 'polyline' | 'region',
): EntityGeometry[] {
  const region = regionLoopOf(loop);
  const curved = (loop.edges ?? []).some((e) => e.type === 'ellipse');
  if (region && (objectType === 'region' || curved)) {
    return [{ kind: 'REGION', loops: [region] } satisfies RegionGeometry];
  }
  return retainedBoundary(loop);
}

/** One BOUNDARY: the areas picked so far, found as HATCH finds them. */
class BoundaryRun {
  readonly hatch: HatchRun;
  constructor(
    readonly ctx: CommandContext,
    public settings: BoundarySettings,
    boundarySet: readonly EntityId[] | undefined,
  ) {
    const s = initialSettings(ctx);
    this.hatch = new HatchRun(ctx, s, NOT_FOUND);
    this.hatch.boundarySet = settings.boundarySet === 'existing' ? boundarySet : undefined;
    this.#applyIslands();
  }

  #applyIslands(): void {
    this.hatch.s.islands = this.settings.islands;
    this.hatch.s.style = 'normal';
  }

  set(settings: BoundarySettings, boundarySet: readonly EntityId[] | undefined): void {
    this.settings = settings;
    this.hatch.boundarySet = settings.boundarySet === 'existing' ? boundarySet : undefined;
    this.#applyIslands();
  }

  #objects(): EntityGeometry[] {
    return this.hatch.found().loops.flatMap((l) => boundaryObjects(l, this.settings.objectType));
  }

  async pick(point: { x: number; y: number }): Promise<void> {
    await this.hatch.pick(point);
    this.ctx.preview(this.#objects());
  }

  /** Makes the objects, one undo step, and says how many. */
  finish(): void {
    const { ctx } = this;
    ctx.preview([]);
    const objects = this.#objects();
    if (objects.length === 0) return;
    ctx.edit((b) => {
      const props = currentProps(ctx.model);
      for (const geom of objects) b.addEntity({ owner: ctx.space, ...props, geom });
    });
    const regions = objects.filter((g) => g.kind === 'REGION').length;
    const polylines = objects.filter((g) => g.kind === 'LWPOLYLINE').length;
    const parts = [
      ...(polylines > 0 || regions === 0 ? [plural(polylines, 'polyline', 'polylines')] : []),
      ...(regions > 0 ? [plural(regions, 'region', 'regions')] : []),
    ];
    ctx.message(`BOUNDARY created ${parts.join(' and ')}`);
  }
}

async function* selectSet(ctx: CommandContext): Sub<EntityId[] | undefined> {
  const a = yield ctx.prompt.selection({ message: 'Select objects' });
  return a.kind === 'selection' && a.ids.length > 0 ? [...a.ids] : undefined;
}

/** Pick internal point: until Enter, then the objects are made. */
async function* pickPoints(
  run: BoundaryRun,
  message: string,
  options: string[],
): Sub<string | undefined> {
  for (;;) {
    const a = yield run.ctx.prompt.point({ message, ...(options.length > 0 && { options }) });
    if (a.kind === 'point') {
      await run.pick(a.point);
      continue;
    }
    const k = keyword(a);
    if (k) return k;
    return undefined;
  }
}

async function* boundaryDialog(ctx: CommandContext, settings: BoundarySettings): CommandGenerator {
  let s = settings;
  let set: EntityId[] | undefined;
  for (;;) {
    const a: PromptAnswer = yield ctx.prompt.dialog({
      message: 'Boundary Creation',
      dialog: { type: 'boundary', settings: s, existing: set !== undefined },
    });
    if (a.kind !== 'dialog' || a.action === 'cancel' || !a.boundary) return;
    s = { ...a.boundary.settings };
    if (s.boundarySet === 'existing' && !set) s = { ...s, boundarySet: 'viewport' };
    lastSettings.set(ctx.model, s);
    if (a.boundary.button === 'new') {
      const chosen = yield* selectSet(ctx);
      if (chosen) {
        set = chosen;
        s = { ...s, boundarySet: 'existing' };
        lastSettings.set(ctx.model, s);
      }
      continue;
    }
    if (a.boundary.button !== 'pick') return;
    const run = new BoundaryRun(ctx, s, set);
    yield* pickPoints(run, 'Pick internal point', []);
    run.finish();
    return;
  }
}

async function* dashBoundary(ctx: CommandContext, settings: BoundarySettings): CommandGenerator {
  let set: EntityId[] | undefined;
  const run = new BoundaryRun(ctx, settings, set);
  for (;;) {
    const k = yield* pickPoints(run, 'Specify internal point or', ['Advanced options']);
    if (k !== 'Advanced options') break;
    const o = yield ctx.prompt.keyword({
      message: 'Enter an option',
      options: ['Boundary set', 'Island detection', 'Object type'],
    });
    let s = run.settings;
    const option = keyword(o);
    if (option === 'Boundary set') {
      const b = yield ctx.prompt.keyword({
        message: 'Specify candidate set for boundary',
        options: ['New', 'Everything'],
        defaultLabel: 'Everything',
      });
      if (keyword(b) === 'New') {
        const chosen = yield* selectSet(ctx);
        if (chosen) {
          set = chosen;
          s = { ...s, boundarySet: 'existing' };
        }
      } else s = { ...s, boundarySet: 'viewport' };
    } else if (option === 'Island detection') {
      s = { ...s, islands: yield* yesNo(ctx, 'Do you want island detection?', s.islands) };
    } else if (option === 'Object type') {
      const t = yield ctx.prompt.keyword({
        message: 'Enter type of boundary object',
        options: ['Region', 'Polyline'],
        defaultLabel: s.objectType === 'region' ? 'Region' : 'Polyline',
      });
      const k2 = keyword(t);
      if (k2) s = { ...s, objectType: k2 === 'Region' ? 'region' : 'polyline' };
    }
    run.set(s, set);
    lastSettings.set(ctx.model, s);
  }
  run.finish();
}

export function boundaryCommand(): CommandDef {
  return {
    name: 'BOUNDARY',
    dashVariant: true,
    usesSelection: 'none',
    run(ctx) {
      const s = { ...(lastSettings.get(ctx.model) ?? DEFAULTS), boundarySet: 'viewport' as const };
      return ctx.dash ? dashBoundary(ctx, s) : boundaryDialog(ctx, s);
    },
  };
}

/** DELOBJ, AutoCAD's default 3 where the drawing has none. */
function delobj(ctx: CommandContext): number {
  const v = ctx.model.header.get('$DELOBJ');
  return typeof v === 'number' ? v : 3;
}

export function regionCommand(): CommandDef {
  return {
    name: 'REGION',
    usesSelection: 'before',
    async *run(ctx): CommandGenerator {
      const a = yield ctx.prompt.selection({
        message: 'Select objects',
        pickfirst: true,
        editable: true,
      });
      if (a.kind !== 'selection' || a.ids.length === 0) return;
      const tol = tolerance(ctx);
      const entities = a.ids.map((id) => ctx.model.entity(id)!).filter((e) => e !== undefined);
      const objects = entities.map((e) =>
        NOT_BOUNDARIES.has(e.geom.kind) || e.geom.kind === 'TEXT' || e.geom.kind === 'MTEXT'
          ? []
          : (objectEdgeCurves({ model: ctx.model, tol }, e, {
              extend: false,
              hatches: false,
            }).filter((c) => c.kind !== 'RAY' && c.kind !== 'XLINE') as BoundedCurve[]),
      );
      // Only objects of one curve (or one polyline) make loops; a block or a region does not.
      const simple = entities.map((e) =>
        ['LINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'LWPOLYLINE', 'POLYLINE', 'SPLINE'].includes(
          e.geom.kind,
        ),
      );
      const found = extractLoops(
        objects.map((o, i) => (simple[i] ? o : [])),
        tol,
      );
      const n = found.loops.length;
      ctx.message(`${plural(n, 'loop', 'loops')} extracted.`);
      let erase = delobj(ctx) !== 0;
      if (n > 0 && delobj(ctx) < 0) erase = yield* yesNo(ctx, 'Delete source objects?', true);
      if (n > 0) {
        ctx.edit((b) => {
          for (const l of found.loops) {
            const src = entities[l.sources[0]!]!;
            b.addEntity({
              owner: ctx.space,
              layer: src.layer,
              color: src.color,
              linetype: src.linetype,
              lineweight: src.lineweight,
              transparency: src.transparency,
              ltScale: src.ltScale,
              geom: { kind: 'REGION', loops: [{ face: 0, edges: l.edges }] },
            });
          }
          if (erase) {
            const used = [...new Set(found.loops.flatMap((l) => l.sources))];
            eraseObjects(
              b,
              ctx.model,
              used.map((i) => entities[i]!.id),
            );
          }
        });
      }
      ctx.message(`${plural(n, 'Region', 'Regions')} created.`);
      const r = found.rejected.length;
      if (r > 0) {
        ctx.message(
          `${plural(r, 'closed, degenerate or unsupported object', 'closed, degenerate or unsupported objects')} rejected.`,
        );
      }
    },
  };
}
