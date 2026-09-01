#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { extractChannelId, parseAtomFeed } from "./update-youtube-videos.mjs";

export const GAMERPOWER_API_URL = process.env.GAMERPOWER_API_URL || "https://www.gamerpower.com/api/giveaways?sort-by=date";
export const CHEAPSHARK_STORES_URL = process.env.CHEAPSHARK_STORES_URL || "https://www.cheapshark.com/api/1.0/stores";
export const CHEAPSHARK_DEALS_URL = process.env.CHEAPSHARK_DEALS_URL || "https://www.cheapshark.com/api/1.0/deals?onSale=1&sortBy=Savings&pageSize=30";
export const STEAM_SPECIALS_URL = process.env.STEAM_SPECIALS_URL || "https://store.steampowered.com/api/featuredcategories/?cc=us";
export const EPIC_PROMOTIONS_URL = process.env.EPIC_PROMOTIONS_URL || "https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=IN&allowCountries=IN";
export const CHEAPSHARK_F2P_DEALS_URL = process.env.CHEAPSHARK_F2P_DEALS_URL || "https://www.cheapshark.com/api/1.0/deals?priceRange=0,0&sortBy=Popularity&pageSize=24";
export const USD_INR_RATE_URL = process.env.USD_INR_RATE_URL || "https://api.frankfurter.dev/v2/rates?base=USD&quotes=INR";
const USER_AGENT = process.env.SGU_SYNC_USER_AGENT || "SikandarGamingUniverse-website/2.0 (https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web)";
const FREE_GAMES_FILE = resolve("content/free-games.json");
const OFFERS_FILE = resolve("content/offers.json");
const GIVEAWAYS_FILE = resolve("content/giveaways.json");
const FREE_TO_PLAY_FILE = resolve("content/free-to-play.json");
const CHANNELS_FILE = resolve("content/giveaway-channels.json");
// Deletion rule agreed in chat: once a limited-time listing has been expired
// for this many days it is removed for good (manually edited cards survive).
const EXPIRED_RETENTION_DAYS = Math.max(30, Number(process.env.SGU_EXPIRED_RETENTION_DAYS || 180));
// Reader's bar: only serious discounts make the Offers page (60%+ by
// default), with the deepest cuts and the big stores lifted to the top.
const CHEAPSHARK_MIN_DISCOUNT = Math.max(60, Number(process.env.CHEAPSHARK_MIN_DISCOUNT || 60));
const CHEAPSHARK_LIMIT = Math.min(50, Math.max(1, Number(process.env.CHEAPSHARK_LIMIT || 30)));
const STEAM_SPECIALS_MIN_DISCOUNT = Math.max(60, Number(process.env.STEAM_SPECIALS_MIN_DISCOUNT || 60));
const STEAM_SPECIALS_LIMIT = Math.min(20, Math.max(1, Number(process.env.STEAM_SPECIALS_LIMIT || 12)));

export async function readCollection(path) {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8"));
    return {
      ...parsed,
      lastUpdated: parsed.lastUpdated || "",
      items: Array.isArray(parsed.items) ? parsed.items : []
    };
  } catch (error) {
    if (error.code === "ENOENT") return { lastUpdated: "", items: [] };
    throw error;
  }
}

export function normalizeCurrencyConversion(payload) {
  const record = Array.isArray(payload) ? payload[0] : payload;
  const base = String(record?.base || "").toUpperCase();
  const quote = String(record?.quote || "").toUpperCase();
  const rate = Number(record?.rate);
  const date = String(record?.date || "");
  const parsedDate = new Date(`${date}T00:00:00Z`);
  const dateIsValid = /^\d{4}-\d{2}-\d{2}$/.test(date)
    && !Number.isNaN(parsedDate.getTime())
    && parsedDate.toISOString().slice(0, 10) === date;
  if (base !== "USD" || quote !== "INR" || !Number.isFinite(rate) || rate <= 0 || !dateIsValid) return null;
  return {
    base,
    quote,
    rate,
    date,
    source: "Frankfurter",
    sourceUrl: "https://frankfurter.dev/"
  };
}

function gamerPowerWorth(value) {
  if (!value || value === "N/A") return "";
  const match = String(value).replace(/,/g, "").match(/(?:(?:USD\s*)?\$\s*|USD\s+)(\d+(?:\.\d+)?)/i);
  const amount = Number(match?.[1]);
  return Number.isFinite(amount) && amount > 0 ? amount.toFixed(2) : "";
}

export function isoDate(value) {
  if (!value || value === "N/A") return "";
  const normalized = String(value).trim().replace(" ", "T");
  const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized) ? normalized : `${normalized}Z`;
  const date = new Date(withZone);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function knownStoreFromPlatform(platform) {
  const value = String(platform || "").toLowerCase();
  if (value.includes("steam")) return "Steam";
  if (value.includes("epic games")) return "Epic Games Store";
  if (value.includes("ubisoft") || value.includes("uplay")) return "Ubisoft Connect";
  if (/(^|[,\s])gog([,\s]|$)/.test(value)) return "GOG";
  return "";
}

/* -------------------------------------------------------------------------
   Giveaway type classification: Game / In-game / Song-Theme / Other.
   GamerPower's own type field is trusted first ("Game", "DLC", "Beta").
   Titles/descriptions only split DLC into in-game extras vs soundtracks.
   Anything still unclear stays "Other" and is never shown as a full game.
   ---------------------------------------------------------------------- */
