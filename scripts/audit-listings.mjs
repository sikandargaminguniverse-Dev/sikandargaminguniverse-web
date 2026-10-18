#!/usr/bin/env node
// Read-only checking bots. Findings never delete content or refresh verification dates.
import { readFile, writeFile, mkdir, readdir, stat } from "node:fs/promises";
import { resolve, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { isDeferredListing, isDeferredSource, deferredStatus } from "./listing-policy.mjs";
import { fileCheckpoint } from "./listing-checkpoints.mjs";
import {
  request,
  fetchCheapSharkPages,
  fetchSteamSearch,
  fetchGogPages,
  steamSearchListings,
  normalizeGog,
  normalizeSteamFree,
  checkSteamTrials,
  eligibleOffer,
  freeAccessKind,
  STEAM_SEARCH_DELAY_MS,
} from "./store-sources.mjs";
import {
  normalizeCheapSharkDeals,
  normalizeCheapSharkFreeGames,
  normalizeSteamSpecials,
  normalizeEpicFreeGames,
  generatedGamerPowerItem,
  applyLaunchGate,
  isoDate,
  normalizeTitleKey,
  CHEAPSHARK_STORES_URL,
  CHEAPSHARK_DEALS_URL,
  CHEAPSHARK_F2P_DEALS_URL,
  STEAM_SPECIALS_URL,
  EPIC_PROMOTIONS_URL,
  GAMERPOWER_API_URL,
  directStoreUrl,
} from "./update-gamerpower.mjs";

export const MAX_AUDIT_MS = 175 * 60000; // 180-minute job, including report/cache upload margin.
export const COLLECTIONS = {
  offer: "offers",
  free: "free-games",
  f2p: "free-to-play",
  giveaway: "giveaways",
};
export function auditBudgetMs(value = process.env.SGU_AUDIT_BUDGET_MINUTES) {
  return Number.isFinite(Number(value)) && Number(value) > 0
    ? Math.min(MAX_AUDIT_MS, Number(value) * 60000)
    : MAX_AUDIT_MS;
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const number = (value) =>
  value === "" || value === null || value === undefined ? NaN : Number(value);
const automated = (item) => item.source && item.source !== "manual" && !item.manualOverride;
const finding = (severity, code, message, extra = {}) => ({ severity, code, message, ...extra });
export function discount(item) {
  return (
    number(item.discountPercent) || number(String(item.discount || "").match(/([\d.]+)\s*%/)?.[1])
  );
}
export function visible(item, kind, collection, now) {
  if (isDeferredListing(item)) return false;
  if (
    !item?.title ||
    !item.url ||
    item.hidden ||
    item.active === false ||
    item.provenFree === false
  )
    return false;
  if (Date.parse(item.endDate) <= now || Date.parse(item.startsAt) > now) return false;
  const verified = Date.parse(item.lastVerified || collection.lastUpdated);
  if (kind !== "f2p" && automated(item) && now - verified > 7 * 86400000) return false;
  return kind !== "offer" || eligibleOffer(item.title, discount(item));
}
function store(item) {
  const value =
    `${item.store || item.sourceStore || item.platform || ""} ${item.url || ""}`.toLowerCase();
  if (/steampowered|\bsteam\b/.test(value)) return "steam";
  if (/epicgames|epic games/.test(value)) return "epic";
  if (/\bgog\b/.test(value)) return "gog";
  if (/ubisoft|uplay/.test(value)) return "ubisoft";
  return String(item.store || item.sourceStore || item.platform || "")
    .toLowerCase()
    .trim();
}
function access(item, kind) {
  return kind === "f2p"
    ? "permanent"
    : kind === "free"
      ? item.accessKind || freeAccessKind(item.title, item.description)
      : "paid";
}
function keys(item, kind) {
  const result = [];
  if (item.source && item.sourceId)
    result.push(`${kind}:source:${item.source}:${item.sourceId}:${access(item, kind)}`);
  // Never collapse editions, stores, or temporary play into library ownership.
  if (item.title && store(item))
    result.push(
      `${kind}:title:${normalizeTitleKey(item.title)}:${store(item)}:${access(item, kind)}`
    );
  return result;
}
function indexRows(items, kind) {
  const map = new Map();
  for (const item of items)
    for (const key of keys(item, kind)) {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    }
  return map;
}
const lookup = (map, item, kind) => [
  ...new Set(keys(item, kind).flatMap((key) => map.get(key) || [])),
];

export async function loadSaved(root) {
  const collections = {},
    findings = [];
  for (const [kind, name] of Object.entries(COLLECTIONS)) {
    try {
      const data = JSON.parse(await readFile(join(root, "content", name + ".json"), "utf8"));
      if (
        !Array.isArray(data.items) ||
        data.items.some((item) => !item || typeof item !== "object")
      )
        throw new Error("Expected an items array of objects");
      collections[kind] = data;
    } catch (error) {
      collections[kind] = { items: [] };
      findings.push(
        finding("error", "unreadable-collection", `${name}.json: ${error.message}`, { kind })
      );
    }
  }
  return { collections, findings };
}
export function auditSaved(collections, now = Date.now(), kinds = Object.keys(COLLECTIONS)) {
  const findings = [];
  for (const kind of kinds) {
    const collection = collections[kind] || { items: [] };
    const updated = Date.parse(collection.lastUpdated);
    if (!Number.isFinite(updated) || now - updated > 48 * 3600000 || updated > now + 5 * 60000)
      findings.push(
        finding(
          "warning",
          "stale-collection",
          `${COLLECTIONS[kind]}.json has no valid recent refresh (48-hour limit).`,
          { kind, lastUpdated: collection.lastUpdated || null }
        )
      );
    if (!collection.sourceStatus || !Object.keys(collection.sourceStatus).length)
      findings.push(
        finding(
          "unverified",
          "missing-coverage-status",
          "The saved file has no source coverage report.",
          { kind }
        )
      );
    for (const [source, status] of Object.entries(collection.sourceStatus || {})) {
      if (isDeferredSource(source)) {
        findings.push(
          finding("info", "source-deferred", deferredStatus(source).reason, { kind, source })
        );
        continue;
      }
      if (status.complete !== true)
        findings.push(
          finding(
            "unverified",
            "collection-source-incomplete",
            `${source}: ${status.error || "collection was incomplete"}`,
            { kind, source }
          )
        );
    }
    const seen = new Set();
    let visibleCount = 0;
    for (const item of collection.items) {
      if (isDeferredListing(item)) continue;
      const detail = {
        kind,
        title: item.title || "(untitled)",
        id: item.id || item.sourceId,
        url: item.url,
      };
      if (!item.title || !/^https?:\/\//i.test(item.url || ""))
        findings.push(
          finding("error", "invalid-listing", "Missing title or valid HTTP(S) destination.", detail)
        );
      if (item.id) {
        if (seen.has(item.id))
          findings.push(finding("error", "duplicate-id", "Repeated listing ID.", detail));
        seen.add(item.id);
      }
      if (item.hidden || item.active === false) continue;
      if (item.endDate && !Number.isFinite(Date.parse(item.endDate)))
        findings.push(
          finding("error", "invalid-deadline", "The listing deadline cannot be parsed.", detail)
        );
      if (Date.parse(item.endDate) <= now) continue; // Kept for history, not a live claim.
      if (visible(item, kind, collection, now)) visibleCount++;
      if (kind === "offer") {
        if (!eligibleOffer(item.title, discount(item)))
          findings.push(
            finding(
              "warning",
              "outside-offer-band",
              "Saved offer is outside 50–99% and will not be displayed.",
              detail
            )
          );
        const original = number(item.originalPrice),
          sale = number(item.salePrice);
        if (
          !(original > sale && sale > 0) ||
          !eligibleOffer(item.title, (1 - sale / original) * 100)
        )
          findings.push(
            finding(
              "error",
              "invalid-offer-price",
              "Prices do not establish a paid 50–99% discount.",
              detail
            )
          );
        if (!/^[A-Z]{3}$/.test(item.priceCurrency || ""))
          findings.push(
            finding("error", "missing-currency", "Offer currency is missing or invalid.", detail)
          );
      }
      if (kind === "free") {
        if (item.provenFree === true || /free[- ]to[- ]play/i.test(item.sourceType || ""))
          findings.push(
            finding(
              "error",
              "permanent-in-free-games",
              "A permanently free game is saved among limited-time claims.",
              detail
            )
          );
        if (number(item.salePrice) > 0 && access(item, kind) !== "free-weekend")
          findings.push(
            finding(
              "error",
              "paid-in-free-games",
              "A free-to-keep listing has a nonzero sale price.",
              detail
            )
          );
        if (!item.endDate)
          findings.push(
            finding(
              "warning",
              "unknown-free-deadline",
              "No exact free-access deadline is saved; check the store, do not invent one.",
              detail
            )
          );
      }
      const verified = Date.parse(item.lastVerified || collection.lastUpdated);
      if (
        automated(item) &&
        (!Number.isFinite(verified) ||
          verified > now + 5 * 60000 ||
          (kind !== "f2p" && now - verified > 7 * 86400000))
      )
        findings.push(
          finding(
            "unverified",
            "stale-listing",
            "Automated listing has no current verification timestamp.",
            detail
          )
        );
    }
    if (["offer", "free"].includes(kind) && !visibleCount)
      findings.push(
        finding(
          "warning",
          "empty-visible-collection",
          `No ${kind === "offer" ? "offers" : "free games"} currently pass the display rules.`,
          { kind }
        )
      );
  }
  return findings;
}

// Compare fresh source observations against what readers can actually see.
// A successful HTTP response alone never establishes free access.
export function compareCoverage(collections, snapshots, kinds, now = Date.now()) {
  const findings = [],
    verified = new Set();
  let observed = 0,
    matched = 0,
    editorialExclusions = 0;
  const savedIndexes = Object.fromEntries(
    kinds.map((kind) => [
      kind,
      indexRows(
        (collections[kind]?.items || []).filter((item) => !isDeferredListing(item)),
        kind
      ),
    ])
  );
  const fresh = (item, snapshot) => {
    const time = Date.parse(item.lastVerified || item.collectedAt || snapshot.checkedAt);
    return Number.isFinite(time) && now - time <= 24 * 3600000 && time <= now + 5 * 60000;
  };
  const observedIndexes = Object.fromEntries(
    kinds.map((kind) => [
      kind,
      indexRows(
        snapshots.flatMap((s) => (s[kind] || []).filter((item) => fresh(item, s))),
        kind
      ),
    ])
  );
  for (const snapshot of snapshots) {
    if (isDeferredSource(snapshot.name)) {
      findings.push(
        finding("info", "source-deferred", deferredStatus(snapshot.name).reason, {
          source: snapshot.name,
        })
      );
      continue;
    }
    if (!snapshot.complete)
      findings.push(
        finding(
          "unverified",
          "audit-source-incomplete",
          `${snapshot.name}: ${snapshot.error || "not all available pages were checked"}`,
          { source: snapshot.name, pagesCollected: snapshot.pagesCollected, count: snapshot.count }
        )
      );
    for (const kind of kinds)
      for (const item of snapshot[kind] || []) {
        if (Date.parse(item.endDate) <= now || item.provenFree === false) continue;
        const identity = keys(item, kind)[0];
        if (identity && verified.has(identity)) continue;
        if (identity) verified.add(identity);
        observed++;
        const candidates = lookup(savedIndexes[kind], item, kind);
        const detail = {
          kind,
          title: item.title,
          url: item.url,
          source: snapshot.name,
          observedAt: item.lastVerified || item.collectedAt || snapshot.checkedAt,
        };
        if (!fresh(item, snapshot)) {
          findings.push(
            finding(
              "unverified",
              "old-audit-observation",
              "This resumed observation is over 24 hours old or has no valid observation time; it is not fresh verification.",
              detail
            )
          );
          continue;
        }
        if (
          candidates.some(
            (row) =>
              row.hidden ||
              row.active === false ||
              (row.manualOverride && !visible(row, kind, collections[kind], now))
          )
        ) {
          editorialExclusions++;
          continue;
        }
        const live = candidates.filter((row) => visible(row, kind, collections[kind], now));
        if (!live.length) {
          findings.push(
            finding(
              "error",
              "missing-listing",
              candidates.length
                ? "Source lists this game, but its saved card is not currently visible."
                : "Source lists this game, but no matching saved card was found.",
              detail
            )
          );
          continue;
        }
        matched++;
        if (
          kind === "offer" &&
          live.every(
            (row) =>
              row.priceCurrency === item.priceCurrency &&
              Number.isFinite(number(item.salePrice)) &&
              number(row.salePrice) !== number(item.salePrice)
          )
        )
          findings.push(
            finding(
              "warning",
              "price-changed",
              "The current source price differs from the saved offer.",
              {
                ...detail,
                observedPrice: item.salePrice,
                currency: item.priceCurrency,
                savedPrices: live.map((row) => row.salePrice),
              }
            )
          );
      }
  }
  for (const kind of kinds)
    for (const item of collections[kind]?.items || []) {
      if (
        !visible(item, kind, collections[kind], now) ||
        lookup(observedIndexes[kind], item, kind).length
      )
        continue;
      // Absence is not proof of expiry or a paid conversion, even on a completed feed.
      findings.push(
        finding(
          "unverified",
          "saved-listing-not-reconfirmed",
          "This saved listing was not reconfirmed by the checked feeds. It has NOT been declared expired or removed.",
          { kind, title: item.title, url: item.url, source: item.source }
        )
      );
    }
  return { findings, observed, matched, editorialExclusions };
}

export async function fetchSnapshots(bot, collections, options = {}) {
  const root = options.root || process.cwd(),
    clock = options.clock || Date.now;
  const deadline = options.deadline ?? clock() + auditBudgetMs();
  const now = options.now ?? clock();
  const fetchImpl = options.fetchImpl || fetch;
  const settings = (name) => ({
    deadline,
    clock,
    fetchImpl,
    retryDelayMs: options.retryDelayMs ?? 1000,
    delayMs: options.delayMs ?? (name === "steam-search" ? STEAM_SEARCH_DELAY_MS : 500),
    checkpoint: fileCheckpoint(
      join(root, ".listing-audit", "cache", bot, name + ".json"),
      `audit-v2:${bot}:${name}:50-99:${CHEAPSHARK_DEALS_URL}:${CHEAPSHARK_F2P_DEALS_URL}`
    ),
    onProgress: (state) => options.onProgress?.(name, state),
  });
  async function single(name, url, validate, normalize) {
    try {
      const data = await request(url, fetchImpl, false, {
        deadline,
        clock,
        retryDelayMs: options.retryDelayMs ?? 1000,
      });
      if (!validate(data)) throw new Error("Unexpected feed shape");
      return {
        name,
        complete: true,
        checkedAt: new Date(clock()).toISOString(),
        ...normalize(data),
      };
    } catch (error) {
      return { name, complete: false, error: error.message };
    }
  }
  const cheap = async () => {
    const [pages, directory] = await Promise.all([
      fetchCheapSharkPages({
        ...settings("cheapshark"),
        ...(bot === "free"
          ? { url: CHEAPSHARK_F2P_DEALS_URL, stop: () => false }
          : { url: CHEAPSHARK_DEALS_URL }),
      }),
      single(
        "store-directory",
        CHEAPSHARK_STORES_URL,
        (data) => Array.isArray(data) && data.some((s) => s?.storeID && s.storeName),
        (data) => ({ items: data })
      ),
    ]);
    const stores = directory.items || [];
    const names = new Map(
      stores.filter((s) => Number(s.isActive) !== 0).map((s) => [String(s.storeID), s.storeName])
    );
    return {
      ...pages,
      items: undefined,
      name: "cheapshark",
      complete: pages.complete && directory.complete,
      error: pages.error || directory.error,
      count: pages.items.length,
      offer: normalizeCheapSharkDeals(pages.items, stores),
      f2p: applyLaunchGate(normalizeCheapSharkFreeGames(pages.items, stores), now),
      free: pages.items
        .filter(
          (d) =>
            d?.dealID &&
            d.title &&
            number(d.salePrice) === 0 &&
            number(d.normalPrice) > 0 &&
            names.has(String(d.storeID))
        )
        .map((d) => ({
          title: d.title,
          source: "cheapshark-free",
          sourceId: `${d.gameID || d.title}:${d.storeID}`,
          store: names.get(String(d.storeID)),
          url: directStoreUrl(d.storeID, names.get(String(d.storeID)), d.title),
          accessKind: "free-to-keep",
          salePrice: "0.00",
          lastVerified: d.collectedAt,
        })),
    };
  };
  const trialCandidates = [];
  const steam = async () => {
    const pages = await fetchSteamSearch(settings("steam-search"));
    trialCandidates.push(...pages.items.filter((item) => !item.unsupported));
    const rows = steamSearchListings(pages.items, now);
    return {
      ...pages,
      items: undefined,
      name: "steam-search",
      count: pages.items.length,
      offer: rows.offers,
      free: rows.free,
    };
  };
  const gog = async () => {
    const pages = await fetchGogPages(settings("gog"));
    const rows = normalizeGog(pages.items, now);
    return {
      ...pages,
      items: undefined,
      name: "gog",
      count: pages.items.length,
      offer: rows.offers,
      free: rows.free,
    };
  };
  const steamJob = steam();
  const featuredJob = single(
    "steam-featured",
    STEAM_SPECIALS_URL,
    (d) => Array.isArray(d?.specials?.items),
    (d) => {
      const candidates = normalizeSteamSpecials(d);
      trialCandidates.push(...candidates);
      return {
        offer: candidates.filter((item) => !item.needsPagePrice),
        free: normalizeSteamFree(d, now),
      };
    }
  );
  const jobs = [
    Promise.resolve({ name: "cheapshark", ...deferredStatus("cheapshark") }),
    steamJob,
    gog(),
    featuredJob,
  ];
  if (bot === "free") {
    jobs.push(
      single(
        "epic",
        EPIC_PROMOTIONS_URL,
        (d) => Array.isArray(d?.data?.Catalog?.searchStore?.elements),
        (d) => ({ free: normalizeEpicFreeGames(d, { now }) })
      )
    );
    jobs.push(
      single("gamerpower", GAMERPOWER_API_URL, Array.isArray, (d) => ({
        free: d
          .filter(
            (entry) =>
              entry?.id &&
              entry.title &&
              entry.status !== "Inactive" &&
              (!isoDate(entry.end_date) || Date.parse(isoDate(entry.end_date)) > now)
          )
          .map((entry) => generatedGamerPowerItem(entry))
          .filter((item) => item.giveawayType === "game"),
      }))
    );
    // Discover trials among ALL fetched Steam candidates, not just trials already
    // saved by the collector. Keep checking saved trials no longer in sale search.
    jobs.push(
      Promise.all([steamJob, featuredJob]).then(async ([search, featured]) => {
        const saved = (collections.free?.items || []).filter(
          (item) => access(item, "free") === "free-weekend"
        );
        const result = await checkSteamTrials(
          [...trialCandidates, ...saved],
          settings("steam-trials")
        );
        return {
          ...result,
          items: undefined,
          checkedIds: undefined,
          name: "steam-trials",
          free: result.items,
          complete: result.complete && search.complete && featured.complete,
          error:
            result.error ||
            (!search.complete || !featured.complete
              ? "Trial candidate discovery was incomplete"
              : undefined),
          scope:
            "All discovered Steam apps plus saved trials; not an exhaustive official trial feed",
        };
      })
    );
  }
  const results = await Promise.all(
    jobs.map((job, index) =>
      job.catch((error) => ({
        name: [
          "cheapshark",
          "steam-search",
          "gog",
          "steam-featured",
          "epic",
          "gamerpower",
          "steam-trials",
        ][index],
        complete: false,
        error: `Adapter failure: ${error.message}`,
      }))
    )
  );
  if (bot === "offers")
    results.push({ name: "epic-paid-direct", ...deferredStatus("epic-paid-direct") });
  return results;
}

export async function auditSite(root, collections, now = Date.now()) {
  const findings = auditSaved(collections, now);
  const htmlFiles = (await readdir(root)).filter((name) => name.endsWith(".html"));
  for (const page of ["index.html", "offers.html", "free-games.html"])
    if (!htmlFiles.includes(page))
      findings.push(finding("error", "missing-core-page", `${page} is missing.`));
  for (const file of htmlFiles) {
    const html = await readFile(join(root, file), "utf8");
    for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/\bsrc\s*=/i.test(attributes) || !body.trim()) continue;
      const type = attributes.match(/\btype=["']([^"']*)["']/i)?.[1] || "";
      try {
        if (/application\/(?:ld\+)?json/i.test(type)) JSON.parse(body);
        else if (!type || /(?:java|ecma)script/i.test(type)) new Script(body, { filename: file });
        else if (type === "module")
          findings.push(
            finding(
              "unverified",
              "inline-module-unchecked",
              `${file}: inline modules need a module-aware browser/build check.`
            )
          );
      } catch (error) {
        findings.push(
          finding("error", "invalid-inline-script", `${file}: ${error.message}`, { page: file })
        );
      }
    }
    // Only actual HTML tags, not URL-looking strings inside inline scripts.
    const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (match) =>
      match.slice(0, match.indexOf(">") + 1)
    );
    for (const [, raw] of markup.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)) {
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(raw)) continue;
      const value = raw.split(/[?#]/)[0];
      if (!value) continue;
      let target;
      try {
        target = resolve(
          root,
          value.startsWith("/") ? "." + decodeURIComponent(value) : decodeURIComponent(value)
        );
      } catch {
        findings.push(finding("error", "invalid-local-url", `${file}: ${raw}`));
        continue;
      }
      if (relative(root, target).startsWith("..")) {
        findings.push(finding("error", "escaping-local-path", `${file}: ${raw}`));
        continue;
      }
      let exists = false;
      for (const candidate of [target, target + ".html", join(target, "index.html")]) {
        try {
          if ((await stat(candidate)).isFile()) exists = true;
        } catch {}
      }
      if (!exists)
        findings.push(
          finding(
            "error",
            "missing-local-target",
            `${file} references missing local file ${raw}.`,
            { page: file, target: raw }
          )
        );
    }
  }
  try {
    const videos = JSON.parse(await readFile(join(root, "content/videos.json"), "utf8"));
    if (!Array.isArray(videos.items)) throw new Error("Expected a videos items array");
    if (
      now - Date.parse(videos.lastUpdated) > 48 * 3600000 ||
      !Number.isFinite(Date.parse(videos.lastUpdated))
    )
      findings.push(
        finding(
          "warning",
          "stale-videos",
          "Saved video data is more than 48 hours old or has no valid update date."
        )
      );
    for (const item of videos.items)
      if (
        item.broadcastStatus === "live" &&
        (!Number.isFinite(Date.parse(item.liveCheckedAt)) ||
          now - Date.parse(item.liveCheckedAt) > 20 * 60000)
      )
        findings.push(
          finding(
            "unverified",
            "stale-live-status",
            `Live status for ${item.title} is stale and must stay hidden.`
          )
        );
  } catch (error) {
    findings.push(finding("error", "invalid-videos", error.message));
  }
  return findings;
}
export function statusFor(findings) {
  return findings.some((f) => f.severity === "error")
    ? "issues"
    : findings.some((f) => f.severity === "unverified")
      ? "incomplete"
      : findings.some((f) => f.severity === "warning")
        ? "warnings"
        : "ok";
}
const escape = (value) =>
  String(value ?? "")
    .slice(0, 300)
    .replace(/[\r\n]+/g, " ")
    .replace(
      /[<>&|`]/g,
      (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "|": "\\|", "`": "\\`" })[c]
    )
    .replace(/([\[\]*_#!()])/g, "\\$1")
    .replace(/@/g, "&#64;");
export function renderReport(report, limit = 100) {
  const counts = Object.entries(report.summary)
    .map(([key, value]) => `${key}: ${value}`)
    .join(" · ");
  return (
    `# ${escape(report.bot)} checking bot — ${report.status}\n\n` +
    `Evaluated as of: ${report.asOf}\n\n${counts}\n\n` +
    `Passes: ${report.attempts.length}. Maximum checking budget: ${report.budgetMinutes} minutes. Read-only: no listings were modified.\n\n` +
    `## Findings\n\n` +
    (report.findings.length
      ? report.findings
          .slice(0, limit)
          .map(
            (f) =>
              `- **${f.severity} / ${f.code}**: ${escape(f.title ? f.title + " — " : "")}${escape(f.message)}`
          )
          .join("\n")
      : "No problems found within the checks performed.") +
    (report.findings.length > limit
      ? `\n\nShowing ${limit} of ${report.findings.length} findings. The JSON report includes every finding.`
      : "") +
    `\n\n## Limits\n\n${report.limitations.map((value) => "- " + value).join("\n")}\n`
  );
}
export async function runAudit(bot, options = {}) {
  if (!["offers", "free", "site"].includes(bot)) throw new Error("Choose offers, free, or site");
  const root = options.root || process.cwd(),
    clock = options.clock || Date.now;
  const started = clock(),
    budget = options.budgetMs ?? auditBudgetMs();
  const deadline = started + Math.min(MAX_AUDIT_MS, budget),
    now = options.now ?? started;
  const loaded = await loadSaved(root),
    kinds = bot === "offers" ? ["offer"] : ["free", "f2p"];
  const base = loaded.findings.filter((f) => bot === "site" || kinds.includes(f.kind));
  const report = {
    version: 1,
    bot,
    startedAt: new Date(started).toISOString(),
    asOf: new Date(now).toISOString(),
    budgetMinutes: Math.min(MAX_AUDIT_MS, budget) / 60000,
    attempts: [],
    findings: [],
    limitations: [
      "Checks are against a saved checkout, not proof that Cloudflare has deployed that checkout.",
      "CheapShark and direct Epic paid offers are deferred, not verified. Saved records are retained but excluded from display and active-source checks.",
      "Only integrated feeds are covered. Their catalogues can change while paging, and shared store parsers may miss changed markup.",
      "Missing from a feed is not proof of expiry. Blocked requests and unchecked listings are reported as unverified.",
      "No checkout/purchase tests, visual browser audit, or guarantee of region eligibility. Manual edits are never overwritten.",
    ],
  };
  if (bot === "site") {
    report.findings = base.concat(await auditSite(root, loaded.collections, now));
    report.attempts.push({ pass: 1, mode: "local-data-and-links" });
  } else if (options.offline) {
    report.findings = base.concat(
      auditSaved(loaded.collections, now, kinds),
      finding("unverified", "offline-check", "Live source comparisons were not requested.")
    );
  } else {
    let latest = [];
    for (let pass = 1; pass <= 3; pass++) {
      if (clock() >= deadline) {
        latest.push(
          finding(
            "unverified",
            "audit-budget-exhausted",
            "Time budget reached; unfinished checks are not a pass."
          )
        );
        break;
      }
      const snapshots = await (options.fetchSnapshots || fetchSnapshots)(bot, loaded.collections, {
        ...options,
        root,
        clock,
        deadline,
        now,
        onProgress: (name, state) => console.log(`${bot}/${name}: ${JSON.stringify(state)}`),
      });
      const comparison = compareCoverage(loaded.collections, snapshots, kinds, now);
      latest = comparison.findings;
      report.attempts.push({
        pass,
        checkedAt: new Date(clock()).toISOString(),
        ...comparison,
        findings: undefined,
        sources: snapshots.map(({ offer, free, f2p, ...rest }) => rest),
      });
      // Persist after each pass so a later interruption still leaves useful evidence.
      report.findings = base.concat(auditSaved(loaded.collections, now, kinds), latest);
      await saveReport(report, root, clock());
      console.log(
        `${bot}: pass ${pass}, ${comparison.observed} source observations, ${latest.length} coverage findings.`
      );
      if (!latest.length) break;
      if (pass < 3) {
        const delay = options.recheckDelayMs ?? (pass === 1 ? 30000 : 120000);
        if (clock() + delay >= deadline) {
          latest.push(
            finding("unverified", "audit-budget-exhausted", "Not enough time for another recheck.")
          );
          break;
        }
        await (options.sleepImpl || pause)(delay);
      }
    }
    report.findings = base.concat(auditSaved(loaded.collections, now, kinds), latest);
  }
  await saveReport(report, root, clock());
  return report;
}
async function saveReport(report, root, finished) {
  report.finishedAt = new Date(finished).toISOString();
  report.status = statusFor(report.findings);
  report.summary = Object.fromEntries(
    ["error", "warning", "unverified"].map((level) => [
      level,
      report.findings.filter((f) => f.severity === level).length,
    ])
  );
  const directory = join(root, ".listing-audit/reports");
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, report.bot + ".json"), JSON.stringify(report, null, 2) + "\n");
  await writeFile(join(directory, report.bot + ".md"), renderReport(report));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bot = process.argv[2] || "site";
  const asOf = process.argv
    .find((arg) => arg.startsWith("--as-of="))
    ?.split("=")
    .slice(1)
    .join("=");
  if (asOf && !Number.isFinite(Date.parse(asOf))) throw new Error("Invalid --as-of timestamp");
  runAudit(bot, {
    offline: process.argv.includes("--offline"),
    ...(asOf ? { now: Date.parse(asOf) } : {}),
  })
    .then((report) => {
      console.log(
        `${bot}: ${report.status}; ${JSON.stringify(report.summary)}. Reports: .listing-audit/reports/${bot}.{json,md}`
      );
      process.exitCode = report.status === "ok" ? 0 : 1;
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
