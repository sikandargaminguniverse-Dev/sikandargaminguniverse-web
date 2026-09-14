# Sikandar Gaming Universe — website

A phone-friendly static HTML/CSS/JavaScript site hosted with Cloudflare Workers static assets. There is no application backend or database.

## Site map and important files

- `index.html` — homepage: two newest long videos plus an auto-scrolling Shorts strip, Current Quest below it, trusted game previews, products, socials, and Cookie Golem
- `videos.html` — newest-first All / Long Form / Shorts listing and channel link
- `free-games.html` / `offers.html` — responsive full listings with date/priority sorting; Offers also supports highest discount
- `content/` — JSON edited by Sveltia CMS and read directly by the site
- `admin/` — Sveltia CMS panel at `/admin/`
- `games.js` / `listings.css` — shared active-listing rules, store normalization, sorting, and compact cards
- `videos.js` — shared YouTube card and empty-state renderer
- `scripts/update-gamerpower.mjs` — daily GamerPower/CheapShark import and USD→INR reference-rate refresh
- `scripts/update-youtube-videos.mjs` — official YouTube Atom-feed import
- `.github/workflows/` — scheduled listing and video refreshes, each with manual dispatch
- `assets/` — the original profile PNG, approved product photos, and CMS uploads
- `wrangler.jsonc` — Cloudflare static-assets deployment configuration

The established identity and features remain intentionally stable: the header is text `SGU`; the original profile/hero PNG is not generated or replaced; products, affiliate URLs, social links, and Cookie Golem browser saves remain intact.

## SGU open-world experience

Every public page loads the shared `experience.css`, `theme-init.js`, and `experience.js` layer:

- an original SGU channel-inspired nature/open-world background is served as a 251 KB desktop image and a 104 KB mobile crop;
- dark mode is the default, with a visitor-controlled light mode saved in localStorage;
- desktop mouse movement creates a short-lived pixel trail and subtle background parallax;
- touch devices receive the lightweight static version, and reduced-motion preferences disable the trail/parallax;
- the **♫** control starts an original procedural lofi loop plus quiet hover, click, and Cookie Golem hit sounds;
- one saved On/Off preference follows the visitor across every public page, and the loop resumes at approximately the same chord/beat position after navigation;
- sound never starts on a first visit without a tap; after full page navigation some browsers require the visitor's next tap to resume Web Audio, which the shared control handles automatically;
- no external music, ads, audio tracking, copyrighted recordings, or third-party player is loaded.

The background art uses original game-hero, superhero, pirate and ninja homage archetypes, while avoiding copied faces, costumes, game characters, UI and logos. The exact profile image remains untouched.

## Edit content from `/admin`

Live admin:

<https://sikandargaminguniverse-web.universesikandargaming.workers.dev/admin/>

Live site:

<https://sikandargaminguniverse-web.universesikandargaming.workers.dev/>

The panel has a clear left-navigation area for:

- **Current Quest** — show/hide, image, label, title, description, current button URL, and button text
- **Free Games** — complete free-game claims, including source/store/date/price/visibility/override and approximate-INR metadata controls
- **Offers** — free DLC/loot/betas/promotions plus verified paid-game deals of 50% or more and the same conversion metadata
- **Products** — image, name, note, affiliate URL, and sort priority
- **Videos** — current YouTube URL, title, Long Form/Short correction, date, thumbnail, visibility, and override fields
- **Social Links** — platform and current public URL
- **Achievements** — add, delete, reorder and edit Cookie Golem goals, rewards, popup copy, visual effects and visibility
- **Game** — a single Achievements switch: on shows the title popups and achievement cards under the Cookie Golem game; off keeps the game playable but hides all achievement extras

Image widgets support choosing an existing upload and drag/drop upload. New media is committed to `assets/uploads/`. The hints in the panel explain suitable image shapes and when an automated image should be left alone. Saving through Sveltia commits managed files to `main`; Cloudflare then publishes the production update.

The panel works with Sveltia’s **Sign In with Token** quick start. One-click **Sign in with GitHub** requires the separate official Sveltia OAuth authenticator Worker. See [`ADMIN_SETUP.md`](ADMIN_SETUP.md) for token safety, OAuth setup, collection behavior, workflow permissions, and troubleshooting.