const IN_GAME_PATTERN = /\b(dlc|skin|skins|item|items|currency|points|gems|coins|credits|emote|emotes|crate|crates|loot|boost(?:er)?|battle[\s-]?pass|season[\s-]?pass|expansion|add-?on|pack|bundle|cosmetic|outfit|weapon|mount|pet|unlock)\b/i;
const SONG_THEME_PATTERN = /\b(soundtrack|ost|theme|themes|song|songs|music(?:al)?(\s+score)?|score)\b/i;
const GAME_TYPE_VALUES = new Set(["game", "in-game", "song-theme", "other"]);

export function classifyGiveaway(entry) {
  const type = String(entry?.type || entry?.sourceType || "").trim().toLowerCase();
  const title = String(entry?.title || "");
  const text = `${title} ${entry?.description || ""}`;

  // The title decides song/theme vs game — descriptions of full games often
  // mention a soundtrack without the giveaway being one.
  if (SONG_THEME_PATTERN.test(title)) return "song-theme";
  if (type === "game") return "game";
  if (type === "dlc" || IN_GAME_PATTERN.test(text)) return "in-game";
  return "other";
}

export function normalizeGiveawayType(value) {
  const type = String(value || "").trim().toLowerCase().replace(/[\s_]+/g, "-");
  return GAME_TYPE_VALUES.has(type) ? type : "";
}

/* -------------------------------------------------------------------------
   Direct Epic Games Store source. GamerPower already aggregates Epic,
   Steam, GOG, Ubisoft, itch.io, Prime, PlayStation, Xbox, Android and iOS
   giveaways, but checking Epic itself catches drops the aggregator misses.
   Only 100%-off promotions that are live right now are accepted.
   ---------------------------------------------------------------------- */
export function normalizeEpicFreeGames(payload, options = {}) {
  const now = options.now || Date.now();
  const elements = payload?.data?.Catalog?.searchStore?.elements;
  if (!Array.isArray(elements)) return [];
  const items = [];

  for (const element of elements) {
    const wrappers = Array.isArray(element?.promotions?.promotionalOffers)
      ? element.promotions.promotionalOffers
      : [];
    for (const wrapper of wrappers) {
      const offer = Array.isArray(wrapper?.promotionalOffers) ? wrapper.promotionalOffers[0] : null;
      if (!offer) continue;
      const start = Date.parse(offer.startDate || "");
      const end = Date.parse(offer.endDate || "");
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > now || end < now) continue;
      const percentOff = Number(offer?.discountSetting?.discountPercentage);
      if (Number.isFinite(percentOff) && percentOff > 0) continue;

      const slug = String(element?.productSlug
        || element?.catalogNs?.slug
        || (element?.offerMappings || []).find((mapping) => mapping?.pageType === "productHome")?.pageSlug
        || "");
      if (!element?.title || !slug) continue;

      const total = element?.price?.totalPrice || {};
      const fiat = total.fiatPrice || {};
      const decimals = Number(fiat?.currencyInfo?.decimals);
      let currency = String(fiat?.currency || total?.currencyCode || "USD").toUpperCase();
      let originalPrice = "";
      if (Array.isArray(fiat.integerAmounts) && fiat.integerAmounts[0]?.amount !== undefined && Number.isFinite(decimals)) {
        originalPrice = (Number(fiat.integerAmounts[0].amount) / Math.pow(10, decimals)).toFixed(2);
      } else if (Number.isFinite(Number(total.basePrice))) {
        originalPrice = (Number(total.basePrice) / 100).toFixed(2);
        currency = "USD";
      }

      items.push({
        id: `epic-${String(element.id || slug).replace(/[^A-Za-z0-9_-]+/g, "-")}`,
        source: "epic",
        sourceId: String(element.id || slug),
        sourceType: "Free game promotion",
        giveawayType: normalizeGiveawayType(classifyGiveaway({ type: "Game", title: element.title, description: element.description })),
        image: ((element.keyImages || []).find((image) => image?.type === "OfferImageWide") || {}).url || "",
        title: String(element.title).trim(),
        description: String(element.description || "").trim(),
        url: `https://store.epicgames.com/en-US/p/${slug}`,
        platform: "PC, Epic Games Store",
        store: "Epic Games Store",
        sourceStore: "Epic Games Store",
        date: new Date(start).toISOString(),
        endDate: new Date(end).toISOString(),
        originalPrice,
        salePrice: originalPrice ? "0.00" : "",
        priceCurrency: originalPrice ? currency : "",
        discountPercent: "",
        discount: "Free on Epic",
        order: 0,
        hidden: false,
        active: true,
        manualOverride: false
      });
      break;
    }
  }
  return items;
}

/* -------------------------------------------------------------------------
   YouTube research hook. The channels watchlist (content/giveaway-channels.json,
   editable in /admin) is checked every run: each YouTube channel's RSS feed is
   scanned for fresh free-game/giveaway videos. The newest few are saved into
   the same file so the Giveaways page can show "Fresh research from YouTube".
   ---------------------------------------------------------------------- */
const RESEARCH_TITLE_PATTERN = /\b(free|giveaway|100\s*%\s*off|claim)\b/i;
const RESEARCH_VIDEO_LIMIT = 6;

