// Encodes the M10-15 contract for .github/workflows/preview.yml (DEC-107): a Cloudflare Pages
// preview of the production build, `main` at a stable preview address and each same-repository
// PR at its own, never the production deploy (M10-06), and nothing at all until the owner has
// named the Pages project. The Cloudflare token reaches the deploy step only.
import { readFileSync } from 'node:fs';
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
  'runs-on'?: string;
  strategy?: unknown;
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

const load = (file: string) =>
  parse(readFileSync(path.join(root, '.github/workflows', file), 'utf8')) as Workflow;

const preview = load('preview.yml');
const ci = load('ci.yml');
const jobs = Object.values(preview.jobs);
const job = jobs[0]!;
const steps = job.steps ?? [];
const deploy = steps.find((s) => s.run?.includes('pages deploy'));
const stepIndex = (pred: (s: Step) => boolean) => steps.findIndex(pred);
const runs = (line: string) => (s: Step) =>
  s.run?.split('\n').some((l) => l.trim() === line) ?? false;

describe('preview.yml triggers', () => {
  it('previews main, every PR push and a manual run', () => {
    expect(preview.on).toHaveProperty('push');
    expect(preview.on['push']).toMatchObject({ branches: ['main'] });
    expect(preview.on).toHaveProperty('pull_request');
    // A claim PR leaves draft when its work is ready; that is when its preview is worth having.
    expect((preview.on['pull_request'] as { types: string[] }).types).toContain('ready_for_review');
    expect(preview.on).toHaveProperty('workflow_dispatch');
  });

  it('never runs PR code with the repository secrets (no pull_request_target)', () => {
    expect(preview.on).not.toHaveProperty('pull_request_target');
    expect(preview.on).not.toHaveProperty('workflow_run');
  });

  it("is not CI: auto-merge waits for CI alone, and the required checks' names stay CI's", () => {
    expect(preview.name).not.toBe(ci.name);
    const ciNames = Object.values(ci.jobs).map((j) => j.name);
    for (const j of jobs) expect(ciNames).not.toContain(j.name);
  });

  it('supersedes an older preview of the same branch', () => {
    expect(preview.concurrency?.group).toContain('github.ref');
    expect(preview.concurrency?.['cancel-in-progress']).toBe(true);
  });
});

describe('preview.yml until the owner switches it on', () => {
  it('starts no runner until the Pages project is named (a repository variable)', () => {
    expect(job.if).toContain("vars.CLOUDFLARE_PAGES_PROJECT != ''");
  });

  it('skips draft PRs and PRs from forks, which get no secrets', () => {
    expect(job.if).toContain('github.event.pull_request.head.repo.full_name == github.repository');
    expect(job.if).toContain('!github.event.pull_request.draft');
  });

  it('fails with a message naming each missing secret before it builds anything', () => {
    const check = stepIndex((s) => s.run?.includes('CLOUDFLARE_API_TOKEN') ?? false);
    expect(check).toBeGreaterThanOrEqual(0);
    expect(check).toBeLessThan(stepIndex(runs('pnpm install --frozen-lockfile')));
    expect(steps[check]!.run).toContain('CLOUDFLARE_ACCOUNT_ID');
    expect(steps[check]!.run).toContain('::error');
  });
});

describe('preview.yml build and deploy', () => {
  it('is one job on one runner (DEC-075: two threads share the runners)', () => {
    expect(jobs).toHaveLength(1);
    expect(job.strategy).toBeUndefined();
  });

  it('builds the production build, its _headers included, as CI does', () => {
    const checkout = steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with).toMatchObject({ submodules: 'recursive' });
    // The build runs the repository's scripts; they need no push access.
    expect(checkout?.with?.['persist-credentials']).toBe(false);
    const install = stepIndex(runs('pnpm install --frozen-lockfile'));
    const build = stepIndex(runs('pnpm build'));
    expect(install).toBeGreaterThan(0);
    expect(build).toBeGreaterThan(install);
    expect(steps.indexOf(deploy!)).toBeGreaterThan(build);
  });

  it('uploads apps/web/dist with a pinned Wrangler', () => {
    expect(deploy?.run).toMatch(/wrangler@\d+\.\d+\.\d+ pages deploy apps\/web\/dist/);
    expect(deploy?.run).toContain('--project-name="$CLOUDFLARE_PAGES_PROJECT"');
    expect(deploy?.run).toContain('--branch="$PREVIEW_BRANCH"');
    expect(deploy?.run).toContain('--commit-hash=');
  });

  it("deploys to a preview branch, never the project's production branch", () => {
    const branch = steps.find((s) => s.run?.includes('PREVIEW_BRANCH='));
    expect(branch?.run).toContain('pr-${{ github.event.pull_request.number }}');
    expect(branch?.run).toContain('preview');
    for (const s of steps) {
      expect(s.run ?? '').not.toMatch(/--branch[= ]"?(main|production)\b/);
      expect(s.run ?? '').not.toContain('PREVIEW_BRANCH=main');
      expect(s.run ?? '').not.toContain('PREVIEW_BRANCH=production');
    }
  });

  it('gives the Cloudflare token to the deploy step only, and the job no write access', () => {
    expect(preview.permissions).toEqual({ contents: 'read' });
    expect(JSON.stringify(preview.env ?? {})).not.toContain('secrets.');
    expect(JSON.stringify(job.env ?? {})).not.toContain('secrets.');
    for (const s of steps) {
      const usesToken = JSON.stringify(s.env ?? {}).includes('secrets.CLOUDFLARE_API_TOKEN');
      const isCheck = s.run?.includes('::error') ?? false;
      if (usesToken) expect(s === deploy || isCheck).toBe(true);
    }
    expect(deploy?.env?.['CLOUDFLARE_API_TOKEN']).toBe('${{ secrets.CLOUDFLARE_API_TOKEN }}');
    expect(deploy?.env?.['CLOUDFLARE_ACCOUNT_ID']).toBe('${{ secrets.CLOUDFLARE_ACCOUNT_ID }}');
  });

  it("shows the preview's address on the run and on the PR's deployment", () => {
    expect(job.environment?.name).toBe('preview');
    expect(job.environment?.url).toBe(`\${{ steps.${deploy?.id}.outputs.url }}`);
    expect(deploy?.run).toContain('GITHUB_OUTPUT');
    expect(deploy?.run).toContain('GITHUB_STEP_SUMMARY');
  });
});
