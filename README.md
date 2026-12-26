# Sikandar Gaming Universe

A mobile-friendly gaming and creator site built with static HTML, CSS, JavaScript, and JSON. Cloudflare Workers serves the static files; the public website has no application server or database.

## Start here

```sh
python3 -m http.server 8000 --bind 0.0.0.0
```

Open `http://localhost:8000/`. To inspect the storefront, visit `free-games.html` and `offers.html`. No dependency installation is required to run the site. For development checks, install the locked development dependencies with `npm ci`.

## Page map

| Page               | Purpose                                                                             |
| ------------------ | ----------------------------------------------------------------------------------- |
| `index.html`       | SGU homepage, channel videos, community links, game previews and Cookie Golem       |
| `free-games.html`  | Limited-time free-to-keep games and free trials                                     |
| `offers.html`      | Popular game picks by default; all game deals and a separate Soundtracks & SFX view |
| `giveaways.html`   | Giveaway listings classified as Game, In-game, Song-Theme, or Other                 |
| `always-free.html` | Curated always-free / free-to-play games                                            |
| `videos.html`      | Channel video and Shorts browsing                                                   |
| `about.html`       | Creator and community information                                                   |
| `admin/`           | Sveltia CMS configuration and editor                                                |

## Architecture

The project is deliberately static. JSON under `content/` is the site’s content store; the browser reads these files and renders the pages. Scheduled GitHub Actions update selected JSON files, commit changed content to the default branch, and allow the hosting integration to publish it.

- **Shared experience:** `experience.css`, `experience.js`, `theme-init.js`, and `daytheme.js` provide the backdrops, saved theme choice, a scroll-reactive scene (two depths of drift, an aurora sweep and an ambient hue that follows the section you are reading, all driven by one `requestAnimationFrame`), and optional original Web Audio. Motion respects `prefers-reduced-motion`; there is no cursor trail.

  Three touches on top:

  - **Channel backdrops** — the world behind the page is built from the channel’s own
    pictures. `experience.js` reads `content/videos.json`, loads each upload’s thumbnail
    from YouTube’s image CDN (`maxresdefault`, falling back to `hqdefault`), and shows it
    heavily blurred behind the page with the palette, framing and zoom of its own theme.
    Two stacked frames crossfade to the next picture every 12 s, and a counter in
    `localStorage` advances the set so consecutive visits do not repeat the same pictures.
    Only pictures that decode are used, so a dead thumbnail can never blank the backdrop;
    without channel data the bundled `assets/backgrounds/` photograph stays in place.
    `?bg=0` turns it off, `?bg=static` keeps one picture per visit.
  - **First look** — on a first visit only, the site is simply black: no words, no button,
    nothing to read. It opens on its own after ~1.1 s (or wherever the pointer or finger
    first arrives), holds ~2.6 s, then leaves for good (flagged in `localStorage`).
    `?intro=1` replays it, `?intro=0` suppresses it, and it never runs with reduced motion.
    `theme-init.js` paints the black layer before the first frame, so the site cannot flash
    behind it.
  - **Flow** — every block joins the flow: the ones below the fold start lowered, softened
    and blurred, then lift into place with a short stagger as you reach them, while blocks
    already on screen are shown immediately so nothing flashes. A timer releases anything
    the observer misses, so a JS hiccup cannot leave content invisible. Desktop wheel
    scrolling eases instead of jumping. `?flow=0` restores native scrolling; phones and
    reduced-motion visitors always keep native scrolling.

- **Listings:** `games.js` owns shared listing validation, expiry, prices, store labels, prioritization, image selection, and card rendering. `listings.css` styles listing cards and controls.
- **Storefront spotlight:** `storefront.js` selects current saved listings for the Free Games and Offers spotlight; `sgu-storefront.css` styles the storefront hero and rotating spotlight. It uses the site’s JSON feed, not a live API request from a visitor’s browser.
- **Videos:** `videos.js` renders video data from `content/videos.json`.
- **Data updates:** `scripts/update-gamerpower.mjs` and its adapters in `scripts/store-sources.mjs` collect and normalize listings. `scripts/update-youtube-videos.mjs` refreshes channel uploads from YouTube’s official Atom feed.
- **Validation:** `scripts/audit-listings.mjs`, `scripts/listing-policy.mjs`, and `scripts/listing-checkpoints.mjs` enforce listing policies and help detect/resume incomplete collection.
- **Tests:** `test/` contains Node tests using local fixtures; normal test runs do not require the game-source APIs.

### Feeds load per page, not all at once

