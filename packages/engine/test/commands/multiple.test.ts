// M11-13 (C-003, C-004): MULTIPLE on the PromptBus, as AutoCAD 2024 documents it: "Repeats the
// next command until canceled." It asks "Enter command name to repeat:", and the command runs
// again each time it ends, until Esc. Each run is its own undo step. MULTIPLE repeats only the
// command name, and stops at a command that ends without asking anything (one that shows a
// dialog box), which AutoCAD does not repeat.
import { describe, expect, it } from 'vitest';
import { DocumentModel, PromptBus, builtinCommands, type Entity } from '../../src/index';
import { sampleInit } from '../model/fixtures';
import { setup as harness } from './edit-harness';

function setup() {
  const model = DocumentModel.create(sampleInit());
  const before = new Set([...model.entities()].map((e) => e.id));
  const bus = new PromptBus({ model, registry: builtinCommands() });
  const added = (): Entity[] => [...model.entities()].filter((e) => !before.has(e.id));
  return { model, bus, added };
}

describe('MULTIPLE', () => {
  it('asks for the command name to repeat', async () => {
    const { bus } = setup();
    await bus.submit('MULTIPLE');
    expect(bus.promptText).toBe('Enter command name to repeat:');
  });

  it('repeats POINT until Esc, each point its own undo step', async () => {
    const { bus, added } = setup();
    await bus.script(['MULTIPLE', 'POINT', '0,0', '5,5']);
    expect(bus.command).toBe('POINT');
    expect(bus.promptText).toBe('Specify a point:');
    await bus.submit('10,0');
    expect(bus.command).toBe('POINT');
    await bus.cancel();
    expect(bus.command).toBeUndefined();
    expect(bus.promptText).toBe('Command:');
    expect(added().map((e) => e.type)).toEqual(['POINT', 'POINT', 'POINT']);
    expect(bus.undo.state.undoList.slice(0, 3)).toEqual(['POINT', 'POINT', 'POINT']);
    // Enter at `Command:` repeats POINT once, as after any POINT.
    await bus.submit('');
    expect(bus.command).toBe('POINT');
  });

  it('runs a command again after Enter ends it (LINE), until Esc', async () => {
    const { bus, added } = setup();
    await bus.script(['MULTIPLE', 'L', '0,0', '10,0', '']);
    expect(bus.command).toBe('LINE');
    expect(bus.promptText).toBe('Specify first point:');
    await bus.script(['0,5', '10,5']);
    await bus.cancel();
    expect(bus.command).toBeUndefined();
    expect(added().filter((e) => e.type === 'LINE')).toHaveLength(2);
  });

  it('takes a dash form and an alias', async () => {
    const { bus } = setup();
    await bus.script(['MULTIPLE', 'PO']);
    expect(bus.command).toBe('POINT');
    await bus.cancel();
    await bus.script(['MULTIPLE', '-LAYER']);
    expect(bus.command).toBe('LAYER');
    expect(bus.promptText).toMatch(/^Enter an option \[/);
    await bus.cancel();
    expect(bus.command).toBeUndefined();
  });

  it('refuses a command it does not know, and itself', async () => {
    const { bus } = setup();
    await bus.script(['MULTIPLE', 'NOSUCH']);
    expect(bus.history.at(-1)).toBe('Unknown command "NOSUCH".  Press F1 for help.');
    expect(bus.command).toBeUndefined();
    await bus.script(['MULTIPLE', 'MULTIPLE']);
    expect(bus.history.at(-1)).toBe('** MULTIPLE cannot repeat itself **');
    expect(bus.command).toBeUndefined();
  });

  it('Esc at its own prompt ends it', async () => {
    const { bus } = setup();
    await bus.submit('MULTIPLE');
    await bus.cancel();
    expect(bus.command).toBeUndefined();
    expect(bus.history.at(-1)).toBe('Enter command name to repeat: *Cancel*');
  });

  it('stops at a command that ends without asking anything', async () => {
    const { bus } = setup();
    // REGEN asks nothing: it runs once, as AutoCAD runs a command it cannot repeat.
    await bus.script(['MULTIPLE', 'REGEN']);
    expect(bus.command).toBeUndefined();
    expect(bus.promptText).toBe('Command:');
  });

  it('stops when another command is started from the ribbon or the palette', async () => {
    const { bus, added } = setup();
    await bus.script(['MULTIPLE', 'POINT', '0,0']);
    await bus.invoke('LINE');
    expect(bus.command).toBe('LINE');
    await bus.script(['0,0', '10,0', '']);
    expect(bus.command).toBeUndefined();
    expect(added().map((e) => e.type)).toEqual(['POINT', 'LINE']);
  });

  it('runs what the ribbon types at its prompt (Multiple Points: MULTIPLE, POINT)', async () => {
    const { bus, added } = setup();
    await bus.invoke('MULTIPLE');
    await bus.submit('POINT');
    for (const p of ['1,1', '2,2', '3,3']) await bus.submit(p);
    expect(bus.command).toBe('POINT');
    await bus.cancel();
    expect(added()).toHaveLength(3);
  });
});

// D-007 (M11-13): a selection prompt's echo keeps the whole prompt, its options and default, as
// AutoCAD's history shows it: "Select object to offset or [Exit/Undo] <Exit>: 1 found", not
// "Select object to offset or: 1 found".
describe('selection echo lines', () => {
  it('keep the options and default of the prompt', async () => {
    // The harness's line runs from 0,0 to 10,0; its picks take what lies within 0.25.
    const { bus, log } = harness();
    const at = { kind: 'point', point: { x: 5, y: 0 } } as const;
    await bus.script(['OFFSET', '5']);
    await bus.answer(at);
    expect(log).toContain('Select object to offset or [Exit/Undo] <Exit>: 1 found');
    await bus.cancel();
    await bus.submit('PEDIT');
    await bus.answer(at);
    expect(log).toContain('Select polyline or [Multiple]: 1 found');
    await bus.cancel();
    await bus.script(['MATCHPROP']);
    await bus.answer(at);
    await bus.answer({ kind: 'point', point: { x: 55, y: 0 } });
    expect(log).toContain('Select destination object(s) or [Settings]: 1 found');
    await bus.cancel();
    expect(log.filter((l) => / or: /.test(l))).toEqual([]);
  });
});
