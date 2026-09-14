# Merge readiness — 14 September 2026

## Accepted release scope

The user subsequently approved **“ok now merge and leave it for other”** after the supported-source recommendation. The full-source gate is superseded for this release: Steam/GOG automatic offers and available free-game feeds proceed; CheapShark and direct Epic paid work are deferred, not solved.

- Collector, audit and PR network checks make **no requests** to deferred providers. Adapter code is retained for a future approved integration.
- CheapShark/direct-Epic-paid saved records are excluded from public lists, rendering and trending picks. The collector preserves those records unchanged, outside expiry cleanup and deduplication; it does not renew their verification times.
- Reports explicitly show `enabled: false`, `deferred: true`, `complete: false`. Deferred sources are informational exclusions, not falsely successful checks. Failures in active sources remain failures.
- Automatic offer coverage is disclosed on the Offers page. No promise of every-store coverage.
- Photo, creator-of details, Roblox, voice and watch-hour additions remain deferred.

Final active-source CI and merge outcome are recorded on PR #14. The sections below retain the investigation evidence and the work intentionally left for later.

## Fixed this follow-up

- Stable mixed-type priority sorting: retain non-offer editorial slots and rank offers consistently inside their slots. Permutation regression added; no mutation of saved data.
- Free checker discovers new trials across fetched Steam candidates instead of checking only already-saved trials. Failed candidate discovery cannot produce a complete trial report.
- Steam search pacing: 2.5 seconds between pages. HTTP 429 without Retry-After waits 60 seconds rather than rapidly retrying; explicit Retry-After remains respected within the deadline.
- CheapShark pagination uses the documented maximum zero-indexed page from `X-Total-Page-Count`. The live header is **50**. A full page 50 must not cause an invalid page-51 request. Missing/malformed boundaries, server-clamped page sizes and HTTP-header/date separation have regressions. Completion is scoped to the API's advertised page range, not every game's complete store catalogue.
- Checkpoint query versions incremented so old out-of-range cursors are not reused.
- PR-only CI runs against the exact proposed SHA with read-only permissions, no persisted checkout credentials, no content publication, and evidence artifacts/check annotations.

## Real evidence

GitHub Actions run [34825870742](https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web/actions/runs/34825870742), commit `203051f`, after the pacing fix but before the CheapShark boundary fix:

| Source | Result |
| --- | --- |
| Steam sale search (India) | Completed 176 pages, 8,772 received rows, 8,621 accumulated unique records; normalized 5,865 qualifying paid offers and one free claim. These are adapter observations, not published counts or proof of every trial/page/edition. |
| GOG | Completed 50 pages / 2,383 rows; normalized 1,766 qualifying offers. |
| CheapShark | Collected pages 0–50 / 3,060 rows, then incorrectly requested page 51 and received HTTP 400. Header handling is now fixed and locally tested; the new revision still needs its remote run. |
| Epic paid GraphQL | HTTP 403 for both ordinary GET and POST requests. No challenge bypass, IP rotation or fabricated direct adapter was added. |
| Other source preflight | Steam featured, CheapShark store directory/deal page, GamerPower and Epic free promotions returned expected public shapes. Preflight samples do not validate full end-to-end collection. |

Earlier unpaced run [34825513349](https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web/actions/runs/34825513349) hit Steam 429 after 30 pages; the paced run above completed.

Local: **161 tests passed**, `npm run check` and `git diff --check` passed. **29 browser cases passed** after the sorting change. About's prior 8 theme/responsive cases remain documented separately. Local browser tests block external requests.

The sandbox still cannot directly reach the store endpoints. GitHub artifact/log binary downloads also fail here; small public-source observations are surfaced in check annotations and retrieved with the GitHub API. This is not a GitHub authentication failure.

## Unresolved acceptance / source-use questions

1. **Epic direct paid coverage remains unimplemented/unvalidated**, and its public endpoint rejects the current GitHub runner. CheapShark matches cannot establish all Epic offers.
2. [CheapShark's API documentation](https://apidocs.cheapshark.com/) explicitly requires `https://www.cheapshark.com/redirect?dealID={id}` when sending users to its deals. Current normalizers instead generate store searches or search-engine fallbacks, and an existing test explicitly preserves direct-store rather than redirect links. This conflict needs a decision/change, not silent disregard of either requirement.
3. The same documentation warns against excessive automated cached-catalogue requests and offers developer support for that use case. An advertised page-range completion is not approval for unrestricted harvesting, or proof of full store catalogues. No partitioning around provider limits or restriction bypass is implemented.
4. The full collector/write/three-bot publication path, all saved giveaways' deadlines and complete Steam trial discovery have not been live-validated end to end. Unknown dates remain unknown; no saved listings were altered by these checks.

`PRIORITY_REVIEW.md` and `LISTING_CHECK_REPORT.md` retain historical evidence; this file is the current follow-up. No merges, manual production deployments or production workflow dispatches were performed.
