// M11-15 (H-006): COLOR (COL, COLOUR) and -COLOR, as AutoCAD 2024's (AutoCAD Help, "COLOR
// (Command)", "-COLOR (Command)", "CECOLOR"), and CETRANSPARENCY typed in a drawing without it:
//   - COLOR opens Select Color on CECOLOR; OK makes the colour chosen current, one COLOR step;
//   - -COLOR: "Enter default object color <current>:" takes BYLAYER, BYBLOCK, a colour name or
//     an index 1-255; Enter keeps the colour;
//   - CETRANSPARENCY (and SETVAR CETRANSPARENCY) is known in every drawing: ByLayer at first,
//     kept for the session where the drawing has no DICTIONARYVAR for it.
import { describe, expect, it } from 'vitest';
import {
  DocumentModel,
  PromptBus,
  builtinCommands,
  currentProps,
  type BusEvent,
  type DialogRequest,
} from '../../src/index';
import { sampleInit } from '../model/fixtures';

function drawing() {
  const model = DocumentModel.create({
    ...sampleInit(),
    header: new Map([...(sampleInit().header ?? []), ['$CECOLOR', 256]]),
  });
  const log: string[] = [];
  const bus = new PromptBus({ model, registry: builtinCommands() });
  bus.on((e: BusEvent) => {
    if (e.type === 'log') log.push(e.line);
  });
  return { model, bus, log };
}

describe('COLOR: Select Color', () => {
  it('opens on CECOLOR and OK makes the colour chosen current, one COLOR step', async () => {
    const t = drawing();
    await t.bus.script(['COLOR']);
    const p = t.bus.prompt as { kind: string; dialog?: DialogRequest };
    expect(p.kind).toBe('dialog');
    expect(p.dialog).toEqual({ type: 'color', color: { kind: 'byLayer' } });
    await t.bus.answer({ kind: 'dialog', action: 'ok', color: { kind: 'aci', index: 1 } });
    expect(t.model.header.get('$CECOLOR')).toBe(1);
    expect(currentProps(t.model).color).toEqual({ kind: 'aci', index: 1 });
    expect(t.bus.undo.state.nextUndo).toBe('COLOR');
    expect(t.bus.command).toBeUndefined();

    await t.bus.script(['COL']);
    expect((t.bus.prompt as { dialog?: DialogRequest }).dialog).toEqual({
      type: 'color',
      color: { kind: 'aci', index: 1 },
    });
    await t.bus.answer({ kind: 'dialog', action: 'ok', color: { kind: 'byBlock' } });
    expect(t.model.header.get('$CECOLOR')).toBe(0);
    await t.bus.script(['COLOUR']);
    expect(t.bus.prompt?.kind).toBe('dialog');
  });

  it('makes no undo step when the colour is kept or the dialog cancelled', async () => {
    const t = drawing();
    await t.bus.script(['COLOR']);
    await t.bus.answer({ kind: 'dialog', action: 'ok', color: { kind: 'byLayer' } });
    expect(t.bus.undo.state.nextUndo).toBeUndefined();
    await t.bus.script(['COLOR']);
    await t.bus.cancel();
    expect(t.bus.undo.state.nextUndo).toBeUndefined();
    expect(t.model.header.get('$CECOLOR')).toBe(256);
  });
});

describe('-COLOR', () => {
  it('takes a name, an index, BYBLOCK and BYLAYER, and Enter keeps the colour', async () => {
    const t = drawing();
    await t.bus.script(['-COLOR']);
    expect(t.bus.prompt?.message).toBe('Enter default object color');
    expect(t.bus.prompt?.default).toEqual({ kind: 'string', value: 'BYLAYER' });
    await t.bus.script(['red']);
    expect(t.model.header.get('$CECOLOR')).toBe(1);
    expect(t.bus.undo.state.nextUndo).toBe('COLOR');
    await t.bus.script(['-COL', '42']);
    expect(t.model.header.get('$CECOLOR')).toBe(42);
    await t.bus.script(['-COLOR']);
    expect(t.bus.prompt?.default).toEqual({ kind: 'string', value: '42' });
    await t.bus.script(['']);
    expect(t.model.header.get('$CECOLOR')).toBe(42);
    await t.bus.script(['-COLOR', 'byblock']);
    expect(t.model.header.get('$CECOLOR')).toBe(0);
    await t.bus.script(['-COLOR', 'ByLayer']);
    expect(t.model.header.get('$CECOLOR')).toBe(256);
  });

  it('asks again after a colour it cannot take', async () => {
    const t = drawing();
    await t.bus.script(['-COLOR', 'mauve']);
    expect(t.log).toContain('Invalid color.');
    expect(t.bus.command).toBeDefined();
    await t.bus.script(['300']);
    expect(t.bus.command).toBeDefined();
    await t.bus.script(['0']);
    // 0 is BYBLOCK as CECOLOR stores it; AutoCAD's -COLOR asks for 1-255 or the names.
    expect(t.bus.command).toBeDefined();
    await t.bus.script(['blue']);
    expect(t.model.header.get('$CECOLOR')).toBe(5);
    expect(t.bus.command).toBeUndefined();
  });
});

describe('CETRANSPARENCY typed', () => {
  it('is known in a drawing without it, ByLayer, and sets the transparency new objects take', async () => {
    const t = drawing();
    expect(t.model.header.has('CETRANSPARENCY')).toBe(false);
    await t.bus.script(['CETRANSPARENCY']);
    expect(t.bus.promptText).toBe('Enter new value for CETRANSPARENCY <"ByLayer">:');
    await t.bus.script(['40']);
    expect(currentProps(t.model).transparency).toEqual({ alpha: 153 });
    await t.bus.script(['SETVAR', 'CETRANSPARENCY']);
    expect(t.bus.promptText).toBe('Enter new value for CETRANSPARENCY <"40">:');
    await t.bus.script(['byblock']);
    expect(currentProps(t.model).transparency).toBe('ByBlock');
  });
});