`games.js` reads `window.SGU_FEEDS` (declared in a small inline script before the
`games.js` tag) and downloads **only** those catalogues. Before this, every listing page
waited for all four files — including the multi-megabyte deals catalogue — before drawing a
single card, which is why the Free Games page could sit on “Loading the latest saved
listings…” indefinitely on a phone.

| Page               | Feeds fetched on load | Loaded later                                             |
| ------------------ | --------------------- | -------------------------------------------------------- |
| `index.html`       | free games            | giveaways, always-free, then offers (after first paint)  |
| `free-games.html`  | free games            | giveaways + always-free + offers, only for `?view=all`   |
| `offers.html`      | offers                | free games, giveaways, always-free, only for `?view=all` |
| `giveaways.html`   | giveaways             | others, only for `?view=all`                             |
| `always-free.html` | free-to-play          | others, only for `?view=all`                             |

Anything else is available on demand through `GamesUtils.loadFeeds([...])`. If a feed is not
loaded, `GamesUtils.byType()` simply returns nothing for that type — it never throws.

### When a listing page has nothing to show

A page never renders a blank grid without saying why:

- `GamesUtils.statusLine(feedStatus)` explains how old the saved catalogue is and when the
  daily refresh has stopped running.
- If a feed has no live drops left, `GamesUtils.renderEndedFallback()` lists the drops that
  closed most recently, clearly marked `ENDED`.
- The seven-day “verified recently” rule only hides rows while the feed itself is still
  fresh. Once the whole catalogue stops refreshing, those rows stay on the page and the
  notice above them explains how old they are — otherwise a paused scheduler would empty
  every listing page while the data was still perfectly usable. Expiry dates still filter
  drops that have actually ended.

## Keeping it running (and for how much)

Free-game rows only change when the scheduled workflow runs, so “the page is empty” is usually a
scheduling problem, not a code problem. [`KEEP_IT_RUNNING.md`](KEEP_IT_RUNNING.md) explains the
GitHub Actions billing failure that stops the refresh on a **private** repository, the free fix
(make the repo public — Actions are unlimited for public repos), two alternatives, which stores
feed which page, and how to install and use the extension.

## Browser extension: SGU Free Games Radar

`extension/` is a Manifest V3 browser extension that answers “what is free to claim right
now?” in one popup, using the same public store feeds: Epic, Steam (100%-off promotions),
GOG and GamerPower (which covers itch.io, IndieGala, Fanatical, DRM-free and Prime Gaming).

- Install: `chrome://extensions` → **Developer mode** → **Load unpacked** → `extension/`.
- Full details, permissions and troubleshooting: [`extension/README.md`](extension/README.md).
- UI preview without installing: `extension/tools/preview.html` served over HTTP.
- Data layer tests: `node --test test/extension-sources.test.mjs`; icons are regenerated with
  `npm run extension:icons`.

## Game-feed automation: what it does and does not do

The workflow is `.github/workflows/update-gamerpower.yml`. It runs daily at **02:17 UTC (07:47 IST)** and can also be started manually using GitHub Actions → **Update game listings** → **Run workflow**. It has a 120-minute job limit and a 115-minute collection budget. It writes managed data under `content/` and records source completeness and errors in each listing file’s `sourceStatus`.

The updater currently uses these sources:

1. **GamerPower** for active free-game giveaways and related giveaway types. GamerPower requires attribution; the site links to it.
2. **Epic Games Store promotions** for live free-game promotions.
3. **Steam India featured specials** and a paginated Steam search scan for free promotions and paid discounts.
4. **GOG’s paginated catalogue** for game offers/free listings.
5. A reference exchange-rate source for approximate INR conversions where needed.

**Not every source is enabled.** CheapShark and direct Epic paid-game collection are explicitly deferred in `scripts/listing-policy.mjs`; their saved/deferred records should not be treated as live verified offers. Steam free-weekend coverage is a best-effort check, not an exhaustive official feed. Store status is visible in `sourceStatus`; `complete: false` means the run did not verify the full source scope.

### Publishing size limit

The site is served as Cloudflare Workers static assets, which reject any single file over
**25 MiB**. A full Steam/GOG crawl produced a 38 MB `content/offers.json`; that file could not
be uploaded, so deals, the homepage offer tiles and the free-games page all failed together.

`scripts/update-gamerpower.mjs` now caps every published catalogue at
`SGU_PUBLISH_LIMIT_BYTES` (18 MiB by default, `trimToPublishLimit()` in the same file):

- rows are kept in their existing priority order (editorial `order`, then newest first),
- the low-priority tail is dropped and the count is logged in `collectionRun.trimmedItems`,
- manual / archived / hidden records are never trimmed,
- if a file is _still_ over the limit the write is skipped and the previous file is kept, so a
  bad crawl can no longer break a deployment.