## Free Games and Offers automation

The **Update game listings** Action runs once daily at **02:17 UTC / 07:47 IST** and supports **Run workflow** from GitHub’s Actions tab.

### Sources the daily bot researches

The bot combines API feeds with Steam search and explicit free-play page checks. Upstream changes or failures are reported, not treated as a complete catalogue:

1. **GamerPower API** — aggregates limited-time giveaways from **Epic, Steam, GOG, Ubisoft Connect, itch.io, Prime Gaming, PlayStation, Xbox, Android and iOS**. Every active entry is classified (Game / In-game / Song-Theme / Other) into `content/giveaways.json`.
2. **Epic Games Store promotions API (direct)** — checked on top of GamerPower so Epic drops the aggregator misses still land. Only live 100%-off promotions count.
3. **CheapShark API** — genuine paid-game discounts, now with a **50–99% band** (all available savings-sorted pages, within the run budget). US prices in USD; the site shows a live ₹ estimate beside them.
4. **Steam storefront specials API — Indian storefront (`cc=in`)** — Steam's own deep-discount feed (50–99% off only) with REAL Indian rupee prices (Steam India regional pricing), pulled directly from the store the Steam client uses.

The daily **07:47 IST** run can spend up to **115 minutes collecting**, inside a
**120-minute workflow limit**. Paginated Steam search, GOG and CheapShark feeds have
no fixed page/item caps. Unfinished work is cached for resumption; source status
reports partial coverage. 100% discounts go to Free Games, not Offers. See
[LISTINGS_NOTES.md](LISTINGS_NOTES.md) for recovery and feed limitations.

### Offer prioritisation (Offers page)

- **AAA games first**: known franchises (GTA, Elden Ring, CoD, God of War, FIFA/FC, Cyberpunk, Resident Evil…) and any $30+ game get the ⭐ AAA chip and top placement.
- **Trusted stores rise**: Steam, Epic and Xbox/Microsoft-published games rank above smaller stores.
- **Deepest discounts win**: within the same tier, bigger % off comes first.
- The Offers page defaults to **"Best first"** (priority) sorting for this.
- Honest note: **Microsoft/Xbox Store has no public deals API**, so Xbox-specific discounts can't be pulled directly — big Xbox-published titles still appear through Steam/CheapShark because they're sold there too.
4. **YouTube research channels** — starts with a small default set (Epic, PlayStation, Xbox); add your own in **/admin → Giveaway Channels**. Every day their newest free-game/giveaway videos show up on the Giveaways page as "Fresh research from YouTube".
5. **Always-free catalog + CheapShark feed** — popular permanent free-to-play games (including VALORANT, Roblox, Fortnite, Dota 2, CS2, Apex Legends and more) plus verified CheapShark zero-price titles land in `content/free-to-play.json` and on the separate **Always Free** page (`always-free.html`), away from limited-time drops.

### Cleanup rule (keeps pages fresh)

Limited-time listings that have been expired for **180 days** (6 months) are removed automatically; cards you edited in the admin are never auto-deleted. Free-to-play entries have no expiry and stay.

The "delete if nobody clicks for 90 days" rule needs click counts, which a no-backend static site cannot count honestly (we promised no backend, no tracking). If you ever want it, the cleanest free option is a tiny Cloudflare Worker + KV counter — say the word and it can be added.

Steam gives no public API for discounts, so Steam deals reach the site through the sources above only. Instagram is never scraped (against their rules) — socials stay as plain links.

### GamerPower

GamerPower’s public API requires no key. Every active entry is classified and stored in **Giveaways** (`content/giveaways.json`) with a `giveawayType` label:

- **Game** — a full game (also shown on the Free Games page);
- **In-game** — DLC, skins, currency, loot, packs;
- **Song-Theme** — soundtracks and themes;
- **Other** — anything unclear. Unclear items are never presented as games.

Expired public entries are filtered out. The site displays linked GamerPower attribution wherever this data appears, as required by the source.

### Giveaways page

`giveaways.html` lists every active giveaway with type tabs (Game / In-game / Song-Theme / Other), store filter chips, sorting (Newest, Expiring soon, Priority, Oldest, Store A–Z), a “How to get” strip with a Watch-video link on full-game cards, and a “From the channel” tips block. Free Games and Offers pages share the same tabs (Free / Offers / Giveaways / All) via `?view=all`, a sort dropdown, and store chips.

