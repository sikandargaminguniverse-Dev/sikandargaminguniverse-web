# Sikandar Gaming Universe — website

A phone-friendly static HTML/CSS/JavaScript site hosted on Cloudflare Workers.

- `index.html` — homepage, videos, current quest, game previews, products, socials, and Cookie Golem
- `free-games.html` / `offers.html` — responsive, sortable managed listings
- `content/` — JSON content edited by Sveltia CMS and read directly by the site
- `admin/` — the Sveltia CMS panel available at `/admin/`
- `games.js` — shared listing loader, sorting, and card renderer
- `scripts/update-gamerpower.mjs` — GamerPower import with manual-override protection
- `.github/workflows/update-gamerpower.yml` — once-daily automatic refresh
- `assets/` — the unchanged original profile PNG, product photos, and CMS uploads
- `wrangler.jsonc` — Cloudflare static-assets deployment configuration

## Edit content from `/admin`

After deployment, open:

<https://sikandargaminguniverse-web.universesikandargaming.workers.dev/admin/>

The panel provides separate areas for:

- **Current Quest** — show/hide, photo, label, title, description, link, and button text
- **Free Games** — add, edit, sort, hide, or override automated entries
- **Offers** — add, edit, sort, hide, or override automated entries
- **Products** — photo, name, note, affiliate link, and sort priority
- **Videos** — YouTube link, title, Long Form/Short type, date, priority, and optional thumbnail override
- **Socials** — platform and URL

Choose an uploaded image in an image field or upload a new one. New images are committed to `assets/uploads/`. Sveltia commits saved changes to `main`, and the production Cloudflare deployment then publishes them.

The panel works immediately with Sveltia’s **Sign In with Token** quick start. One-click **Sign in with GitHub** needs a small OAuth authenticator Worker because GitHub does not yet support Sveltia’s client-side PKCE flow. Follow [`ADMIN_SETUP.md`](ADMIN_SETUP.md) for both options and the complete GitHub OAuth/Cloudflare setup.

## Free games and offers automation

The `Update GamerPower listings` GitHub Action runs once per day at **02:17 UTC / 07:47 IST** and can also be run manually from the Actions tab. It uses GamerPower’s public API and GitHub’s built-in `GITHUB_TOKEN`; no GamerPower API key, personal token, backend, or database is required.

The importer places API entries with type `Game` in **Free Games** and other giveaway types (loot, DLC, beta/early access, and similar promotions) in **Offers**. GamerPower attribution is displayed on every listing surface.

### Preserve a manual edit to an automated entry

1. Open the Free Games or Offers area in `/admin/`.
2. Edit the automated entry.
3. Turn on **Keep my edits during automation**.
4. Save.

The daily importer will keep that entry under manual control. The importer also always preserves entries created manually. Use **Hide from website** instead of deleting an automated item so it stays hidden after future syncs. Sort priority is preserved even without a full manual override.

If the workflow cannot push, open **GitHub repository → Settings → Actions → General → Workflow permissions**, select **Read and write permissions**, and save.

## Videos

Video thumbnails are derived in the browser from standard YouTube watch, `youtu.be`, Shorts, Live, and embed URLs. Use **Thumbnail override** in `/admin/` only when a custom image is needed. No placeholder public videos are committed; add real channel links in the CMS.

## Cookie Golem saves

Progress remains in the visitor’s browser under the stable `sgu_boss_fight_v3` localStorage key. **Export Save** downloads a JSON backup, and **Import Save** restores it in another browser or device. No save data is sent to a server.

## Deploying to Cloudflare

Cloudflare must deploy `main` as the production branch. Changes on an `arena/...` branch do not appear on the live site until its pull request is merged.

Set the Cloudflare deploy command to:

```sh
npx wrangler deploy
```

Do not use `npx wrangler versions upload` for the live build: that uploads a version without promoting it. `wrangler.jsonc` supplies the static assets directory.

If the private repository cannot be cloned, re-authorize Cloudflare’s GitHub integration for this repository. After deployment, hard-refresh the live page (`Ctrl+Shift+R`) if a cached copy is still visible.

## Local preview

Serve the repository over HTTP so browser `fetch()` can read the JSON content files:

```sh
python3 -m http.server 8000 --bind 0.0.0.0
```

Then open `http://localhost:8000/`. Opening `index.html` directly with a `file://` URL will not load managed JSON in most browsers.
