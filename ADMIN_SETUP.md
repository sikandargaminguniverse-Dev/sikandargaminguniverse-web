# SGU admin setup and editor guide

The editor is at:

<https://sikandargaminguniverse-web.universesikandargaming.workers.dev/admin/>

The live site is at:

<https://sikandargaminguniverse-web.universesikandargaming.workers.dev/>

Sveltia CMS edits JSON under `content/` and commits to the repository’s `main` branch. Only give repository write access to people allowed to publish site content. The admin screen includes an **Open live site** link for checking the result after Cloudflare deploys it.

## Option A — use a GitHub token

This is the quickest setup and needs no Cloudflare configuration.

1. Open `/admin/`.
2. Select **Sign In with Token**.
3. Follow Sveltia’s GitHub link to create a token with access to `sikandargaminguniverse-Dev/sikandargaminguniverse-web`.
4. Paste the token only into Sveltia’s prompt.

The token is held in that browser’s local storage. Never commit it, place it in `admin/config.yml`, add it to browser-facing JavaScript, or send it in chat. Revoke it in GitHub settings if the device is lost or no longer trusted.

## Option B — one-click “Sign in with GitHub”

GitHub’s client-side PKCE login is not currently available for this setup, so one-click login requires a separate OAuth client. Sveltia provides an official authenticator for Cloudflare Workers.

### 1. Deploy the official authenticator

Open <https://github.com/sveltia/sveltia-cms-auth> and use **Deploy to Cloudflare Workers**. Deploy it as a separate Worker—not inside the SGU website Worker.

Copy its public URL, for example:

```text
https://sveltia-cms-auth.YOUR-CLOUDFLARE-SUBDOMAIN.workers.dev
```

### 2. Register a GitHub OAuth App

Open <https://github.com/settings/applications/new> and enter:

- **Application name:** `SGU Content Admin`
- **Homepage URL:** `https://sikandargaminguniverse-web.universesikandargaming.workers.dev/admin/`
- **Authorization callback URL:** `<AUTH_WORKER_URL>/callback`

Create the app and generate a client secret. Keep the Client ID and Client Secret private.

### 3. Configure encrypted Cloudflare variables

In **Cloudflare Dashboard → Workers & Pages → sveltia-cms-auth → Settings → Variables**, add:

- `GITHUB_CLIENT_ID` — OAuth App Client ID
- `GITHUB_CLIENT_SECRET` — OAuth App Client Secret; mark it encrypted/secret
- `ALLOWED_DOMAINS` — `sikandargaminguniverse-web.universesikandargaming.workers.dev`

Save and deploy the authenticator. Never place the client secret in this repository, CMS config, site JavaScript, or chat.

### 4. Connect Sveltia to the authenticator

In `admin/config.yml`, uncomment and replace the example `base_url`:

```yaml
backend:
  name: github
  repo: sikandargaminguniverse-Dev/sikandargaminguniverse-web
  branch: main
  base_url: https://sveltia-cms-auth.YOUR-CLOUDFLARE-SUBDOMAIN.workers.dev
```

Commit the public Worker URL and let Cloudflare redeploy. The Worker URL is safe to commit; its secret is not.

## Using the editor

1. Choose **Current Quest**, **Free Games**, **Offers**, **Products**, **Videos**, **Social Links**, **Achievements**, or **Game** in the left navigation.
2. Open that collection’s Edit/Manage entry.
3. Expand an existing item or use **Add** for a new manual item.
4. Review the clearly labeled current URL, source, dates, prices, priority, visibility, and override controls.
5. Drag an image onto an image field, choose an existing upload, or retain the automated image.
6. Save with a clear commit message.
7. Wait for the production Cloudflare deployment and use **Open live site** to verify it.

Uploaded images are committed to `assets/uploads/`. Use clear, reasonably compressed images: landscape art works best for game/video cards, while square or landscape product photos should keep the product centered. Do not upload a replacement for the existing profile/hero PNG.

## What each collection changes

### Current Quest

Controls the card immediately below the homepage Videos section. **Show Current Quest** hides/shows the whole section. Its image is optional. The **Current button URL** accepts a full `https://` destination or a local page such as `free-games.html`.

### Free Games

Use only for a complete game that is genuinely free to claim. The daily GamerPower importer also places upstream records of type `Game` here. Full-page cards show all active valid sources; the homepage applies the trusted-store rules below.

