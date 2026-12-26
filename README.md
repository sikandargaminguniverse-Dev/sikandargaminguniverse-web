# Sikandar Gaming Universe

The SGU website: free games, live deals, giveaways, channel videos and community links, in one
fast page that works on a phone.

Live site: <https://sikandargaminguniverse-web.universesikandargaming.workers.dev/>

It is a **static site** — plain HTML, CSS, JavaScript and JSON. There is no application server,
no database and no login. A scheduled GitHub Action rewrites the JSON, the host serves the
files, and the browser does the rest.

- **No install to visit it.** Open the URL.
- **No build step.** Clone it and serve the folder.
- **No database to pay for.** Content is text files in `content/`.

---

## Run it locally

```sh
git clone https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web.git
cd sikandargaminguniverse-web
python3 -m http.server 8000 --bind 0.0.0.0
```

Open <http://localhost:8000/>. The storefront pages are `free-games.html` and `offers.html`.

For the checks only:

```sh
npm ci               # prettier, once
npm test             # 189 Node tests, no network needed
npm run check        # syntax + brand sync + static checks
npm run format:check # formatting
```

---

## What is on the site

| Page               | What it shows                                                              |
| ------------------ | -------------------------------------------------------------------------- |
| `index.html`       | Homepage: channel videos, community links, game previews, the Cookie Golem |
| `free-games.html`  | Free-to-keep games and free trials, with claim windows                     |
| `offers.html`      | Popular game deals by default; all deals and a Soundtracks & SFX view      |
| `giveaways.html`   | Key and in-game giveaways, split by type                                   |
| `always-free.html` | Curated free-to-play and permanently free games                            |
| `videos.html`      | Every channel upload and Short                                             |
| `about.html`       | The creator and the community                                              |
| `admin/`           | Sveltia CMS editor for content and listings                                |

Small touches that apply to every page:

- **First look** — on a first visit only the screen is simply black. No words, no button:
  it opens on its own after a moment (or wherever you point), holds about 2.6 s, then is gone
  for good. `?intro=1` replays it, `?intro=0` suppresses it.
- **Flow** — blocks arrive lowered and softened, then lift into place with a short stagger as
  you scroll. Anything already on screen at load is shown straight away. `?flow=0` restores
  plain scrolling.
- **Background** — one open-world image with two depth layers, a slow aurora sweep, pointer
  parallax and an ambient hue that changes with the section you are reading.
- **Theme** — dark by default, light mode remembered between visits.
- **Sound** — optional original Web Audio chords and clicks; nothing loads from outside.
- All of it steps aside for `prefers-reduced-motion` and there is no mouse trail.

---

## How content works

```
                   ┌──────────────────────────┐
 GitHub Actions ──▶│  content/*.json          │──▶ browser renders the page
 (daily)           │  the whole content store │
                   └──────────────────────────┘
```

`content/` is the site. Nothing is hard-coded into the pages, so a new deal or video appears
without touching HTML.

| File                                  | Used by                        | Written by                  |
| ------------------------------------- | ------------------------------ | --------------------------- |
| `content/free-games.json`             | Free Games, homepage spotlight | `update-gamerpower.mjs`     |
| `content/offers.json`                 | Offers, homepage tiles         | `update-gamerpower.mjs`     |
| `content/giveaways.json`              | Giveaways                      | `update-gamerpower.mjs`     |
| `content/free-to-play.json`           | Always Free                    | `update-gamerpower.mjs`     |
| `content/videos.json`                 | Homepage and Videos            | `update-youtube-videos.mjs` |
| `content/socials.json`, `brand.json`  | Nav, footer, brand name        | CMS or hand                 |
| `content/*` (quests, achievements, …) | Homepage extras                | CMS or hand                 |

### Where the listings come from

| Source                 | Covers                                                 |
| ---------------------- | ------------------------------------------------------ |
| GamerPower             | Giveaways, itch.io, IndieGala, Fanatical, Prime Gaming |
| Epic Games Store       | Live weekly free promotions                            |
| Steam (India + search) | 100%-off promotions and paid discounts                 |
| GOG                    | Catalogue offers and free listings                     |
| Curated list           | Always-free / free-to-play titles                      |

CheapShark and Epic's paid catalogue are deliberately deferred in
`scripts/listing-policy.mjs`. Every catalogue records `sourceStatus`, so the page can say how
old it is and whether the crawl finished.

### When a page looks empty

The page never renders a blank grid without explaining why:

- a status line says how old the saved catalogue is and whether the refresh has stopped;
- if nothing is live, the drops that closed most recently are listed and marked `ENDED`;
- the "verified in the last 7 days" rule only hides rows while the feed itself is fresh, so a
  paused scheduler keeps the rows visible instead of emptying the page.

