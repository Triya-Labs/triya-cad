// COLOR and -COLOR (M11-15, H-006; COMMANDS.md "Properties"), as AutoCAD 2024's (AutoCAD Help,
// "COLOR (Command)", "-COLOR (Command)", "CECOLOR"), aliases COL and COLOUR:
//
//   - COLOR opens Select Color (`ColorRequest`) on the current colour (CECOLOR); OK makes the
//     colour chosen current, one COLOR undo step when it changed.
//   - -COLOR: "Enter default object color <current>:" takes BYLAYER, BYBLOCK, one of the seven
//     standard colour names or an index 1–255, as SETVAR CECOLOR reads them; Enter keeps it.
//
// AutoCAD's -COLOR also offers Truecolor and COlorbook. The DXF header's $CECOLOR (group 62) is
// an ACI, so a drawing Triya saves cannot keep a true colour current: Select Color shows its
// Index Color tab only, as the ribbon's Color list does with nothing selected, and -COLOR does
// not offer the two options.
import type { Color } from '../model/types';
import { currentHeader, currentProps } from '../properties/current';
import type { CommandContext, CommandDef } from './command';

/** COLOR's Select Color, opened on the current colour (CECOLOR). */
export interface ColorRequest {
  readonly type: 'color';
  readonly color: Color;
}

const COLOR_NAMES = ['RED', 'YELLOW', 'GREEN', 'CYAN', 'BLUE', 'MAGENTA', 'WHITE'];

/** A colour as -COLOR shows it in its default: BYLAYER, BYBLOCK, or the index. */
function colorText(c: Color): string {
  if (c.kind === 'byLayer') return 'BYLAYER';
  if (c.kind === 'byBlock') return 'BYBLOCK';
  return c.kind === 'aci' ? String(c.index) : 'BYLAYER';
}

/** A colour typed at -COLOR, or undefined when it is none. */
export function colorTyped(text: string): Color | undefined {
  const t = text.trim();
  const u = t.toUpperCase();
  if (u === 'BYLAYER') return { kind: 'byLayer' };
  if (u === 'BYBLOCK') return { kind: 'byBlock' };
  const named = COLOR_NAMES.indexOf(u);
  if (named >= 0) return { kind: 'aci', index: named + 1 };
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n >= 1 && n <= 255 ? { kind: 'aci', index: n } : undefined;
}

const sameColor = (a: Color, b: Color) => JSON.stringify(a) === JSON.stringify(b);

/** CECOLOR set to `c` when it differs, as one undo step. */
function setCurrent(ctx: CommandContext, c: Color): void {
  if (sameColor(currentProps(ctx.model).color, c)) return;
  const header = currentHeader(ctx.model, { color: c });
  if (typeof header === 'string') {
    ctx.message(header);
    return;
  }
  ctx.edit((b) => {
    for (const [k, v] of header) b.setHeader(k, v);
  });
}

/** COLOR (COL, COLOUR) and -COLOR. */
export function colorCommand(): CommandDef {
  return {
    name: 'COLOR',
    dashVariant: true,
    transparent: true,
    usesSelection: 'none',
    keepsSelection: true,
    async *run(ctx) {
      const current = currentProps(ctx.model).color;
      if (!ctx.dash) {
        const a = yield ctx.prompt.dialog({
          message: 'Select Color',
          dialog: { type: 'color', color: current },
        });
        if (a.kind === 'dialog' && a.action === 'ok' && a.color !== undefined)
          setCurrent(ctx, a.color);
        return;
      }
      for (;;) {
        const a = yield ctx.prompt.string({
          message: 'Enter default object color',
          default: { kind: 'string', value: colorText(current) },
        });
        if (a.kind !== 'string' || a.value.trim() === '') return;
        const c = colorTyped(a.value);
        if (c === undefined) {
          ctx.message('Invalid color.');
          continue;
        }
        setCurrent(ctx, c);
        return;
      }
    },
  };
}
