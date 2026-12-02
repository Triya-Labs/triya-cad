// M11-10, finding D-003 (PRD FR-X3 "DOF display"): while the status bar asks, the engine sends
// how constrained the selection's constrained objects are, or with none of them selected the
// drawing's, again after each change, selection and undo. A drawing without constraints sends
// none and never loads the solver. The solver is a stand-in recording what it was asked;
// packages/constraints/test/model.test.ts works the degrees of freedom out with PlaneGCS.
import { describe, expect, it } from 'vitest';
import {
  EngineSession,
  type CommandOutput,
  type ConstraintSolver,
  type ConstraintStatus,
  type GeometricConstraintObject,
} from '../../src/index';
import { entityInit, lineGeom, sampleInit } from '../model/fixtures';

const HORIZONTAL: GeometricConstraintObject = {
  handle: 'A1',
  type: 'TRIYA_GEOMCONSTRAINT',
  owner: 'C',
  kind: 'horizontal',
  refs: [{ entity: '30' }],
};

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

function session(objects: readonly GeometricConstraintObject[]) {
  const init = sampleInit();
  const asked: (readonly string[] | undefined)[] = [];
  let loads = 0;
  const solver = {
    status: (constraints, _dims, lookup, tol, entities) => {
      expect(lookup('30')).toBeDefined();
      expect(tol.linear).toBeGreaterThan(0);
      asked.push(entities);
      // The stand-in: 3 DOF for the drawing, 1 for a selection holding line 30.
      const holds = !entities || entities.includes('30');
      return {
        dofs: entities ? 1 : 3,
        constraints: holds ? constraints.length : 0,
        conflicting: 0,
        redundant: 0,
      };
    },
  } as Partial<ConstraintSolver> as ConstraintSolver;
  const se = new EngineSession(
    {
      ...init,
      meta: { ...init.meta, rootDictionary: 'C' },
      entities: [entityInit('30', lineGeom(0, 0, 10, 0)), entityInit('31', lineGeom(0, 5, 10, 9))],
      objects: [...(init.objects ?? []), ...objects],
    },
    {
      constraints: () => {
        loads++;
        return Promise.resolve(solver);
      },
    },
  );
  const out: CommandOutput[] = [];
  se.onCommand((o) => out.push(o));
  const statuses = () =>
    out
      .filter(
        (o): o is Extract<CommandOutput, { type: 'constraint-status' }> =>
          o.type === 'constraint-status',
      )
      .map((o) => o.status);
  return { se, statuses, asked, loads: () => loads };
}

describe('the status bar degrees of freedom (M11-10, D-003)', () => {
  it("sends the drawing's degrees of freedom, the selection's once it holds a constrained object", async () => {
    const s = session([HORIZONTAL]);
    await s.se.command({ kind: 'constraint-status', open: true });
    await flush();
    const drawing: ConstraintStatus = { dofs: 3, constraints: 1, conflicting: 0, redundant: 0 };
    expect(s.statuses()).toEqual([{ ...drawing, scope: 'drawing' }]);
    expect(s.asked).toEqual([undefined]);
    await s.se.command({ kind: 'select-all' });
    await flush();
    expect(s.statuses().at(-1)).toEqual({ ...drawing, dofs: 1, scope: 'selection' });
    expect(s.asked.at(-1)).toEqual(['30', '31']);
    await s.se.command({ kind: 'cancel' });
    await flush();
    expect(s.statuses().at(-1)).toEqual({ ...drawing, scope: 'drawing' });
  });

  it('falls back to the drawing when the selection holds no constrained object', async () => {
    const s = session([HORIZONTAL]);
    await s.se.command({ kind: 'constraint-status', open: true });
    // A click on line 31 at Command: selects it alone (the canvas finds it there).
    const line31 = s.se.model.entityByHandle('31')!.id;
    s.se.onCommand((o) => {
      if (o.type === 'view') {
        void s.se.command({ kind: 'view', id: o.id, reply: { ok: true, ids: [line31] } });
      }
    });
    await s.se.command({ kind: 'pick', point: { x: 5, y: 7 } });
    await flush();
    expect(s.asked.slice(-2)).toEqual([['31'], undefined]);
    await flush();
    expect(s.statuses().at(-1)).toMatchObject({ scope: 'drawing', dofs: 3 });
  });

  it('sends again after a constraint is deleted and after undo, and stops once closed', async () => {
    const s = session([HORIZONTAL]);
    await s.se.command({ kind: 'constraint-status', open: true });
    await flush();
    await s.se.command({ kind: 'submit', text: 'DELCONSTRAINT' });
    await s.se.command({ kind: 'submit', text: 'ALL' });
    await s.se.command({ kind: 'submit', text: '' });
    await flush();
    expect(s.statuses().at(-1)).toBeNull();
    await s.se.command({ kind: 'submit', text: 'U' });
    await flush();
    expect(s.statuses().at(-1)).toMatchObject({ scope: 'drawing', constraints: 1 });
    await s.se.command({ kind: 'constraint-status', open: false });
    const sent = s.statuses().length;
    await s.se.command({ kind: 'submit', text: 'U' });
    await flush();
    expect(s.statuses()).toHaveLength(sent);
  });

  it('sends none for a drawing without constraints, the solver never loaded', async () => {
    const s = session([]);
    await s.se.command({ kind: 'constraint-status', open: true });
    await s.se.command({ kind: 'select-all' });
    await flush();
    expect(s.statuses().length).toBeGreaterThan(0);
    expect(s.statuses().every((st) => st === null)).toBe(true);
    expect(s.loads()).toBe(0);
  });
});
