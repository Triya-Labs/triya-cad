// MULTIPLE (M11-13, C-004; PRD FR-C1): AutoCAD 2024's "Repeats the next command until canceled."
// It asks "Enter command name to repeat:" and the bus runs that command again each time it ends,
// until Esc or another command started from the ribbon or the palette (`CommandContext.repeat`).
// As AutoCAD's, it repeats only the command name: each run asks its own questions and is its own
// undo step. The ribbon's Multiple Points is MULTIPLE answered with POINT (C-003), as AutoCAD's
// button repeats POINT.
import type { CommandDef } from './command';

export const MULTIPLE = 'MULTIPLE';

export function multipleCommand(): CommandDef {
  return {
    name: MULTIPLE,
    usesSelection: 'none',
    async *run(ctx) {
      const a = yield ctx.prompt.string({ message: 'Enter command name to repeat' });
      if (a.kind !== 'string' || a.value.trim() === '') return;
      const refused = ctx.repeat?.(a.value.trim());
      if (refused) ctx.message(refused);
    },
  };
}