The full crawl still lives in the workflow’s cached checkpoint and audit reports.

The saved listings in this checkout were last updated **December 19, 2026**. Their Steam search status reports `Source repeated a page`, so that snapshot is incomplete. A successful test suite does not mean a live listing feed is current. Check the latest GitHub Actions run and its uploaded listing audit before claiming coverage is complete.

### If the listings look empty or frozen

Free-game pages are driven by `content/*.json`, which the scheduled workflow rewrites. Two
separate failures can make the site look broken even though the code is fine:

1. **The refresh job is not running.** Open **Actions → Update game listings**. If runs fail
   before starting with _“The job was not started because recent account payments have failed
   or your spending limit needs to be increased”_, the repository’s GitHub billing needs
   attention — no code change can fix that. Until it is resolved, run
   `node scripts/update-gamerpower.mjs` locally (needs network access to the stores) and commit
   the refreshed `content/` files.
2. **Every saved drop has expired.** Free-game windows are short (often 24–72 hours), so a
   catalogue that is a week old is legitimately empty. The page now says so, and falls back to
   the recently ended drops instead of showing nothing.

### Discord bot is not connected

The external FreeStuff bot shown in the supplied Discord screenshot is **not wired into this website**. The website cannot automatically mirror every post from that server just because its screenshot or bot name is known. The site currently uses the sources above. To reconcile or add the bot’s feed, contributors need its public API/documentation or its source code (with all tokens and secrets removed), then must verify the bot owner allows reuse.

### Listing categories and prioritization

- **Free Games** is for free claims/trials, with access type and claim window shown where source data provides them.
- **Offers → Popular Picks** is the default. Broader paid game discounts remain under **All Game Deals**.
- Music, soundtracks, OSTs, and sound-effect packs are not game deals. The Offers page moves identifiable audio products to **Soundtracks & SFX** and excludes them from popular-game picks.
- GamerPower entries use `giveawayType`: `game`, `in-game`, `song-theme`, or `other`. Unknown giveaway types should remain cautious labels, not be guessed to be full games.
- The popular-game matcher is a pragmatic curated heuristic, not a live popularity ranking or a guarantee of sales/player counts. Improve it with verified data rather than assuming every title containing a franchise keyword is a hit.

Steam search results can include small capsule thumbnails. `GamesUtils.listingImageUrl()` upgrades Steam search rows to the official storefront header image when an app ID is present, with the original source image as fallback. Listing media uses `object-fit: contain` so artwork is not cut off. If the upstream image itself is low-resolution, CSS cannot restore missing detail.

### Data integrity and manual edits

- Do not mark a partial source complete just to make the status look healthy.
- Never invent prices, store identities, claim deadlines, popularity, or source coverage.
- Automated listings should preserve editorial overrides and manual records according to the merge rules in `scripts/update-gamerpower.mjs`.
- Check source terms and attribution requirements before enabling a deferred provider.
- Do not add API secrets, Discord bot tokens, or private credentials to the repository or browser-side JavaScript.

## Visual and code conventions

- Keep SGU’s dark open-world identity: cinematic but legible, game-focused, friendly to younger audiences, and not cluttered.
- Use official store artwork when available; keep alt text, lazy-load card images, preserve image proportions, and provide a fallback.
- Motion is decorative. Keep manual controls for rotating content, pause on hover/focus, and respect reduced-motion preferences.
- Keep content in `content/*.json`; keep source-specific collection/normalization in `scripts/`; keep shared rendering in shared runtime files rather than duplicating behavior across pages.
- Use clear names, small functions, explicit source status, and tests for each new listing rule. Avoid coupling the public browser to third-party API uptime.
- Prettier settings live in `.prettierrc.json`. Generated content JSON and the legacy conversation export are excluded from formatting by `.prettierignore`.

## Social links

The homepage reads `content/socials.json`; About page links are in `about.html`. Current Kick and Twitch links are included there. Update the JSON when changing the homepage social list.

## Commands

```sh
npm test             # Node test suite
npm run check        # JavaScript syntax, identity sync, and static checks
npm run format:check # Check formatted JS, CSS, tests, and package metadata
npm run format       # Format those source files with Prettier
```

The format command intentionally excludes HTML and generated content JSON. Run tests and checks after formatting or code changes.

## Pull requests and deployment

Scheduled workflows run against the repository’s **default branch**, not an Arena preview branch. A PR must be merged before these changes can affect production or before the production scheduler runs the updated code. Review the PR checks, listing status, and deployment result after merge. Never put credentials in a PR or commit.
