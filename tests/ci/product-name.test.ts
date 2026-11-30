// The product is called "Triya CAD" (M10-14, owner 2026-11-30): it dropped the "2D" it had
// shipped under until then. The old name must not creep back into anything a user reads, so no
// tracked text file may carry it. CHANGELOG.md is the exception: it records what earlier
// versions were called, and CLAUDE.md says threads never edit it directly.
//
// The repository (`triya-cad-2d`) and the app URL (`triya-cad-2d.openengtools.com`) keep their
// names: renaming those is the owner's, and the pattern below does not match them.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

// Split so this file does not match itself.
const OLD_NAME = new RegExp(['Triya', 'CAD', '2D'].join('\\s+'));

const KEPT = new Set(['CHANGELOG.md']);
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|dwg|ctb|stb|wasm|woff2?|ttf|otf|shx|zip|gz)$/i;

const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0')
  .filter((f) => f && !KEPT.has(f) && !BINARY.test(f));

describe('the product name (M10-14)', () => {
  it('reads every tracked text file', () => {
    expect(tracked.length).toBeGreaterThan(1000);
    expect(tracked).toContain('apps/web/index.html');
  });

  it('is "Triya CAD" everywhere but the changelog', () => {
    const old = tracked.filter((f) => {
      let text: string;
      try {
        text = readFileSync(ROOT + f, 'utf8');
      } catch {
        return false; // deleted in the working tree, not yet staged
      }
      return OLD_NAME.test(text);
    });
    expect(old).toEqual([]);
  });

  it('keeps the repository name and the app URL', () => {
    const manifest = JSON.parse(readFileSync(ROOT + 'package.json', 'utf8')) as {
      name: string;
    };
    expect(manifest.name).toMatch(/triya-cad-2d/);
    expect(OLD_NAME.test('https://triya-cad-2d.openengtools.com')).toBe(false);
  });
});
