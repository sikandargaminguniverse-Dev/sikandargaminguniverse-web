/* =========================================================================
   SGU FREE GAMES RADAR — STORE SOURCES
   -------------------------------------------------------------------------
   Pure data layer shared by the extension's background worker and the unit
   tests. Nothing in here touches the `chrome.*` APIs: every collector takes a
   `fetch` implementation so it can run under Node with a fixture.

   Sources (all public, no key, no scraping of logged-in pages):
     • Epic Games Store   free game promotions endpoint
     • Steam              store search filtered to 100% off specials
     • GOG                store catalogue filtered to free titles
     • GamerPower         aggregated giveaways (itch.io, IndieGala, Fanatical,
                          DRM-free drops, Prime Gaming, …)

   Every normalised item has the same shape:
     { id, title, store, url, image, kind, worth, endsAt, startsAt, source }
   kind: "keep"  → free to keep forever once claimed
         "weekend" → free weekend / free trial
         "f2p"   → free to play, always free
         "other"  → key giveaway, in-game loot, soundtrack, …
   ========================================================================= */

export const SOURCE_IDS = ["epic", "steam", "gog", "gamerpower"];

export const SOURCE_LABELS = {
  epic: "Epic Games Store",
  steam: "Steam",
  gog: "GOG",
  gamerpower: "GamerPower",
};

export const DEFAULT_SETTINGS = {
  sources: { epic: true, steam: true, gog: true, gamerpower: true },
  notify: true,
  badge: true,
  refreshMinutes: 30,
};

const REQUEST_TIMEOUT_MS = 15000;

/* ------------------------------------------------------------------ utils */

/** Fetch with a hard timeout, so one dead store cannot stall a refresh. */
export async function fetchWithTimeout(url, fetchImpl = fetch, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      credentials: "omit",
      cache: "no-store",
      headers: { Accept: "application/json, text/html;q=0.9, */*;q=0.8" },
    });
    if (!response || !response.ok) {
      throw new Error(`${options.label || "request"} failed with HTTP ${response && response.status}`);
    }
    return response;
  } finally {
    clearTimeout(timer);
  }
}

/** Only https links on the stores we know are ever handed to the browser. */
const ALLOWED_HOSTS = [
  "store.epicgames.com",
  "epicgames.com",
  "www.epicgames.com",
  "store.steampowered.com",
  "steampowered.com",
  "www.gog.com",
  "gog.com",
  "itch.io",
  "www.indiegala.com",
  "www.gamerpower.com",
  "www.fanatical.com",
  "www.humblebundle.com",
  "gaming.amazon.com",
  "na.alienwarearena.com",
  "www.microsoft.com",
  "store.playstation.com",
  "www.nintendo.com",
];

export function safeStoreUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:") return "";
    const host = url.hostname.toLowerCase();
    const allowed = ALLOWED_HOSTS.some((entry) => host === entry || host.endsWith(`.${entry}`));
    return allowed ? url.toString() : "";
  } catch (_) {
    return "";
  }
}

/** Duck-typed check used by the popup before rendering an <img>. */
export function safeImageUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:") return "";
    if (/[<>"'\s]/.test(url.toString())) return "";
    return url.toString();
  } catch (_) {
    return "";
  }
}

/** Title key used to spot the same giveaway coming from two providers. */
export function dedupeKey(title, store) {
  const cleaned = String(title || "")
    .toLowerCase()
    .replace(/\((?:steam|epic games?|gog|itch\.?io|indiegala|fanatical|prime gaming|drm-?free)[^)]*\)/gi, " ")
    .replace(/\b(?:giveaway|free to keep|free weekend|free trial|key giveaway)\b/gi, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `${cleaned}|${String(store || "").toLowerCase()}`;
}

