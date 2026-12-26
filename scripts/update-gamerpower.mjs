#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  isFamousTitle,
  eligibleOffer,
  endDate,
  freeAccessKind,
  fetchCheapSharkPages,
  collectionBudgetMs,
  checkSteamTrials,
  fetchSteamSearch,
  steamSearchListings,
  normalizeSteamFree,
  fetchGogPages,
  normalizeGog,
  request,
} from "./store-sources.mjs";
import { isDeferredListing, deferredStatus } from "./listing-policy.mjs";
import { fileCheckpoint } from "./listing-checkpoints.mjs";
import { extractChannelId, parseAtomFeed } from "./update-youtube-videos.mjs";

export const GAMERPOWER_API_URL =
  process.env.GAMERPOWER_API_URL || "https://www.gamerpower.com/api/giveaways?sort-by=date";
export const CHEAPSHARK_STORES_URL =
  process.env.CHEAPSHARK_STORES_URL || "https://www.cheapshark.com/api/1.0/stores";
export const CHEAPSHARK_DEALS_URL =
  process.env.CHEAPSHARK_DEALS_URL ||
  "https://www.cheapshark.com/api/1.0/deals?onSale=1&sortBy=Savings&pageSize=60";
// cc=in → Steam's INDIAN storefront: prices come in paisa and are real ₹
// deals Indian gamers actually see (regional pricing differs from the US).
export const STEAM_SPECIALS_URL =
  process.env.STEAM_SPECIALS_URL ||
  "https://store.steampowered.com/api/featuredcategories/?cc=in&l=english";
export const STEAM_SPECIALS_CURRENCY = process.env.STEAM_SPECIALS_CURRENCY || "INR";
export const EPIC_PROMOTIONS_URL =
  process.env.EPIC_PROMOTIONS_URL ||
  "https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=IN&allowCountries=IN";
export const CHEAPSHARK_F2P_DEALS_URL =
  process.env.CHEAPSHARK_F2P_DEALS_URL ||
  "https://www.cheapshark.com/api/1.0/deals?upperPrice=0&lowerPrice=0&sortBy=Title&pageSize=60";
export const USD_INR_RATE_URL =
  process.env.USD_INR_RATE_URL || "https://api.frankfurter.dev/v2/rates?base=USD&quotes=INR";
const USER_AGENT =
  process.env.SGU_SYNC_USER_AGENT ||
  "SikandarGamingUniverse-website/2.0 (https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web)";
const FREE_GAMES_FILE = resolve("content/free-games.json");
const OFFERS_FILE = resolve("content/offers.json");
const GIVEAWAYS_FILE = resolve("content/giveaways.json");
const FREE_TO_PLAY_FILE = resolve("content/free-to-play.json");
const CHANNELS_FILE = resolve("content/giveaway-channels.json");
// Deletion rule agreed in chat: once a limited-time listing has been expired
// for this many days it is removed for good (manually edited cards survive).
const EXPIRED_RETENTION_DAYS = Math.max(30, Number(process.env.SGU_EXPIRED_RETENTION_DAYS || 180));
// One rule for every title: 50–99% paid offers; 100% goes to Free Games.
const CHEAPSHARK_MIN_DISCOUNT = 50;
const STEAM_SPECIALS_MIN_DISCOUNT = 50;
// Only explicit callers/tests can limit a normaliser. Production keeps all rows.
function outputLimit(value) {
  return value === undefined ? Infinity : Math.max(1, Number(value) || 1);
}

