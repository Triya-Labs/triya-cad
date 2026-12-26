// Encodes the M10-33 contract for .github/workflows/deploy.yml and apps/web/wrangler.jsonc
// (DEC-115): a push to `main` puts the production build on the staging Worker, a pushed `v*` tag
// whose version is the packages' own puts it on the production Worker and publishes the GitHub
// release from docs/releases. Both are Cloudflare Workers with static assets, deployed by a pinned
// Wrangler from GitHub's runner; the custom domains live in the committed Wrangler config. The
// Cloudflare token reaches the deploy step only, and nothing deploys until the owner has added it.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = path.resolve(import.meta.dirname, '../..');

interface Step {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}
interface Job {
  name?: string;
  if?: string;
  needs?: string | string[];
  'runs-on'?: string;
  strategy?: unknown;
  outputs?: Record<string, string>;
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  environment?: { name: string; url?: string };
  steps?: Step[];
}
interface Workflow {
  name: string;
  on: Record<string, unknown>;
  permissions?: Record<string, string>;
  concurrency?: { group: string; 'cancel-in-progress': unknown };
  env?: Record<string, string>;
  jobs: Record<string, Job>;
}
interface Route {
  pattern: string;
  custom_domain?: boolean;
}
interface WranglerEnv {
  name?: string;
  routes?: Route[];
  workers_dev?: boolean;
}
interface WranglerConfig extends WranglerEnv {
  compatibility_date: string;
  main?: string;
  assets?: { directory: string };
  env: Record<string, WranglerEnv>;
}

const load = (file: string) =>
  parse(readFileSync(path.join(root, '.github/workflows', file), 'utf8')) as Workflow;

/** Wrangler's JSONC as this file writes it: whole-line `//` comments, Prettier's trailing commas. */
const loadConfig = () =>
  JSON.parse(
    readFileSync(path.join(root, 'apps/web/wrangler.jsonc'), 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n')
      .replace(/,(\s*[}\]])/g, '$1'),
  ) as WranglerConfig;

const deployYml = load('deploy.yml');
const ci = load('ci.yml');
const jobs = deployYml.jobs;
const check = jobs['check']!;
const deploy = jobs['deploy']!;
const release = jobs['release']!;
const steps = deploy.steps ?? [];
const upload = steps.find((s) => s.run?.includes('wrangler@'));
const stepIndex = (pred: (s: Step) => boolean) => steps.findIndex(pred);
const runs = (line: string) => (s: Step) =>
  s.run?.split('\n').some((l) => l.trim() === line) ?? false;
const all = (job: Job) => JSON.stringify(job);

describe('deploy.yml triggers', () => {
  it('deploys main to staging, a v* tag to production, and a manual run', () => {
    expect(deployYml.on['push']).toMatchObject({ branches: ['main'], tags: ['v*'] });
    expect(deployYml.on).toHaveProperty('workflow_dispatch');
  });

  it('never runs PR code with the Cloudflare token', () => {
    expect(deployYml.on).not.toHaveProperty('pull_request');
    expect(deployYml.on).not.toHaveProperty('pull_request_target');
    expect(deployYml.on).not.toHaveProperty('workflow_run');
  });

  it("is not CI: auto-merge waits for CI alone, and the required checks' names stay CI's", () => {
    expect(deployYml.name).not.toBe(ci.name);
    const ciNames = Object.values(ci.jobs).map((j) => j.name);
    for (const j of Object.values(jobs)) expect(ciNames).not.toContain(j.name);
  });

  it('never cuts an upload in half, and keeps staging and production apart', () => {
    expect(deployYml.concurrency?.group).toContain("'production'");
    expect(deployYml.concurrency?.group).toContain("'staging'");
    expect(deployYml.concurrency?.['cancel-in-progress']).toBe(false);
  });

  it('picks production only for a tag, everything else is staging', () => {
    const target = deploy.env?.['TARGET'] ?? '';
    expect(target).toContain("startsWith(github.ref, 'refs/tags/v')");
    expect(target).toMatch(/&& 'production' \|\| 'staging'/);
    // `env` is not available to `environment`, so it repeats TARGET's expression.
    expect(deploy.environment?.name).toBe(target);
  });
});

