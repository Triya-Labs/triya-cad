// M10-05 (PRD §7, DEC-101): the production build's security headers and Subresource Integrity.
// The policy itself is checked against the running app by tests/e2e/offline/security.spec.ts;
// here, what it says and how the build writes it.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CSP_DIRECTIVES,
  REPORT_ORIGIN,
  contentSecurityPolicy,
  headersFile,
  headersFor,
  integrityOf,
  securityHeaders,
  withIntegrity,
} from '../security';

const directive = (name: string) => CSP_DIRECTIVES.find((d) => d[0] === name)?.slice(1);

describe('Content Security Policy', () => {
  it('allows nothing by default and scripts only from the app, with no eval', () => {
    expect(directive('default-src')).toEqual(["'none'"]);
    expect(directive('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    const policy = contentSecurityPolicy();
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).toMatch(/script-src [^;]*$|script-src [^;]*;/);
    expect(policy.match(/script-src [^;]*/)![0]).not.toContain('unsafe-inline');
  });

  it('reaches no origin but its own and the error report', () => {
    expect(REPORT_ORIGIN).toBe('https://report.openengtools.com');
    expect(directive('connect-src')).toEqual(["'self'", REPORT_ORIGIN]);
    // No directive names another host: http(s) sources appear in connect-src alone.
    for (const [name, ...sources] of CSP_DIRECTIVES) {
      const hosts = sources.filter((s) => /^https?:|^\*|^[a-z0-9.-]+\.[a-z]+$/.test(s));
      expect(hosts, name).toEqual(name === 'connect-src' ? [REPORT_ORIGIN] : []);
    }
  });

  it('is never framed and has no base or form targets', () => {
    expect(directive('frame-ancestors')).toEqual(["'none'"]);
    expect(directive('base-uri')).toEqual(["'none'"]);
    expect(directive('form-action')).toEqual(["'none'"]);
    expect(securityHeaders()['X-Frame-Options']).toBe('DENY');
  });

  it('names each directive once', () => {
    const names = CSP_DIRECTIVES.map((d) => d[0]);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('_headers', () => {
  it("gives every path the security headers, in Cloudflare Pages' format", () => {
    const file = headersFile();
    expect(file.split('\n')).toContain('/*');
    for (const path of ['/', '/help/', '/assets/index-D4K99R4V.js', '/sw.js']) {
      expect(headersFor(file, path), path).toEqual(securityHeaders());
    }
    expect(headersFor(file, '/')['Content-Security-Policy']).toBe(contentSecurityPolicy());
  });

  it('reads rules by path pattern, later rules adding to earlier ones', () => {
    const file = ['/*', '  A: 1', '/assets/*', '  B: 2', '  A: 3', '/help', '  C: 4', ''].join(
      '\n',
    );
    expect(headersFor(file, '/')).toEqual({ A: '1' });
    expect(headersFor(file, '/assets/x.js')).toEqual({ A: '3', B: '2' });
    expect(headersFor(file, '/help')).toEqual({ A: '1', C: '4' });
    expect(headersFor(file, '/help/')).toEqual({ A: '1' });
  });

  it('keeps each line within what Pages reads (2,000 characters)', () => {
    for (const line of headersFile().split('\n')) expect(line.length).toBeLessThanOrEqual(2000);
  });
});

describe('Subresource Integrity', () => {
  const files: Record<string, string> = {
    '/assets/index-B_KHGlZ1.js': 'console.log(1)',
    '/assets/reference--KJqQRMb.js': 'export const r = 2;',
    '/assets/index-0boZbgHh.css': 'body{margin:0}',
  };
  const read = (p: string) => (p in files ? new TextEncoder().encode(files[p]) : undefined);
  const PAGE = [
    '<link rel="manifest" href="/manifest.webmanifest" />',
    '<link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />',
    '<script type="module" crossorigin src="/assets/index-B_KHGlZ1.js"></script>',
    '<link rel="modulepreload" crossorigin href="/assets/reference--KJqQRMb.js">',
    '<link rel="stylesheet" crossorigin href="/assets/index-0boZbgHh.css">',
  ].join('\n');

  it('names the SHA-384 of every script, module preload and stylesheet a page loads', () => {
    const sri = (s: string) => `sha384-${createHash('sha384').update(s).digest('base64')}`;
    expect(integrityOf(new TextEncoder().encode('abc'))).toBe(sri('abc'));
    const out = withIntegrity(PAGE, read).split('\n');
    expect(out[0]).toBe(PAGE.split('\n')[0]);
    expect(out[1]).toBe(PAGE.split('\n')[1]);
    expect(out[2]).toBe(
      `<script type="module" crossorigin src="/assets/index-B_KHGlZ1.js" integrity="${sri(files['/assets/index-B_KHGlZ1.js']!)}"></script>`,
    );
    expect(out[3]).toBe(
      `<link rel="modulepreload" crossorigin href="/assets/reference--KJqQRMb.js" integrity="${sri(files['/assets/reference--KJqQRMb.js']!)}">`,
    );
    expect(out[4]).toContain(`integrity="${sri(files['/assets/index-0boZbgHh.css']!)}"`);
    // Once is enough: a page already done is left as it is.
    expect(withIntegrity(out.join('\n'), read)).toBe(out.join('\n'));
  });

  it('refuses a page with an inline script, or one loading from elsewhere or a missing file', () => {
    expect(() => withIntegrity('<script>alert(1)</script>', read)).toThrow(/inline script/);
    expect(() =>
      withIntegrity('<script type="module" src="https://cdn.example/x.js"></script>', read),
    ).toThrow(/another origin/);
    expect(() => withIntegrity('<link rel="stylesheet" href="//cdn.example/x.css">', read)).toThrow(
      /another origin/,
    );
    expect(() => withIntegrity('<script src="/assets/gone.js"></script>', read)).toThrow(
      /does not have/,
    );
  });
});
