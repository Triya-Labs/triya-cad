#!/usr/bin/env bash
# Explains a failed `wrangler deploy` in .github/workflows/deploy.yml (M10-35). Wrangler only says
# "No access to the specified resource", which does not tell the owner which secret or which token
# setting is wrong. This asks Cloudflare's API what the token can see and prints one ::error:: line
# naming the fix, with the docs/DEPLOY.md step. It prints counts and yes/no answers only, never the
# token or an ID (GitHub masks the secrets too). It never fails itself: the deploy step does.
#
# Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID; tests/ci/cloudflare-access.test.ts.
set -u
ZONE_NAME=openengtools.com
id="${CLOUDFLARE_ACCOUNT_ID:-}"

api() {
  curl -sS --max-time 20 -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN:-}" \
    "https://api.cloudflare.com/client/v4/$1" 2>/dev/null || echo '{}'
}
# json <expression over r, the parsed answer> <answer>; prints '' when the answer is not JSON.
json() {
  node -e 'let r; try { r = JSON.parse(process.argv[2]); } catch { r = {}; }
    const v = new Function("r", "id", "return (" + process.argv[1] + ")")(r, process.env.ID);
    process.stdout.write(v === undefined || v === null ? "" : String(v));' "$1" "$2"
}
explain() {
  echo "::error::$*"
  exit 0
}
export ID="$id"

if [[ ! "$id" =~ ^[0-9a-f]{32}$ ]]; then
  explain "CLOUDFLARE_ACCOUNT_ID is not an Account ID: an Account ID is 32 characters, 0-9 and a-f, and the secret has ${#id} characters. Copy it again from Cloudflare, with nothing before or after it, and paste it into the secret (docs/DEPLOY.md, step 4)."
fi

user=$(json '(r.success && r.result && r.result.status) || null' "$(api user/tokens/verify)")
owned=""
[ -n "$user" ] || owned=$(json '(r.success && r.result && r.result.status) || null' "$(api "accounts/$id/tokens/verify")")
status="${user:-$owned}"
if [ -z "$status" ]; then
  explain "Cloudflare does not accept CLOUDFLARE_API_TOKEN: it is mistyped, deleted or expired. Make a new token from the Edit Cloudflare Workers template (docs/DEPLOY.md, step 3) and paste it into the secret again (step 4)."
fi

accounts=$(api "accounts?per_page=50")
seen=$(json '(r.result || []).length' "$accounts")
has=$(json '(r.result || []).some((a) => a.id === id)' "$accounts")
zones=$(api "zones?name=$ZONE_NAME")
zone_id=$(json '(r.result || [])[0] && r.result[0].id' "$zones")
zone_account=$(json '(r.result || [])[0] && r.result[0].account && r.result[0].account.id' "$zones")
same_account=$([ -n "$zone_account" ] && [ "$zone_account" = "$id" ] && echo yes || echo no)
echo "Token: $status ($([ -n "$user" ] && echo 'a user token' || echo 'an account token')). It sees $seen account(s); CLOUDFLARE_ACCOUNT_ID is $([ "$has" = true ] && echo 'one of them' || echo 'not one of them'). It sees the zone $ZONE_NAME: $([ -n "$zone_id" ] && echo yes || echo no); in that account: $same_account."

[ "$status" = active ] || explain "The token's status is '$status', not active. Make a new token (docs/DEPLOY.md, step 3) and paste it into CLOUDFLARE_API_TOKEN (step 4)."
if [ -n "$zone_id" ] && [ "$zone_id" = "$id" ]; then
  explain "CLOUDFLARE_ACCOUNT_ID holds the Zone ID of $ZONE_NAME, not the Account ID. On the zone's Overview page, the right column shows both: copy Account ID, the second one, into the secret (docs/DEPLOY.md, step 4)."
fi
if [ "$has" != true ]; then
  if [ -n "$zone_account" ]; then
    explain "CLOUDFLARE_ACCOUNT_ID is not the account that holds $ZONE_NAME. Open $ZONE_NAME in Cloudflare, copy Account ID from the right column of its Overview page into the secret (docs/DEPLOY.md, step 4)."
  fi
  explain "The token's Account Resources do not include the account CLOUDFLARE_ACCOUNT_ID names. Edit the token (My Profile > API Tokens > the token > Edit): Account Resources > Include > the account that has $ZONE_NAME (docs/DEPLOY.md, step 3, item 6). If that account is the one in the secret, also check the secret is its Account ID."
fi
# The zone and the Workers permission are separate token settings; name every one that is wrong.
# A token made for the old Pages preview (Cloudflare Pages: Edit only) fails both.
problems=0
if [ -z "$zone_id" ]; then
  echo "::error::The token cannot see the zone $ZONE_NAME, so Cloudflare cannot attach the site's address. Edit the token: Zone Resources > Include > Specific zone > $ZONE_NAME (docs/DEPLOY.md, step 3, item 7). If $ZONE_NAME is in another Cloudflare account, use that account's ID and a token made there."
  problems=1
elif [ "$same_account" != yes ]; then
  echo "::error::$ZONE_NAME is in another Cloudflare account than the one CLOUDFLARE_ACCOUNT_ID names. Put the Account ID shown on $ZONE_NAME's Overview page into the secret (docs/DEPLOY.md, step 4)."
  problems=1
fi
if [ "$(json 'r.success === true' "$(api "accounts/$id/workers/scripts")")" != true ]; then
  echo "::error::The token may not manage Workers: it lacks Workers Scripts Edit, which a token made for the old Pages preview does not have. Make a new token from the Edit Cloudflare Workers template, leaving its Permissions as they are (docs/DEPLOY.md, step 3), and paste it into CLOUDFLARE_API_TOKEN (step 4)."
  problems=1
fi
[ "$problems" = 0 ] || exit 0
explain "The token and account look right: the token is active, sees the account and $ZONE_NAME and may manage its Workers. Read Wrangler's error above: an address already used by another Worker (docs/DEPLOY.md, step 6, item 2) or a DNS record on it (step 2) are the usual causes."