export async function collectChannelVideos(channelItems, fetchImpl = fetch, options = {}) {
  const collected = [];
  for (const channel of Array.isArray(channelItems) ? channelItems : []) {
    const url = String(channel?.url || "");
    if (!url || !/youtube\.com|youtu\.be/i.test(url) || !channel?.name) continue;
    try {
      let channelId = "";
      const direct = url.match(/channel\/(UC[A-Za-z0-9_-]{22})/);
      if (direct) {
        channelId = direct[1];
      } else {
        const response = await fetchImpl(url, { headers: { "user-agent": USER_AGENT } });
        if (response.ok) channelId = extractChannelId(await response.text());
      }
      if (!channelId) continue;
      const feed = await fetchImpl(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, {
        headers: { "user-agent": USER_AGENT, accept: "application/xml" }
      });
      if (!feed.ok) continue;
      const entries = parseAtomFeed(await feed.text());
      for (const entry of entries) {
        if (!RESEARCH_TITLE_PATTERN.test(entry.title)) continue;
        if (collected.some((video) => video.sourceId === entry.sourceId)) continue;
        collected.push({
          sourceId: entry.sourceId,
          title: entry.title,
          url: entry.url,
          channel: String(channel.name),
          published: entry.date || ""
        });
      }
    } catch (error) {
      // One broken channel never blocks the daily update.
    }
  }
  return collected
    .sort((a, b) => String(b.published).localeCompare(String(a.published)))
    .slice(0, RESEARCH_VIDEO_LIMIT)
    .map(function (video) {
      const { sourceId, ...rest } = video;
      return rest;
    });
}

export function generatedGamerPowerItem(entry, previous) {
  const worth = entry.worth && entry.worth !== "N/A" ? `Worth ${entry.worth}` : entry.type || "Giveaway";
  const worthAmount = gamerPowerWorth(entry.worth);
  const platform = entry.platforms || "";
  return {
    id: previous?.id || `gamerpower-${entry.id}`,
    source: "gamerpower",
    sourceId: String(entry.id),
    sourceType: entry.type || "",
    image: previous?.image || entry.image || entry.thumbnail || "",
    title: entry.title || "",
    description: entry.description || "",
    url: entry.open_giveaway_url || entry.open_giveaway || entry.gamerpower_url || "",
    giveawayType: normalizeGiveawayType(previous?.giveawayType) || classifyGiveaway(entry),
    platform,
    store: knownStoreFromPlatform(platform),
    sourceStore: knownStoreFromPlatform(platform),
    date: isoDate(entry.published_date),
    endDate: isoDate(entry.end_date),
    originalPrice: worthAmount,
    salePrice: worthAmount ? "0.00" : "",
    priceCurrency: "USD",
    discountPercent: "",
    discount: worth,
    order: Number.isFinite(Number(previous?.order)) ? Number(previous.order) : 0,
    hidden: previous?.hidden === true,
    active: previous?.active !== false,
    manualOverride: false
  };
}

function unixDate(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  return new Date(seconds * 1000).toISOString();
}

export const CHEAPSHARK_STORE_SEARCH_URLS = {
  "1": "https://store.steampowered.com/search/?term={q}",         // Steam
  "2": "https://www.gamersgate.com/games?q={q}",                 // GamersGate
  "3": "https://www.greenmangaming.com/search/?query={q}",       // GreenManGaming
  "4": "https://www.amazon.com/s?k={q}",                         // Amazon
  "5": "https://www.gamestop.com/search/?q={q}",                 // GameStop
  "7": "https://www.gog.com/en/games?query={q}",                 // GOG
  "8": "https://www.ea.com/search?q={q}",                        // Origin / EA
  "11": "https://www.humblebundle.com/store/search?search={q}",  // Humble Store
  "13": "https://store.ubisoft.com/us/search/?q={q}",            // Ubisoft Connect (Uplay)
  "25": "https://store.epicgames.com/en-US/browse?q={q}"         // Epic Games Store
};

// Open buttons land directly on the store's own search for the game instead
// of a CheapShark redirect. Stores without a known search URL fall back to a
// neutral web search so the visitor still gets a useful destination.
export function directStoreUrl(storeID, storeName, title) {
  const template = CHEAPSHARK_STORE_SEARCH_URLS[String(storeID)];
  const query = String(title || "").trim();
  if (!query) return "";
  if (template) return template.replace("{q}", encodeURIComponent(query));
  const searchQuery = `${query} ${storeName || ""}`.trim();
  return `https://duckduckgo.com/?q=${encodeURIComponent(searchQuery)}`;
}

/* Free-to-play ("always free") games from CheapShark. These are permanently
   free titles — a different thing from limited-time giveaways — so they live
   in their own file and on their own page. */