describe('deploy.yml until the owner adds the Cloudflare secrets', () => {
  it('a small check job finds the secrets before any build', () => {
    const run = (check.steps ?? []).map((s) => s.run ?? '').join('\n');
    expect(run).toContain('CLOUDFLARE_API_TOKEN');
    expect(run).toContain('CLOUDFLARE_ACCOUNT_ID');
    expect(check.outputs).toHaveProperty('ready');
    expect(deploy.needs).toBe('check');
    expect(deploy.if).toContain("needs.check.outputs.ready == 'true'");
  });

  it('a merge to main without them is a notice, a release tag without them an error', () => {
    const run = (check.steps ?? []).map((s) => s.run ?? '').join('\n');
    expect(run).toContain('::notice');
    expect(run).toContain('::error');
    expect(run).toContain('refs/tags/v');
  });
});

describe('deploy.yml build and deploy', () => {
  it('is one deploy job on one runner (DEC-075: threads share the runners)', () => {
    expect(deploy.strategy).toBeUndefined();
  });

  it('a release tag must be the packages version, have release notes and be on main', () => {
    const guard = steps.find((s) => s.run?.includes('package.json'));
    expect(guard?.if).toContain("env.TARGET == 'production'");
    expect(guard?.run).toContain('docs/releases/');
    expect(guard?.run).toContain('merge-base --is-ancestor');
    expect(guard?.run).toContain('::error');
    expect(steps.indexOf(guard!)).toBeLessThan(stepIndex(runs('pnpm install --frozen-lockfile')));
    const checkout = steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    // merge-base needs main's history.
    expect(checkout?.with?.['fetch-depth']).toBe(0);
  });

  it('builds the production build, its _headers included, as CI does', () => {
    const checkout = steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with).toMatchObject({ submodules: 'recursive' });
    expect(checkout?.with?.['persist-credentials']).toBe(false);
    const install = stepIndex(runs('pnpm install --frozen-lockfile'));
    const build = stepIndex(runs('pnpm build'));
    expect(install).toBeGreaterThan(0);
    expect(build).toBeGreaterThan(install);
    expect(steps.indexOf(upload!)).toBeGreaterThan(build);
  });

  it('deploys with a pinned Wrangler, the committed config and the chosen environment', () => {
    expect(upload?.run).toMatch(/wrangler@\d+\.\d+\.\d+ deploy/);
    expect(upload?.run).toContain('--config apps/web/wrangler.jsonc');
    expect(upload?.run).toContain('--env "$TARGET"');
    expect(upload?.run).not.toContain('pages deploy');
  });

  it('explains a refused upload: which secret or token setting to fix (M10-35)', () => {
    // Wrangler said only "No access to the specified resource" on the first staging runs.
    const run = upload?.run ?? '';
    expect(run).toMatch(/if npx --yes wrangler@\S+ deploy /);
    expect(run).toContain('bash scripts/cloudflare-access.sh');
    expect(run.indexOf('bash scripts/cloudflare-access.sh')).toBeGreaterThan(
      run.indexOf('wrangler@'),
    );
    expect(run.trim().endsWith('exit 1')).toBe(true);
  });

  it('gives the Cloudflare token to the deploy step only, and the deploy no write access', () => {
    expect(deployYml.permissions).toEqual({ contents: 'read' });
    expect(deploy.permissions).toBeUndefined();
    expect(JSON.stringify(deployYml.env ?? {})).not.toContain('secrets.');
    expect(JSON.stringify(deploy.env ?? {})).not.toContain('secrets.');
    for (const s of steps) {
      if (JSON.stringify(s.env ?? {}).includes('secrets.')) expect(s).toBe(upload);
    }
    expect(upload?.env?.['CLOUDFLARE_API_TOKEN']).toBe('${{ secrets.CLOUDFLARE_API_TOKEN }}');
    expect(upload?.env?.['CLOUDFLARE_ACCOUNT_ID']).toBe('${{ secrets.CLOUDFLARE_ACCOUNT_ID }}');
    expect(all(release)).not.toContain('CLOUDFLARE');
  });

  it("shows the site's address on the run and on the environment", () => {
    expect(deploy.environment?.url).toBe('${{ steps.site.outputs.url }}');
    const site = steps.find((s) => s.id === 'site');
    expect(site?.run).toContain('wrangler.jsonc');
    expect(site?.run).toContain('GITHUB_OUTPUT');
    expect(upload?.run).toContain('GITHUB_STEP_SUMMARY');
  });
});

