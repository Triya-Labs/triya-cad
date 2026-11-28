// The dependency closure the licence audit reads (tests/ci/licenses.test.ts, M10-05): from a
// package's folder, every package its `dependencies` and `optionalDependencies` reach, found as
// Node finds them (pnpm links each package's dependencies beside it in node_modules), read from
// their own package.json. Workspace (`workspace:`) and vendored (`link:`) packages are walked
// the same way, through the links pnpm made for them.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

export interface ClosurePackage {
  readonly name: string;
  readonly version: string;
  /** The SPDX `license` field, or `UNKNOWN`. */
  readonly license: string;
  /** Its real folder. */
  readonly dir: string;
  /** Reached only through an `optionalDependencies` entry. */
  readonly optional: boolean;
}

/** The folder `name` resolves to from `from`, as Node's lookup through parent node_modules. */
function resolve(from: string, name: string): string | undefined {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate =
      path.basename(dir) === 'node_modules'
        ? path.join(dir, name)
        : path.join(dir, 'node_modules', name);
    if (existsSync(path.join(candidate, 'package.json'))) return realpathSync(candidate);
    if (dir === path.dirname(dir)) return undefined;
  }
}

/** Every package `root`'s runtime dependencies reach, `root` included, by name and version. */
export function dependencyClosure(root: string): ClosurePackage[] {
  const found = new Map<string, ClosurePackage>();
  const walk = (dir: string, optional: boolean) => {
    const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      name: string;
      version: string;
      license?: string;
      dependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    };
    const key = `${pkg.name}@${pkg.version}`;
    const seen = found.get(key);
    // Reached again as a required dependency: it ships after all.
    if (seen && (optional || !seen.optional)) return;
    found.set(key, {
      name: pkg.name,
      version: pkg.version,
      license: pkg.license ?? 'UNKNOWN',
      dir,
      optional,
    });
    for (const name of Object.keys(pkg.dependencies ?? {})) {
      const d = resolve(dir, name);
      if (!d) throw new Error(`${key}: dependency ${name} is not installed`);
      walk(d, optional);
    }
    // Platform binaries and the like: only the installed ones are there to check.
    for (const name of Object.keys(pkg.optionalDependencies ?? {})) {
      const d = resolve(dir, name);
      if (d) walk(d, true);
    }
  };
  walk(realpathSync(root), false);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Whether `md` names package `name` (case aside, as a whole word; a scope's `@` optional). */
export function mentions(md: string, name: string): boolean {
  const bare = name.replace(/^@/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9-])@?${bare}($|[^a-z0-9-])`, 'i').test(md);
}
