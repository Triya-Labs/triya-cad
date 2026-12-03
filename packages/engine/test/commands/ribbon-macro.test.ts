// M11-13 (C-006): the ribbon's Arc and Circle methods are AutoCAD's macros (`^C^C_arc \_c`):
// `invoke` with keys types each at the next prompt, and MACRO_PAUSE (AutoCAD's `\`) waits for
// the drafter's own answer before typing on. Keys left when the command ends are dropped.
import { describe, expect, it } from 'vitest';
import {
  DocumentModel,
  MACRO_PAUSE,
  PromptBus,
  builtinCommands,
  type Entity,
} from '../../src/index';
import { sampleInit } from '../model/fixtures';

const P = MACRO_PAUSE;

function setup() {
  const model = DocumentModel.create(sampleInit());
  const before = new Set([...model.entities()].map((e) => e.id));
  const bus = new PromptBus({ model, registry: builtinCommands() });
  const added = (): Entity[] => [...model.entities()].filter((e) => !before.has(e.id));
  return { model, bus, added };
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
const at = (x: number, y: number) => ({ kind: 'point', point: { x, y } }) as const;

describe('ribbon macros', () => {
  it('Arc Start, Center, End: waits for the start point, then types C', async () => {
    const { bus, added } = setup();
    await bus.invoke('ARC', [P, 'C']);
    expect(bus.promptText).toBe('Specify start point of arc or [Center]:');
    await bus.answer(at(10, 0));
    expect(bus.promptText).toBe('Specify center point of arc:');
    expect(bus.history).toContain('Specify second point of arc or [Center/End]: C');
    await bus.answer(at(0, 0));
    await bus.answer(at(0, 10));
    expect(bus.command).toBeUndefined();
    const g = added()[0]!.geom as { kind: string; radius: number };
    expect(g.kind).toBe('ARC');
    expect(r4(g.radius)).toBe(10);
  });

  it('Arc Start, Center, Angle and Start, End, Radius type their option after two picks', async () => {
    const { bus, added } = setup();
    await bus.invoke('ARC', [P, 'C', P, 'A']);
    await bus.answer(at(10, 0));
    await bus.answer(at(0, 0));
    expect(bus.promptText).toMatch(/^Specify included angle/);
    await bus.submit('90');
    await bus.invoke('ARC', [P, 'E', P, 'R']);
    await bus.answer(at(10, 0));
    await bus.answer(at(0, 10));
    expect(bus.promptText).toMatch(/^Specify radius of arc/);
    await bus.submit('10');
    expect(added().map((e) => e.geom.kind)).toEqual(['ARC', 'ARC']);
  });

  it('Arc Center, Start, Length waits for two picks after C', async () => {
    const { bus } = setup();
    await bus.invoke('ARC', ['C', P, P, 'L']);
    expect(bus.promptText).toBe('Specify center point of arc:');
    await bus.answer(at(0, 0));
    expect(bus.promptText).toBe('Specify start point of arc:');
    await bus.answer(at(10, 0));
    expect(bus.promptText).toMatch(/^Specify length of chord/);
  });

  it('an invalid answer at a pause keeps the macro waiting', async () => {
    const { bus } = setup();
    await bus.invoke('ARC', [P, 'C']);
    await bus.submit('nonsense');
    expect(bus.promptText).toBe('Specify start point of arc or [Center]:');
    await bus.submit('10,0');
    expect(bus.promptText).toBe('Specify center point of arc:');
  });

  it('Arc Continue is Enter at the first prompt', async () => {
    const { bus, added } = setup();
    await bus.script(['LINE', '0,0', '10,0', '']);
    await bus.invoke('ARC', ['']);
    expect(bus.promptText).toMatch(/^Specify end point of arc/);
    await bus.answer(at(20, 10));
    expect(added().map((e) => e.geom.kind)).toEqual(['LINE', 'ARC']);
  });

  it('Circle Center, Diameter and Tan, Tan, Tan', async () => {
    const { bus, added } = setup();
    await bus.invoke('CIRCLE', [P, 'D']);
    await bus.answer(at(0, 0));
    expect(bus.promptText).toBe('Specify diameter of circle:');
    await bus.submit('10');
    const c = added()[0]!.geom as { radius: number };
    expect(r4(c.radius)).toBe(5);
    await bus.invoke('CIRCLE', ['3P', 'TAN', P, 'TAN', P, 'TAN']);
    expect(bus.history).toContain(
      'Specify center point for circle or [3P/2P/Ttr (tan tan radius)]: 3P',
    );
    expect(bus.promptText).toBe('to');
  });

  it('Circle Tan, Tan, Tan draws the circle tangent to the three lines picked', async () => {
    const { bus, added } = setup();
    const line = (x: number, y: number, dx: number, dy: number) =>
      ({ kind: 'line', point: { x, y }, direction: { x: dx, y: dy } }) as const;
    const tan = (target: ReturnType<typeof line>, x: number, y: number) => ({
      deferred: { mode: 'TAN' as const, target, pick: { x, y } },
    });
    await bus.invoke('CIRCLE', ['3P', 'TAN', P, 'TAN', P, 'TAN', P]);
    expect(bus.promptText).toBe('to');
    await bus.pick({ x: 2, y: 0 }, tan(line(0, 0, 1, 0), 2, 0));
    expect(bus.promptText).toBe('to');
    await bus.pick({ x: 0, y: 1.5 }, tan(line(0, 0, 0, 1), 0, 1.5));
    expect(bus.promptText).toBe('to');
    await bus.pick({ x: 2, y: 1.5 }, tan(line(4, 0, -4, 3), 2, 1.5));
    expect(bus.command).toBeUndefined();
    const c = added().at(-1)!.geom as {
      kind: string;
      center: { x: number; y: number };
      radius: number;
    };
    expect([c.kind, r4(c.center.x), r4(c.center.y), r4(c.radius)]).toEqual(['CIRCLE', 1, 1, 1]);
  });

  it('Esc drops what the macro had left to type', async () => {
    const { bus } = setup();
    await bus.invoke('ARC', [P, 'C']);
    await bus.cancel();
    await bus.invoke('LINE');
    await bus.answer(at(0, 0));
    expect(bus.promptText).toBe('Specify next point or [Undo]:');
  });

  it('keys left when the command ends are not typed at Command:', async () => {
    const { bus } = setup();
    await bus.invoke('ZOOM', ['E', 'LINE']);
    expect(bus.command).toBeUndefined();
    expect(bus.history).not.toContain('Command: LINE');
  });
});
