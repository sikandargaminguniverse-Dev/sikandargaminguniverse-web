#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { extractChannelId, parseAtomFeed } from "./update-youtube-videos.mjs";

export const GAMERPOWER_API_URL = process.env.GAMERPOWER_API_URL || "https://www.gamerpower.com/api/giveaways?sort-by=date";
export const CHEAPSHARK_STORES_URL = process.env.CHEAPSHARK_STORES_URL || "https://www.cheapshark.com/api/1.0/stores";
// pageSize=60 is CheapShark's maximum; sortBy=Savings means page 0 holds the
// deepest cuts, so paging forward walks the whole 60–99% band in order.
export const CHEAPSHARK_DEALS_URL = process.env.CHEAPSHARK_DEALS_URL || "https://www.cheapshark.com/api/1.0/deals?onSale=1&sortBy=Savings&pageSize=60";
// cc=in → Steam's INDIAN storefront: prices come in paisa and are real ₹
// deals Indian gamers actually see (regional pricing differs from the US).
export const STEAM_SPECIALS_URL = process.env.STEAM_SPECIALS_URL || "https://store.steampowered.com/api/featuredcategories/?cc=in&l=english";
export const STEAM_SPECIALS_CURRENCY = process.env.STEAM_SPECIALS_CURRENCY || "INR";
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
/* Offers band: EVERY real discount from 60% to 99% belongs on the Offers
   page. 100% off is not an offer — those are free games and they stay on the
   Free Games page. CheapShark is queried savings-first, so walking whole
   pages collects the whole band instead of a 30-deal sample. */
export const CHEAPSHARK_MIN_DISCOUNT = Math.min(99, Math.max(1, Number(process.env.CHEAPSHARK_MIN_DISCOUNT || 60)));
export const CHEAPSHARK_MAX_DISCOUNT = Math.min(99, Math.max(CHEAPSHARK_MIN_DISCOUNT, Number(process.env.CHEAPSHARK_MAX_DISCOUNT || 99)));
const CHEAPSHARK_LIMIT = Math.min(5000, Math.max(1, Number(process.env.CHEAPSHARK_LIMIT || 400)));
export const STEAM_SPECIALS_MIN_DISCOUNT = Math.min(99, Math.max(1, Number(process.env.STEAM_SPECIALS_MIN_DISCOUNT || 60)));
export const STEAM_SPECIALS_MAX_DISCOUNT = Math.min(99, Math.max(STEAM_SPECIALS_MIN_DISCOUNT, Number(process.env.STEAM_SPECIALS_MAX_DISCOUNT || 99)));
const STEAM_SPECIALS_LIMIT = Math.min(200, Math.max(1, Number(process.env.STEAM_SPECIALS_LIMIT || 100)));
/* Famous-game floor: a big franchise is worth a slot even when its cut is
   below the 60% bar (GTA at 40% still matters). Famous picks are pinned to
   the top of the Offers page and get the homepage card. */
export const FAMOUS_MIN_DISCOUNT = Math.min(99, Math.max(1, Number(process.env.FAMOUS_MIN_DISCOUNT || 25)));
export const CHEAPSHARK_PAGE_SIZE = Math.min(60, Math.max(1, Number(process.env.CHEAPSHARK_PAGE_SIZE || 60)));
export const CHEAPSHARK_DEAL_PAGES = Math.min(40, Math.max(1, Number(process.env.CHEAPSHARK_DEAL_PAGES || 15)));
export const WATCHLIST_DELAY_MS = Math.max(0, Number(process.env.SGU_WATCHLIST_DELAY_MS || 120));

/* Famous franchises — mirrors the homepage popularity list in games.js so a
   card is "famous" in exactly one place. */
