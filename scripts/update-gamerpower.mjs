#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export const GAMERPOWER_API_URL = process.env.GAMERPOWER_API_URL || "https://www.gamerpower.com/api/giveaways?sort-by=date";
export const CHEAPSHARK_STORES_URL = process.env.CHEAPSHARK_STORES_URL || "https://www.cheapshark.com/api/1.0/stores";
export const CHEAPSHARK_DEALS_URL = process.env.CHEAPSHARK_DEALS_URL || "https://www.cheapshark.com/api/1.0/deals?onSale=1&sortBy=Savings&pageSize=35";
export const USD_INR_RATE_URL = process.env.USD_INR_RATE_URL || "https://api.frankfurter.dev/v2/rates?base=USD&quotes=INR";
const USER_AGENT = process.env.SGU_SYNC_USER_AGENT || "SikandarGamingUniverse-website/2.0 (https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web)";
const FREE_GAMES_FILE = resolve("content/free-games.json");
const OFFERS_FILE = resolve("content/offers.json");
const GIVEAWAYS_FILE = resolve("content/giveaways.json");
const CHEAPSHARK_MIN_DISCOUNT = Math.max(50, Number(process.env.CHEAPSHARK_MIN_DISCOUNT || 50));
const CHEAPSHARK_LIMIT = Math.min(50, Math.max(1, Number(process.env.CHEAPSHARK_LIMIT || 24)));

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

// One-time migration helper: automated GamerPower DLC/soundtrack records used
// to be written into offers.json. They now belong to giveaways.json. Manually
// overridden cards stay in offers so an editor's choices are never deleted.
export function stripAutomatedGamerPowerOffers(items) {
  return (Array.isArray(items) ? items : []).filter(
    (item) => !(item && item.source === "gamerpower" && item.manualOverride !== true)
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
  const [entries, stores, deals, ratePayload, freeGames, offers, giveaways] = await Promise.all([
    fetchJson(GAMERPOWER_API_URL, "GamerPower"),
    fetchJson(CHEAPSHARK_STORES_URL, "CheapShark stores"),
    fetchJson(CHEAPSHARK_DEALS_URL, "CheapShark deals"),
    fetchJson(USD_INR_RATE_URL, "Frankfurter USD/INR reference rate").catch((error) => {
      console.warn(`Could not refresh the USD/INR reference rate; preserving the previous verified rate. ${error.message}`);
      return null;
    }),
    readCollection(FREE_GAMES_FILE),
    readCollection(OFFERS_FILE),
    readCollection(GIVEAWAYS_FILE)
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
  const freeIncoming = giveawayIncoming.filter((item) => item.giveawayType === "game");
  const cheapSharkIncoming = normalizeCheapSharkDeals(deals, stores);

  const mergedGiveaways = sortCollection(mergeSource(giveaways.items, giveawayIncoming, "gamerpower"));
  const mergedFree = sortCollection(mergeSource(freeGames.items, freeIncoming, "gamerpower"));
  // Dropping automated GamerPower offers migrates the old DLC/soundtrack
  // records to giveaways.json; manually overridden cards are kept safe.
  const offersWithoutAutomatedGamerPower = stripAutomatedGamerPowerOffers(offers.items);
  const mergedOffers = sortCollection(mergeSource(offersWithoutAutomatedGamerPower, cheapSharkIncoming, "cheapshark"));
  const lastUpdated = new Date().toISOString();
  const currencyConversion = [
    normalizeCurrencyConversion(ratePayload),
    normalizeCurrencyConversion(freeGames.currencyConversion),
    normalizeCurrencyConversion(offers.currencyConversion)
  ].filter(Boolean).sort((a, b) => b.date.localeCompare(a.date))[0] || null;

  await Promise.all([
    writeFile(FREE_GAMES_FILE, `${JSON.stringify(buildCollectionOutput(freeGames, mergedFree, lastUpdated, currencyConversion), null, 2)}\n`),
    writeFile(OFFERS_FILE, `${JSON.stringify(buildCollectionOutput(offers, mergedOffers, lastUpdated, currencyConversion), null, 2)}\n`),
    writeFile(GIVEAWAYS_FILE, `${JSON.stringify(buildCollectionOutput(giveaways, mergedGiveaways, lastUpdated, currencyConversion), null, 2)}\n`)
  ]);

  const rateSummary = currencyConversion
    ? ` USD 1 ≈ INR ${currencyConversion.rate} (${currencyConversion.date}, Frankfurter reference rate).`
    : " No verified USD/INR reference rate is available, so approximate INR values will remain hidden.";
  console.log(`Listing sync complete: ${mergedGiveaways.length} giveaways (${freeIncoming.length} full games, ${mergedGiveaways.length - freeIncoming.length} in-game/song/other), ${cheapSharkIncoming.length} CheapShark deals.${rateSummary}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