export function normalizeCheapSharkFreeGames(deals, stores, options = {}) {
  const limit = Math.min(50, Math.max(1, Number(options.limit || 24)));
  const storeNames = new Map(
    (Array.isArray(stores) ? stores : [])
      .filter((store) => store && store.storeID && Number(store.isActive) !== 0)
      .map((store) => [String(store.storeID), store.storeName || `Store ${store.storeID}`])
  );
  const bestByGameAndStore = new Map();

  for (const deal of Array.isArray(deals) ? deals : []) {
    const salePrice = Number(deal?.salePrice);
    const normalPrice = Number(deal?.normalPrice);
    const storeID = String(deal?.storeID || "");
    if (!deal?.dealID || !deal?.title || !storeNames.has(storeID)) continue;
    // Real free-to-play titles were often never sold, so a zero normal price
    // is fine — only the sale price must actually be zero.
    if (salePrice !== 0 || !Number.isFinite(normalPrice) || normalPrice < 0) continue;

    const key = `${deal.gameID || deal.title}:${storeID}`;
    const previous = bestByGameAndStore.get(key);
    if (!previous || Number(deal.steamRatingPercent || 0) > Number(previous.steamRatingPercent || 0)) {
      bestByGameAndStore.set(key, deal);
    }
  }

  return [...bestByGameAndStore.values()]
    .sort((a, b) => Number(b.steamRatingPercent || 0) - Number(a.steamRatingPercent || 0))
    .slice(0, limit)
    .map((deal) => {
      const storeID = String(deal.storeID);
      const store = storeNames.get(storeID);
      const sourceId = `${deal.gameID || deal.title}:${storeID}`;
      const title = String(deal.title).trim();
      const normalPrice = Number(deal.normalPrice);
      return {
        id: `cheapshark-f2p-${sourceId.replace(/[^A-Za-z0-9_-]+/g, "-")}`,
        source: "cheapshark",
        sourceId,
        sourceDealId: String(deal.dealID),
        sourceType: "Free-to-play game",
        giveawayType: "game",
        image: deal.thumb || "",
        title,
        description: `${title} is free to play on ${store}. Optional buys (DLC, items) can exist inside the game.`,
        url: directStoreUrl(storeID, store, title),
        platform: "PC",
        store,
        sourceStore: store,
        date: unixDate(deal.lastChange),
        endDate: "",
        releasedMs: Number(deal.steamReleaseDate) > 0 ? Number(deal.steamReleaseDate) * 1000 : "",
        originalPrice: normalPrice > 0 ? normalPrice.toFixed(2) : "",
        salePrice: "0.00",
        priceCurrency: normalPrice > 0 ? "USD" : "",
        discountPercent: "",
        discount: "Free to play",
        order: 0,
        hidden: false,
        active: true,
        manualOverride: false
      };
    });
}

/* ---------------------------------------------------------------------
   THE ALWAYS-FREE 60-DAY RULE
   A game earns its spot on the Always-Free page only when it has been
   free for a long time — either it LAUNCHED 60+ days ago and costs 0
   right now, or we watched it stay free across checks for 60+ days
   (firstSeen). Records carry firstSeen + provenFree; unproven games wait
   in the file but the site hides them. The moment a game stops being
   free it drops out of the zero-price feed and the merge deletes it.
   ------------------------------------------------------------------ */
export function applyFreeStreakGate(incomingItems, existingItems, nowMs = Date.now()) {
  const DAY = 24 * 60 * 60 * 1000;
  const previousBySourceId = new Map(
    (Array.isArray(existingItems) ? existingItems : [])
      .filter((item) => item && item.sourceId)
      .map((item) => [String(item.sourceId), item])
  );
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const vettedBeforeRule = new Date(nowMs - 90 * DAY).toISOString().slice(0, 10);

  return (Array.isArray(incomingItems) ? incomingItems : []).map((item) => {
    const previous = previousBySourceId.get(String(item?.sourceId || ""));
    // Records that predate this rule were already hand-vetted as F2P —
    // grandfathed so the page never empties on the first run.
    const firstSeen = previous?.firstSeen || (previous ? vettedBeforeRule : today);
    const launchedMs = Number(item?.releasedMs);
    const freeSinceLaunch = Number.isFinite(launchedMs) && launchedMs > 0 && nowMs - launchedMs >= 60 * DAY;
    const freeSinceTracked = nowMs - new Date(firstSeen).getTime() >= 60 * DAY;
    return { ...item, firstSeen, provenFree: freeSinceLaunch || freeSinceTracked };
  });
}

/* ---------------------------------------------------------------------
   AAA detection: known big franchises always count, and any game with a
   full price of $30+ is treated as a blockbuster. Used only to PRIORITIZE
   offers (and flag them on the site) — never to hide anything.
   ------------------------------------------------------------------ */
const AAA_TITLE_PATTERN = /\b(gta|grand theft auto|call of duty|cod\b|battlefield|assassin's creed|fifa|ea (sports|fc)|need for speed|cyberpunk|witcher|elder scrolls|skyrim|fallout|red dead|elden ring|dark souls|sekiro|god of war|horizon|last of us|spider-?man|halo|gears of war|forza|doom|wolfenstein|tomb raider|mortal kombat|street fighter|tekken|monster hunter|resident evil|silent hill|far cry|watch dogs|rainbow six|destiny|borderlands|hogwarts|star wars|baldur's gate|hogwarts legacy|helldivers|sea of thieves|metro|deus ex|just cause|saints row|hitman|dishonored|prey\b|quake|diablo|overwatch|apex legends|frostpunk|total war|civilization|age of empires|company of heroes|mount & blade|days gone|death stranding|ghost of tsushima|returnal|ratchet & clank|crash bandicoot|spyro|persona|final fantasy|kingdom hearts|dragon quest|yakuza|like a dragon|nfs\b|f1\b(?!ormula)|moto gp|for honor|the crew|grow:|subnautica|green hell|the forest|sons of the forest|rust\b|ark: survival)\b/i;

