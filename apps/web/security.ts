// The production build's security headers and Subresource Integrity (M10-05, PRD §7, DEC-101).
//
// The app is static files on Cloudflare Pages (ARCHITECTURE.md §18), which reads the response
// headers of each path from a `_headers` file at the top of the output; `pwa-plugin.ts` writes it
// from `headersFile()` once the build is written, and the offline suite's static server
// (tests/e2e/app/static.ts) serves the build with the same file, so every production-build spec
// runs under this policy. The service worker caches the responses with their headers, so the
// policy holds offline too.
//
// Node only (build time): nothing here ships in the app.
import { createHash } from 'node:crypto';
import { REPORT_URL } from './src/error-report/schema';

/** Where the user-confirmed error report goes (M7-08): the only other origin the app may reach. */
export const REPORT_ORIGIN = new URL(REPORT_URL).origin;

/**
 * The Content Security Policy, directive by directive. Nothing is allowed by default; each
 * directive names what the app itself uses (found by `tests/e2e/offline/security.spec.ts`, which
 * fails on any violation):
 */
export const CSP_DIRECTIVES: readonly (readonly [string, ...string[]])[] = [
  ['default-src', "'none'"],
  // The app's own modules only: no inline script, no eval. 'wasm-unsafe-eval' lets the engine
  // worker compile the PlaneGCS solver module (M9-01; built with -sDYNAMIC_EXECUTION=0, so its
  // glue needs no eval).
  ['script-src', "'self'", "'wasm-unsafe-eval'"],
  // The stylesheet, plus the <style> elements React renders for state-dependent rules (the
  // Layers palette's search and column rules, Quick Properties' row count) and style
  // attributes. Styles cannot run script; the rules are built from the app's own state.
  ['style-src', "'self'", "'unsafe-inline'"],
  // Pictures the app makes itself: thumbnails and attached images as blob: URLs, a plot's SVG
  // drawn to PNG as a blob: (render's rasterizeSvg), the canvas cursor and the Image Adjust
  // preview as data: URLs.
  ['img-src', "'self'", 'blob:', 'data:'],
  // The app's files (the solver's WebAssembly, the start screen's samples) and the error report.
  ['connect-src', "'self'", REPORT_ORIGIN],
  // The I/O, engine, render, spell-check and pdf.js workers, all built files of the app.
  ['worker-src', "'self'"],
  ['manifest-src', "'self'"],
  // Publish's "Open in viewer when done" shows a PDF in an <embed> of its own blob: URL
  // (PublishDialog.tsx), which Chromium's viewer then frames; no plugin content or frame from
  // anywhere else.
  ['object-src', 'blob:'],
  ['frame-src', 'blob:'],
  ['base-uri', "'none'"],
  ['form-action', "'none'"],
  // Never inside another site's frame (clickjacking).
  ['frame-ancestors', "'none'"],
];

/** The policy as a header value. */
export function contentSecurityPolicy(): string {
  return CSP_DIRECTIVES.map((d) => d.join(' ')).join('; ');
}

/** Every response's security headers. */
export function securityHeaders(): Record<string, string> {
  return {
    'Content-Security-Policy': contentSecurityPolicy(),
    // Scripts and styles only with their own types.
    'X-Content-Type-Options': 'nosniff',
    // Links to GitHub and openengtools.com say nothing about the page they were followed from.
    'Referrer-Policy': 'no-referrer',
    // Browsers without frame-ancestors.
    'X-Frame-Options': 'DENY',
    // A page of another site that opens the app (or that the app opens) gets no handle on it.
    'Cross-Origin-Opener-Policy': 'same-origin',
    // Other sites cannot load the app's files into their pages.
    'Cross-Origin-Resource-Policy': 'same-origin',
    // Device features the app never uses. (Local fonts, the clipboard and file access stay
    // available: Settings > Fonts, copy and paste, open and save use them.)
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    // HTTPS only from the first visit on; Pages serves HTTPS only.
    'Strict-Transport-Security': 'max-age=31536000',
  };
}

/** Cloudflare Pages' `_headers` file: the headers above for every path. */
export function headersFile(headers: Record<string, string> = securityHeaders()): string {
  const lines = Object.entries(headers).map(([k, v]) => `  ${k}: ${v}`);
  return [
    '# Written by apps/web/pwa-plugin.ts from apps/web/security.ts (M10-05).',
    '/*',
    ...lines,
    '',
  ].join('\n');
}

/**
 * The headers a `_headers` file gives `pathname`: the rules whose pattern (a path, `*` matching
 * any run of characters) matches it, in order, as Pages applies them.
 */
export function headersFor(file: string, pathname: string): Record<string, string> {
  const out: Record<string, string> = {};
  let applies = false;
  for (const line of file.split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const pattern = new RegExp(
        `^${line
          .trim()
          .split('*')
          .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
          .join('.*')}$`,
      );
      applies = pattern.test(pathname);
      continue;
    }
    if (!applies) continue;
    const at = line.indexOf(':');
    if (at < 0) throw new Error(`_headers: no "name: value" in ${JSON.stringify(line)}`);
    out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return out;
}

/** `sha384-…` of `bytes`, as an `integrity` attribute names it. */
export function integrityOf(bytes: Uint8Array): string {
  return `sha384-${createHash('sha384').update(bytes).digest('base64')}`;
}

// The tags of a built page that load script or style: Vite writes each on its own, attributes
// double-quoted (or bare, as `crossorigin`).
const TAG = /<(script|link)\b([^>]*)>/g;
const ATTR = /([a-z-]+)(?:="([^"]*)")?/g;

/**
 * A built page with an `integrity` attribute on every script, module preload and stylesheet it
 * loads, so the browser runs none whose bytes differ from the build's (a tampered host, a cache
 * gone bad). `read` gives a file of the build by its path from the root (`/assets/…`), or
 * undefined if there is none.
 *
 * Throws on what the policy refuses anyway, so a build cannot ship it: a script with no `src`
 * (inline), a script, preload or stylesheet from another origin, or one the build lacks.
 */
export function withIntegrity(
  html: string,
  read: (path: string) => Uint8Array | undefined,
): string {
  return html.replace(TAG, (tag, name: string, attrs: string) => {
    const a = new Map<string, string>();
    for (const m of attrs.matchAll(ATTR)) a.set(m[1]!, m[2] ?? '');
    const rel = a.get('rel') ?? '';
    const loads = name === 'script' || /^(modulepreload|stylesheet|preload)$/.test(rel);
    if (!loads) return tag;
    const url = name === 'script' ? a.get('src') : a.get('href');
    if (url === undefined) throw new Error(`inline ${name} in a built page: ${tag}`);
    if (!url.startsWith('/') || url.startsWith('//'))
      throw new Error(`${name} from another origin in a built page: ${url}`);
    if (a.has('integrity')) return tag;
    const bytes = read(url);
    if (!bytes) throw new Error(`a built page loads ${url}, which the build does not have`);
    return tag.replace(/\s*\/?>$/, (end) => ` integrity="${integrityOf(bytes)}"${end}`);
  });
}