### CheapShark paid-game deals

The same daily run makes only two small CheapShark requests: the active store list and one savings-sorted deals page. It imports at most 24 genuine paid deals where:

- original and sale prices are positive;
- sale price is below original price; and
- both CheapShark’s reported savings and the price-derived discount are at least 50%.

The importer deduplicates a game/store pair. Each deal's **Open button goes directly to the store's own search for that game** (Steam, Epic, GOG, Ubisoft, Humble, GreenManGaming, Amazon, GameStop, EA, and more); stores without a known search URL fall back to a neutral web search. CheapShark is used only as the deal-data source, and linked CheapShark attribution remains on the Offers surfaces. The importer does not scrape stores, fabricate pricing, or cache a large catalog. CheapShark provides no end date, so these records rotate out when they leave the bounded daily result.

### English (India), IST, and approximate INR

Public pages declare English (India) (`en-IN`). Listing and video dates are formatted with `Asia/Kolkata`, so source timestamps near midnight are shown on the correct IST calendar date. Public Cookie Golem counters also use Indian digit grouping. This is a locale change only; the established SGU visual theme is unchanged.

Verified source prices remain in their original currency. CheapShark prices therefore remain USD. The daily listing Action also requests the no-key Frankfurter v2 endpoint `https://api.frankfurter.dev/v2/rates?base=USD&quotes=INR` and writes the validated rate, rate date, base/quote currencies, provider, and provider URL to the top-level `currencyConversion` object in both listing files. Approximate INR is calculated in the browser from that metadata and shown as **Approx. sale price** or **Approx. value**.

These ₹ amounts are daily reference conversions, **not** Indian regional store prices, tax-inclusive quotes, or checkout guarantees. The source attribution and caveat remain visible on listing surfaces. If no valid rate exists, the site omits approximate INR instead of inventing a conversion. If Frankfurter is temporarily unavailable, automation keeps the last validated metadata and logs a warning. The metadata is explicitly represented in Sveltia so a CMS save does not discard it; editors should normally leave it under automation control.

### Trusted homepage storefront rules

The homepage shows at most **2 Free Games and 2 Offers** and only accepts these normalized storefronts:

1. Epic Games Store
2. Steam
3. Ubisoft Connect (including upstream Uplay metadata)
4. GOG

Trust is determined only from explicit `store`, `sourceStore`, platform metadata, or the destination hostname. Titles are never searched for store names. If no active trusted entry qualifies, the section stays visible with an honest empty state; unknown sources are never substituted. The full Free Games and Offers pages show every valid active listing, including other legal sources.

### Preserving CMS edits and manual entries

Manual entries are never removed by automation. For imported records:

- priority, hidden state, inactive state, and custom images are always preserved;
- turn on **Preserve every manual edit** after changing an imported title, description, URL, store, dates, or prices;
- overridden imported records remain even after they leave the upstream feed;
- turning the override off returns the record to automation control on a later run.

Use **Hide from website** or **Listing is active** when a record should stay in the CMS but not be public. Public cards never expose raw URL text; they use explicit **Open** buttons.

## YouTube automation and video classification

The **Update YouTube videos** Action runs every 15 minutes (scheduled runs may be delayed) and can be run manually. It:

