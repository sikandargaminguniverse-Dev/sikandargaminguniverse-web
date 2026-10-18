# Sikandar Gaming Universe

A mobile-friendly gaming and creator site built with static HTML, CSS, JavaScript, and JSON. Cloudflare Workers serves the static files; the public website has no application server or database.

## Start here

```sh
python3 -m http.server 8000 --bind 0.0.0.0
```

Open `http://localhost:8000/`. To inspect the storefront, visit `free-games.html` and `offers.html`. No dependency installation is required to run the site. For development checks, install the locked development dependencies with `npm ci`.

## Page map

| Page | Purpose |
| --- | --- |
| `index.html` | SGU homepage, channel videos, community links, game previews and Cookie Golem |
| `free-games.html` | Limited-time free-to-keep games and free trials |
| `offers.html` | Popular game picks by default; all game deals and a separate Soundtracks & SFX view |
| `giveaways.html` | Giveaway listings classified as Game, In-game, Song-Theme, or Other |
| `always-free.html` | Curated always-free / free-to-play games |
| `videos.html` | Channel video and Shorts browsing |
| `about.html` | Creator and community information |
| `admin/` | Sveltia CMS configuration and editor |

## Architecture

The project is deliberately static. JSON under `content/` is the site’s content store; the browser reads these files and renders the pages. Scheduled GitHub Actions update selected JSON files, commit changed content to the default branch, and allow the hosting integration to publish it.

- **Shared experience:** `experience.css`, `experience.js`, `theme-init.js`, and `daytheme.js` provide the SGU open-world background, saved theme choice, restrained parallax/pixel effects, and optional original Web Audio. Motion respects `prefers-reduced-motion`.
- **Listings:** `games.js` owns shared listing validation, expiry, prices, store labels, prioritization, image selection, and card rendering. `listings.css` styles listing cards and controls.
- **Storefront spotlight:** `storefront.js` selects current saved listings for the Free Games and Offers spotlight; `sgu-storefront.css` styles the storefront hero and rotating spotlight. It uses the site’s JSON feed, not a live API request from a visitor’s browser.
- **Videos:** `videos.js` renders video data from `content/videos.json`.
- **Data updates:** `scripts/update-gamerpower.mjs` and its adapters in `scripts/store-sources.mjs` collect and normalize listings. `scripts/update-youtube-videos.mjs` refreshes channel uploads from YouTube’s official Atom feed.
- **Validation:** `scripts/audit-listings.mjs`, `scripts/listing-policy.mjs`, and `scripts/listing-checkpoints.mjs` enforce listing policies and help detect/resume incomplete collection.
- **Tests:** `test/` contains Node tests using local fixtures; normal test runs do not require the game-source APIs.

## Game-feed automation: what it does and does not do

The workflow is `.github/workflows/update-gamerpower.yml`. It runs daily at **02:17 UTC (07:47 IST)** and can also be started manually using GitHub Actions → **Update game listings** → **Run workflow**. It has a 120-minute job limit and a 115-minute collection budget. It writes managed data under `content/` and records source completeness and errors in each listing file’s `sourceStatus`.

The updater currently uses these sources:

1. **GamerPower** for active free-game giveaways and related giveaway types. GamerPower requires attribution; the site links to it.
2. **Epic Games Store promotions** for live free-game promotions.
3. **Steam India featured specials** and a paginated Steam search scan for free promotions and paid discounts.
4. **GOG’s paginated catalogue** for game offers/free listings.
5. A reference exchange-rate source for approximate INR conversions where needed.

**Not every source is enabled.** CheapShark and direct Epic paid-game collection are explicitly deferred in `scripts/listing-policy.mjs`; their saved/deferred records should not be treated as live verified offers. Steam free-weekend coverage is a best-effort check, not an exhaustive official feed. Store status is visible in `sourceStatus`; `complete: false` means the run did not verify the full source scope.

The saved listings in this checkout were last updated **October 13, 2026**. Their Steam search status reports `Source repeated a page`, so that snapshot is incomplete. A successful test suite does not mean a live listing feed is current. Check the latest GitHub Actions run and its uploaded listing audit before claiming coverage is complete.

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
