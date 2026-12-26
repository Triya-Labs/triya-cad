# Deploying Triya CAD to Cloudflare (staging and releases)

This is the owner's click-by-click setup for M10-33 (DEC-115). You do it once; afterwards everything is automatic.

| What you do | What happens | Where it shows |
|---|---|---|
| A PR merges into `main` | The **Deploy** workflow builds the app and updates staging | https://triya-cad-staging.openengtools.com |
| You publish a release with a new tag `v<version>` | The **Deploy** workflow builds that tag and updates production, then fills in the GitHub release | https://triya-cad.openengtools.com |

Both sites are Cloudflare Workers that only serve files (no server code): `triya-cad-staging` and `triya-cad-production`. The workflow is `.github/workflows/deploy.yml`, the Cloudflare settings (Worker names, domains) are `apps/web/wrangler.jsonc`. Nothing is deployed until you finish step 5.

You need: your Cloudflare login, admin rights on the GitHub repository https://github.com/Triya-Labs/triya-cad (you have them if you see its **Settings** tab), and access to the registrar where you bought `openengtools.com` (only for step 1, and only if the domain is not on Cloudflare yet). About 20 minutes.

---

## Step 1. Make sure `openengtools.com` is in your Cloudflare account

The two web addresses are created inside this domain, so Cloudflare must manage its DNS.

1. Go to https://dash.cloudflare.com and log in.
2. In the left sidebar, click **Domains** (in older layouts: the account home page lists your websites).
3. Look for `openengtools.com` in the list.
   - **It is listed and says "Active":** go to step 2.
   - **It is listed but says "Pending" or "Pending nameserver update":** finish item 6 below, then come back.
   - **It is not listed:** continue with item 4.
4. Click **Onboard a domain** (older layouts: **Add a domain** or **Add a site**). Type `openengtools.com`, keep **Quick scan for DNS records**, click **Continue**, pick the **Free** plan and click **Continue**.
5. Cloudflare shows the DNS records it found. **Compare them with your current DNS provider before going on**: every record there (the main site, `www`, and especially email records: `MX`, and `TXT` records for SPF, DKIM and DMARC) must be in this list, or that service stops working when you switch. Add any missing one with **Add record**. Click **Continue**.
6. Cloudflare shows two nameservers (like `xxx.ns.cloudflare.com`). If your registrar has **DNSSEC** turned on, turn it off there first. Then, at your registrar, replace the domain's nameservers with these two. Back in Cloudflare click **Continue** / **Check nameservers**.
7. Wait until the domain shows **Active** (minutes to a few hours; Cloudflare emails you).

## Step 2. Clear the two web addresses

Cloudflare cannot attach a site to an address that already has a DNS record.

1. **Domains** > click `openengtools.com` > in its left menu **DNS** > **Records**.
2. In the search box type `triya-cad-staging`. If a record shows up, click **Edit** on it > **Delete** and confirm.
3. Do the same for `triya-cad` (the production address, triya-cad.openengtools.com; type `triya-cad` and look for the record named exactly that, not `triya-cad-staging`). (If production is already served from somewhere else that you want to keep until release day, leave this record and delete it just before your first release in step 7.)

## Step 3. Create the API token GitHub will use

1. In the Cloudflare dashboard, click the **person icon** at the top right > **My Profile** > **API Tokens** in the left menu. (In the newer Settings layout: **Manage account** > **Settings** > **User settings** > **API credentials** > **API tokens**.)
2. Click **Create Token**.
3. Next to the template **Edit Cloudflare Workers**, click **Use template**.
4. Optional: click the pencil next to the token name and call it `GitHub Deploy triya-cad`.
5. Leave **Permissions** as the template set them.
6. **Account Resources**: `Include` > your account (the one that has `openengtools.com`).
7. **Zone Resources**: `Include` > `Specific zone` > `openengtools.com`.
8. Leave Client IP Address Filtering and TTL empty.
9. Click **Continue to summary**, then **Create Token**.
10. Click **Copy** next to the token and paste it somewhere safe for a minute (a text editor; do not save it in a file or chat). **Cloudflare shows it only once.** If you lose it, delete it on the same page and make a new one.

## Step 4. Copy your Account ID

1. In the left sidebar click **Workers & Pages** (under Compute / Build).
2. On the right, under **Account details**, click the copy button next to **Account ID**.
   (Another way: press `Ctrl+K` / `Cmd+K`, type `Copy account ID`, press Enter.)

## Step 5. Give both to GitHub as secrets

1. Open https://github.com/Triya-Labs/triya-cad and click the **Settings** tab (top right of the repository; you may need the `…` menu on a narrow window).
2. In the left menu: **Secrets and variables** > **Actions**.
3. On the **Secrets** tab click **New repository secret**.
   - **Name:** `CLOUDFLARE_API_TOKEN`
   - **Secret:** paste the token from step 3.
   - Click **Add secret**.
4. Click **New repository secret** again.
   - **Name:** `CLOUDFLARE_ACCOUNT_ID`
   - **Secret:** paste the Account ID from step 4.
   - Click **Add secret**.
5. You should now see both names in the list. Names must be exactly as written (capitals, underscores). You can now delete the token from your text editor.