export const FAMOUS_GAME_PATTERN = /\b(?:apex legends|ark(?:\s*:\s*survival)?|assassin'?s creed|baldur'?s gate|battlefield|borderlands|call of duty|civilization|cyberpunk|dark souls|days gone|death stranding|destiny|diablo|doom|dragon age|dragon ball|dying light|elden ring|fallout|far cry|fifa|final fantasy|forza|ghost of tsushima|god of war|grand theft auto|gta\b|hades|halo|helldivers|hogwarts|hollow knight|horizon|hunger games|kingdom hearts|like a dragon|madden|mario|mass effect|metro|minecraft|monster hunter|mortal kombat|need for speed|nfs\b|overwatch|persona|pokemon|pubg|red dead|resident evil|rdr2|rainbow six|rust\b|saints row|sea of thieves|sekiro|silent hill|skyrim|sons? of the forest|spider-?man|star wars|starfield|stardew valley|street fighter|subnautica|tekken|terraria|the last of us|the witcher|tomb raider|total war|undertale|valorant|watch dogs|world of warcraft|yakuza)\b/i;

export function isFamousTitle(title) {
  return FAMOUS_GAME_PATTERN.test(String(title || ""));
}

/* Stores Indian gamers know and can actually redeem, kept ahead of the
   long tail of key resellers. Other stores still appear — they just rank
   below the trusted ones. */
const TRUSTED_OFFER_STORES = /steam|epic|gog|ubisoft|xbox|microsoft/i;

export function trustedStoreRank(item) {
  return TRUSTED_OFFER_STORES.test(`${item?.store || ""} ${item?.sourceStore || ""}`) ? 25 : 0;
}

export function famousRank(item) {
  return item?.popular === true || isFamousTitle(item?.title) ? 60 : 0;
}

/* Name lookups for the big franchises: savings-sorted pages only reach deep
   into the 60–99% band, so a famous game on a smaller cut is fetched by
   name. Set SGU_POPULAR_DEAL_TITLES="" to switch the lookups off. */
const DEFAULT_WATCHLIST_TITLES = [
  "ark survival ascended", "red dead redemption 2", "elden ring", "cyberpunk 2077",
  "grand theft auto", "gta", "god of war", "the witcher", "resident evil",
  "call of duty", "battlefield", "far cry", "assassin's creed", "watch dogs",
  "need for speed", "forza horizon", "star wars", "hogwarts legacy", "starfield",
  "fallout", "skyrim", "doom", "dark souls", "sekiro", "dead cells", "hades",
  "hollow knight", "stardew valley", "terraria", "minecraft", "rust", "valheim",
  "subnautica", "sons of the forest", "dying light", "dayz", "7 days to die",
  "borderlands", "bioshock", "dishonored", "prey", "deathloop", "control",
  "alan wake", "hitman", "tomb raider", "shadow of the tomb raider", "metro",
  "sid meier's civilization", "total war", "company of heroes", "age of empires",
  "monster hunter", "devil may cry", "nier", "persona", "like a dragon",
  "yakuza", "tekken", "street fighter", "mortal kombat", "dead island",
  "dying light 2", "dead space", "mass effect", "dragon age", "baldur's gate",
  "kingdom come deliverance", "the last of us", "uncharted", "spider-man",
  "marvel's guardians", "sleeping dogs", "mad max", "middle-earth"
];

export const POPULAR_DEAL_TITLES = (process.env.SGU_POPULAR_DEAL_TITLES
  ? process.env.SGU_POPULAR_DEAL_TITLES.split(",").map((title) => title.trim()).filter(Boolean)
  : DEFAULT_WATCHLIST_TITLES);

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

/* CheapShark's zero-price deals feed is useful, but it does not contain
   every permanent free-to-play game (for example VALORANT and Roblox are not
   sold through CheapShark). Keep a small, explicit catalog of well-known
   evergreen games so the Always Free page is useful even when that feed is
   empty. These are not limited-time promotions and are refreshed only when
   their official links change. */
