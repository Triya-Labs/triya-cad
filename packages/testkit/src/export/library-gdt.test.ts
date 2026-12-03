// M11-19 (bug register G-007): a GD&T feature control frame and a datum feature symbol from the
// library, in a new drawing from the ISO template. The palette's Insert places each by its
// TOLERANCE text (`PromptBus.placeTolerance`); the texts are the library's defaults, which
// packages/library/test/gdt.test.ts checks (testkit may not import the library, ARCHITECTURE.md
// §2). TEXTEDIT then edits
// the frame with the Geometric Tolerance dialog, as a double click does. The save reads back
// with both TOLERANCEs as placed and edited, the dialog reading the same fields from them, and
// CI's ezdxf audit reads it (audit.py `FIXTURE_SAVES`, kind `library-gdt`).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  EngineSession,
  PromptBus,
  builtinCommands,
  modelSpaceOf,
  toleranceFrame,
  type DocumentModel,
  type Entity,
  type GdtFrame,
  type ToleranceGeometry,
} from '@triya/engine';
import { openDocument, readCadDocument } from '@triya/io';
import { describe, expect, it } from 'vitest';
import { saveAc1032Dxf, writeAuditSave } from '../dxf-audit/saves';
import { withPinnedClock } from '../roundtrip/clock';

const TEMPLATE = 'assets/templates/triya-iso.dxf';
const bytes = () =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../${TEMPLATE}`, import.meta.url))));

const frames = (model: DocumentModel): Entity[] =>
  [...model.entities()].filter(
    (e) => e.geom.kind === 'TOLERANCE' && e.owner === modelSpaceOf(model),
  );

/** What the library's Insert places with its defaults in millimetres (gdt.test.ts). */
const FRAME = '{\\Fgdt;j}%%v{\\Fgdt;n}0.1{\\Fgdt;m}%%v%%vA%%vB%%vC';
const DATUM = 'A';

describe('GD&T from the library saves (M11-19, G-007)', () => {
  it('places a frame and a datum symbol, edits the frame with its dialog, and reads them back', async () => {
    const model = new EngineSession(openDocument(readCadDocument(bytes())).init).model;
    const bus = new PromptBus({ model, registry: builtinCommands() });
    const frame = FRAME;
    await bus.placeTolerance(frame);
    await bus.submit('100,50');
    await bus.placeTolerance(DATUM);
    await bus.submit('100,30');
    expect(bus.command, bus.history.join('\n')).toBeUndefined();
    const [made] = frames(model);
    // TEXTEDIT (a double click): the dialog on its fields; LMC and a second row added.
    await bus.submit('TEXTEDIT');
    await bus.answer({ kind: 'selection', ids: [made!.id] });
    const shown = (bus.prompt as { dialog?: { frame?: GdtFrame } }).dialog?.frame;
    expect(shown).toEqual(toleranceFrame(frame));
    const edited: GdtFrame = {
      ...shown!,
      rows: [
        { ...shown!.rows[0], tolerance1: { ...shown!.rows[0].tolerance1, material: 'l' } },
        {
          ...shown!.rows[1],
          symbol: 'c',
          tolerance1: { diameter: false, value: '0.02', material: '' },
        },
      ],
    };
    await bus.answer({ kind: 'dialog', action: 'ok', tolerance: edited });
    await bus.cancel();
    expect(bus.command).toBeUndefined();
    const mine = frames(model).map((e) => e.geom as ToleranceGeometry);
    expect(mine.map((g) => g.text)).toEqual([
      '{\\Fgdt;j}%%v{\\Fgdt;n}0.1{\\Fgdt;l}%%v%%vA%%vB%%vC\n{\\Fgdt;c}%%v0.02%%v%%v%%v%%v',
      'A',
    ]);

    const saved = withPinnedClock(() => saveAc1032Dxf(readCadDocument(bytes()), model));
    writeAuditSave(TEMPLATE, 'library-gdt', () => saved);
    const back = new EngineSession(openDocument(readCadDocument(saved)).init).model;
    const read = frames(back).map((e) => e.geom as ToleranceGeometry);
    expect(read).toEqual(mine);
    expect(toleranceFrame(read[0]!.text)).toEqual(edited);
  });
});
