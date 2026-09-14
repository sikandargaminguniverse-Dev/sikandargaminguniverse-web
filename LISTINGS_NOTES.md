# Listings and creator-page update

## Scope recovered from the transcript

The latest active request is broader game coverage, limited-time free-access deadlines,
large-list/trending fixes and natural copy. The earlier About/creator-identity request
was also absent from this checkout and has been restored. Roblox Zone and voice-chat
work were deferred; neither has been enabled. No deployment or branch switch is part of this update. The follow-up live-video
work changes the YouTube workflow schedule to every 15 minutes; games remain daily.

## Listings

- `scripts/update-gamerpower.mjs` remains the entry point used by the existing daily Action.
- CheapShark uses `pageNumber` (not `page`) with pages of 60. Steam search supplies a
  paginated catalogue instead of relying solely on its featured-games feed. GOG's
  catalogue adapter reads `baseMoney`/`finalMoney` and preserves the currency.
- All paid deals use the 50–99% band, including popular franchises. Popularity changes
  ordering, never the minimum discount. Retained below-50 automated offers are
  removed; editorial records remain saved, but only eligible offers are shown.
  A 100% discount belongs in free games, not Offers. CheapShark supplies other stores,
  including Epic; Epic's own promotion feed checks free claims directly.
- `accessKind: free-weekend` means temporary play, not ownership. `free-to-keep` means
  a claim for the library. Permanently free games remain on Always Free. Unknown
  deadlines stay unknown. `endDate` is stored as UTC and displayed with time in IST.
- Steam trial detection checks explicit free-play purchase blocks on every discovered
  candidate app page within the shared time budget; unfinished checks are saved. This is discovery, not an exhaustive free-weekend API. Editors can add a
  verified trial in the CMS using the access type and deadline fields.
- The daily 07:47 IST Action allows two hours, with a shared **115-minute fetch budget**
  and five minutes reserved for saving/publishing. It finishes sooner when sources end.
  Steam search, GOG, CheapShark offers and CheapShark zero-price pages run concurrently.
  There is no production page/item cap: enumeration ends at a source's reported end
  (or below 50% on descending-savings feeds). Requests use timeouts and up to three
  attempts with backoff/Retry-After. Repeated pages, premature empty pages, failures
  and budget exhaustion are reported as incomplete, not "all games".
- `.listing-sync/` stores page offsets, accumulated rows, original verification times
  and completed trial checks. GitHub Actions restores/saves it even on script failure;
  it is excluded from Git and deployed assets. Completing a source clears its checkpoint.
  Checkpoints expire after seven days, or when the query/version changes; stale rows
  never get a fresh verification date simply because they were resumed. Cache eviction
  or expiry requires a fresh pass. Live catalogues can change between pages/runs, so a
  completed pass is not a guaranteed immutable snapshot. Store markup may change.
- `SGU_SYNC_BUDGET_MINUTES` can shorten local runs; values above 115 are clamped.
  Old page/item-limit environment variables no longer restrict production collection.
- A complete empty feed removes old automated entries for that source. A failed or
  partial feed retains unseen entries without refreshing `lastVerified`. Manual overrides
  survive. Automated time-limited listings unverified for over seven days are hidden.
- `sourceStatus` records coverage/failure information. A timestamp is a sync time, not a
  guarantee of current stock or region eligibility. An all-source failure writes nothing.
- Cards render 24 at a time with Show more. Search and filters operate on the whole saved
  list, not just visible cards. Expired cards cannot still offer a claim button.
- Trending counts are per-browser, not shared analytics. Malformed storage is ignored;
  ranking reads storage once instead of reparsing it for every game.

## Validation and refresh

Run `npm test` and `npm run check`. Tests include representative source fixtures, a
full offline writer integration, 12,060-row collection/normalisation tests, budget
exhaustion/resumption, and DOM interaction tests with 5,000 listings.
A real run was attempted here on 12 September 2026 with the full 115-minute budget.
All integrated listing sources failed their network requests after retries, so the run
exited early and left existing content files and their timestamps untouched. This is
**not a successful live catalogue refresh**. A separate earlier page-fetch tool confirmed
GOG's money-object response shape; that does not establish Node updater reachability.
Saved game JSON has not been replaced with invented or sample offers.

After review and merging, run the existing **Update game listings** Action (or wait for
its daily schedule). It explicitly checks out the production branch; running it against
this branch does not test this branch's script. Inspect the logged source counts and
`sourceStatus`. The site cannot honestly promise every game on every store.

## Creator identity

`content/brand.json` holds the public name and description. `content/socials.json` holds
confirmed links. Run `npm run sync:brand` after changing either file; `npm run check`
ensures generated, crawlable JSON-LD is current. Person, Organization and WebSite nodes
use consistent IDs on `https://sikandar.in`. Confirm this is the live canonical domain
before deploying; if not, change `siteUrl`, robots.txt and sitemap.xml together.

The portrait, additional “creator of” wording and TikTok URL are still pending. The
About page does not invent them or publish a private name. The logo remains the brand
image, not a claimed portrait. Structured data helps explain identity but cannot guarantee
Google rankings or a knowledge panel.

## Homepage live streams (follow-up)

- Home has a separate, initially hidden Live section, capped at two current streams,
  newest start first. There is no Live section on other pages. The old always-ONLINE
  hero badge is now hidden unless a stream has a recent verified live status.
- The YouTube updater still imports RSS and now also discovers recent entries from
  the channel’s Streams tab, checks watch-page `ytInitialPlayerResponse` metadata,
  and verifies both video and channel IDs. A title containing “live” is not evidence.