export function parseMoney(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  // Handles "₹1,299.00", "1.299,00", "$4.99" and plain "1299".
  const match = String(value == null ? "" : value).match(
    /(\d{1,3}(?:[.,\s]\d{3})+|\d+)(?:[.,](\d{1,2}))?/
  );
  if (!match) return 0;
  const whole = match[1].replace(/[^\d]/g, "");
  const parsed = Number(match[2] ? `${whole}.${match[2]}` : whole);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function toIsoDate(value) {
  if (!value) return "";
  if (typeof value === "number") {
    const fromEpoch = new Date(value < 1e12 ? value * 1000 : value);
    return Number.isNaN(fromEpoch.getTime()) ? "" : fromEpoch.toISOString();
  }
  const text = String(value).trim();
  // Epic/GOG use "2026-12-25T16:00:00.000Z"; GamerPower uses "2026-12-25 23:59:00".
  const normalised = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(text)
    ? text.replace(" ", "T") + "Z"
    : text;
  const parsed = new Date(normalised);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
}

/** "2d 4h left" / "Ends today" / "" — display only. */
export function timeLeftLabel(endsAt, now = Date.now()) {
  if (!endsAt) return "No end date";
  const end = Date.parse(endsAt);
  if (!Number.isFinite(end)) return "No end date";
  const ms = end - now;
  if (ms <= 0) return "Ended";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)} min left`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m left`;
  const days = Math.floor(hours / 24);
  if (days <= 7) return `${days}d ${hours % 24}h left`;
  return `${days} days left`;
}

/** Adds derived fields used by the popup and drops expired drops. */
export function finaliseItems(items, now = Date.now()) {
  const seen = new Set();
  const out = [];
  (Array.isArray(items) ? items : []).forEach((item) => {
    if (!item || !item.title || !item.url) return;
    const url = safeStoreUrl(item.url);
    if (!url) return;
    if (item.endsAt && Date.parse(item.endsAt) <= now) return;
    const key = dedupeKey(item.title, item.store);
    if (seen.has(key)) return;
    seen.add(key);
    const image = safeImageUrl(item.image);
    // Keep the store's own price text ("₹1299", "$4.99") when it has one, so
    // the popup never invents a currency.
    const rawWorth = item.worth;
    const worthText =
      typeof rawWorth === "string" && /\d/.test(rawWorth) && /[^\d.,\s]/.test(rawWorth)
        ? rawWorth.trim().slice(0, 24)
        : "";
    out.push({
      id: String(item.id || key),
      title: String(item.title).trim().slice(0, 160),
      store: item.store || "Store",
      url,
      image,
      kind: ["keep", "weekend", "f2p", "other"].includes(item.kind) ? item.kind : "other",
      worth: parseMoney(rawWorth),
      worthText,
      endsAt: toIsoDate(item.endsAt),
      startsAt: toIsoDate(item.startsAt),
      source: item.source || "unknown",
      description: String(item.description || "").slice(0, 400),
    });
  });
  return out.sort(compareItems);
}

/** Keep-to-own and "ending soonest" rank first; open-ended drops last. */
export function compareItems(a, b) {
  const kindRank = { keep: 0, weekend: 1, other: 2, f2p: 3 };
  const byKind = (kindRank[a.kind] ?? 2) - (kindRank[b.kind] ?? 2);
  if (byKind) return byKind;
  const endA = a.endsAt ? Date.parse(a.endsAt) : Infinity;
  const endB = b.endsAt ? Date.parse(b.endsAt) : Infinity;
  if (endA !== endB) return endA - endB;
  return String(a.title).localeCompare(String(b.title));
}

/* -------------------------------------------------------- Epic Games Store */

export const EPIC_ENDPOINTS = [
  "https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=IN&allowCountries=IN",
  "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=IN&allowCountries=IN",
];