const CURATED_ALWAYS_FREE_GAMES = [
  ["valorant", "VALORANT", "https://playvalorant.com/", "Riot Games", "PC"],
  ["roblox", "Roblox", "https://www.roblox.com/", "Roblox", "PC, Mobile, Console"],
  ["fortnite", "Fortnite", "https://store.epicgames.com/en-US/p/fortnite", "Epic Games Store", "PC, Console, Mobile"],
  ["league-of-legends", "League of Legends", "https://www.leagueoflegends.com/", "Riot Games", "PC"],
  ["dota-2", "Dota 2", "https://store.steampowered.com/app/570/", "Steam", "PC"],
  ["counter-strike-2", "Counter-Strike 2", "https://store.steampowered.com/app/730/", "Steam", "PC"],
  ["apex-legends", "Apex Legends", "https://store.steampowered.com/app/1172470/", "Steam", "PC, Console"],
  ["warframe", "Warframe", "https://store.steampowered.com/app/230410/", "Steam", "PC, Console"],
  ["pubg-battlegrounds", "PUBG: BATTLEGROUNDS", "https://store.steampowered.com/app/578080/", "Steam", "PC, Console"],
  ["destiny-2", "Destiny 2", "https://store.steampowered.com/app/1085660/", "Steam", "PC, Console"],
  ["rocket-league", "Rocket League", "https://store.epicgames.com/en-US/p/rocket-league", "Epic Games Store", "PC, Console"],
  ["overwatch-2", "Overwatch 2", "https://overwatch.blizzard.com/", "Battle.net", "PC, Console"],
  ["genshin-impact", "Genshin Impact", "https://genshin.hoyoverse.com/en/", "HoYoverse", "PC, Console, Mobile"],
  ["honkai-star-rail", "Honkai: Star Rail", "https://hsr.hoyoverse.com/en-us/", "HoYoverse", "PC, Console, Mobile"],
  ["call-of-duty-warzone", "Call of Duty: Warzone", "https://www.callofduty.com/warzone", "Activision", "PC, Console"],
  ["path-of-exile", "Path of Exile", "https://store.steampowered.com/app/238960/", "Steam", "PC, Console"],
  ["the-finals", "THE FINALS", "https://store.steampowered.com/app/2073850/", "Steam", "PC, Console"],
  ["marvel-rivals", "Marvel Rivals", "https://store.steampowered.com/app/2767030/", "Steam", "PC, Console"],
  ["brawlhalla", "Brawlhalla", "https://store.steampowered.com/app/291550/", "Steam", "PC, Console, Mobile"],
  ["paladins", "Paladins", "https://store.steampowered.com/app/444090/", "Steam", "PC, Console"],
  ["efootball", "eFootball", "https://store.steampowered.com/app/1665460/", "Steam", "PC, Console, Mobile"],
  ["halo-infinite", "Halo Infinite Multiplayer", "https://www.xbox.com/en-US/games/halo-infinite", "Xbox", "PC, Console"]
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
      description: `${title} is free forever on ${store}. There is no expiry — jump in whenever you want. Optional in-game purchases may be available.`,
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
      manualOverride: false
    };
  });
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
    const provenFree = Number.isFinite(launchedMs) && launchedMs > 0 && nowMs - launchedMs >= 60 * DAY;
    return { ...item, provenFree };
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
  // $30+ or (for Steam India rupee prices) ₹2499+ counts as blockbuster budget.
  const threshold = String(item.priceCurrency || "").toUpperCase() === "INR" ? 2499 : 29.99;
  return Number.isFinite(price) && price >= threshold;
}