export function isAAAItem(item) {
  if (!item) return false;
  const title = String(item.title || "");
  if (AAA_TITLE_PATTERN.test(title)) return true;
  const price = Number(item.originalPrice);
  return Number.isFinite(price) && price >= 29.99;
}

/* Steam's own storefront specials feed (the same JSON the Steam client
   uses). Only 60%+ discounts are kept, USD prices, capped count. */
export function normalizeSteamSpecials(payload, options = {}) {
  const minDiscount = Math.max(60, Number(options.minDiscount || STEAM_SPECIALS_MIN_DISCOUNT));
  const limit = Math.min(20, Math.max(1, Number(options.limit || STEAM_SPECIALS_LIMIT)));
  const specials = payload && payload.specials;
  if (!specials || !Array.isArray(specials.items)) return [];

  return specials.items
    .map(function (entry) {
      const percent = Number(entry && entry.discount_percent);
      const appId = String(entry && entry.id || "");
      if (!Number.isFinite(percent) || percent < minDiscount || !appId || !entry.name) return null;
      const title = String(entry.name).trim();
      const originalPrice = (Number(entry.original_price) / 100).toFixed(2);
      const salePrice = (Number(entry.discounted_price) / 100).toFixed(2);
      const item = {
        id: `steam-specials-${appId}`,
        source: "steam",
        sourceId: `steam-specials-${appId}`,
        sourceDealId: appId,
        sourceType: "Steam store special",
        image: String(entry.header_image || entry.large_capsule_image || ""),
        title,
        description: `${title} is ${percent}% off on Steam right now. Deal availability and pricing can change.`,
        url: `https://store.steampowered.com/app/${appId}/`,
        platform: "PC",
        store: "Steam",
        sourceStore: "Steam",
        date: new Date().toISOString(),
        endDate: "",
        originalPrice,
        salePrice,
        priceCurrency: "USD",
        discountPercent: Math.min(100, Math.max(60, Math.round(percent))),
        discount: `${percent}% OFF`,
        order: 0,
        hidden: false,
        active: true,
        manualOverride: false
      };
      // Priority: AAA games and Steam/Epic/Xbox-family stores rise to the top.
      item.isAAA = isAAAItem(item);
      item.order = (item.isAAA ? 40 : 0) + 10;
      return item;
    })
    .filter(Boolean)
    .sort(function (a, b) {
      return Number(b.discountPercent) - Number(a.discountPercent) || a.title.localeCompare(b.title);
    })
    .slice(0, limit);
}

/* Deletion rule: limited-time listings that expired more than
   EXPIRED_RETENTION_DAYS ago are removed unless an editor overrode them.
   Always-free listings have no end date and are never touched here. */
export function purgeExpiredListings(items, options = {}) {
  const now = options.now || Date.now();
  const retentionDays = Math.max(30, Number(options.retentionDays || EXPIRED_RETENTION_DAYS));
  const retentionMs = retentionDays * 24 * 60 * 60 * 1000;
  return (Array.isArray(items) ? items : []).filter((item) => {
    if (!item || item.manualOverride === true) return true;
    if (!item.endDate) return true;
    const end = Date.parse(item.endDate);
    if (!Number.isFinite(end)) return true;
    return now - end <= retentionMs;
  });
}

export function normalizeCheapSharkDeals(deals, stores, options = {}) {
  const minDiscount = Math.max(50, Number(options.minDiscount || CHEAPSHARK_MIN_DISCOUNT));
  const limit = Math.min(50, Math.max(1, Number(options.limit || CHEAPSHARK_LIMIT)));
  const storeNames = new Map(
    (Array.isArray(stores) ? stores : [])
      .filter((store) => store && store.storeID && Number(store.isActive) !== 0)
      .map((store) => [String(store.storeID), store.storeName || `Store ${store.storeID}`])
  );
  const bestByGameAndStore = new Map();

  for (const deal of Array.isArray(deals) ? deals : []) {
    const normalPrice = Number(deal?.normalPrice);
    const salePrice = Number(deal?.salePrice);
    const savings = Math.round(Number(deal?.savings));
    const storeID = String(deal?.storeID || "");
    if (!deal?.dealID || !deal?.title || !storeNames.has(storeID)) continue;
    if (!Number.isFinite(normalPrice) || !Number.isFinite(salePrice) || !Number.isFinite(savings)) continue;
    const calculatedSavings = ((normalPrice - salePrice) / normalPrice) * 100;
    if (normalPrice <= 0 || salePrice <= 0 || salePrice >= normalPrice || savings < minDiscount || calculatedSavings < minDiscount) continue;

    const key = `${deal.gameID || deal.title}:${storeID}`;
    const previous = bestByGameAndStore.get(key);
    if (!previous || Number(deal.savings) > Number(previous.savings)) bestByGameAndStore.set(key, deal);
  }

  return [...bestByGameAndStore.values()]
    .sort((a, b) => Number(b.savings) - Number(a.savings) || Number(b.dealRating || 0) - Number(a.dealRating || 0))
    .slice(0, limit)
    .map((deal) => {
      const storeID = String(deal.storeID);
      const discountPercent = Math.max(50, Math.min(100, Math.round(Number(deal.savings))));
      const sourceId = `${deal.gameID || deal.title}:${storeID}`;
      const title = String(deal.title).trim();
      const store = storeNames.get(storeID);
      return {
        id: `cheapshark-${sourceId.replace(/[^A-Za-z0-9_-]+/g, "-")}`,
        source: "cheapshark",
        sourceId,
        sourceDealId: String(deal.dealID),
        sourceType: "Paid game discount",
        image: deal.thumb || "",
        title,
        description: `${title} is currently ${discountPercent}% off at ${store}. Deal availability and pricing can change.`,
        url: directStoreUrl(storeID, store, title),
        platform: "PC",
        store,
        sourceStore: store,
        date: unixDate(deal.lastChange),
        endDate: "",
        originalPrice: Number(deal.normalPrice).toFixed(2),
        salePrice: Number(deal.salePrice).toFixed(2),
        priceCurrency: "USD",
        discountPercent,
        discount: `${discountPercent}% OFF`,
        order: 0,
        hidden: false,
        active: true,
        manualOverride: false
      };
    });
}