export async function readCollection(path) {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8"));
    return {
      ...parsed,
      lastUpdated: parsed.lastUpdated || "",
      items: Array.isArray(parsed.items) ? parsed.items : [],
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
  const dateIsValid =
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === date;
  if (base !== "USD" || quote !== "INR" || !Number.isFinite(rate) || rate <= 0 || !dateIsValid)
    return null;
  return {
    base,
    quote,
    rate,
    date,
    source: "Frankfurter",
    sourceUrl: "https://frankfurter.dev/",
  };
}

function gamerPowerWorth(value) {
  if (!value || value === "N/A") return "";
  const match = String(value)
    .replace(/,/g, "")
    .match(/(?:(?:USD\s*)?\$\s*|USD\s+)(\d+(?:\.\d+)?)/i);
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
const IN_GAME_PATTERN =
  /\b(dlc|skin|skins|item|items|currency|points|gems|coins|credits|emote|emotes|crate|crates|loot|boost(?:er)?|battle[\s-]?pass|season[\s-]?pass|expansion|add-?on|pack|bundle|cosmetic|outfit|weapon|mount|pet|unlock)\b/i;
const SONG_THEME_PATTERN =
  /\b(soundtrack|ost|theme|themes|song|songs|music(?:al)?(\s+score)?|score)\b/i;
const GAME_TYPE_VALUES = new Set(["game", "in-game", "song-theme", "other"]);

export function classifyGiveaway(entry) {
  const type = String(entry?.type || entry?.sourceType || "")
    .trim()
    .toLowerCase();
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
  const type = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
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
    for (const offer of wrappers.flatMap((wrapper) =>
      Array.isArray(wrapper?.promotionalOffers) ? wrapper.promotionalOffers : []
    )) {
      if (!offer) continue;
      const start = Date.parse(offer.startDate || "");
      const end = Date.parse(offer.endDate || "");
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > now || end <= now) continue;
      const percentOff = Number(offer?.discountSetting?.discountPercentage);
      if (percentOff !== 0) continue;
      const actualPrice = element?.price?.totalPrice?.discountPrice;
      if (actualPrice !== undefined && Number(actualPrice) !== 0) continue;

      const slug = String(
        element?.productSlug ||
          (element?.catalogNs?.mappings || []).find(
            (mapping) => mapping?.pageType === "productHome"
          )?.pageSlug ||
          element?.catalogNs?.slug ||
          (element?.offerMappings || []).find((mapping) => mapping?.pageType === "productHome")
            ?.pageSlug ||
          ""
      );
      if (!element?.title || !slug) continue;

      const total = element?.price?.totalPrice || {};
      const fiat = total.fiatPrice || {};
      const decimals = Number(fiat?.currencyInfo?.decimals);
      let currency = String(fiat?.currency || total?.currencyCode || "USD").toUpperCase();
      let originalPrice = "";
      if (
        Array.isArray(fiat.integerAmounts) &&
        fiat.integerAmounts[0]?.amount !== undefined &&
        Number.isFinite(decimals)
      ) {
        originalPrice = (Number(fiat.integerAmounts[0].amount) / Math.pow(10, decimals)).toFixed(2);
      } else if (
        total.originalPrice !== undefined &&
        Number.isFinite(Number(total.originalPrice))
      ) {
        originalPrice = (Number(total.originalPrice) / 100).toFixed(2);
      } else if (Number.isFinite(Number(total.basePrice))) {
        originalPrice = (Number(total.basePrice) / 100).toFixed(2);
        currency = "USD";
      }

      items.push({
        id: `epic-${String(element.id || slug).replace(/[^A-Za-z0-9_-]+/g, "-")}`,
        source: "epic",
        sourceId: String(element.id || slug),
        sourceType: "Free game promotion",
        accessKind: "free-to-keep",
        giveawayType: normalizeGiveawayType(
          classifyGiveaway({ type: "Game", title: element.title, description: element.description })
        ),
        image:
          ((element.keyImages || []).find((image) => image?.type === "OfferImageWide") || {}).url ||
          "",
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
        manualOverride: false,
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
  const deadline = options.deadline ?? Date.now() + collectionBudgetMs();
  const signal = () =>
    AbortSignal.timeout(Math.max(1, Math.min(15000, Math.floor(deadline - Date.now()))));
  for (const channel of Array.isArray(channelItems) ? channelItems : []) {
    if (Date.now() >= deadline) throw new Error("Research video time budget reached");
    const url = String(channel?.url || "");
    if (!url || !/youtube\.com|youtu\.be/i.test(url) || !channel?.name) continue;
    try {
      let channelId = "";
      const direct = url.match(/channel\/(UC[A-Za-z0-9_-]{22})/);
      if (direct) {
        channelId = direct[1];
      } else {
        const response = await fetchImpl(url, {
          signal: signal(),
          headers: { "user-agent": USER_AGENT },
        });
        if (response.ok) channelId = extractChannelId(await response.text());
      }
      if (!channelId) continue;
      if (Date.now() >= deadline) throw new Error("Time budget reached");
      const feed = await fetchImpl(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
        {
          signal: signal(),
          headers: { "user-agent": USER_AGENT, accept: "application/xml" },
        }
      );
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
          published: entry.date || "",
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
  const worth =
    entry.worth && entry.worth !== "N/A" ? `Worth ${entry.worth}` : entry.type || "Giveaway";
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
    accessKind: freeAccessKind(entry.title, entry.description),
    originalPrice: worthAmount,
    salePrice: worthAmount ? "0.00" : "",
    priceCurrency: "USD",
    discountPercent: "",
    discount: worth,
    order: Number.isFinite(Number(previous?.order)) ? Number(previous.order) : 0,
    hidden: previous?.hidden === true,
    active: previous?.active !== false,
    manualOverride: false,
  };
}

function unixDate(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  return new Date(seconds * 1000).toISOString();
}

export const CHEAPSHARK_STORE_SEARCH_URLS = {
  1: "https://store.steampowered.com/search/?term={q}", // Steam
  2: "https://www.gamersgate.com/games?q={q}", // GamersGate
  3: "https://www.greenmangaming.com/search/?query={q}", // GreenManGaming
  4: "https://www.amazon.com/s?k={q}", // Amazon
  5: "https://www.gamestop.com/search/?q={q}", // GameStop
  7: "https://www.gog.com/en/games?query={q}", // GOG
  8: "https://www.ea.com/search?q={q}", // Origin / EA
  11: "https://www.humblebundle.com/store/search?search={q}", // Humble Store
  13: "https://store.ubisoft.com/us/search/?q={q}", // Ubisoft Connect (Uplay)
  25: "https://store.epicgames.com/en-US/browse?q={q}", // Epic Games Store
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

/* CheapShark's zero-price deals feed is useful, but it does not contain
   every permanent free-to-play game (for example VALORANT and Roblox are not
   sold through CheapShark). Keep a small, explicit catalog of well-known
   evergreen games so the Always Free page is useful even when that feed is
   empty. These are not limited-time promotions and are refreshed only when
   their official links change. */
const CURATED_ALWAYS_FREE_GAMES = [
  ["valorant", "VALORANT", "https://playvalorant.com/", "Riot Games", "PC"],
  ["roblox", "Roblox", "https://www.roblox.com/", "Roblox", "PC, Mobile, Console"],
  [
    "fortnite",
    "Fortnite",
    "https://store.epicgames.com/en-US/p/fortnite",
    "Epic Games Store",
    "PC, Console, Mobile",
  ],
  [
    "league-of-legends",
    "League of Legends",
    "https://www.leagueoflegends.com/",
    "Riot Games",
    "PC",
  ],
  ["dota-2", "Dota 2", "https://store.steampowered.com/app/570/", "Steam", "PC"],
  [
    "counter-strike-2",
    "Counter-Strike 2",
    "https://store.steampowered.com/app/730/",
    "Steam",
    "PC",
  ],
  [
    "apex-legends",
    "Apex Legends",
    "https://store.steampowered.com/app/1172470/",
    "Steam",
    "PC, Console",
  ],
  ["warframe", "Warframe", "https://store.steampowered.com/app/230410/", "Steam", "PC, Console"],
  [
    "pubg-battlegrounds",
    "PUBG: BATTLEGROUNDS",
    "https://store.steampowered.com/app/578080/",
    "Steam",
    "PC, Console",
  ],
  ["destiny-2", "Destiny 2", "https://store.steampowered.com/app/1085660/", "Steam", "PC, Console"],
  [
    "rocket-league",
    "Rocket League",
    "https://store.epicgames.com/en-US/p/rocket-league",
    "Epic Games Store",
    "PC, Console",
  ],
  ["overwatch-2", "Overwatch 2", "https://overwatch.blizzard.com/", "Battle.net", "PC, Console"],
  [
    "genshin-impact",
    "Genshin Impact",
    "https://genshin.hoyoverse.com/en/",
    "HoYoverse",
    "PC, Console, Mobile",
  ],
  [
    "honkai-star-rail",
    "Honkai: Star Rail",
    "https://hsr.hoyoverse.com/en-us/",
    "HoYoverse",
    "PC, Console, Mobile",
  ],
  [
    "call-of-duty-warzone",
    "Call of Duty: Warzone",
    "https://www.callofduty.com/warzone",
    "Activision",
    "PC, Console",
  ],
  [
    "path-of-exile",
    "Path of Exile",
    "https://store.steampowered.com/app/238960/",
    "Steam",
    "PC, Console",
  ],
  [
    "the-finals",
    "THE FINALS",
    "https://store.steampowered.com/app/2073850/",
    "Steam",
    "PC, Console",
  ],
  [
    "marvel-rivals",
    "Marvel Rivals",
    "https://store.steampowered.com/app/2767030/",
    "Steam",
    "PC, Console",
  ],
  [
    "brawlhalla",
    "Brawlhalla",
    "https://store.steampowered.com/app/291550/",
    "Steam",
    "PC, Console, Mobile",
  ],
  ["paladins", "Paladins", "https://store.steampowered.com/app/444090/", "Steam", "PC, Console"],
  [
    "efootball",
    "eFootball",
    "https://store.steampowered.com/app/1665460/",
    "Steam",
    "PC, Console, Mobile",
  ],
  [
    "halo-infinite",
    "Halo Infinite Multiplayer",
    "https://www.xbox.com/en-US/games/halo-infinite",
    "Xbox",
    "PC, Console",
  ],
];

const CURATED_ALWAYS_FREE_RELEASED_MS = Date.UTC(2020, 0, 1);

export function curatedAlwaysFreeGames() {
  return CURATED_ALWAYS_FREE_GAMES.map(([id, title, url, store, platform]) => {
    const steamMatch = url.match(/store\.steampowered\.com\/app\/(\d+)/);
    const image = steamMatch
      ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${steamMatch[1]}/header.jpg`
      : "";
    return {
      id: `curated-f2p-${id}`,
      source: "curated-f2p",
      sourceId: `curated-f2p-${id}`,
      sourceType: "Curated evergreen free-to-play",
      giveawayType: "game",
      image,
      title,
      description: `${title} is free to play on ${store}, with optional purchases. Check the store for current availability.`,
      url,
      platform,
      store,
      sourceStore: store,
      date: "2026-09-01T00:00:00.000Z",
      endDate: "",
      releasedMs: CURATED_ALWAYS_FREE_RELEASED_MS,
      originalPrice: "",
      salePrice: "0.00",
      priceCurrency: "",
      discountPercent: "",
      discount: "Free to play",
      order: 0,
      hidden: false,
      active: true,
      manualOverride: false,
    };
  });
}

/* Free-to-play ("always free") games from CheapShark. These are permanently
   free titles — a different thing from limited-time giveaways — so they live
   in their own file and on their own page. */
export function normalizeCheapSharkFreeGames(deals, stores, options = {}) {
  const limit = outputLimit(options.limit);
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
    if (
      deal.salePrice === null ||
      deal.salePrice === "" ||
      deal.normalPrice === null ||
      deal.normalPrice === "" ||
      salePrice !== 0 ||
      !Number.isFinite(normalPrice) ||
      normalPrice !== 0
    )
      continue;

    const key = `${deal.gameID || deal.title}:${storeID}`;
    const previous = bestByGameAndStore.get(key);
    if (
      !previous ||
      Number(deal.steamRatingPercent || 0) > Number(previous.steamRatingPercent || 0)
    ) {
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
        lastVerified: deal.collectedAt,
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
        manualOverride: false,
      };
    });
}

/* ---------------------------------------------------------------------
   THE ALWAYS-FREE 60-DAY RULE (launch-date based)
   The clock is the GAME's OWN LAUNCH DATE — never this website.
   A zero-price game is only PROVEN free when its release date is known
   AND it launched 60+ days ago. Games without a known launch date stay
   hidden until a date exists. The moment a game stops being free it
   drops out of the zero-price feed and the merge deletes it.
   ------------------------------------------------------------------ */
export function applyLaunchGate(incomingItems, nowMs = Date.now()) {
  const DAY = 24 * 60 * 60 * 1000;
  return (Array.isArray(incomingItems) ? incomingItems : []).map((item) => {
    const launchedMs = Number(item?.releasedMs);
    const provenFree =
      Number.isFinite(launchedMs) && launchedMs > 0 && nowMs - launchedMs >= 60 * DAY;
    return { ...item, provenFree };
  });
}

/* ---------------------------------------------------------------------
   AAA detection: known big franchises always count, and any game with a
   full price of $30+ is treated as a blockbuster. Used only to PRIORITIZE
   offers (and flag them on the site) — never to hide anything.
   ------------------------------------------------------------------ */
const AAA_TITLE_PATTERN =
  /\b(gta|grand theft auto|call of duty|cod\b|battlefield|assassin's creed|fifa|ea (sports|fc)|need for speed|cyberpunk|witcher|elder scrolls|skyrim|fallout|red dead|elden ring|dark souls|sekiro|god of war|horizon|last of us|spider-?man|halo|gears of war|forza|doom|wolfenstein|tomb raider|mortal kombat|street fighter|tekken|monster hunter|resident evil|silent hill|far cry|watch dogs|rainbow six|destiny|borderlands|hogwarts|star wars|baldur's gate|hogwarts legacy|helldivers|sea of thieves|metro|deus ex|just cause|saints row|hitman|dishonored|prey\b|quake|diablo|overwatch|apex legends|frostpunk|total war|civilization|age of empires|company of heroes|mount & blade|days gone|death stranding|ghost of tsushima|returnal|ratchet & clank|crash bandicoot|spyro|persona|final fantasy|kingdom hearts|dragon quest|yakuza|like a dragon|nfs\b|f1\b(?!ormula)|moto gp|for honor|the crew|grow:|subnautica|green hell|the forest|sons of the forest|rust\b|ark: survival)\b/i;

export function isAAAItem(item) {
  if (!item) return false;
  const title = String(item.title || "");
  if (AAA_TITLE_PATTERN.test(title)) return true;
  const price = Number(item.originalPrice);
  // $30+ or (for Steam India rupee prices) ₹2499+ counts as blockbuster budget.
  const threshold = String(item.priceCurrency || "").toUpperCase() === "INR" ? 2499 : 29.99;
  return Number.isFinite(price) && price >= threshold;
}

/* Steam's own storefront specials feed (the same JSON the Steam client
   uses). Only 50–99% discounts are kept, with prices normalized to the
   currency units visitors see. Steam normally sends integer paisa values,
   but it has also returned formatted strings such as "1,249.75". */
export function parseSteamFeedPrice(value) {
  if (value === null || value === undefined || value === "") return NaN;
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value / 100 : NaN;

  const raw = String(value).trim();
  if (!raw || /^(?:nan|n\/a|null|undefined|-)$/i.test(raw)) return NaN;

  // A decimal or grouped value is already a human-facing rupee amount. A
  // plain integer string follows the Steam feed contract and is in paisa.
  const looksFormatted = raw.includes(".") || /,\s*\d{3}(?:\D|$)/.test(raw);
  const normalized = raw.replace(/[^\d.,-]/g, "").replace(/,/g, "");
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) return NaN;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0) return NaN;
  return looksFormatted ? amount : amount / 100;
}

function steamPriceDescription(title, percent, currency = "INR") {
  const storefront =
    String(currency).toUpperCase() === "INR"
      ? "Steam India's own ₹ pricing"
      : "Steam's US pricing (shown approximately in ₹ on the site)";
  return `${title} is ${percent}% off on Steam right now. Prices use ${storefront}. Deals can change.`;
}

function priceString(amount) {
  return Number.isFinite(amount) && amount >= 0 ? amount.toFixed(2) : "";
}

/* Steam's store-page fallback ------------------------------------------------
   When the specials feed does not contain a usable full/sale pair, copy the
   game's own store page and read the price markup. This keeps the automation
   generic: it repairs any future Steam game, not just a known app ID. */
function stripHtmlAndEntities(value) {
  return String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number(decimal)))
    .replace(/\s+/g, " ")
    .trim();
}

function parsePageMoney(value, paisa = false) {
  const text = stripHtmlAndEntities(value);
  const match = text.match(/(?:\d{1,3}(?:[ ,]\d{3})+|\d+)(?:\.\d{1,2})?/);
  if (!match) return NaN;
  const amount = Number(match[0].replace(/[ ,]/g, ""));
  if (!Number.isFinite(amount) || amount < 0) return NaN;
  return paisa ? amount / 100 : amount;
}

function classContent(html, className) {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `<[^>]*class=["'][^"']*\\b${escaped}\\b[^"']*["'][^>]*>([\\s\\S]*?)<\\/[^>]+>`,
    "i"
  );
  return String(html || "").match(pattern)?.[1] || "";
}

export function parsePagePrices(html) {
  const text = String(html || "");
  if (!text.trim()) return null;

  let original = parsePageMoney(classContent(text, "discount_original_price"));
  let sale = parsePageMoney(classContent(text, "discount_final_price"));

  // Steam has used data-price-final (integer paisa) in newer markup. On a
  // page containing a discount block, the pair is ordered full price, sale
  // price; the text classes above remain the preferred and clearer source.
  const dataPrices = [...text.matchAll(/data-price-final=["'](\d+)["']/gi)].map((match) =>
    parsePageMoney(match[1], true)
  );
  if (!Number.isFinite(original) && dataPrices.length >= 2) original = dataPrices[0];
  if (!Number.isFinite(sale) && dataPrices.length >= 1)
    sale = dataPrices.length >= 2 ? dataPrices[1] : dataPrices[0];

  // Embedded price_overview data is another copy of the store-page prices and
  // survives when Steam changes the visible HTML classes.
  if (!Number.isFinite(original)) {
    const initialFormatted = text.match(
      /(?:initial_formatted|initialFormatted)["']?\s*:\s*["']([^"']+)["']/i
    )?.[1];
    const initial = text.match(/(?:["']initial["']|\binitial)\s*:\s*(\d+)/i)?.[1];
    original = initialFormatted ? parsePageMoney(initialFormatted) : parsePageMoney(initial, true);
  }
  if (!Number.isFinite(sale)) {
    const finalFormatted = text.match(
      /(?:final_formatted|finalFormatted)["']?\s*:\s*["']([^"']+)["']/i
    )?.[1];
    const final = text.match(/(?:["']final["']|\bfinal)\s*:\s*(\d+)/i)?.[1];
    sale = finalFormatted ? parsePageMoney(finalFormatted) : parsePageMoney(final, true);
  }

  // A non-discounted purchase block has one price, which is both the full and
  // sale price. This is also useful for 100%/zero-price edge cases.
  if (!Number.isFinite(original) && !Number.isFinite(sale)) {
    const plain = classContent(text, "game_purchase_price");
    const price = parsePageMoney(plain);
    if (Number.isFinite(price)) ((original = price), (sale = price));
  }

  if (!Number.isFinite(original) && !Number.isFinite(sale)) return null;
  return { original, sale };
}

async function fetchPageCopy(appId, cc, deadline) {
  try {
    return await request(
      `https://store.steampowered.com/app/${encodeURIComponent(String(appId || ""))}/?cc=${cc}&l=english`,
      fetch,
      true,
      { deadline }
    );
  } catch {
    return null;
  }
}

function hasPricePair(prices) {
  return (
    Boolean(prices) &&
    Number.isFinite(prices.original) &&
    prices.original >= 0 &&
    Number.isFinite(prices.sale) &&
    prices.sale >= 0
  );
}

export async function repairSteamPrices(items, pageFetcher = fetchPageCopy, options = {}) {
  const deadline = options.deadline ?? Infinity;
  let unresolved = 0;
  const output = [];
  let repaired = 0;

  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !item.needsPagePrice) {
      if (item) output.push(item);
      continue;
    }

    if (Date.now() >= deadline) {
      unresolved++;
      continue;
    }
    let page = null;
    let currency = "INR";
    try {
      page = parsePagePrices(await pageFetcher(item.sourceDealId, "in", deadline));
    } catch (error) {
      page = null;
    }
    if (!hasPricePair(page) && Date.now() < deadline) {
      currency = "USD";
      try {
        page = parsePagePrices(await pageFetcher(item.sourceDealId, "us", deadline));
      } catch (error) {
        page = null;
      }
    }
    // A card with only one price is not trustworthy. Drop it rather than ever
    // writing NaN or inventing the missing value.
    if (!hasPricePair(page)) {
      unresolved++;
      continue;
    }

    const percent = (1 - page.sale / page.original) * 100;
    // The price may have changed since enumeration began. A readable price
    // outside the paid band is a confirmed removal, not an unresolved fetch.
    if (!(page.original > 0 && page.sale > 0) || !eligibleOffer(item.title, percent)) continue;
    const discountPercent = Math.round(percent);
    const repairedItem = {
      ...item,
      discountPercent,
      discount: `${discountPercent}% OFF`,
      originalPrice: priceString(page.original),
      salePrice: priceString(page.sale),
      priceCurrency: currency,
      description: steamPriceDescription(item.title, discountPercent, currency),
      needsPagePrice: false,
    };
    repairedItem.isAAA = isAAAItem(repairedItem);
    repairedItem.order = (repairedItem.isAAA ? 40 : 0) + 10;
    output.push(repairedItem);
    repaired += 1;
  }

  return { items: output, repaired, unresolved };
}

export function normalizeSteamSpecials(payload, options = {}) {
  const minDiscount = Math.max(50, Number(options.minDiscount || STEAM_SPECIALS_MIN_DISCOUNT));
  const limit = outputLimit(options.limit);
  const specials = payload && payload.specials;
  if (!specials || !Array.isArray(specials.items)) return [];

  return specials.items
    .map(function (entry) {
      const percent = Number(entry && entry.discount_percent);
      const appId = String((entry && entry.id) || "");
      if (!eligibleOffer(entry?.name, percent, minDiscount) || !/^\d+$/.test(appId) || !entry.name)
        return null;
      const title = String(entry.name).trim();
      const originalAmount = parseSteamFeedPrice(entry.original_price);
      const feedSaleAmount = parseSteamFeedPrice(entry.final_price ?? entry.discounted_price);
      // A rounded percentage cannot supply the exact missing store price.
      const saleAmount = feedSaleAmount;
      const needsPagePrice = !Number.isFinite(originalAmount) || !Number.isFinite(saleAmount);
      if (
        !needsPagePrice &&
        (originalAmount <= 0 ||
          saleAmount <= 0 ||
          !eligibleOffer(title, (1 - saleAmount / originalAmount) * 100, minDiscount))
      )
        return null;
      const item = {
        id: `steam-specials-${appId}`,
        source: "steam",
        sourceId: `steam-specials-${appId}`,
        sourceDealId: appId,
        sourceType: "Steam store special",
        image: String(entry.header_image || entry.large_capsule_image || ""),
        title,
        description: steamPriceDescription(title, percent, STEAM_SPECIALS_CURRENCY),
        url: `https://store.steampowered.com/app/${appId}/`,
        platform: "PC",
        store: "Steam",
        sourceStore: "Steam",
        date: new Date().toISOString(),
        endDate: endDate(entry.discount_expiration),
        originalPrice: priceString(originalAmount),
        salePrice: priceString(saleAmount),
        priceCurrency: STEAM_SPECIALS_CURRENCY,
        discountPercent: Math.min(99, Math.round(percent)),
        popular: isFamousTitle(title),
        discount: `${percent}% OFF`,
        order: 0,
        hidden: false,
        active: true,
        manualOverride: false,
        needsPagePrice,
      };
      // Priority: AAA games and Steam/Epic/Xbox-family stores rise to the top.
      item.isAAA = isAAAItem(item);
      item.order = (item.popular ? 100 : 0) + (item.isAAA ? 40 : 0) + 10;
      return item;
    })
    .filter(Boolean)
    .sort(function (a, b) {
      return (
        Number(b.discountPercent) - Number(a.discountPercent) || a.title.localeCompare(b.title)
      );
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
  const limit = outputLimit(options.limit);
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
    if (!Number.isFinite(normalPrice) || !Number.isFinite(salePrice) || !Number.isFinite(savings))
      continue;
    const calculatedSavings = ((normalPrice - salePrice) / normalPrice) * 100;
    if (
      normalPrice <= 0 ||
      salePrice <= 0 ||
      salePrice >= normalPrice ||
      !eligibleOffer(deal.title, savings, minDiscount) ||
      !eligibleOffer(deal.title, calculatedSavings, minDiscount)
    )
      continue;

    const key = `${deal.gameID || deal.title}:${storeID}`;
    const previous = bestByGameAndStore.get(key);
    if (!previous || Number(deal.savings) > Number(previous.savings))
      bestByGameAndStore.set(key, deal);
  }

  return [...bestByGameAndStore.values()]
    .sort(
      (a, b) =>
        Number(b.savings) - Number(a.savings) ||
        Number(b.dealRating || 0) - Number(a.dealRating || 0)
    )
    .slice(0, limit)
    .map((deal) => {
      const storeID = String(deal.storeID);
      const discountPercent = Math.min(99, Math.round(Number(deal.savings)));
      const sourceId = `${deal.gameID || deal.title}:${storeID}`;
      const title = String(deal.title).trim();
      const store = storeNames.get(storeID);
      return {
        id: `cheapshark-${sourceId.replace(/[^A-Za-z0-9_-]+/g, "-")}`,
        source: "cheapshark",
        sourceId,
        sourceDealId: String(deal.dealID),
        lastVerified: deal.collectedAt,
        popular: isFamousTitle(deal.title),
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
        manualOverride: false,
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
      order: Number.isFinite(Number(previous?.order))
        ? Number(previous.order)
        : Number(incoming.order || 0),
      hidden: previous?.hidden === true,
      active: previous?.active !== false && incoming.active !== false,
      manualOverride: false,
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
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

const DEDUPE_SOURCE_RANK = ["steam", "cheapshark", "epic", "gamerpower"];

export function dedupeByTitle(items) {
  const withTitle = [];
  const withoutTitle = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item) continue;
    (item.title ? withTitle : withoutTitle).push(item);
  }

  const byKey = new Map(),
    unkeyed = [];
  for (const item of withTitle) {
    if (!normalizeTitleKey(item.title)) {
      unkeyed.push(item);
      continue;
    }
    const key = `${normalizeTitleKey(item.title)}:${item.store || item.sourceStore || ""}:${item.accessKind || ""}`;
    const previous = byKey.get(key);
    byKey.set(key, previous ? betterListing(item, previous) : item);
  }
  return [...byKey.values(), ...unkeyed, ...withoutTitle];
}

function betterListing(a, b) {
  if (a.manualOverride !== b.manualOverride) return a.manualOverride ? a : b;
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
    (item) =>
      !(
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
    Object.entries(existing || {}).filter(
      ([key]) => !["lastUpdated", "currencyConversion", "items"].includes(key)
    )
  );
  return {
    lastUpdated,
    ...(currencyConversion ? { currencyConversion } : {}),
    ...metadata,
    items: Array.isArray(items) ? items : [],
  };
}

/* ---------------------------------------------------------------------------
   PUBLISH SIZE LIMIT
   Cloudflare serves this site as Workers static assets, which cap a single
   file at 25 MiB. A full Steam/GOG crawl produced a 38 MB offers.json, so the
   deployment could not upload it and every listing page broke at once.
   Publishing is therefore capped: the best-ranked rows (the array is already
   sorted by editorial order, then newest first) survive, the tail is dropped,
   and manual/archived rows are never touched. The complete crawl stays in the
   workflow's cache/audit reports.
   ------------------------------------------------------------------------- */
export const PUBLISH_LIMIT_BYTES = Number(process.env.SGU_PUBLISH_LIMIT_BYTES || 18 * 1024 * 1024);

function isPinnedItem(item) {
  return !!(
    item &&
    (item.manualOverride === true ||
      item.source === "manual" ||
      item.archived === true ||
      item.hidden === true)
  );
}

export function trimToPublishLimit(result, maxBytes = PUBLISH_LIMIT_BYTES) {
  const serialize = (value) => JSON.stringify(value, null, 2) + "\n";
  let bytes = Buffer.byteLength(serialize(result));
  if (bytes <= maxBytes) return { result, bytes, trimmed: 0, limitBytes: maxBytes };
  const items = (Array.isArray(result.items) ? result.items : []).slice();
  const pinned = items.filter(isPinnedItem).length;
  while (bytes > maxBytes) {
    const removable = items.length - pinned;
    if (removable <= 0) break;
    const average = Math.max(1, Math.round(bytes / Math.max(1, items.length)));
    const target = Math.max(1, Math.min(removable, Math.ceil((bytes - maxBytes) / average)));
    let dropped = 0;
    for (let index = items.length - 1; index >= 0 && dropped < target; index--) {
      if (isPinnedItem(items[index])) continue;
      items.splice(index, 1);
      dropped++;
    }
    if (!dropped) break;
    bytes = Buffer.byteLength(serialize({ ...result, items }));
  }
  const trimmed = (Array.isArray(result.items) ? result.items.length : 0) - items.length;
  return {
    result: {
      ...result,
      items,
      collectionRun: {
        ...(result.collectionRun || {}),
        publishedItems: items.length,
        trimmedItems: trimmed,
      },
    },
    bytes,
    trimmed,
    limitBytes: maxBytes,
  };
}

export async function fetchJson(url, label, fetchImpl = fetch, options = {}) {
  return request(url, fetchImpl, false, options);
}

// A successful empty feed removes its old automated rows. A failed/partial
// feed preserves unseen rows, but never renews their verified timestamp.
export function mergeRefresh(existing, result, source, now = Date.now()) {
  if (!result) return existing;
  const incoming = result.items
    .filter((item) => item.source === source)
    .map((item) => ({ ...item, lastVerified: item.lastVerified || new Date(now).toISOString() }));
  if (result.complete) return mergeSource(existing, incoming, source);
  const seen = new Set(incoming.map((item) => String(item.sourceId)));
  const retained = existing.filter(
    (item) =>
      item.source === source &&
      item.sourceId &&
      !item.manualOverride &&
      !seen.has(String(item.sourceId))
  );
  return mergeSource(existing, incoming, source).concat(retained);
}

export async function main() {
  const now = Date.now(),
    checkedAt = new Date(now).toISOString();
  const deadline = now + collectionBudgetMs();
  console.log(
    `Collecting available catalogue pages with a ${collectionBudgetMs() / 60000}-minute budget (50–99% offers; 100% free).`
  );
  const progress = (name) => (state) => console.log(`${name}: ${JSON.stringify(state)}`);
  const checkpoint = (name) =>
    fileCheckpoint(
      resolve(`.listing-sync/${name}.json`),
      `${name}:50-99-v3:${CHEAPSHARK_DEALS_URL}:${CHEAPSHARK_F2P_DEALS_URL}`
    );
  const status = {};
  async function source(name, fn, validate = () => true) {
    try {
      const data = await fn();
      if (!validate(data)) throw new Error("Unexpected response shape");
      status[name] = { complete: true, checkedAt };
      return data;
    } catch (error) {
      status[name] = { complete: false, checkedAt, error: error.message };
      console.warn(`${name}: ${error.message}; keeping previous data.`);
      return null;
    }
  }
  const [freeGames, offers, giveaways, freeToPlay, channels] = await Promise.all(
    [FREE_GAMES_FILE, OFFERS_FILE, GIVEAWAYS_FILE, FREE_TO_PLAY_FILE, CHANNELS_FILE].map(
      readCollection
    )
  );
  const held = new Map();
  for (const collection of [freeGames, offers, giveaways, freeToPlay]) {
    held.set(collection, collection.items.filter(isDeferredListing));
    collection.items = collection.items.filter((item) => !isDeferredListing(item));
    collection.items = collection.items.map((item) =>
      item.source && item.source !== "manual"
        ? { ...item, lastVerified: item.lastVerified || collection.lastUpdated }
        : item
    );
  }
  const [entries, stores, steam, epic, rate, f2pDeals, band, search, gog] = await Promise.all([
    source(
      "gamerpower",
      () => fetchJson(GAMERPOWER_API_URL, "GamerPower", fetch, { deadline }),
      Array.isArray
    ),
    null, // CheapShark is deferred; retain adapter code without making requests.
    source(
      "steam",
      () => fetchJson(STEAM_SPECIALS_URL, "Steam", fetch, { deadline }),
      (data) => Array.isArray(data?.specials?.items)
    ),
    source(
      "epic",
      () => fetchJson(EPIC_PROMOTIONS_URL, "Epic", fetch, { deadline }),
      (data) => Array.isArray(data?.data?.Catalog?.searchStore?.elements)
    ),
    source("exchange-rate", () =>
      fetchJson(USD_INR_RATE_URL, "Exchange rate", fetch, { deadline })
    ),
    { ...deferredStatus("cheapshark-f2p"), items: [] },
    { ...deferredStatus("cheapshark"), items: [] },
    fetchSteamSearch({
      deadline,
      checkpoint: checkpoint("steam-search"),
      onProgress: progress("steam-search"),
    }),
    fetchGogPages({ deadline, checkpoint: checkpoint("gog"), onProgress: progress("gog") }),
  ]);
  status.cheapshark = deferredStatus("cheapshark");
  status.stores = deferredStatus("stores");
  status.f2p = deferredStatus("f2p");
  status["epic-paid-direct"] = deferredStatus("epic-paid-direct");
  status["steam-search"] = { ...search, items: undefined, count: search.items.length, checkedAt };
  status.gog = { ...gog, items: undefined, count: gog.items.length, checkedAt };

  let freeItems = purgeExpiredListings(freeGames.items),
    offerItems = stripAutomatedGamerPowerOffers(purgeExpiredListings(offers.items));
  let lootItems = stripAutomatedFullGamesFromGiveaways(purgeExpiredListings(giveaways.items)),
    f2pItems = freeToPlay.items;
  function merge(data, sourceName, free = [], paid = [], loot = []) {
    if (!data) return;
    const complete = data.complete;
    freeItems = mergeRefresh(freeItems, { items: free, complete }, sourceName, now);
    offerItems = mergeRefresh(offerItems, { items: paid, complete }, sourceName, now);
    lootItems = mergeRefresh(lootItems, { items: loot, complete }, sourceName, now);
  }
  if (entries) {
    const items = entries
      .filter(
        (entry) =>
          entry?.id &&
          entry.title &&
          entry.status !== "Inactive" &&
          (!isoDate(entry.end_date) || Date.parse(isoDate(entry.end_date)) > now)
      )
      .map((entry) => generatedGamerPowerItem(entry));
    merge(
      { complete: true },
      "gamerpower",
      items.filter((item) => item.giveawayType === "game"),
      [],
      items.filter((item) => item.giveawayType !== "game")
    );
  }
  if (epic) merge({ complete: true }, "epic", normalizeEpicFreeGames(epic, { now }));
  if (stores) {
    const deals = band.items.concat(f2pDeals.items);
    const paid = normalizeCheapSharkDeals(deals, stores).map((item) => ({
      ...item,
      order: (item.popular ? 100 : 0) + (/steam|epic|gog|ubisoft/i.test(item.store) ? 25 : 0),
    }));
    // Zero-price promotions are limited-time claims, not permanently free games.
    const names = new Map(
      stores.filter((s) => Number(s.isActive) !== 0).map((s) => [String(s.storeID), s.storeName])
    );
    const free = deals
      .filter(
        (d) =>
          d?.dealID &&
          d.title &&
          d.salePrice !== null &&
          d.salePrice !== "" &&
          Number(d.salePrice) === 0 &&
          Number(d.normalPrice) > 0 &&
          names.has(String(d.storeID))
      )
      .map((d) => ({
        id: `cheapshark-free-${d.gameID}-${d.storeID}`,
        lastVerified: d.collectedAt,
        source: "cheapshark-free",
        sourceId: `${d.gameID || d.title}:${d.storeID}`,
        title: d.title,
        image: d.thumb || "",
        store: names.get(String(d.storeID)),
        url: directStoreUrl(d.storeID, names.get(String(d.storeID)), d.title),
        accessKind: "free-to-keep",
        giveawayType: "game",
        date: unixDate(d.lastChange),
        endDate: "",
        originalPrice: Number(d.normalPrice).toFixed(2),
        salePrice: "0.00",
        priceCurrency: "USD",
        active: true,
      }));
    merge(status.cheapshark, "cheapshark", [], paid);
    merge(status.cheapshark, "cheapshark-free", free);
    if (f2pDeals)
      f2pItems = mergeRefresh(
        f2pItems,
        {
          complete: f2pDeals.complete,
          items: applyLaunchGate(normalizeCheapSharkFreeGames(f2pDeals.items, stores)),
        },
        "cheapshark",
        now
      );
  }
  if (steam) {
    const normalized = normalizeSteamSpecials(steam);
    const repaired = await repairSteamPrices(normalized, undefined, { deadline });
    status.steam.unresolvedPrices = repaired.unresolved;
    status.steam.complete = repaired.unresolved === 0;
    merge(
      { complete: repaired.unresolved === 0 },
      "steam",
      [],
      repaired.items.filter((item) => !item.endDate || Date.parse(item.endDate) > now)
    );
    merge({ complete: true }, "steam-free", normalizeSteamFree(steam, now));
  }
  const steamRows = steamSearchListings(search.items, now);
  merge(search, "steam-search", steamRows.free, steamRows.offers);
  const gogRows = normalizeGog(gog.items, now);
  merge(gog, "gog", gogRows.free, gogRows.offers);

  // No 40-game sample: inspect every discovered Steam app while budget remains.
  // The cursor/checked IDs are cached so the next run can reach an unfinished tail.
  const candidates = [
    ...normalizeSteamSpecials(steam),
    ...search.items.filter((item) => !item.unsupported),
  ];
  if (candidates.length) {
    const trials = await checkSteamTrials(candidates, {
      deadline,
      checkpoint: checkpoint("steam-trials"),
      onProgress: progress("steam-trials"),
    });
    const checked = new Set(trials.checkedIds),
      found = new Set(trials.items.map((item) => item.sourceId));
    freeItems = freeItems.filter(
      (item) =>
        item.source !== "steam-weekend" ||
        item.manualOverride ||
        !checked.has(item.sourceId) ||
        found.has(item.sourceId)
    );
    merge({ complete: false }, "steam-weekend", trials.items);
    status["steam-weekend"] = {
      ...trials,
      items: undefined,
      checkedIds: undefined,
      count: trials.items.length,
      checkedAt,
      note: "Checks discovered Steam apps; no exhaustive official trial feed is available",
    };
  }
  f2pItems = mergeRefresh(
    f2pItems,
    { complete: true, items: applyLaunchGate(curatedAlwaysFreeGames()) },
    "curated-f2p",
    now
  );
  const conversion = [
    normalizeCurrencyConversion(rate),
    ...[freeGames, offers, giveaways, freeToPlay].map((c) =>
      normalizeCurrencyConversion(c.currencyConversion)
    ),
  ]
    .filter(Boolean)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  // If every listing source failed, leave files and timestamps untouched.
  if (
    !entries &&
    !epic &&
    !steam &&
    !band.complete &&
    !band.items.length &&
    !f2pDeals.complete &&
    !f2pDeals.items.length &&
    !search.complete &&
    !search.items.length &&
    !gog.complete &&
    !gog.items.length
  ) {
    console.error(JSON.stringify({ sources: status }, null, 2));
    throw new Error("All listing sources failed; existing files were not changed");
  }
  offerItems = offerItems.filter(
    (item) =>
      item.manualOverride ||
      item.source === "manual" ||
      !item.source ||
      eligibleOffer(item.title, Number(item.discountPercent))
  );
  for (const [file, previous, items] of [
    [FREE_GAMES_FILE, freeGames, freeItems],
    [OFFERS_FILE, offers, offerItems],
    [GIVEAWAYS_FILE, giveaways, lootItems],
    [FREE_TO_PLAY_FILE, freeToPlay, f2pItems],
  ]) {
    const result = buildCollectionOutput(
      previous,
      sortCollection(dedupeByTitle(items)),
      checkedAt,
      conversion
    );
    // Archived/deferred records are preserved byte-for-byte as objects, outside
    // active deduplication and expiry filtering. Public rendering excludes them.
    result.items.push(...held.get(previous));
    result.sourceStatus = status;
    result.collectionRun = {
      startedAt: checkedAt,
      finishedAt: new Date().toISOString(),
      budgetMinutes: collectionBudgetMs() / 60000,
      minimumOfferDiscount: 50,
    };
    // Keep every published file inside the hosting asset limit (see above).
    const published = trimToPublishLimit(result);
    const payload = JSON.stringify(published.result, null, 2) + "\n";
    if (Buffer.byteLength(payload) > published.limitBytes) {
      console.error(
        `${file}: still ${(Buffer.byteLength(payload) / 1048576).toFixed(1)} MB after trimming ` +
          `(limit ${(published.limitBytes / 1048576).toFixed(1)} MB). Keeping the previous file so the ` +
          "deployment is not broken."
      );
      continue;
    }
    if (published.trimmed)
      console.warn(
        `${file}: published the top ${published.result.items.length} rows ` +
          `(${published.trimmed} lower-priority rows kept out to stay under ` +
          `${(published.limitBytes / 1048576).toFixed(0)} MB).`
      );
    await writeFile(file, payload);
  }
  try {
    if (Date.now() >= deadline)
      throw new Error(
        "Skipped optional research videos to keep the collection within its time budget"
      );
    const videos = await collectChannelVideos(channels.items, fetch, { deadline });
    await writeFile(
      CHANNELS_FILE,
      JSON.stringify({ ...channels, lastUpdated: checkedAt, videos }, null, 2) + "\n"
    );
  } catch (error) {
    console.warn(`Research videos: ${error.message}`);
  }
  console.log(
    JSON.stringify({ free: freeItems.length, offers: offerItems.length, sources: status }, null, 2)
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
