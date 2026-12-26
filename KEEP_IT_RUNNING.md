# Keeping SGU running for free — what changed and what to do

Short version: the website and the extension can both run at **₹0/month**, but the daily
listing refresh is currently **switched off by GitHub**, not by a bug. This page explains
exactly what to fix, what gets listed from where, and how to use the extension.

---

## 1. Why the free-games page went empty

Free games are saved into `content/*.json` by a scheduled GitHub Action
(`.github/workflows/update-gamerpower.yml`). The page you see is just that file rendered.

Every run of that action since **19 December 2026** has failed before starting, with:

> The job was not started because recent account payments have failed or your spending limit
> needs to be increased.

The repository is **private**. GitHub's free plan includes **2,000 Actions minutes per month
for private repositories**, and this workflow is allowed to spend up to **115 minutes per day**
(≈ 3,450 minutes/month). So the quota runs out about halfway through the month, and GitHub then
refuses to start any scheduled job.

Meanwhile free-game windows are short (24–72 hours), so a catalogue frozen on 19 December is
_correctly_ empty by 25 December. That is why the page looked broken even though the code was
fine.

**The site no longer lies about this.** It now prints “Last update: 19 Dec… the daily refresh
has not run since, so some of these drops have ended”, and if nothing is live it shows the
drops that closed most recently, clearly marked `ENDED`.

It also no longer disappears. The old “verified in the last seven days” rule hid every row
once the catalogue itself stopped refreshing — on 26 December that emptied the Offers page
completely while 8,712 perfectly usable rows sat in `content/offers.json`. That rule now
only applies while the feed is still fresh; a paused scheduler keeps the rows on the page
under the age notice, and expiry dates still remove drops that have actually ended.

---

## 2. Pick one way to keep the refresh running

### Option A — Make the repository public (recommended, free)

GitHub Actions are **unlimited and free for public repositories**. This also restores the
YouTube-videos workflow, which is failing for the same reason.

1. GitHub → this repository → **Settings** → scroll to **Danger Zone** → **Change visibility**
   → **Change to public**.
2. GitHub → **Actions** → **Update game listings** → **Run workflow** to refresh immediately.
3. Check the run's log; when it succeeds, `content/` is committed and Cloudflare deploys it.

Nothing secret lives in this repository: there are no API keys, tokens or `.env` files, and the
extension only uses public store endpoints. The only thing to be aware of is that **content**
(title/price data, page sources, docs) becomes visible to everyone — which is fine for a public
gaming site.

### Option B — Stay private and pay / limit the spend

Private minutes are metered after 2,000/month. Either:

- Settings → **Billing & plans** → set a **spending limit** and add a payment method, or
- reduce the crawl cost: `.github/workflows/update-gamerpower.yml` →
  `SGU_SYNC_BUDGET_MINUTES: "115"` to something like `"25"`, and drop the cron from daily to
  every other day. 25 min × 15 days ≈ 375 minutes/month, comfortably inside the free quota.
  Coverage drops (the Steam/GOG crawl resumes across runs via the cache, so it still completes,
  just more slowly).

### Option C — Refresh manually from your own computer (free, no GitHub minutes)

```bash
git clone https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web.git
cd sikandargaminguniverse-web
node scripts/update-gamerpower.mjs      # needs normal internet access to the stores
git add content && git commit -m "chore: refresh game listings" && git push
```

Run it once a day (or whenever you want) and the site updates. No Actions minutes are used.

---

## 3. What gets listed, and from where

| Page            | Source of the rows                                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free Games**  | GamerPower giveaways (Epic, Steam, GOG, itch.io, IndieGala, Fanatical, DRM-free…) + Epic's own free-game promotions + Steam 100 %-off promotions, checked daily |
| **Offers**      | Steam India specials (50–99 % off), the paginated Steam catalogue, GOG catalogue                                                                                |
| **Giveaways**   | GamerPower key drops, in-game loot, soundtracks                                                                                                                 |
| **Always Free** | Curated free-to-play list                                                                                                                                       |