/* Steam's own storefront specials feed (the same JSON the Steam client
   uses). Only 60%+ discounts are kept, with prices normalized to the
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
  const storefront = String(currency).toUpperCase() === "INR"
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
  const dataPrices = [...text.matchAll(/data-price-final=["'](\d+)["']/gi)]
    .map((match) => parsePageMoney(match[1], true));
  if (!Number.isFinite(original) && dataPrices.length >= 2) original = dataPrices[0];
  if (!Number.isFinite(sale) && dataPrices.length >= 1) sale = dataPrices.length >= 2 ? dataPrices[1] : dataPrices[0];

  // Embedded price_overview data is another copy of the store-page prices and
  // survives when Steam changes the visible HTML classes.
  if (!Number.isFinite(original)) {
    const initialFormatted = text.match(/(?:initial_formatted|initialFormatted)["']?\s*:\s*["']([^"']+)["']/i)?.[1];
    const initial = text.match(/(?:["']initial["']|\binitial)\s*:\s*(\d+)/i)?.[1];
    original = initialFormatted ? parsePageMoney(initialFormatted) : parsePageMoney(initial, true);
  }
  if (!Number.isFinite(sale)) {
    const finalFormatted = text.match(/(?:final_formatted|finalFormatted)["']?\s*:\s*["']([^"']+)["']/i)?.[1];
    const final = text.match(/(?:["']final["']|\bfinal)\s*:\s*(\d+)/i)?.[1];
    sale = finalFormatted ? parsePageMoney(finalFormatted) : parsePageMoney(final, true);
  }

  // A non-discounted purchase block has one price, which is both the full and
  // sale price. This is also useful for 100%/zero-price edge cases.
  if (!Number.isFinite(original) && !Number.isFinite(sale)) {
    const plain = classContent(text, "game_purchase_price");
    const price = parsePageMoney(plain);
    if (Number.isFinite(price)) original = price, sale = price;
  }

  if (!Number.isFinite(original) && !Number.isFinite(sale)) return null;
  return { original, sale };
}

async function fetchPageCopy(appId, cc) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const safeAppId = encodeURIComponent(String(appId || ""));
    const response = await fetch(`https://store.steampowered.com/app/${safeAppId}/?cc=${cc}&l=english`, {
      signal: controller.signal,
      headers: {
        "User-Agent": "SGU-deals-bot (static site; contact via repo)",
        accept: "text/html,application/xhtml+xml"
      }
    });
    if (!response.ok) return null;
    return await response.text();
  } catch (error) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function hasPricePair(prices) {
  return Boolean(prices)
    && Number.isFinite(prices.original)
    && prices.original >= 0
    && Number.isFinite(prices.sale)
    && prices.sale >= 0;
}

export async function repairSteamPrices(items, pageFetcher = fetchPageCopy) {
  const output = [];
  let repaired = 0;

  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !item.needsPagePrice) {
      if (item) output.push(item);
      continue;
    }

    let page = null;
    let currency = "INR";
    try {
      page = parsePagePrices(await pageFetcher(item.sourceDealId, "in"));
    } catch (error) {
      page = null;
    }
    if (!hasPricePair(page)) {
      currency = "USD";
      try {
        page = parsePagePrices(await pageFetcher(item.sourceDealId, "us"));
      } catch (error) {
        page = null;
      }
    }
    // A card with only one price is not trustworthy. Drop it rather than ever
    // writing NaN or inventing the missing value.
    if (!hasPricePair(page)) continue;

    const repairedItem = {
      ...item,
      originalPrice: priceString(page.original),
      salePrice: priceString(page.sale),
      priceCurrency: currency,
      description: steamPriceDescription(item.title, item.discountPercent, currency),
      needsPagePrice: false
    };
    repairedItem.isAAA = isAAAItem(repairedItem);
    repairedItem.order = (repairedItem.isAAA ? 40 : 0) + 10;
    output.push(repairedItem);
    repaired += 1;
  }

  return { items: output, repaired };
}

export function normalizeSteamSpecials(payload, options = {}) {
  const minDiscount = Math.min(99, Math.max(1, Number(options.minDiscount ?? STEAM_SPECIALS_MIN_DISCOUNT)));
  const maxDiscount = Math.min(99, Math.max(minDiscount, Number(options.maxDiscount ?? STEAM_SPECIALS_MAX_DISCOUNT)));
  const famousMinDiscount = Math.min(99, Math.max(1, Number(options.famousMinDiscount ?? FAMOUS_MIN_DISCOUNT)));
  const limit = Math.min(200, Math.max(1, Number(options.limit ?? STEAM_SPECIALS_LIMIT)));
  const specials = payload && payload.specials;
  if (!specials || !Array.isArray(specials.items)) return [];

  return specials.items
    .map(function (entry) {
      const percent = Number(entry && entry.discount_percent);
      const appId = String(entry && entry.id || "");
      const famous = isFamousTitle(entry && entry.name);
      if (!Number.isFinite(percent) || !appId || !entry.name) return null;
      // 100% off is a free game, not an offer — it never lands here.
      if (percent > maxDiscount) return null;
      // Famous franchises ride a lower floor so a 40% GTA cut still shows.
      if (percent < minDiscount && !(famous && percent >= famousMinDiscount)) return null;
      const title = String(entry.name).trim();
      const originalAmount = parseSteamFeedPrice(entry.original_price);
      const feedSaleAmount = parseSteamFeedPrice(entry.discounted_price);
      const saleAmount = Number.isFinite(feedSaleAmount)
        ? feedSaleAmount
        : (Number.isFinite(originalAmount) ? originalAmount * (1 - percent / 100) : NaN);
      const needsPagePrice = !Number.isFinite(originalAmount) || !Number.isFinite(saleAmount);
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
        endDate: "",
        originalPrice: priceString(originalAmount),
        salePrice: priceString(saleAmount),
        priceCurrency: STEAM_SPECIALS_CURRENCY,
        discountPercent: Math.min(100, Math.max(0, Math.round(percent))),
        discount: `${percent}% OFF`,
        order: 0,
        hidden: false,
        active: true,
        manualOverride: false,
        popular: famous,
        needsPagePrice
      };
      // Priority: famous franchises first, then AAA games and Steam's own
      // India storefront, so the biggest names lead the Offers page.
      item.isAAA = isAAAItem(item);
      item.order = famousRank(item) + (item.isAAA ? 40 : 0) + 10;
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
  const minDiscount = Math.min(99, Math.max(1, Number(options.minDiscount ?? CHEAPSHARK_MIN_DISCOUNT)));
  const maxDiscount = Math.min(99, Math.max(minDiscount, Number(options.maxDiscount ?? CHEAPSHARK_MAX_DISCOUNT)));
  const famousMinDiscount = Math.min(99, Math.max(1, Number(options.famousMinDiscount ?? FAMOUS_MIN_DISCOUNT)));
  const limit = Math.min(5000, Math.max(1, Number(options.limit ?? CHEAPSHARK_LIMIT)));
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
    if (normalPrice <= 0 || salePrice <= 0 || salePrice >= normalPrice) continue;
    // 100% off is a free game, not an offer — it never lands here.
    if (savings > maxDiscount || calculatedSavings > maxDiscount) continue;
    // Inside the band, or a famous franchise riding the lower floor.
    const famous = isFamousTitle(deal?.title);
    const floor = famous ? Math.min(minDiscount, famousMinDiscount) : minDiscount;
    if (savings < floor || calculatedSavings < floor) continue;

    const key = `${deal.gameID || deal.title}:${storeID}`;
    const previous = bestByGameAndStore.get(key);
    if (!previous || Number(deal.savings) > Number(previous.savings)) bestByGameAndStore.set(key, deal);
  }

  return [...bestByGameAndStore.values()]
    .sort((a, b) => Number(b.savings) - Number(a.savings) || Number(b.dealRating || 0) - Number(a.dealRating || 0))
    .slice(0, limit)
    .map((deal) => {
      const storeID = String(deal.storeID);
      const discountPercent = Math.min(100, Math.max(0, Math.round(Number(deal.savings))));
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
        manualOverride: false,
        popular: isFamousTitle(title)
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

/* Offers band walk: CheapShark is sorted by savings, so page 0 holds the
   deepest cuts. Pages are read until the discounts drop out of the 60–99%
   band (or the page cap is reached) — that collects the whole band instead
   of a 30-deal sample. A failure on the first page aborts the run so the
   previous offers.json survives untouched; a later page ends the walk. */