describe('deploy.yml GitHub release', () => {
  it('runs after a production deploy only, with write access to releases only', () => {
    expect(release.needs).toBe('deploy');
    expect(release.if).toContain("startsWith(github.ref, 'refs/tags/v')");
    expect(release.permissions).toEqual({ contents: 'write' });
  });

  it('publishes the notes from docs/releases, a pre-release for a version with a hyphen', () => {
    const run = (release.steps ?? []).map((s) => s.run ?? '').join('\n');
    expect(run).toContain('gh release create');
    expect(run).toContain('--notes-file "docs/releases/$TAG.md"');
    expect(run).toContain('--prerelease');
    expect(run).toContain('--verify-tag');
    // A release made on GitHub's page, or by an earlier run, is kept; only empty notes and the
    // pre-release flag are filled in.
    expect(run).toContain('gh release view');
    expect(run).toContain('gh release edit "$TAG" --repo "$GITHUB_REPOSITORY" --notes-file');
  });

  it('titles a beta the way the owner names it: v1.1.0-beta is "Triya CAD v1.1.0 Beta"', () => {
    // Owner 2026-12-26: "just name it v1.1.0 Beta". The tag stays semver (the version check and
    // the error report's schema need it); only the GitHub release's title reads as a name.
    const run = (release.steps ?? []).map((s) => s.run ?? '').join('\n');
    const line = run.split('\n').find((l) => l.trim().startsWith('title='));
    expect(line, 'a title= line in the release step').toBeDefined();
    expect(run).toContain('--title "$title"');
    const titleOf = (tag: string) =>
      execFileSync('bash', ['-c', `${line}\nprintf '%s' "$title"`], {
        env: { ...process.env, TAG: tag },
        encoding: 'utf8',
      });
    expect(titleOf('v1.1.0-beta')).toBe('Triya CAD v1.1.0 Beta');
    expect(titleOf('v1.0.0-beta.2')).toBe('Triya CAD v1.0.0 Beta 2');
    expect(titleOf('v1.0.0')).toBe('Triya CAD v1.0.0');
    expect(titleOf('v1.2.0-rc.1')).toBe('Triya CAD v1.2.0-rc.1');
  });
});

describe('apps/web/wrangler.jsonc', () => {
  const config = loadConfig();

  it('is static assets only: the build output, no Worker script', () => {
    expect(config.assets?.directory).toBe('./dist');
    expect(config.main).toBeUndefined();
    expect(config.compatibility_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('has a staging and a production Worker, each on its own custom domain', () => {
    expect(Object.keys(config.env).sort()).toEqual(['production', 'staging']);
    // The names Wrangler gives them are <name>-<env>; the dashboard shows those.
    expect(config.name).toBe('triya-cad');
    expect(config.env['production']?.name).toBeUndefined();
    expect(config.env['staging']?.name).toBeUndefined();
    expect(config.env['production']?.routes).toEqual([
      { pattern: 'triya-cad.openengtools.com', custom_domain: true },
    ]);
    const staging = config.env['staging']?.routes ?? [];
    expect(staging).toHaveLength(1);
    expect(staging[0]?.custom_domain).toBe(true);
    expect(staging[0]?.pattern).toMatch(/\.openengtools\.com$/);
    expect(staging[0]?.pattern).not.toBe('triya-cad.openengtools.com');
  });

  it('serves production at its own domain only, staging also at workers.dev', () => {
    expect(config.env['production']?.workers_dev).toBe(false);
    expect(config.env['staging']?.workers_dev).toBe(true);
  });

  it('replaces the Pages preview (DEC-107), so nothing else deploys to Cloudflare', () => {
    expect(existsSync(path.join(root, '.github/workflows/preview.yml'))).toBe(false);
  });

  it('is not at the repository root, where the dashboard Workers Builds would read it', () => {
    for (const f of ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml']) {
      expect(existsSync(path.join(root, f))).toBe(false);
    }
  });
});