### Offers

Use for legitimate free DLC, loot, beta/early access, limited promotions, or verified paid-game discounts. CheapShark automation adds bounded paid-game deals only when both its reported savings and the original/sale-price calculation are at least 50%, with positive paid prices.

### Approximate INR metadata in Free Games and Offers

Both listing collections expose a collapsed **Approximate INR conversion metadata** object so Sveltia preserves it on every save. It records the USD/INR base and quote, validated daily rate, rate date, Frankfurter provider name, and provider URL. Normally, leave these automation-managed fields unchanged.

Public cards preserve verified source prices—CheapShark remains USD—and calculate a clearly labelled **Approx. sale price** or **Approx. value** in ₹. This is a reference conversion only, not an Indian regional store price, tax quote, or checkout guarantee. If metadata is absent or invalid, no approximate ₹ amount is shown. Public dates use English (India) and the `Asia/Kolkata` timezone; this does not change the SGU visual theme.

### Products

Controls the existing affiliate loadout. Verify the current affiliate URL before saving. Do not remove disclosures or replace approved product imagery unless that content change is intended.

### Videos

YouTube’s official Atom feed imports new channel uploads every 15 minutes (scheduled runs may be delayed). **Video type** can always be corrected to Long Form or Short, and that correction survives later syncs. A thumbnail is automatic; add an override only when needed.

### Social Links

Controls the homepage hero buttons and Socials section. Use a recognizable platform name and the full current public profile/invite URL.

### Achievements

This is the full Cookie Golem achievement list. Use **Add** to create one, the item menu/trash control to delete one, and drag/reorder or edit the **Sort order** value to change its position. Every item controls its title, emoji, unlocked description, kills/DMG/Power goals, one-time bonus Power reward, popup copy, cookie visual effect, visibility and order.

The **Stable ID** is the browser-save key. Give every new item a unique lowercase ID such as `boss-hunter`, and do not rename it after players have unlocked it. Turning **Show this achievement** off is safer than deleting something you may want later. Deleting or hiding one item never damages other achievements or game progress.

Old saves are migrated from the earlier numeric kill keys and `triple_insane` key. The default final Insane goal remains 10,000,000 DMG + 2,500 kills + 100,000 Power unless changed here.

### Game

A single master **Achievements** switch for the Cookie Golem game. On: fullscreen title popups and the achievement cards under the game work as usual. Off: the game still plays (health, power, kills, saves) but no achievement popups or showcase appear. The switch takes effect on the next homepage load and can be flipped back anytime.

## Trusted storefront and public-listing rules

Homepage Free Games/Offers show no more than two entries in each column. Only these explicit normalized stores qualify:

- Epic Games Store
- Steam
- Ubisoft Connect (Uplay metadata normalizes to this)
- GOG

The site uses `store`, `sourceStore`, platform metadata, or destination hostname. It never decides trust by words in a title. An empty trusted result produces an honest empty state; an unknown source is not substituted. Full listing pages still show every active, valid source.

Expired, hidden, inactive, title-less, or URL-less records are not public. Public cards display an **Open** button and never raw URL text.

## Automation and manual overrides

### Free Games and Offers

The **Update game listings** Action runs daily at 02:17 UTC / 07:47 IST and can be manually dispatched. It imports GamerPower and Epic free-game feeds, traverses available Steam search, GOG and CheapShark catalogue pages, and requests Frankfurter’s daily USD/INR reference rate. Each run allows 115 minutes of collection inside a two-hour job; it can finish sooner. Unfinished pages/checks are cached for the next run, and `sourceStatus` reports incomplete coverage. Offers use 50–99% for every title; 100% belongs in Free Games. Popularity affects ranking only. GamerPower, CheapShark, and Frankfurter require no API keys for these endpoints. If the rate request fails, the run preserves the last validated conversion metadata and logs a warning rather than inventing a rate.

Automation always preserves:

- records created manually;
- custom images;
- sort priority;
- hidden state;
- inactive state; and
- automated records with **Preserve every manual edit** enabled.

Turn on **Preserve every manual edit** after changing an imported title, description, URL, store, dates, or pricing. An overridden record stays editor-controlled even if it leaves the source feed. Turn the override off to return it to automation on a future run. Prefer **Hide from website** or **Listing is active** over deleting a record you may need later.