export async function fetchCheapSharkDealPages(pages, options = {}) {
  const maxPages = Math.min(40, Math.max(1, Number(options.pages ?? pages)));
  const pageSize = Math.min(60, Math.max(1, Number(options.pageSize ?? CHEAPSHARK_PAGE_SIZE)));
  const floor = Math.min(99, Math.max(1, Number(options.stopBelow ?? CHEAPSHARK_MIN_DISCOUNT)));
  const delayMs = Math.max(0, Number(options.delayMs ?? WATCHLIST_DELAY_MS));
  const fetchImpl = options.fetchImpl || fetch;
  const deals = [];

  for (let page = 0; page < maxPages; page += 1) {
    if (page > 0 && delayMs) await new Promise((resolveDelay) => setTimeout(resolveDelay, delayMs));
    let pageDeals;
    try {
      pageDeals = await fetchJson(`${CHEAPSHARK_DEALS_URL}&pageNumber=${page}`, `CheapShark deals page ${page}`, fetchImpl);
    } catch (error) {
      if (page === 0) throw error;
      console.warn(`Stopped walking CheapShark deals after page ${page}: ${error.message}`);
      break;
    }
    if (!Array.isArray(pageDeals) || pageDeals.length === 0) break;
    deals.push(...pageDeals);
    const lowestOnPage = Math.min(...pageDeals.map((deal) => Number(deal.savings)).filter(Number.isFinite));
    if (Number.isFinite(lowestOnPage) && lowestOnPage < floor) break; // left the band
    if (pageDeals.length < pageSize) break; // short page = end of results
  }

  return deals;
}