So yes — **GOG, itch.io, IndieGala, Steam and Epic are all covered**, but the rows only change
when that refresh runs (Option A/B/C above). Until it runs, the pages show the last saved
snapshot and say how old it is.

Two deliberate limits you should know about:

- **Published file size is capped at 18 MiB** (`trimToPublishLimit` in
  `scripts/update-gamerpower.mjs`). Cloudflare refuses any single file over 25 MiB, and a full
  Steam/GOG crawl produced 38 MB — which is exactly what broke the deployment. The best-ranked
  rows are kept (editorial order, then newest), the tail is dropped and logged in
  `collectionRun.trimmedItems`. In practice the Offers page publishes the top ~8,000–10,000
  deals instead of every discounted app on Steam.
- **Deferred sources stay deferred.** CheapShark and Epic's paid catalogue remain off in
  `scripts/listing-policy.mjs` for source-use reasons; re-enable only after reviewing terms.

---

## 4. The browser extension — how it was made, how to use it

`extension/` is a self-contained Manifest V3 extension. Nothing is bundled or minified; it is
plain JavaScript:

```
extension/
├── manifest.json            # permissions: storage, alarms, notifications + 5 store hosts
├── background.js            # service worker: refresh every 30 min, badge, notifications, merge
├── lib/sources.js           # fetchers + normalisers (no chrome.* calls → unit-testable)
├── popup.html / popup.css / popup.js   # the list you see
├── options.html / options.js           # store toggles, interval, notifications
├── icons/                   # generated by tools/make-icons.mjs
└── tools/preview.html       # view the popup in a normal tab, with sample data
```

How it works: the background worker asks Epic, Steam, GOG and GamerPower for what is free right
now, normalises four very different response formats into one shape
(`{title, store, url, image, kind, worth, endsAt}`), removes duplicates, drops anything unsafe
(non-https or unknown-host links), stores the result locally and badges the toolbar icon with the
number of drops you have not opened yet.

### Install (2 minutes)

1. This repository → open the `extension` folder → **Download** it (or clone the repo).
2. Chrome/Edge/Brave → `chrome://extensions` → turn on **Developer mode** (top-right).
3. **Load unpacked** → choose the `extension` folder.
4. Pin the icon to the toolbar. First scan starts instantly; after that it refreshes every 30
   minutes in the background.

> To publish it on the Chrome Web Store later you need a $5 one-time developer account and a
> zip of `extension/`. That is the only paid step anywhere, and it is optional — “Load unpacked”
> is free and works forever for personal use.

### Using it

- Click the icon → the list of live freebies, soonest-ending first.
- Chip row filters by store; `⚙` opens settings; `↻` checks all stores immediately.
- Green **FREE TO KEEP** badge = yours forever once claimed. Red “N days left” = closes within 48h.
- **Open all claims** opens every visible claim page in background tabs, so you claim with one
  click per tab instead of hunting for the links.

### About “it automatically claims all the games”

It does **not** claim anything by itself, and no extension can safely do that:

- every store requires you to be **signed in**, and the final step is a click only you can make
  (“Get”, “Add to account”, “Add to library”);
- automating those clicks means injecting scripts into logged-in store pages — it breaks
  whenever the store changes its markup, and it can get your store account flagged under their
  terms;
- the extension would have to hold your session, which is a much bigger security risk than it is
  worth for a free game.

What it does instead, which is the practical 95 %: it finds every live drop for you (the slow
part), keeps watching every 30 minutes, notifies you when something new appears, and hands you
working claim links — with **Open all claims** turning that into one click per tab.

---

## 5. Checklist

- [ ] Decide on Option A (public repo) or Option B (spending limit / smaller crawl budget).
- [ ] Trigger **Update game listings** once and confirm it goes green.
- [ ] Confirm `sikandar.in/free-games.html` shows fresh drops (and the extension popup too).
- [ ] Load `extension/` unpacked and pin it.
- [ ] Optional: run `node extension/tools/make-icons.mjs` after tweaking the icon, and
      `npm test` before pushing any change.