export function normalizeEpic(payload) {
  const elements =
    payload?.data?.Catalog?.searchStore?.elements ||
    payload?.Catalog?.searchStore?.elements ||
    [];
  const items = [];
  elements.forEach((element) => {
    if (!element || !element.title) return;
    const offers = element.promotions?.promotionalOffers || [];
    const offer = offers.find(
      (group) =>
        Array.isArray(group.promotionalOffers) && group.promotionalOffers.length > 0
    )?.promotionalOffers?.[0];
    if (!offer) return;
    const discount = Number(offer.discountSetting?.discountPercentage);
    if (Number.isFinite(discount) && discount !== 0) return; // 0% off means 100% free
    const slug =
      element.productSlug ||
      element.urlSlug ||
      element.offerMappings?.[0]?.pageSlug ||
      element.catalogNs?.mappings?.[0]?.pageSlug;
    const keyImages = Array.isArray(element.keyImages) ? element.keyImages : [];
    const image =
      keyImages.find((entry) => /OfferImageTall|Thumbnail/i.test(entry?.type || ""))?.url ||
      keyImages[0]?.url ||
      "";
    const price = element.price?.totalPrice || {};
    const worth = price.fmtPrice?.originalPrice || price.originalPrice;
    items.push({
      id: `epic-${element.id || slug || element.title}`,
      title: element.title,
      store: "Epic Games Store",
      url: slug ? `https://store.epicgames.com/en-US/p/${slug}` : "https://store.epicgames.com/en-US/free-games",
      image,
      kind: "keep",
      worth,
      endsAt: offer.endDate,
      startsAt: offer.startDate,
      source: "epic",
    });
  });
  return items;
}