1. uses the optional `YOUTUBE_CHANNEL_ID` repository secret when configured;
2. otherwise resolves the channel ID at runtime from the official `@SikandarGamingUniverse` channel HTML, preferring the channel page's own RSS link;
3. verifies the channel identity twice — the channel page title and the Atom feed title must both contain "Sikandar Gaming Universe" — and refuses to import anything if either check fails (this guard was added after an earlier run imported a similarly named channel's videos);
4. reads YouTube’s official Atom feed;
5. normalizes and deduplicates entries into `content/videos.json`; and
6. retains imported archive records as newer entries move out of the short feed window.

Only newly discovered uploads are checked for a Shorts redirect. If that check fails, the safe default is Long Form. Correct **Video type** in Sveltia when needed—the correction is preserved on later syncs. Visibility, priority, and custom thumbnails are also preserved; **Preserve every manual edit** protects the imported title, URL, and publish date. Fully manual videos are never deleted or duplicated by the importer. If the synced channel ever changes, leftovers imported from the previous channel are dropped automatically.

The homepage shows the 2 newest long videos in a grid and the 5 newest Shorts in an auto-scrolling, hover-to-pause strip (all cards are landscape/16:9, including Shorts), and links to `videos.html`, which provides All / Long Form / Shorts filters for every video. If nothing has imported yet, both surfaces show an honest empty state and a link to the real channel; the repository contains no fake public video cards.

## Workflow setup and permissions

Both automations use GitHub’s built-in `GITHUB_TOKEN`; GamerPower, CheapShark, and Frankfurter need no API key. `YOUTUBE_CHANNEL_ID` is optional and is not a credential.

If an Action cannot commit, open **GitHub repository → Settings → Actions → General → Workflow permissions**, select **Read and write permissions**, and save. Review failed runs before manually editing generated source IDs. Scheduled workflows run from the default branch, so new workflow files become active after the pull request reaches `main`.

## Cookie Golem saves and Power upgrades

Progress remains in the visitor’s browser under the stable `sgu_boss_fight_v3` localStorage key. **Export Save** downloads a JSON backup, and **Import Save** restores it in another browser or device. No save data is sent to a server.

Purchased Power upgrades use an endless five-buy ladder: upgrades 1–5 give `+1`, 6–10 give `+2`, 11–15 give `+3`, and every later block of five adds one more Power per purchase. Cost still increases by exactly 10 DMG per purchase (`20`, `30`, `40`, ...). Milestone/kill bonuses remain separate. Existing v3 saves without `upgradesBought` are migrated by subtracting known milestone and hundred-kill bonuses from their current Power; their current Power is never reduced.

Achievements are managed from `content/achievements.json` and the Sveltia **Achievements** collection. Each item has a stable ID, title, emoji, kills/DMG/Power requirements, one-time bonus Power, popup copy, visual effect, visibility and order. The list widget supplies Add and Delete controls. Keep a published ID unchanged because browser saves use it as the unlock key; deleting an item removes it from the public game without corrupting other unlocks. Old numeric milestone keys and `triple_insane` are migrated to the current IDs.

The default final **Insane / Triple Crown** achievement unlocks only when all three conditions are true together: **10,000,000 DMG**, **2,500 Golems slain**, and **100,000 Power**. Previously unlocked saves keep their earned title.

## Deploying to Cloudflare

Cloudflare must deploy `main` as the production branch. Changes on an `arena/...` branch are preview/review work and do not appear on production until their pull request is merged.

Use this deploy command:

```sh
npx wrangler deploy
```

Do not use `npx wrangler versions upload` for production: that uploads without promoting. `wrangler.jsonc` points Wrangler at the repository as the static-assets directory.

Cloudflare troubleshooting:

- If a private repository cannot be cloned, re-authorize Cloudflare’s GitHub integration for this repository.
- If a successful content commit is not live, confirm the deployment watched `main` and inspect the newest build log.
- Hard-refresh (`Ctrl+Shift+R`) after deployment if an older static asset is cached.
- If `/admin/` authentication fails but the site works, troubleshoot the separate OAuth Worker rather than adding secrets to this repository.

## Local checks and preview

No package installation is required for tests:

```sh
npm test
npm run check
```

Tests use saved GamerPower/CheapShark-style data and YouTube HTML/Atom fixtures; they do not depend on sandbox network access.

Serve the repository over HTTP so browser `fetch()` can read JSON:

```sh
python3 -m http.server 8000 --bind 0.0.0.0
```

Then open `http://localhost:8000/`. A direct `file://` URL usually blocks managed JSON loading.

### Automatic checks after collection

The daily collection is followed by three read-only checking bots: **Offers**,
**Free Games**, and **Site/Data**. Each has a **three-hour job maximum**, retries
unresolved coverage, and reports problems in GitHub Actions summaries/artifacts
and one reusable **[Listing bots] Daily health report** issue. They detect observed
missing listings rather than assuming a successful fetch means complete coverage.
They do not change your manual edits or remove games merely because a check failed.
See [LISTINGS_NOTES.md](LISTINGS_NOTES.md) for exact scope and limitations.
