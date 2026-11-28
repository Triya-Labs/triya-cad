// Builds the service worker (M2-19, ARCHITECTURE.md §14, DEC-052): `src/sw/sw.ts` is a second
// entry of the production build, written to `/sw.js` (a fixed name, as a worker's URL must not
// change between versions), and once the build is written the worker's placeholder
// `__TRIYA_OFFLINE__` becomes the list of the build's files (`offlineAssets`), so each build's
// worker carries its own cache name and the browser sees an update when anything changed.
// The dev server registers no worker (`pwa.ts`), so this plugin applies to builds only.
//
// It also secures the build (M10-05, DEC-101, `security.ts`): every built page gets an
// `integrity` attribute on each script, module preload and stylesheet it loads (a page with an
// inline script or one from another origin fails the build), and `_headers` gives the host the
// Content Security Policy and the other security headers for every path.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { headersFile, withIntegrity } from './security';
import { offlineAssets } from './src/sw/offline-cache';

const PLACEHOLDER = '__TRIYA_OFFLINE__';

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)));
}

export function pwa(): Plugin {
  let root = '';
  return {
    name: 'triya-pwa',
    apply: 'build',
    config(config) {
      root = config.root ?? process.cwd();
      return {
        build: {
          rollupOptions: {
            input: {
              index: path.resolve(root, 'index.html'),
              // The help pages (M10-04), a page of their own at /help/.
              help: path.resolve(root, 'help/index.html'),
              sw: path.resolve(root, 'src/sw/sw.ts'),
            },
            output: {
              entryFileNames: (chunk) =>
                chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js',
            },
          },
        },
      };
    },
    writeBundle(options) {
      const dir = options.dir!;
      const sw = path.join(dir, 'sw.js');
      const code = readFileSync(sw, 'utf8');
      // The worker runs as a classic script: anything it imported must have been inlined.
      if (/^\s*(import|export)\b/m.test(code))
        throw new Error('sw.js must not import or export (it shares a module with the app?)');
      if (!code.includes(PLACEHOLDER)) throw new Error(`sw.js has no ${PLACEHOLDER}`);
      const read = (p: string) => {
        const file = path.join(dir, p);
        return file.startsWith(dir) && existsSync(file) && statSync(file).isFile()
          ? readFileSync(file)
          : undefined;
      };
      for (const page of filesUnder(dir).filter((f) => f.endsWith('.html'))) {
        const file = path.join(dir, page);
        writeFileSync(file, withIntegrity(readFileSync(file, 'utf8'), read));
      }
      const headers = headersFile();
      writeFileSync(path.join(dir, '_headers'), headers);
      const assets = offlineAssets(filesUnder(dir), headers);
      writeFileSync(sw, code.replaceAll(PLACEHOLDER, JSON.stringify(assets)));
    },
  };
}
