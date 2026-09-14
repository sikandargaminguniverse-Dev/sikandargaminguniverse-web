> **Release-scope update:** the user approved merging the supported-source version and leaving the rest for later. See `MERGE_READINESS.md` for active/deferred sources. The full-coverage gate and validation counts below are historical.

# Listing checks — problems found

> **Follow-up:** see `PRIORITY_REVIEW.md` for the latest transcript alignment,
> ranking/About/copy fixes, 147 passing tests and successful local browser checks.
> The merge gate is still blocked by real-source validation and direct Epic paid
> coverage. The evidence below describes the earlier production inspection.

**Report date: 14 September 2026 (IST).**

## Bottom line

The production branch still runs the older, capped collector. That is a concrete
reason the site cannot yet deliver the broader offer coverage requested. The
uncapped collector and three after-collection checking bots are implemented on
this working branch, but **have not been merged or deployed**.

I checked the production branch through GitHub's API, ran the new local checking
bots, and ran the regression suite. I did **not** confirm that every saved free
game is currently claimable, or establish the exact list of missing live offers:
the store-network checks failed in this environment.

## Confirmed problems

| Priority | Finding | Why it matters | State |
|---|---|---|---|
| High | Production defaults to **30 CheapShark offers** and **12 Steam featured offers**, with a **60% minimum**. | Matching 50–59% offers are excluded, and larger results are truncated. | Fixed in the local collector; not active in production. |
| High | Production's second CheapShark request uses `page=1`, rather than `pageNumber=1`. | It cannot be relied on to retrieve the next catalogue page. | Correct page-number enumeration is implemented and tested locally. |
| High | Production still relies on Steam's featured feed rather than the full paginated search adapter added locally. | A featured selection is not a catalogue. | Broader Steam search and GOG adapters remain local changes. |
| Medium | None of the four inspected production listing files includes `sourceStatus`. | A successful job cannot tell readers whether all intended source pages were collected. | Collector coverage metadata and read-only comparison bots added locally. |
| Needs verification | **Nine production free-game entries have no exact deadline.** | Their expiry cannot be displayed accurately or assumed. | Flagged for store verification; no deadlines invented. |
| Blocked verification | Offers and Free Games network bots could not reach the checked store feeds successfully here. | Current prices, free access and the exact missing-game list remain unverified. | Three comparison passes completed per bot; all findings remain explicitly incomplete. |

### Production data inspected

These are **saved records on GitHub's production branch**, not a live checkout or
purchase test and not a count of currently visible/claimable games:

| Collection | Saved records |
|---|---:|
| Offers | 29 |
| Free Games | 20 |
| Always Free | 22 |
| Giveaways / extras | 76 |

All four files report `2026-09-13T07:29:00.760Z` as their last update
(**13 September, 12:59 PM IST**). The latest inspected collection workflow reports
success, but that is not evidence of exhaustive coverage.

References inspected:
- [Production collector](https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web/blob/main/scripts/update-gamerpower.mjs)
- [Production offers data](https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web/blob/main/content/offers.json)
- [Latest inspected collection run](https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web/actions/runs/34745335477)

The run metadata was readable; downloading its detailed logs failed. No conclusions
about individual production network requests were inferred from unavailable logs.

### Free-game entries with unknown deadlines

1. Battle Ram (IndieGala) Giveaway
2. Leaper (IndieGala) Giveaway
3. Wordle (IndieGala) Giveaway
4. Bad cat Sam (IndieGala) Giveaway
5. Dwarven Realms (Steam) Key Giveaway
6. Whiskey Mafia: Frank's Story (IndieGala) Giveaway
7. GigaBash (Stove) Giveaway
8. Sharknado VR (Rift) Giveaway
9. Dual Chroma: Academy Carols (itch.io) Giveaway

An unknown deadline does **not** establish that a giveaway has ended or that it
will remain available. These entries need verification, not guessed dates.

## Checking bots added locally

They follow the existing daily **7:47 AM IST** collection, including failed
collection runs. Manual workflow dispatch is also available. The three jobs run
in parallel; there is no new every-three-hours schedule.

- **Offers:** re-enumerate integrated deal feeds; compare matching 50–99% offers
  against saved cards; identify missing cards, non-visible matches, price changes
  and incomplete source checks.
- **Free Games:** compare free-game feeds, zero-price pages and saved Steam trials.
  Keep free-to-keep, temporary play and permanent F2P separate. A missing feed
  entry or HTTP response alone does not establish expiry or free ownership.
- **Site/Data:** run the regression and syntax/identity checks, validate local
  links and core pages, parse inline scripts/JSON, and inspect listing prices,
  currency, duplicates, timestamps, deadlines and saved live-video freshness.

**Maximum per checking job: three hours.** Network checking has a 175-minute
budget with room for reports. Up to three comparison passes and bounded request
retries run within that limit. Jobs finish sooner when done; unfinished pages
have separate private resume checkpoints. Bots do not modify listings or renew
verification dates. Hidden editorial choices are respected.

After activation, results appear in:

1. GitHub Actions job summaries.
2. Full JSON and Markdown artifacts retained for 14 days.
3. One reusable **[Listing bots] Daily health report** GitHub issue, updated or
   reopened when problems recur—not a new issue every day. Closing requires
   successful collection/tests and all bot reports passing. Failed/missing bots
   cannot produce an all-clear.

## Checks actually run here

- **142/142 tests passed**, including more than 12,000-row coverage comparisons,
  missing-offer detection, retries, deadlines, stale resumed observations,
  free-access distinctions and missing/failed-report handling.
- `npm run check` passed.
- Workflow YAML parsed and its job dependencies/timeouts/report settings validated.
- `git diff --check` passed.
- Local site/data scan found **no broken local file targets or inline-script
  syntax errors**. This is not a visual browser or external-link audit.
- Offers and Free Games each completed **three real comparison passes**, taking
  roughly **159 seconds** each. Store requests failed after retries; both reports
  are **incomplete**, not passed. No missing-game total could be established.
- Saved `content/*.json` files were not changed by any checking bot.

The local checkout's saved game files are from **11 September**, whereas the
production files inspected above are from **13 September**. The local freshness
warnings must not be misreported as production staleness. Dated local checks use
14 September at 00:00 IST as their evaluation time.

Detailed local reports are in `.listing-audit/reports/` (Offers, Free Games,
Site, and a combined summary). This directory is excluded from Git and public
site assets. Human previews are shortened, but full JSON findings are retained.

## Still needed

Review and merge the working branch, deploy the site changes, then run **Update
game listings** from the production branch or wait for its daily run. Inspect the
coverage reports and the reusable issue. GitHub Issues must be enabled and the
reporting job must retain `issues: write` permission.

No new workflow was dispatched, no production issue was created, and nothing was
merged or deployed during this check. Store availability, every-store catalogue
completeness, external destinations, browser visuals and the deployed Cloudflare
version remain outside what has been confirmed here.