/* Famous franchises looked up by name. Savings-sorted pages only dig through
   the 60–99% band, so a 40% cut on GTA or Elden Ring would never surface —
   this keeps the big names on the Offers page and the homepage. */
export async function fetchPopularWatchlistDeals(titles, options = {}) {
  const list = (Array.isArray(titles) ? titles : []).map((title) => String(title).trim()).filter(Boolean);
  const floor = Math.min(99, Math.max(1, Number(options.floor ?? FAMOUS_MIN_DISCOUNT)));
  const ceiling = Math.min(99, Math.max(floor, Number(options.ceiling ?? CHEAPSHARK_MAX_DISCOUNT)));
  const delayMs = Math.max(0, Number(options.delayMs ?? WATCHLIST_DELAY_MS));
  const fetchImpl = options.fetchImpl || fetch;
  const found = new Map();

  for (const title of list) {
    let pageDeals;
    try {
      pageDeals = await fetchJson(
        `${CHEAPSHARK_DEALS_URL}&title=${encodeURIComponent(title)}&onSale=1&sortBy=Savings`,
        `CheapShark lookup "${title}"`,
        fetchImpl
      );
    } catch (error) {
      console.warn(`Famous-game lookup skipped for "${title}": ${error.message}`);
      continue;
    }
    (Array.isArray(pageDeals) ? pageDeals : []).forEach((deal) => {
      const savings = Number(deal?.savings);
      if (!deal?.dealID || !Number.isFinite(savings)) return;
      if (savings < floor || savings > ceiling) return;
      if (!isFamousTitle(deal.title)) return; // fuzzy title match guard
      found.set(String(deal.dealID), deal);
    });
    if (delayMs) await new Promise((resolveDelay) => setTimeout(resolveDelay, delayMs));
  }

  return [...found.values()];
}

