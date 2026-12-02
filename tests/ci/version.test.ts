// One version for the whole app (M10-32). The root package.json carries it, and the build shows
// apps/web's on the splash, start screen, About and title bar (vite.config.ts), so every
// workspace package moves with it. A released version, one that is not 0.0.0, has its own
// changelog section, folded by `pnpm changelog --release <version>`, and release notes in
// docs/releases/ for the GitHub release the owner publishes with the tag (M10-06).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (file: string) => readFileSync(ROOT + file, 'utf8');
const versionOf = (file: string) => (JSON.parse(read(file)) as { version: string }).version;

const MANIFESTS = ['apps', 'packages'].flatMap((dir) =>
  readdirSync(ROOT + dir)
    .map((name) => `${dir}/${name}/package.json`)
    .filter((file) => existsSync(ROOT + file)),
);

const version = versionOf('package.json');

// semver 2.0.0 with an optional pre-release; the error report's schema accepts the same shape.
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$/;

describe('the app version (M10-32)', () => {
  it('is semver', () => {
    expect(version).toMatch(SEMVER);
  });

  it('is the same in every workspace package', () => {
    expect(MANIFESTS).toContain('apps/web/package.json');
    expect(MANIFESTS.filter((file) => versionOf(file) !== version)).toEqual([]);
  });

  it('has its own changelog section once released', () => {
    if (version === '0.0.0') return;
    const heading = new RegExp(
      `^## ${version.replaceAll('.', '\\.')} \\(\\d{4}-\\d{2}-\\d{2}\\)$`,
      'm',
    );
    expect(read('CHANGELOG.md')).toMatch(heading);
  });

  it('has release notes once released', () => {
    if (version === '0.0.0') return;
    const notes = `docs/releases/v${version}.md`;
    expect(existsSync(ROOT + notes), notes).toBe(true);
    expect(read(notes)).toMatch(
      new RegExp(`^# Triya CAD v${version.replaceAll('.', '\\.')}$`, 'm'),
    );
  });

  it('is shown as written, with no "beta" of the app\'s own after it', () => {
    // The pre-release part says "beta"; v1.0.0 must not read "v1.0.0 beta" (M10-06).
    for (const file of [
      'apps/web/index.html',
      'apps/web/src/App.tsx',
      'apps/web/src/AboutDialog.tsx',
      'apps/web/src/StartScreen.tsx',
    ]) {
      expect(read(file), file).not.toMatch(/(__APP_VERSION__\}|%TRIYA_VERSION%) beta/);
    }
  });
});