- Previously active/scheduled streams are rechecked even after leaving RSS. Confirmed
  ended broadcasts become long-form replays using the same ID; no duplicate copy is
  made. Titles, custom thumbnails, visibility and editorial overrides are preserved.
- `broadcastStatus`, `liveCheckedAt`, `liveStartedAt` and `liveEndedAt` travel with each
  saved video. `isLiveContent` alone is not live-now evidence (it also describes replays).
- The YouTube Action is scheduled every 15 minutes. Home polls same-origin saved JSON
  every minute while visible, and refreshes the sections without reloading the page.
  YouTube requests stay server-side; no API key is exposed to visitors.
- Stale live checks older than 20 minutes disappear. Failed checks never manufacture
  a completed stream or renew a live timestamp. An unresolved stream remains out of
  Long Form until its end is confirmed. No status detection can be instant with the
  current static site and scheduled jobs; a stream can end between checks.
- The schedule and code only take effect after review, merge and deployment. GitHub
  cron is best-effort, and YouTube markup/rate limits can affect detection. Check Action
  logs and `broadcastCheck` in videos.json; no real live status has been fabricated for
  this preview. Tests cover parsing, routing, freshness and live-to-replay transitions.

## After-collection checking bots

The existing daily **Update game listings** workflow now runs three independent
read-only checking jobs **after** collection (also after a failed collection):

- **Offers:** re-enumerates Steam search, GOG, CheapShark and Steam featured offers,
  then compares observed 50–99% offers against visible saved cards. Reports missing
  games, price changes and failed/partial feeds. It does not silently treat hidden
  editorial cards as collection errors.
- **Free games:** compares Epic, GamerPower, Steam and GOG free-game observations,
  plus CheapShark zero-price pages and every saved Steam trial. Permanent F2P,
  temporary play and free-to-keep are separate. An HTTP 200 is not free-access proof;
  a game absent from a feed is **unverified**, not automatically expired/deleted.
- **Site/data:** runs `npm test`, `npm run check`, and audits local listing data,
  internal file links, core pages, inline JavaScript/JSON, deadlines, currency,
  duplicate IDs, stale collections and stale saved live-video status. This is not
  a browser visual test or a check of every external destination.

Each job has a **180-minute hard limit**, with a **175-minute checking budget** for
the network bots. It stops earlier when done. There are up to three comparison
passes (30 seconds, then 120 seconds between passes), plus bounded per-request
retries. Unfinished pagination uses bot-specific checkpoints, isolated from the
collector. Checkpoints retain original observation times: an observation older
than 24 hours cannot be reported as fresh verification. Checkpoints expire after
seven days; cache loss means starting a fresh pass.

Bots run in parallel, not one after another. Worst-case workflow wall time is
roughly two hours of collection plus three hours of checking and report overhead,
**not** a new collection every three hours. Runner minutes still add across jobs;
check GitHub Actions allowances if the repository is private. They do not wait
three hours merely to fill time.

### Where problems appear

- Each checking job writes a human-readable GitHub job summary.
- Full JSON findings (not capped to the preview) and Markdown reports are uploaded
  as `listing-audit-offers`, `listing-audit-free`, and `listing-audit-site` artifacts,
  retained for 14 days. A preview shows the first 100 findings; the combined issue
  shows the first 20 per bot with a link to all logs/artifacts.
- A reporting job creates/updates **one** issue named
  `[Listing bots] Daily health report`. It reopens that issue when problems recur
  and closes it only when all bot reports **and** the collection/tests jobs pass.
  Missing artifacts, timeouts, cancellation and failed tests are not all-clears.
  GitHub Issues must be enabled and the workflow needs `issues: write`; if issue
  publication fails, job summaries/artifacts remain the fallback. Notifications
  depend on the repository's GitHub notification settings.
- `.listing-audit/` holds private working reports/checkpoints; it is excluded from
  Git and deployed assets. No checker changes any `content/*.json` listing,
  renews `lastVerified`, purchases anything or overwrites manual edits.

Local commands: `npm run audit:site`, `npm run audit:offers`, `npm run audit:free`.
Use `--offline` for data-only network-bot checks, or
`SGU_AUDIT_BUDGET_MINUTES=5 npm run audit:offers` for a shorter investigation.
`--as-of=2026-09-14T00:00:00+05:30` sets the data-evaluation time for a dated audit;
it does not change network deadlines or pretend old observations are current.
Run `node scripts/summarize-listing-audits.mjs` to combine local reports. A nonzero
checker exit means findings/incomplete checks, not necessarily a crashed script.

These changes are local until this branch is reviewed, merged and deployed. The
checkers compare integrated feeds using shared store parsers; they cannot establish
an exhaustive inventory of every storefront or verify a Cloudflare deployment.

## Priority review and conditional merge (14 September 2026)

See `PRIORITY_REVIEW.md` for the full-transcript requirements review and current
validation evidence. The default offer order is now trusted stores, popularity,
discount, then stored priority/recency; the homepage uses the same ordering.

`epic-paid-direct` is explicitly incomplete in both collector metadata and the
Offers audit. Direct Epic free promotions are integrated, but Epic paid offers
still depend on CheapShark. The Offers bot must not turn green for complete direct
Epic coverage just because the aggregator finishes. This remains an unmet merge
criterion, not a problem to hide by weakening checks.

The About page, mobile controls and humanized copy were checked in local Chromium.
The user's latest merge permission is conditional on successful validation and
priority alignment. No merge was performed: live-source requests still fail in
this environment, and complete direct Epic paid coverage is not validated.
