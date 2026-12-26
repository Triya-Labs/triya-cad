// scripts/cloudflare-access.sh explains a failed `wrangler deploy` (deploy.yml, M10-35). Wrangler
// only says "No access to the specified resource" (the first two staging runs, 2026-12-13 and
// 2026-12-26), which does not tell the owner which of the two secrets, or which token setting, is
// wrong. The script asks Cloudflare's API what the token can see and names the one thing to fix.
// Here `curl` is a stand-in that answers from a table, so the test runs offline.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const ACCOUNT = '0123456789abcdef0123456789abcdef';
const OTHER = 'ffffffffffffffffffffffffffffffff';
const ZONE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

const bin = mkdtempSync(path.join(tmpdir(), 'cf-access-'));
// The stand-in prints the answer for the URL's path, from the JSON table in FAKE_CF, or
// Cloudflare's answer to a token it does not know.
writeFileSync(
  path.join(bin, 'curl'),
  `#!/usr/bin/env bash
url="\${@: -1}"
key="\${url#https://api.cloudflare.com/client/v4/}"
node -e 'const t = JSON.parse(process.env.FAKE_CF); const k = process.argv[1];
  process.stdout.write(t[k] ?? JSON.stringify({ success: false, errors: [{ code: 1000, message: "Invalid API Token" }], result: null }));' "$key"
`,
);
chmodSync(path.join(bin, 'curl'), 0o755);
afterAll(() => rmSync(bin, { recursive: true, force: true }));

const ok = (result: unknown) => JSON.stringify({ success: true, errors: [], result });
const active = ok({ id: 't', status: 'active' });
const accounts = (...ids: string[]) => ok(ids.map((id) => ({ id, name: 'x' })));
const zone = (account: string) =>
  ok([{ id: ZONE, name: 'openengtools.com', account: { id: account } }]);

function explain(table: Record<string, string>, accountId = ACCOUNT): string {
  try {
    return execFileSync('bash', [path.join(root, 'scripts/cloudflare-access.sh')], {
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        CLOUDFLARE_API_TOKEN: 'token',
        CLOUDFLARE_ACCOUNT_ID: accountId,
        FAKE_CF: JSON.stringify(table),
      },
      encoding: 'utf8',
    });
  } catch (e) {
    throw new Error(`the script must not fail itself: ${(e as { stdout?: string }).stdout}`, {
      cause: e,
    });
  }
}
const errors = (out: string) => out.split('\n').filter((l) => l.startsWith('::error::'));

describe('scripts/cloudflare-access.sh', () => {
  it('a token Cloudflare does not know: make a new one', () => {
    const out = explain({});
    expect(errors(out)).toHaveLength(1);
    expect(errors(out)[0]).toMatch(/CLOUDFLARE_API_TOKEN/);
    expect(errors(out)[0]).toMatch(/step 3/);
  });

  it('an account ID that is not 32 hex characters, a line break pasted with it, say', () => {
    const out = explain({ 'user/tokens/verify': active }, `${ACCOUNT}\n`);
    expect(errors(out)[0]).toMatch(/CLOUDFLARE_ACCOUNT_ID is not .*Account ID/);
    expect(errors(out)[0]).toMatch(/33 characters/);
  });

  it("the zone's ID pasted as the account ID", () => {
    const out = explain(
      {
        'user/tokens/verify': active,
        'accounts?per_page=50': accounts(ACCOUNT),
        'zones?name=openengtools.com': zone(ACCOUNT),
      },
      ZONE,
    );
    expect(errors(out)).toHaveLength(1);
    expect(errors(out)[0]).toMatch(/Zone ID/);
  });

  it('an account ID of another account than the one with openengtools.com', () => {
    const out = explain({
      'user/tokens/verify': active,
      'accounts?per_page=50': accounts(OTHER),
      'zones?name=openengtools.com': zone(OTHER),
    });
    expect(errors(out)).toHaveLength(1);
    expect(errors(out)[0]).toMatch(/not the account that holds openengtools\.com/);
  });

  it('a token whose Account Resources leave the account out', () => {
    const out = explain({
      'user/tokens/verify': active,
      'accounts?per_page=50': accounts(OTHER),
      'zones?name=openengtools.com': ok([]),
    });
    expect(errors(out)).toHaveLength(1);
    expect(errors(out)[0]).toMatch(/Account Resources/);
  });

  it('a token whose Zone Resources leave openengtools.com out', () => {
    const out = explain({
      'user/tokens/verify': active,
      'accounts?per_page=50': accounts(ACCOUNT),
      'zones?name=openengtools.com': ok([]),
      [`accounts/${ACCOUNT}/workers/scripts`]: ok([]),
    });
    expect(errors(out)).toHaveLength(1);
    expect(errors(out)[0]).toMatch(/Zone Resources/);
  });

  it("the old Pages preview's token: both the zone and the Workers permission are named", () => {
    // What the staging run of 2026-12-26 found: active, the right account, no zone.
    const out = explain({
      'user/tokens/verify': active,
      'accounts?per_page=50': accounts(ACCOUNT),
      'zones?name=openengtools.com': ok([]),
    });
    expect(out).toMatch(/It sees 1 account\(s\); CLOUDFLARE_ACCOUNT_ID is one of them/);
    expect(errors(out)).toHaveLength(2);
    expect(errors(out)[0]).toMatch(/Zone Resources/);
    expect(errors(out)[1]).toMatch(/Edit Cloudflare Workers/);
  });

  it('a token without the Workers permissions', () => {
    const out = explain({
      'user/tokens/verify': active,
      'accounts?per_page=50': accounts(ACCOUNT),
      'zones?name=openengtools.com': zone(ACCOUNT),
    });
    expect(errors(out)).toHaveLength(1);
    expect(errors(out)[0]).toMatch(/Edit Cloudflare Workers/);
  });

  it('an account-owned token is verified on its account', () => {
    const out = explain({
      [`accounts/${ACCOUNT}/tokens/verify`]: active,
      'accounts?per_page=50': accounts(ACCOUNT),
      'zones?name=openengtools.com': zone(ACCOUNT),
      [`accounts/${ACCOUNT}/workers/scripts`]: ok([]),
    });
    expect(out).toMatch(/Token: active/);
    expect(errors(out)).toHaveLength(1);
    expect(errors(out)[0]).toMatch(/look right/);
  });

  it('never prints the token or the account ID', () => {
    const out = explain({
      'user/tokens/verify': active,
      'accounts?per_page=50': accounts(OTHER),
      'zones?name=openengtools.com': zone(OTHER),
    });
    expect(out).not.toContain(ACCOUNT);
    expect(out).not.toContain(OTHER);
    expect(out).not.toContain('token\n');
  });
});