## Step 6. Switch off the old dashboard builds, then deploy staging

Your repository is still connected to Cloudflare's own builder (Workers Builds) from the first preview. It now fails on every PR and would deploy a second copy, so turn it off.

1. Cloudflare dashboard > **Workers & Pages**. You see one or two Workers named `triya-cad` and/or `triya-cad-2d`.
2. Click the first one > **Settings** tab > **Builds** > **Disconnect** and confirm. Do the same for the other.
   On the same **Settings** tab, look at **Domains & Routes**. If either old Worker lists `triya-cad.openengtools.com` or `triya-cad-staging.openengtools.com`, click the `…` next to it > **Remove** (or **Delete**). An address can belong to one Worker only, and the release would fail on it with "already in use" or "hostname already has externally managed DNS records".
3. Now the first staging deploy. On GitHub: repository > **Actions** tab > in the left list click **Deploy** > on the right **Run workflow** > leave **Branch: main** > green **Run workflow** button.
4. Refresh after a few seconds and click the new run. You will see `cloudflare secrets` and then `deploy to staging`. It takes about 5 minutes. Green ticks mean done; the run's summary shows the address.
5. Open https://triya-cad-staging.openengtools.com. The first time, DNS and the certificate can take up to 10 minutes; if the browser says the site cannot be reached, wait and retry.
6. From now on, every PR that merges into `main` updates staging by itself.
7. Once staging works, you can delete the old Workers from item 1 (Worker > **Settings** > at the bottom **Delete**). The new ones are `triya-cad-staging` and, after your first release, `triya-cad-production`; never delete those.

## Step 7. Release to production with a tag

A release is a version number, its notes, and a tag `v<version>` on `main`. The workflow refuses a tag that does not match the version in the code, so prepare it first.

**7a. Prepare the release (Claude does this).** In the project chat write, for example: *"Prepare release 1.1.0-beta"*. A PR bumps every package to that version, folds the change notes into `CHANGELOG.md` and adds `docs/releases/v1.1.0-beta.md`. Wait until it has merged.

**7b. Publish the release on GitHub (this creates the tag).**

1. Open https://github.com/Triya-Labs/triya-cad/releases/new (or: repository **Code** tab > right column **Releases** > **Draft a new release**).
2. Click **Choose a tag** (newer layout: **Select tag**), type the new tag, exactly `v` + the version, e.g. `v1.1.0-beta`, and click **Create new tag: v1.1.0-beta on publish**.
3. **Target:** `main`.
4. **Release title:** `Triya CAD v1.1.0 Beta`.
5. **Description:** leave it empty. The workflow copies the notes from `docs/releases/v1.1.0-beta.md` into it.
6. For a beta, tick **Set as a pre-release**. For `v1.0.0` leave it unticked (and keep **Set as the latest release** ticked).
7. Click **Publish release**.

**7c. Watch it go live.** **Actions** tab > **Deploy** > the run named after your tag. It runs `deploy to production` and then `github release`. When both are green, open https://triya-cad.openengtools.com. (A copy of the app that is already open or installed offers the update itself: accept its update prompt.)

If you prefer a terminal later: `git tag v1.1.0-beta origin/main && git push origin v1.1.0-beta` does the same, and the workflow then creates the GitHub release itself.

## Redeploying and going back

- **Redeploy the same release:** **Actions** > **Deploy** > **Run workflow** > **Use workflow from** > **Tags** > pick the tag > **Run workflow**. Picking a branch instead redeploys staging.
- **Go back to the previous release at once:** Cloudflare > **Workers & Pages** > `triya-cad-production` > **Deployments** tab > the `…` menu right of an earlier version > **Rollback**. Then fix forward with a new release. (Tags made before this workflow existed, such as `v1.0.0-beta.1`, cannot be deployed by it.)

## When something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| A merge to `main` shows a grey notice "…are not both set… Staging was not deployed" | Step 5 not done or a name is misspelled | Check both secret names in step 5 |
| `cloudflare secrets` red on a tag | Same, for a release | Fix step 5, then **Re-run all jobs** on that run |
| "Tag v… is not the packages' version v…" | The release was not prepared (7a), or the tag has a typo | Delete the release and the tag (Releases > the release > **Delete**; then **Tags** > the tag > **Delete**), prepare it, publish again |
| "…is not on main" | The tag's **Target** was not `main` | Delete release and tag, publish again with Target `main` |
| `Authentication error [code: 10000]` | The token is wrong, expired, or lacks the account or zone | Make a new token (step 3), replace the secret (step 5: click the secret's name > **Update**) |
| Error about a custom domain or an existing DNS record | An old record still uses the address | Step 2, then **Re-run all jobs** |
| Error that the zone could not be found | `openengtools.com` is not Active in this account, or not in the token's zone | Step 1 and step 3 item 7 |
| The site shows an old version | The app is installed or cached | Accept the app's update prompt, or close all its tabs and open it again |

Things only a PR changes: the web addresses and Worker names live in `apps/web/wrangler.jsonc`. Ask in the project chat; do not change them in the Cloudflare dashboard, the next deploy would put them back.