export async function fetchEpic(fetchImpl = fetch) {
  let lastError = null;
  for (const endpoint of EPIC_ENDPOINTS) {
    try {
      const response = await fetchWithTimeout(endpoint, fetchImpl, { label: "Epic" });
      return normalizeEpic(await response.json());
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Epic free games could not be read");
}

/* ---------------------------------------------------------------- Steam */

/** Steam's own search endpoint filtered to free specials (100% off drops). */
export const STEAM_SEARCH_URL =
  "https://store.steampowered.com/search/results/?query&start=0&count=100&maxprice=free&specials=1&infinite=1&cc=in&l=english";

export function parseSteamHtml(html) {
  const items = [];
  const blocks = String(html || "").split(/<a\s/i).slice(1);
  blocks.forEach((block) => {
    const appId = (block.match(/data-ds-appid="(\d+)"/) || [])[1];
    if (!appId) return;
    const title = (block.match(/<span class="title">([^<]+)<\/span>/) || [])[1];
    const discount = (block.match(/data-discount="(\d+)"/) || [])[1];
    // 100% off is a free-to-keep promotion; anything else is just cheap.
    if (!title || discount !== "100") return;
    const original = (block.match(/<span class="discount_original_price">([^<]+)<\/span>/) || [])[1];
    items.push({
      id: `steam-${appId}`,
      title: decodeEntities(title),
      store: "Steam",
      url: `https://store.steampowered.com/app/${appId}/`,
      image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
      kind: "keep",
      worth: original || "",
      endsAt: "",
      source: "steam",
    });
  });
  return items;
}

function decodeEntities(text) {
  return String(text)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

export async function fetchSteam(fetchImpl = fetch) {
  const response = await fetchWithTimeout(STEAM_SEARCH_URL, fetchImpl, { label: "Steam" });
  const text = await response.text();
  try {
    const json = JSON.parse(text);
    return parseSteamHtml(json.results_html || "");
  } catch (_) {
    return parseSteamHtml(text);
  }
}

/* ------------------------------------------------------------------ GOG */

export const GOG_FREE_URL =
  "https://www.gog.com/games/ajax/filtering/en?price=free&page=1&limit=48&order=desc:discount&currency=USD";

export function normalizeGog(payload) {
  const products = Array.isArray(payload?.products) ? payload.products : [];
  const items = [];
  products.forEach((product) => {
    if (!product || !product.title) return;
    const price = product.price || {};
    const final = parseMoney(price.finalAmount != null ? price.finalAmount : price.amount);
    // "price=free" also returns discounted paid games; keep only ₹/$0 titles.
    if (final > 0) return;
    const base = parseMoney(price.amount);
    items.push({
      id: `gog-${product.id || product.slug || product.title}`,
      title: decodeEntities(product.title),
      store: "GOG",
      url: product.url ? `https://www.gog.com${product.url}` : "https://www.gog.com/en/games?priceRange=0,0",
      image: product.image ? `https:${String(product.image).replace(/^https?:/, "")}` : "",
      kind: product.isGame !== false ? "keep" : "other",
      worth: base || "",
      endsAt: "",
      source: "gog",
    });
  });
  return items;
}

export async function fetchGog(fetchImpl = fetch) {
  const response = await fetchWithTimeout(GOG_FREE_URL, fetchImpl, { label: "GOG" });
  return normalizeGog(await response.json());
}

/* ------------------------------------------------------------ GamerPower */

export const GAMERPOWER_URL =
  "https://www.gamerpower.com/api/giveaways?type=game&sort-by=date&platform=pc";

function storeFromPlatforms(platform, title) {
  const text = `${platform || ""} ${title || ""}`.toLowerCase();
  if (/epic/.test(text)) return "Epic Games Store";
  if (/steam/.test(text)) return "Steam";
  if (/gog/.test(text)) return "GOG";
  if (/itch/.test(text)) return "itch.io";
  if (/indiegala/.test(text)) return "IndieGala";
  if (/fanatical/.test(text)) return "Fanatical";
  if (/prime/.test(text)) return "Prime Gaming";
  if (/humble/.test(text)) return "Humble";
  if (/alienware/.test(text)) return "Alienware";
  if (/microsoft|windows store/.test(text)) return "Microsoft Store";
  if (/drm-free|drm free/.test(text)) return "DRM-Free";
  return "Other store";
}

export function normalizeGamerPower(payload) {
  const entries = Array.isArray(payload) ? payload : [];
  const items = [];
  entries.forEach((entry) => {
    if (!entry || !entry.title) return;
    if (entry.status && String(entry.status).toLowerCase() !== "active") return;
    const type = String(entry.type || "").toLowerCase();
    const kind = /game/.test(type) ? "keep" : "other";
    const title = decodeEntities(entry.title);
    items.push({
      id: `gamerpower-${entry.id || entry.title}`,
      title,
      store: storeFromPlatforms(entry.platforms, title),
      url: entry.open_giveaway_url || entry.gamerpower_url || "",
      image: (entry.image || entry.thumbnail || "").replace(/^http:/, "https:"),
      kind,
      worth: entry.worth,
      endsAt: entry.end_date,
      startsAt: entry.published_date,
      source: "gamerpower",
      description: entry.description,
    });
  });
  return items;
}

export async function fetchGamerPower(fetchImpl = fetch) {
  const response = await fetchWithTimeout(GAMERPOWER_URL, fetchImpl, { label: "GamerPower" });
  return normalizeGamerPower(await response.json());
}

/* -------------------------------------------------------------- collector */

const COLLECTORS = {
  epic: fetchEpic,
  steam: fetchSteam,
  gog: fetchGog,
  gamerpower: fetchGamerPower,
};

/**
 * Runs every enabled source in parallel. A failing source never removes the
 * results of the others: `errors` reports it so the UI can say so plainly.
 */
export async function collectFreeGames(options = {}) {
  const fetchImpl = options.fetch || fetch;
  const settings = options.settings || DEFAULT_SETTINGS;
  const now = options.now || Date.now();
  const enabled = SOURCE_IDS.filter((id) => settings.sources?.[id] !== false);
  const results = await Promise.all(
    enabled.map(async (source) => {
      try {
        const items = await COLLECTORS[source](fetchImpl);
        return { source, items, error: null };
      } catch (error) {
        return { source, items: [], error: error?.message || String(error) };
      }
    })
  );
  const items = finaliseItems(
    results.reduce((all, result) => all.concat(result.items), []),
    now
  );
  return {
    items,
    updatedAt: new Date(now).toISOString(),
    errors: results.filter((result) => result.error).map((r) => ({ source: r.source, message: r.error })),
    counts: results.reduce((map, result) => {
      map[result.source] = result.items.length;
      return map;
    }, {}),
  };
}
