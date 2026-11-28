# M10-05 security and privacy review

Date: 2026-11-28. Scope: the production build (`apps/web/dist`) as Cloudflare Pages serves it, the
error-report worker (`services/report-worker`) and the dependencies the app ships. Requirements:
PRD §7 (privacy and security), §9 (licensing), G6; decision DEC-101.

## Checklist

| Item | Result | Evidence |
|---|---|---|
| Content Security Policy | Pass. Every path is served with `default-src 'none'` and only what the app uses (below); no inline script, no eval, no other origin but the error report. | `apps/web/security.ts`; build writes `dist/_headers`; `apps/web/test/security.test.ts`; `tests/e2e/offline/security.spec.ts` ("a working session breaks no rule of the policy", "refuses inline script, eval, other sites and blob: workers") |
| Other security headers | Pass. `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy` (camera, microphone, geolocation, payment, USB off), HSTS one year. | same; "serves every path with the security headers" |
| No third-party scripts | Pass. Both pages load only `/assets/` files; the build fails on an inline `<script>` or one from another origin; `script-src 'self'` refuses any at run time; every bundled npm package is in the audited closure. | `withIntegrity` in `apps/web/security.ts`; security spec ("ships no package the licence audit did not read") |
| Subresource Integrity | Pass. Every script, module preload and stylesheet of `/` and `/help/` carries `integrity="sha384-…"` of its bytes. Limit: chunks the entry imports at run time and worker scripts have no integrity attribute in the platform (no import map is used); they are hash-named, immutable, same-origin files under `script-src 'self'`. | security spec ("…every page with integrity") |
| Offline / no network | Pass, unchanged: `tests/e2e/offline/no-network.spec.ts`, `pwa.spec.ts` (T8), now also under the policy, as every production-build spec (offline, perf, Firefox/WebKit degraded mode) is served with `_headers`. | `tests/e2e/app/static.ts` |
| Clear all local data | Pass, unchanged: `tests/e2e/ui/settings.spec.ts` (IndexedDB and OPFS left empty), `tests/e2e/offline/pwa.spec.ts` (worker unregistered, caches deleted), `apps/web/test/local-data.test.ts`. | |
| Error report | Pass. Sent only on Send Report (`error-report.spec.ts`), payload holds no drawing content (M10-07); the policy's `connect-src` names `https://report.openengtools.com` and nothing else. The worker refuses other origins, bodies over 16 KiB, fields outside the schema, and more than 10 reports an hour per address; it stores and logs no body. Deployment is the owner's (M10-08). | `services/report-worker/README.md`, its tests |
| Licence audit | Pass after one fix: every package of the app's dependency closure has an allowed licence (MIT, Apache-2.0 here) and is named in `ATTRIBUTION.md`. React DOM's `scheduler` was not named; it is now, on React's row. Non-npm components (acad-ts, PlaneGCS LGPL-2.1+ as a separate module, Eigen MPL-2.0 inside it per DEC-080, Hershey fonts, the en_US dictionary, Fluent icons, re-authored patterns, linetypes, plot styles and templates) have their rows. No GPL/AGPL, no Autodesk files. Full licence texts in the About dialog: M10-09. | `tests/ci/licenses.test.ts` |
| Script injection from drawings | Pass. No `dangerouslySetInnerHTML`; the one `innerHTML` (the UCS icon) is built from numbers. Drawing hyperlinks are written into exported PDFs, never opened by the app. | code review |
| Cross-window messages | Pass. The app listens only to its own workers, `MessageChannel` ports and its service worker (same-origin by construction). | code review |
| Secrets in the repository | Pass. No tokens or keys committed (scan for GitHub, AWS and PEM key patterns); the report worker's token is a Wrangler secret. | |

## The policy

```
default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline';
img-src 'self' blob: data:; connect-src 'self' https://report.openengtools.com; worker-src 'self';
manifest-src 'self'; object-src blob:; frame-src blob:; base-uri 'none'; form-action 'none';
frame-ancestors 'none'
```

Each allowance and why is commented in `apps/web/security.ts` and recorded in DEC-101. The two
that are not the strictest possible: `'wasm-unsafe-eval'` (compiling the PlaneGCS module; its glue
is built with `-sDYNAMIC_EXECUTION=0`, so no `eval`), and `style-src 'unsafe-inline'` (React
renders `<style>` elements whose rules depend on palette state; style cannot run script).

## How the spec proves it

Served with `cspReports`, the test server adds a `report-uri` to the policy and collects what the
browser reports from every page and worker; the console is read too (a viewer tab on `about:blank`
reports only there). A session on the production build installs the service worker, opens a DWG
and a DXF, draws a PDF underlay (pdf.js and its worker), runs Auto Constrain (the PlaneGCS
WebAssembly), underlines a misspelled word (the spelling worker), publishes a PDF to its viewer tab,
opens the help with F1 and sends an error report: no violation. A second test injects an inline
script, evals, fetches and loads a picture from another site and starts a blob: worker: each is
refused and reported, so the first test's empty list is not an empty net. Removing
`'wasm-unsafe-eval'` or `blob:` from `img-src` makes the session test fail.