export function mergeSource(existingItems, incomingItems, source) {
  const previousAutomated = new Map(
    (Array.isArray(existingItems) ? existingItems : [])
      .filter((item) => item && item.source === source && item.sourceId)
      .map((item) => [String(item.sourceId), item])
  );
  const untouched = (Array.isArray(existingItems) ? existingItems : []).filter(
    (item) => item && (item.source !== source || !item.sourceId)
  );
  const seen = new Set();
  const automated = [];

  for (const incoming of Array.isArray(incomingItems) ? incomingItems : []) {
    if (!incoming?.sourceId || !incoming?.title) continue;
    const sourceId = String(incoming.sourceId);
    if (seen.has(sourceId)) continue;
    seen.add(sourceId);
    const previous = previousAutomated.get(sourceId);

    if (previous?.manualOverride === true) {
      automated.push({ ...previous, source, sourceId });
      continue;
    }

    automated.push({
      ...incoming,
      id: previous?.id || incoming.id,
      image: previous?.image || incoming.image || "",
      order: Number.isFinite(Number(previous?.order)) ? Number(previous.order) : Number(incoming.order || 0),
      hidden: previous?.hidden === true,
      active: previous?.active !== false && incoming.active !== false,
      manualOverride: false
    });
  }

  // Overridden records remain editor-controlled even after an upstream source
  // removes them. Disabling the override lets a later run clean them up.
  const retainedOverrides = [...previousAutomated.entries()]
    .filter(([sourceId, item]) => !seen.has(sourceId) && item.manualOverride === true)
    .map(([, item]) => item);

  return untouched.concat(retainedOverrides, automated);
}

/* ---- Cross-source duplicate check --------------------------------------
   The same game can show up on more than one source in one run (a CheapShark
   deal AND a Steam special for the same title, for example). Visitors should
   see that game ONCE — the single best listing. The keeper is chosen by:
   1. biggest discount, then 2. preferred source (Steam's own feed beats
   aggregators), then 3. the more complete record (image/endDate). ---- */
export function normalizeTitleKey(title) {
  return String(title || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

const DEDUPE_SOURCE_RANK = ["steam", "cheapshark", "epic", "gamerpower"];

export function dedupeByTitle(items) {
  const withTitle = [];
  const withoutTitle = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item) continue;
    (item.title ? withTitle : withoutTitle).push(item);
  }

  const byKey = new Map();
  const kept = [];
  for (const item of withTitle) {
    const key = normalizeTitleKey(item.title);
    if (!key) { kept.push(item); continue; }

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      kept.push(item);
      continue;
    }

    const winner = betterListing(item, existing);
    if (winner === item) {
      kept[kept.indexOf(existing)] = item;
      byKey.set(key, item);
    }
  }
  return kept.concat(withoutTitle);
}

function betterListing(a, b) {
  const byDiscount = Number(b.discountPercent || 0) - Number(a.discountPercent || 0);
  if (byDiscount !== 0) return byDiscount > 0 ? b : a;

  const rank = (item) => {
    const index = DEDUPE_SOURCE_RANK.indexOf(item.source);
    return index === -1 ? DEDUPE_SOURCE_RANK.length : index;
  };
  const bySource = rank(a) - rank(b);
  if (bySource !== 0) return bySource < 0 ? a : b;

  const completeness = (item) =>
    (item.image ? 1 : 0) + (item.endDate ? 1 : 0) + (item.originalPrice ? 1 : 0);
  return completeness(a) >= completeness(b) ? a : b;
}

// One-time migration helper: automated GamerPower DLC/soundtrack records used
// to be written into offers.json. They now belong to giveaways.json. Manually
// overridden cards stay in offers so an editor's choices are never deleted.
export function stripAutomatedGamerPowerOffers(items) {
  return (Array.isArray(items) ? items : []).filter(
    (item) => !(item && item.source === "gamerpower" && item.manualOverride !== true)
  );
}

/* Giveaways page shows LOOT (in-game items, keys, songs, other extras).
   Full free games live on the Free Games page only, so the two pages never
   repeat the same title. Editor-overridden cards are always kept safe. */
