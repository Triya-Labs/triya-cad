// M11-16 (D-006, E-005): ALL counts the objects on locked layers among those it finds and says
// how many were left out, as AutoCAD 2024's command line does ("3 found", "2 were on a locked
// layer."), where a command that edits refuses them; a command that only reads (LIST) takes the
// objects ALL finds on unlocked layers as before.
import { describe, expect, it } from 'vitest';
import { DocumentModel, PromptBus, builtinCommands, type BusEvent } from '../../src/index';
import { circleGeom, entityInit, layer, lineGeom, sampleInit } from '../model/fixtures';

function setup(lockedCount = 2) {
  const base = sampleInit();
  const locked = { ...layer('70', 'A'), locked: true };
  const model = DocumentModel.create({
    ...base,
    tables: { ...base.tables, layers: [...(base.tables?.layers ?? []), locked] },
    entities: [
      entityInit('30', circleGeom(0, 0, 5), { layer: '70' }),
      entityInit('31', circleGeom(20, 0, 5), { layer: lockedCount > 1 ? '70' : '10' }),
      entityInit('32', lineGeom(0, 20, 10, 20)),
    ],
  });
  const bus = new PromptBus({
    model,
    registry: builtinCommands(),
    view: {
      request: () =>
        Promise.resolve({
          ok: true,
          view: { center: { x: 0, y: 0 }, height: 10, width: 20, paper: false },
        }),
    },
  });
  const events: BusEvent[] = [];
  bus.on((e) => events.push(e));
  const log = () => events.flatMap((e) => (e.type === 'log' ? [e.line] : []));
  const submit = async (...lines: string[]) => {
    for (const l of lines) await bus.submit(l);
  };
  return { bus, model, log, submit };
}

describe('ALL with objects on a locked layer', () => {
  it('a command that edits counts them as found and says they were on a locked layer', async () => {
    const s = setup();
    await s.submit('MOVE', 'ALL');
    expect(s.log().slice(-2)).toEqual(['Select objects: ALL 3 found', '2 were on a locked layer.']);
    await s.submit('', '0,0', '5,0');
    expect(s.model.entityByHandle('32')!.geom).toMatchObject({ start: { x: 5, y: 20 } });
    expect(s.model.entityByHandle('30')!.geom).toMatchObject({ center: { x: 0, y: 0 } });
  });

  it('one object is said in the singular', async () => {
    const s = setup(1);
    await s.submit('ERASE', 'ALL');
    expect(s.log().slice(-2)).toEqual(['Select objects: ALL 3 found', '1 was on a locked layer.']);
    await s.submit('');
    expect(s.model.entityByHandle('30')).toBeDefined();
    expect(s.model.entityByHandle('31')).toBeUndefined();
  });

  it('a command that only reads takes what ALL finds on unlocked layers, as before', async () => {
    const s = setup();
    await s.submit('LIST', 'ALL');
    expect(s.log().at(-1)).toBe('Select objects: ALL 1 found');
  });
});
