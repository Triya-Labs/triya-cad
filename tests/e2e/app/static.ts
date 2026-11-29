// A static server for the production build (M2-19): the service worker exists only in
// `apps/web/dist` (`pnpm build`), which the offline suite serves here, on a free port, as a
// static host would. A test can replace a file's body (a new `sw.js` stands for a new version)
// and stop the server to take the app offline.
//
// Each response carries the headers the build's `_headers` file gives its path, as Cloudflare
// Pages serves them (M10-05): the Content Security Policy holds in every production-build spec.
// `_headers` itself is not served, as on Pages.
//
// With `{ compress: true }` text, script and WebAssembly responses are gzipped for a browser that
// accepts it, as Pages compresses them (M10-01 part 3, PRD §12 T1's first load), and `sent` holds
// the bytes each response put on the wire.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { headersFor } from '../../../apps/web/security';

export const DIST = path.join(import.meta.dirname, '../../../apps/web/dist');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
};

export interface StaticApp {
  readonly url: string;
  /** Paths the server was asked for, in order. */
  readonly served: string[];
  /** Each response, in order: its path, the bytes sent (compressed when it was) and the file's. */
  readonly sent: SentResponse[];
  /** Serves `body` for `pathname` instead of the built file. */
  override(pathname: string, body: string): void;
  /**
   * The Content Security Policy violations the browser reported, when served with
   * `{ cspReports: true }` (the policy then also names this server's `report-uri`): from the
   * pages and every worker, as each takes the policy of the script it was started from.
   */
  readonly violations: CspViolation[];
  close(): Promise<void>;
}

/** A report a browser posts to a policy's `report-uri`. */
export interface CspViolation {
  readonly 'document-uri'?: string;
  readonly 'blocked-uri'?: string;
  readonly 'violated-directive'?: string;
  readonly 'effective-directive'?: string;
  readonly 'source-file'?: string;
  readonly 'line-number'?: number;
}

/** A response the server sent. */
export interface SentResponse {
  readonly path: string;
  /** Bytes of the body as sent: gzipped when the server compressed it. */
  readonly bytes: number;
  /** Bytes of the file itself. */
  readonly raw: number;
  /** When it was sent (`Date.now()`). */
  readonly at: number;
}

const REPORTS = '/__csp-report';

/** What Pages compresses: text, scripts, JSON, SVG and WebAssembly (not images it can't shrink). */
const COMPRESSED = /^(text\/|application\/(json|manifest\+json|wasm)|image\/svg)/;

export async function serveBuild(
  options: { cspReports?: boolean; compress?: boolean } = {},
): Promise<StaticApp> {
  if (!existsSync(path.join(DIST, 'sw.js')))
    throw new Error(`no production build in ${DIST}: run \`pnpm build\` first`);
  const headersPath = path.join(DIST, '_headers');
  if (!existsSync(headersPath)) throw new Error(`no _headers in ${DIST}: rebuild`);
  const headersFile = readFileSync(headersPath, 'utf8');
  const overrides = new Map<string, string>();
  const served: string[] = [];
  const sent: SentResponse[] = [];
  const violations: CspViolation[] = [];
  const gzipped = new Map<string, Buffer>();
  const server: Server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (req.method === 'POST' && pathname === REPORTS) {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString('utf8')));
      req.on('end', () => {
        try {
          const report = (JSON.parse(body) as { 'csp-report'?: CspViolation })['csp-report'];
          if (report) violations.push(report);
        } catch {
          violations.push({ 'blocked-uri': `unreadable report: ${body.slice(0, 200)}` });
        }
        res.writeHead(204).end();
      });
      return;
    }
    served.push(pathname);
    if (pathname === '/_headers') {
      res.writeHead(404).end();
      return;
    }
    let file = path.join(DIST, pathname);
    if (!file.startsWith(DIST)) {
      res.writeHead(403).end();
      return;
    }
    // A folder is its index.html (the help pages, /help/, M10-04), as a static host serves it, and
    // a path that is no file is the app (as a static host's SPA fallback).
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!existsSync(file)) file = path.join(DIST, 'index.html');
    const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
    const body = overrides.get(pathname) ?? readFileSync(file);
    // As a host would: hashed assets forever, everything else revalidated.
    const cache = pathname.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache';
    const headers = headersFor(headersFile, pathname);
    const csp = headers['Content-Security-Policy'];
    if (options.cspReports && csp)
      headers['Content-Security-Policy'] = `${csp}; report-uri ${REPORTS}`;
    const raw = Buffer.from(body);
    const gzip =
      options.compress &&
      COMPRESSED.test(type) &&
      /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
    let out: Buffer = raw;
    if (gzip) {
      out = gzipped.get(file) ?? gzipSync(raw);
      if (!overrides.has(pathname)) gzipped.set(file, out);
    }
    sent.push({ path: pathname, bytes: out.length, raw: raw.length, at: Date.now() });
    res
      .writeHead(200, {
        ...headers,
        'content-type': type,
        'cache-control': cache,
        ...(gzip && { 'content-encoding': 'gzip', vary: 'Accept-Encoding' }),
      })
      .end(out);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  return {
    url: `http://127.0.0.1:${address.port}/`,
    served,
    sent,
    violations,
    override: (p, body) => overrides.set(p, body),
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