export function stripAutomatedFullGamesFromGiveaways(items) {
  return (Array.isArray(items) ? items : []).filter(
    (item) => !(
      item &&
      item.giveawayType === "game" &&
      item.manualOverride !== true &&
      (item.source === "gamerpower" || item.source === "epic" || !item.source)
    )
  );
}

export function sortCollection(items) {
  return (Array.isArray(items) ? items : [])
    .filter((item) => item && item.title)
    .sort((a, b) => {
      const priority = Number(b.order || 0) - Number(a.order || 0);
      if (priority) return priority;
      return new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime();
    });
}

export function buildCollectionOutput(existing, items, lastUpdated, currencyConversion) {
  const metadata = Object.fromEntries(
    Object.entries(existing || {}).filter(([key]) => !["lastUpdated", "currencyConversion", "items"].includes(key))
  );
  return {
    lastUpdated,
    ...(currencyConversion ? { currencyConversion } : {}),
    ...metadata,
    items: Array.isArray(items) ? items : []
  };
}

export async function fetchJson(url, label, fetchImpl = fetch) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
      if (!response.ok) throw new Error(`${label} request failed: HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolveDelay) => setTimeout(resolveDelay, attempt * 1500));
    }
  }
  throw lastError;
}

export async function main() {
  const [entries, stores, deals, dealsPage2, steamSpecials, f2pDeals, ratePayload, epicPayload, freeGames, offers, giveaways, freeToPlay, channels] = await Promise.all([
    fetchJson(GAMERPOWER_API_URL, "GamerPower"),
    fetchJson(CHEAPSHARK_STORES_URL, "CheapShark stores"),
    fetchJson(CHEAPSHARK_DEALS_URL, "CheapShark deals"),
    // A second savings-sorted page widens the pool for the 60%+ bar.
    fetchJson(`${CHEAPSHARK_DEALS_URL}&page=1`, "CheapShark deals page 2").catch((error) => {
      console.warn(`Could not fetch the second CheapShark page; using one page. ${error.message}`);
      return [];
    }),
    // Steam's own storefront specials — the deep discounts on Steam itself.
    fetchJson(STEAM_SPECIALS_URL, "Steam specials").catch((error) => {
      console.warn(`Could not refresh Steam specials. ${error.message}`);
      return null;
    }),
    fetchJson(CHEAPSHARK_F2P_DEALS_URL, "CheapShark free-to-play").catch((error) => {
      console.warn(`Could not refresh free-to-play games. ${error.message}`);
      return [];
    }),
    fetchJson(USD_INR_RATE_URL, "Frankfurter USD/INR reference rate").catch((error) => {
      console.warn(`Could not refresh the USD/INR reference rate; preserving the previous verified rate. ${error.message}`);
      return null;
    }),
    // Epic is checked directly; a failure here never blocks the other sources.
    fetchJson(EPIC_PROMOTIONS_URL, "Epic Games Store promotions").catch((error) => {
      console.warn(`Could not refresh Epic promotions directly. ${error.message}`);
      return null;
    }),
    readCollection(FREE_GAMES_FILE),
    readCollection(OFFERS_FILE),
    readCollection(GIVEAWAYS_FILE),
    readCollection(FREE_TO_PLAY_FILE),
    readCollection(CHANNELS_FILE)
  ]);
  if (!Array.isArray(entries)) throw new Error("GamerPower returned an unexpected response");
  if (!Array.isArray(stores) || !Array.isArray(deals)) throw new Error("CheapShark returned an unexpected response");

  const now = Date.now();
  const active = entries.filter((entry) => {
    if (!entry || entry.status === "Inactive" || !entry.id || !entry.title) return false;
    const end = isoDate(entry.end_date);
    return !end || new Date(end).getTime() >= now;
  });

  // Every active GamerPower giveaway lands in content/giveaways.json with a
  // giveawayType (game / in-game / song-theme / other). Only clear full games
  // also stay in content/free-games.json so the Free Games page stays honest.
  // Offers are paid-game discounts from CheapShark; GamerPower DLC/soundtrack
  // items that previously landed there now live on the Giveaways page instead.
  const giveawayIncoming = active.map((entry) => generatedGamerPowerItem(entry));
  const combinedDeals = (Array.isArray(deals) ? deals : []).concat(Array.isArray(dealsPage2) ? dealsPage2 : []);
  const cheapSharkIncoming = normalizeCheapSharkDeals(combinedDeals, stores).map(function (item) {
    item.isAAA = isAAAItem(item);
    item.order = (item.isAAA ? 40 : 0)
      + (/steam|epic|xbox|microsoft/i.test(`${item.store} ${item.sourceStore}`) ? 10 : 0)
      + Math.floor(Number(item.discountPercent || 0) / 10);
    return item;
  });
  const steamSpecialsIncoming = normalizeSteamSpecials(steamSpecials);
  const f2pIncoming = applyFreeStreakGate(normalizeCheapSharkFreeGames(f2pDeals, stores), freeToPlay.items);
  const f2pProven = f2pIncoming.filter((item) => item.provenFree).length;
  const knownTitles = new Set(giveawayIncoming.map((item) => item.title.trim().toLowerCase()));
  const epicIncoming = normalizeEpicFreeGames(epicPayload, { now: Date.now() })
    .filter((item) => !knownTitles.has(item.title.toLowerCase()));
  const allGiveawayIncoming = giveawayIncoming.concat(epicIncoming);
  const freeIncoming = allGiveawayIncoming.filter((item) => item.giveawayType === "game");
  // Giveaways page = extras only (in-game items, songs, other). Full games
  // belong to the Free Games page — the two pages stay different on purpose.
  const giveawayOnlyIncoming = allGiveawayIncoming.filter((item) => item.giveawayType !== "game");

  const cleanGiveaways = stripAutomatedFullGamesFromGiveaways(purgeExpiredListings(giveaways.items));
  const mergedGiveaways = sortCollection(mergeSource(cleanGiveaways, giveawayOnlyIncoming, "gamerpower"));
  // Records from the epic source get their own merge pass so editor
  // overrides on either source are respected.
  const mergedGiveawaysWithEpic = sortCollection(
    mergeSource(mergedGiveaways, giveawayOnlyIncoming.filter((item) => item.source === "epic"), "epic")
  );
  const mergedFree = sortCollection(mergeSource(purgeExpiredListings(freeGames.items), freeIncoming, "gamerpower"));
  const mergedFreeWithEpic = sortCollection(mergeSource(mergedFree, freeIncoming.filter((item) => item.source === "epic"), "epic"));
  // Dropping automated GamerPower offers migrates the old DLC/soundtrack
  // records to giveaways.json; manually overridden cards are kept safe.
  const offersWithoutAutomatedGamerPower = purgeExpiredListings(stripAutomatedGamerPowerOffers(offers.items));
  const withCheapShark = mergeSource(offersWithoutAutomatedGamerPower, cheapSharkIncoming, "cheapshark");
  const mergedOffersUnfiltered = sortCollection(mergeSource(withCheapShark, steamSpecialsIncoming, "steam"));
  // Same game on CheapShark AND Steam specials? Visitors see it once — best deal kept.
  const mergedOffers = sortCollection(dedupeByTitle(mergedOffersUnfiltered));
  const duplicateCount = mergedOffersUnfiltered.length - mergedOffers.length;
  const mergedFreeToPlay = sortCollection(mergeSource(freeToPlay.items, f2pIncoming, "cheapshark"));
  const lastUpdated = new Date().toISOString();
  const currencyConversion = [
    normalizeCurrencyConversion(ratePayload),
    normalizeCurrencyConversion(freeGames.currencyConversion),
    normalizeCurrencyConversion(offers.currencyConversion),
    normalizeCurrencyConversion(giveaways.currencyConversion),
    normalizeCurrencyConversion(freeToPlay.currencyConversion)
  ].filter(Boolean).sort((a, b) => b.date.localeCompare(a.date))[0] || null;

  // YouTube research videos from the admin-managed channels watchlist.
  let researchVideos = Array.isArray(channels.videos) ? channels.videos : [];
  try {
    researchVideos = await collectChannelVideos(channels.items);
  } catch (error) {
    console.warn(`Could not refresh YouTube research videos. ${error.message}`);
  }
  const channelsMetadata = Object.fromEntries(
    Object.entries(channels).filter(([key]) => !["lastUpdated", "videos", "items"].includes(key))
  );

  await Promise.all([
    writeFile(FREE_GAMES_FILE, `${JSON.stringify(buildCollectionOutput(freeGames, mergedFreeWithEpic, lastUpdated, currencyConversion), null, 2)}\n`),
    writeFile(OFFERS_FILE, `${JSON.stringify(buildCollectionOutput(offers, mergedOffers, lastUpdated, currencyConversion), null, 2)}\n`),
    writeFile(GIVEAWAYS_FILE, `${JSON.stringify(buildCollectionOutput(giveaways, mergedGiveawaysWithEpic, lastUpdated, currencyConversion), null, 2)}\n`),
    writeFile(FREE_TO_PLAY_FILE, `${JSON.stringify(buildCollectionOutput(freeToPlay, mergedFreeToPlay, lastUpdated, currencyConversion), null, 2)}\n`),
    writeFile(CHANNELS_FILE, `${JSON.stringify({ ...channelsMetadata, lastUpdated: lastUpdated, videos: researchVideos, items: channels.items }, null, 2)}\n`)
  ]);

  const rateSummary = currencyConversion
    ? ` USD 1 ≈ INR ${currencyConversion.rate} (${currencyConversion.date}, Frankfurter reference rate).`
    : " No verified USD/INR reference rate is available, so approximate INR values will remain hidden.";
  console.log(duplicateCount > 0
    ? `Duplicate check: ${duplicateCount} same-game listing(s) appeared on more than one source — the single best deal was kept.`
    : "Duplicate check: no same-game duplicates across sources.");
  console.log(`Always-free 60-day rule: ${f2pProven} of ${f2pIncoming.length} zero-price games are proven free (launched 60+ days ago or watched free 60+ days) — the rest wait.`);
  console.log(`Always-free sync: ${f2pIncoming.length} free-to-play games. Expired listings older than ${EXPIRED_RETENTION_DAYS} days were purged.`);
  console.log(`Listing sync complete: ${mergedGiveawaysWithEpic.length} loot/in-game giveaways on the Giveaways page + ${freeIncoming.length} full free games on the Free Games page (kept different on purpose), ${cheapSharkIncoming.length} CheapShark 60%+ deals, ${steamSpecialsIncoming.length} Steam specials, ${researchVideos.length} YouTube research videos.${rateSummary}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