GamerPower attribution must remain visible and linked on listing surfaces. CheapShark paid deals must keep their CheapShark redirect URLs and linked attribution. Frankfurter attribution and the public warning that approximate ₹ values are not Indian regional checkout prices must also remain visible.

### Videos

The **Update YouTube videos** Action runs every 15 minutes (scheduled runs may be delayed) and supports manual dispatch. It resolves the official channel ID from channel HTML unless an optional `YOUTUBE_CHANNEL_ID` repository secret is configured, then reads the official Atom feed. It deduplicates uploads and accumulates older imported records as they leave the feed window.

Visibility, priority, type corrections, and custom thumbnails are preserved automatically. Enable **Preserve every manual edit** after changing an imported title, URL, or date. Manual video entries are retained and are not duplicated when their YouTube URL later appears in the feed.

## Workflow permissions and optional channel ID

In **GitHub repository → Settings → Actions → General → Workflow permissions**, select **Read and write permissions** so scheduled jobs can commit managed JSON.

`YOUTUBE_CHANNEL_ID` is optional. To avoid runtime channel-page resolution, add it under **Settings → Secrets and variables → Actions → New repository secret**. A channel ID starts with `UC`; it is configuration rather than an OAuth token. Do not guess an ID—leave the secret unset if the verified value is unavailable.

Scheduled workflow files only run after they exist on the default branch. Use **Actions → workflow name → Run workflow** for a controlled manual refresh.

## Troubleshooting

- **Panel cannot access the repository:** confirm the GitHub account/token has write access to this repository.
- **OAuth returns to the wrong page:** callback must be exactly `<AUTH_WORKER_URL>/callback`.
- **OAuth says domain not allowed:** `ALLOWED_DOMAINS` must be the hostname only, with no `https://` or path.
- **A token stopped working:** check expiry/repository scope, or revoke and create a correctly scoped replacement.
- **Saved content is not live:** confirm the commit reached `main`, inspect the latest Cloudflare deployment, and hard-refresh.
- **Cloudflare cannot clone the repository:** re-authorize its GitHub integration for this private repository.
- **Workflow cannot push:** enable read/write workflow permissions and inspect branch protection rules.
- **Imported edit was replaced:** edit it again and enable **Preserve every manual edit** before saving.
- **Custom image disappeared:** confirm the saved JSON points to an existing file under `assets/uploads/`; reselect it and save.
- **Wrong Long Form/Short type:** correct **Video type** in Videos; this field is preserved without needing a full override.
- **YouTube update cannot resolve the channel:** verify the handle URL, or add a verified `YOUTUBE_CHANNEL_ID` secret and rerun.
- **No trusted homepage game appears:** check exact store/source-store/platform metadata. Do not alter a title to force trust.
- **Daily deals are empty:** CheapShark may have no qualifying paid deals in the bounded result, or a source request may have failed. Never create replacement pricing by hand unless independently verified.
- **Approx. ₹ is missing:** confirm each record has a numeric USD source price and that the top-level `currencyConversion` object contains a positive USD→INR rate and valid rate date. Do not guess a replacement rate.
- **Approx. ₹ differs from checkout:** expected—this is a daily reference conversion, not an Indian regional storefront price, tax quote, or guarantee. Trust the store’s checkout.
- **Frankfurter refresh failed:** inspect the Action warning and endpoint availability. The importer retains the last validated rate; it never fabricates one.
- **Cloudflare deployment succeeded but old CSS/JS remains:** hard-refresh and verify the deployment used `npx wrangler deploy`, not only `wrangler versions upload`.

### Daily checking bots and problem reports

After collection, the Offers, Free Games, and Site/Data checking jobs run in
parallel. Each job has a three-hour maximum and stops sooner when finished. They
retry unresolved comparisons up to three passes and report missing offers,
unverified free games, stale data and site/test failures. They are read-only:
manual edits and saved listings are never overwritten by a checker.

Open **Actions → Update game listings** for job summaries and full JSON/Markdown
artifacts. A single **[Listing bots] Daily health report** issue is updated rather
than creating daily duplicates. Enable GitHub Issues and allow `issues: write` for
the reporting job. Failed/missing reports never count as success. See
`LISTINGS_NOTES.md` for limits, cache behaviour, runner usage and local commands.