export async function main() {
  const [entries, stores, steamSpecials, f2pDeals, ratePayload, epicPayload, freeGames, offers, giveaways, freeToPlay, channels] = await Promise.all([
    fetchJson(GAMERPOWER_API_URL, "GamerPower"),
    fetchJson(CHEAPSHARK_STORES_URL, "CheapShark stores"),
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
  if (!Array.isArray(stores)) throw new Error("CheapShark returned an unexpected response");

  /* Offers = every 60–99% discount on sale (all stores; Steam, Epic, GOG and
     Ubisoft rank first) plus famous franchises looked up by name, so a big
     title with a smaller cut still reaches the Offers page and the homepage. */
  const bandDeals = await fetchCheapSharkDealPages(CHEAPSHARK_DEAL_PAGES, { pageSize: CHEAPSHARK_PAGE_SIZE });
  const bandTitleKeys = new Set(bandDeals.map((deal) => normalizeTitleKey(deal && deal.title)));
  const watchlistDeals = await fetchPopularWatchlistDeals(
    POPULAR_DEAL_TITLES.filter((title) => !bandTitleKeys.has(normalizeTitleKey(title)))
  );
  const combinedDeals = bandDeals.concat(watchlistDeals);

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
  const cheapSharkIncoming = normalizeCheapSharkDeals(combinedDeals, stores).map(function (item) {
    item.isAAA = isAAAItem(item);
    // Priority: famous franchises first, then AAA, then the trusted stores
    // Indian gamers can actually redeem — deepest cut breaks the tie.
    item.order = famousRank(item)
      + (item.isAAA ? 40 : 0)
      + trustedStoreRank(item)
      + Math.floor(Number(item.discountPercent || 0) / 10);
    return item;
  });
  const normalizedSteamSpecials = normalizeSteamSpecials(steamSpecials);
  let steamSpecialsIncoming = normalizedSteamSpecials;
  try {
    const repaired = await repairSteamPrices(normalizedSteamSpecials);
    steamSpecialsIncoming = repaired.items;
    if (repaired.repaired > 0) {
      console.log(`Steam page-copy fallback: read both prices from the store page for ${repaired.repaired} game(s) the feed could not parse.`);
    }
  } catch (error) {
    // A failed fallback must never make an unresolved price card reach the
    // JSON files. Resolved feed records can still be published normally.
    steamSpecialsIncoming = normalizedSteamSpecials.filter((item) => !item.needsPagePrice);
    console.warn(`Steam page-copy fallback skipped: ${error.message}`);
  }
  const curatedF2pIncoming = applyLaunchGate(curatedAlwaysFreeGames());
  const curatedTitles = new Set(curatedF2pIncoming.map((item) => normalizeTitleKey(item.title)));
  const cheapSharkF2pIncoming = applyLaunchGate(normalizeCheapSharkFreeGames(f2pDeals, stores))
    .filter((item) => !curatedTitles.has(normalizeTitleKey(item.title)));
  const f2pIncoming = cheapSharkF2pIncoming.concat(curatedF2pIncoming);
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
  const mergedFreeToPlay = sortCollection(
    mergeSource(
      mergeSource(freeToPlay.items, cheapSharkF2pIncoming, "cheapshark"),
      curatedF2pIncoming,
      "curated-f2p"
    )
  );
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
  console.log(`Always-free 60-day rule: ${f2pProven} of ${f2pIncoming.length} zero-price games launched 60+ days ago — the rest wait (launch date unknown or too recent).`);
  console.log(`Always-free sync: ${f2pIncoming.length} free-to-play games. Expired listings older than ${EXPIRED_RETENTION_DAYS} days were purged.`);
  const famousCount = mergedOffers.filter((item) => item.popular === true || isFamousTitle(item.title)).length;
  console.log(`Listing sync complete: ${mergedGiveawaysWithEpic.length} loot/in-game giveaways on the Giveaways page + ${freeIncoming.length} full free games on the Free Games page (kept different on purpose), ${cheapSharkIncoming.length} CheapShark deals in the ${CHEAPSHARK_MIN_DISCOUNT}–${CHEAPSHARK_MAX_DISCOUNT}% band (${bandDeals.length} band deals + ${watchlistDeals.length} famous-game lookups), ${steamSpecialsIncoming.length} Steam (India ₹) specials, ${famousCount} famous picks pinned to the top of Offers + Home, ${researchVideos.length} YouTube research videos.${rateSummary}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