The usual cause is scheduling, not code. [`KEEP_IT_RUNNING.md`](KEEP_IT_RUNNING.md) walks
through the GitHub Actions billing failure on a private repository, the free fixes, and what
each store contributes.

---

## Repository layout

```
.
├── *.html                  one file per page
├── experience.css/.js      theme, first look, flow, background scene, sound
├── theme-init.js           applies the saved theme before the first paint
├── games.js                listing validation, sorting, cards, filters
├── storefront.js           homepage / storefront spotlights
├── videos.js, content.js   video grid and content loading
├── listings.css, sgu-storefront.css, about.css
├── sw.js                   service worker (installable app, offline shell)
├── content/                the content store — JSON only
├── assets/                 logos, icons, background photographs
├── scripts/                collectors, audits, validators, brand sync
├── test/                   189 Node tests, local fixtures only
├── extension/              "SGU Free Games Radar" browser extension
├── admin/                  Sveltia CMS configuration
├── docs/                   admin setup, listing policy notes, review reports
└── KEEP_IT_RUNNING.md      what to do when the refresh stops
```

---

## Browser extension

`extension/` is a Manifest V3 extension that answers "what is free to claim right now?" in one
popup, from the same public feeds.

1. Open `chrome://extensions`
2. Turn on **Developer mode**
3. **Load unpacked** → choose `extension/`

Details, permissions and troubleshooting: [`extension/README.md`](extension/README.md).
A look at the UI without installing: serve the repo and open `extension/tools/preview.html`.

---

## Updating listings by hand

If the scheduled job is blocked, a local run produces the same files:

```sh
node scripts/update-gamerpower.mjs     # needs network access to the stores
git add content/ && git commit -m "chore: refresh game listings"
```

Published catalogues are capped at 18 MiB (`SGU_PUBLISH_LIMIT_BYTES`) because the host rejects
any file over 25 MiB. Rows are trimmed from the low-priority tail; if a file is still too big
the previous one is kept, so a bad crawl cannot break a deployment.

---

## Questions

**Do I need a database or a backend?**

No. The site is read-only: the browser downloads a JSON file and draws cards. A database would
add cost, a server to keep alive, and a way to break the page — for content that is rewritten
once a day. GitHub Actions is the only "backend" and it is a scheduled script that commits a
text file.

You would only need one for things that must be per-visitor and instant: accounts, saved
favourites across devices, creator submissions with moderation, or a comment section. If any of
those become real requirements, the smallest version is a hosted database (Supabase, Neon) plus
a few serverless functions — but adding it before then is work and money for nothing.

**Why is the repo private, and does that matter?**

GitHub Actions are metered on private repositories and unlimited on public ones. That is why
the daily refresh stopped. See [`KEEP_IT_RUNNING.md`](KEEP_IT_RUNNING.md).

**Can I add a store?**

Yes: add a collector in `scripts/store-sources.mjs`, normalise it to the listing shape, run
`npm test` and `node scripts/audit-listings.mjs`. Check the store's terms and attribution first.

---

## Ship checklist

```sh
npm test && npm run check && npm run format:check
```

Scheduled workflows run on the **default branch**, so a branch or PR does not change the live
site until it is merged. After merging, check the Actions run and the deployed page. Never put
tokens or credentials in a commit, a PR, or browser-side JavaScript.

---

## More documentation

| Document                                                           | Contents                                      |
| ------------------------------------------------------------------ | --------------------------------------------- |
| [`KEEP_IT_RUNNING.md`](KEEP_IT_RUNNING.md)                         | Free hosting and refresh options, extension   |
| [`docs/ADMIN_SETUP.md`](docs/ADMIN_SETUP.md)                       | CMS setup, editing content and listings       |
| [`docs/LISTINGS_NOTES.md`](docs/LISTINGS_NOTES.md)                 | Collector internals, limits, cache behaviour  |
| [`docs/MERGE_READINESS.md`](docs/MERGE_READINESS.md)               | Which sources are live and which are deferred |
| [`docs/PRIORITY_REVIEW.md`](docs/PRIORITY_REVIEW.md)               | Requirements review and alignment             |
| [`docs/LISTING_CHECK_REPORT.md`](docs/LISTING_CHECK_REPORT.md)     | Historical validation evidence                |
| [`docs/CREATOR_CONTENT_REVIEW.md`](docs/CREATOR_CONTENT_REVIEW.md) | Creator/channel facts used on About           |
| [`extension/README.md`](extension/README.md)                       | Extension install and permissions             |

## Credits

Game data belongs to the stores and giveaways that provide it; GamerPower requires attribution
and is linked on the pages that use it. Video thumbnails and titles belong to the channel.
