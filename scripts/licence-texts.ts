// The full licence texts of the software the app ships (M10-09), for the About dialog. MIT, BSD
// and Apache-2.0 ask for each component's copyright and permission notice (Apache: the licence)
// to go with every copy, and the app is a copy: ATTRIBUTION.md names each shipped component,
// and this collects its LICENSE (from the vendored source, the installed npm package, or
// `third_party/licenses` for what the repository holds no copy of otherwise) into
// `apps/web/src/third-party-licences.json`, committed, which the dialog loads when first asked.
//
// Run after changing ATTRIBUTION.md or a shipped dependency, and commit the file:
// `pnpm licences:build`. tests/ci/licence-texts.test.ts fails while it is out of date, and
// apps/web/test/about.test.ts checks every shipped row has its text.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dependencyClosure } from '../tests/ci/licenses.ts';

const ROOT = path.join(import.meta.dirname, '..');
export const OUTPUT = 'apps/web/src/third-party-licences.json';

/** Where a component's text comes from: a repository file (from a heading on), or an npm package. */
type Source = { readonly file: string; readonly from?: string } | { readonly npm: string };

interface ComponentSources {
  /** The start of the component's ATTRIBUTION.md cell (its name), Markdown as written. */
  readonly component: string;
  readonly sources: readonly Source[];
}

// One entry for each row of ATTRIBUTION.md the app ships, in the table's order.
export const COMPONENT_SOURCES: readonly ComponentSources[] = [
  {
    component: 'acad-ts',
    sources: [{ file: 'third_party/acad-ts/LICENSE' }],
  },
  {
    component: 'ACadSharp',
    sources: [{ file: 'corpus/public/LICENSES/ACadSharp-MIT.txt' }],
  },
  {
    component: 'ezdxf example and test drawings',
    sources: [{ file: 'corpus/public/LICENSES/ezdxf-MIT.txt' }],
  },
  {
    component: 'PlaneGCS (FreeCAD)',
    sources: [{ file: 'third_party/planegcs/LICENSE' }],
  },
  {
    component: 'Eigen 3.4.0',
    sources: [{ file: 'third_party/licenses/MPL-2.0.txt' }],
  },
  {
    component: 'Emscripten 3.1.74',
    sources: [{ file: 'third_party/licenses/emscripten-3.1.74-LICENSE.txt' }],
  },
  {
    component: 'Hershey fonts',
    sources: [{ file: 'assets/fonts/hershey/README.md', from: '## Distribution terms' }],
  },
  {
    component: 'Microsoft Fluent UI System Icons',
    sources: [{ file: 'third_party/licenses/fluentui-system-icons-1.1.346-LICENSE.txt' }],
  },
  {
    component: 'pdf.js',
    sources: [{ npm: 'pdfjs-dist' }],
  },
  {
    component: 'opentype.js',
    sources: [{ npm: 'opentype.js' }],
  },
  {
    component: 'nspell',
    sources: [{ npm: 'nspell' }, { npm: 'is-buffer' }],
  },
  {
    component: 'Hunspell en_US dictionary',
    sources: [{ file: 'assets/dictionaries/en-US/LICENSE' }],
  },
  {
    component: 'UTIF.js',
    // Its JPEG decoder is pdf.js code, under pdf.js's Apache-2.0.
    sources: [{ npm: 'utif' }, { npm: 'pdfjs-dist' }],
  },
  {
    component: 'fflate',
    sources: [{ npm: 'fflate' }],
  },
  {
    component: 'React 19.2 and React DOM',
    sources: [{ npm: 'react' }, { npm: 'react-dom' }, { npm: 'scheduler' }],
  },
  {
    component: 'Comlink',
    sources: [{ npm: 'comlink' }],
  },
];

export interface LicenceText {
  /** What it is the licence of: the file's path, or the package with its version. */
  readonly name: string;
  readonly text: string;
}

export interface ComponentLicence {
  /** The component's ATTRIBUTION.md cell, as written. */
  readonly component: string;
  readonly texts: readonly LicenceText[];
}

// ATTRIBUTION.md's rows the app ships (as apps/web/src/about.ts reads them; that module loads
// the file through Vite, so it cannot run here).
const NOT_SHIPPED = /not shipped|dev only|CI only/;
function shippedCells(md: string): string[] {
  return md
    .split('\n')
    .filter((l) => l.startsWith('| '))
    .map((l) => l.split('|').map((c) => c.trim()))
    .filter(([, component = '', use = '']) => component !== 'Component' && !NOT_SHIPPED.test(use))
    .map(([, component = '']) => component);
}

/** The cell's name without Markdown code spans, as the dialog shows it. */
const plain = (cell: string) => cell.replaceAll('`', '');

const LICENCE_FILE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;

/** The texts, by ATTRIBUTION.md's shipped rows, read from the repository and node_modules. */
export function licenceTexts(root = ROOT): ComponentLicence[] {
  const attribution = readFileSync(path.join(root, 'ATTRIBUTION.md'), 'utf8');
  const packages = dependencyClosure(path.join(root, 'apps/web')).filter((p) => !p.optional);
  const read = (file: string) =>
    readFileSync(file, 'utf8').replaceAll('\r\n', '\n').replace(/\s+$/, '') + '\n';
  const text = (s: Source): LicenceText => {
    if ('file' in s) {
      const all = read(path.join(root, s.file));
      const at = s.from === undefined ? 0 : all.indexOf(s.from);
      if (at < 0) throw new Error(`${s.file}: no "${s.from}"`);
      return { name: s.file, text: all.slice(at) };
    }
    const found = packages.filter((p) => p.name === s.npm);
    if (found.length !== 1) throw new Error(`${s.npm}: ${found.length} copies ship, not one`);
    const pkg = found[0]!;
    const file = readdirSync(pkg.dir).find((f) => LICENCE_FILE.test(f));
    if (!file) throw new Error(`${s.npm}@${pkg.version}: no licence file`);
    return {
      name: `${pkg.name} ${pkg.version} (npm), ${file}`,
      text: read(path.join(pkg.dir, file)),
    };
  };
  const used = new Set<ComponentSources>();
  const out = shippedCells(attribution).map((component) => {
    const name = plain(component);
    const entries = COMPONENT_SOURCES.filter(
      (c) => name === c.component || name.startsWith(`${c.component} `),
    );
    if (entries.length !== 1)
      throw new Error(`ATTRIBUTION.md "${name}": ${entries.length} entries in COMPONENT_SOURCES`);
    used.add(entries[0]!);
    return { component, texts: entries[0]!.sources.map(text) };
  });
  const unused = COMPONENT_SOURCES.filter((c) => !used.has(c)).map((c) => c.component);
  if (unused.length > 0) throw new Error(`no shipped ATTRIBUTION.md row for ${unused.join(', ')}`);
  return out;
}

/** The file's contents. */
export function licenceFile(root = ROOT): string {
  return `${JSON.stringify(licenceTexts(root), null, 2)}\n`;
}

if (import.meta.filename === process.argv[1]) {
  writeFileSync(path.join(ROOT, OUTPUT), licenceFile());
  console.log(`wrote ${OUTPUT}`);
}
