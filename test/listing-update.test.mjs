import test from "node:test";
import assert from "node:assert/strict";
import {
  dedupeByTitle,
  applyLaunchGate,
  stripAutomatedFullGamesFromGiveaways,
  normalizeTitleKey,
  buildCollectionOutput,
  isAAAItem,
  classifyGiveaway,
  collectChannelVideos,
  normalizeCheapSharkFreeGames,
  normalizeEpicFreeGames,
  normalizeSteamSpecials,
  normalizeGiveawayType,
  purgeExpiredListings,
  stripAutomatedGamerPowerOffers,
  directStoreUrl,
  generatedGamerPowerItem,
  curatedAlwaysFreeGames,
  mergeSource,
  normalizeCheapSharkDeals,
  normalizeCurrencyConversion,
  parseSteamFeedPrice,
  parsePagePrices,
  repairSteamPrices,
  sortCollection,
  fetchCheapSharkDealPages,
  fetchPopularWatchlistDeals,
  isFamousTitle,
  trustedStoreRank,
  famousRank,
  CHEAPSHARK_MIN_DISCOUNT,
  CHEAPSHARK_MAX_DISCOUNT,
  FAMOUS_MIN_DISCOUNT,
  POPULAR_DEAL_TITLES
} from "../scripts/update-gamerpower.mjs";


test("GamerPower entries use the normalized listing schema", () => {
  const item = generatedGamerPowerItem({
    id: 42,
    type: "Game",
    title: "Verified Giveaway",
    description: "A real feed record.",
    image: "https://example.test/image.jpg",
    open_giveaway_url: "https://www.gamerpower.com/open/verified",
    platforms: "PC, Epic Games Store",
    published_date: "2026-08-12 10:00:00",
    end_date: "2026-08-20 23:59:00",
    worth: "$24.99"
  });

  assert.equal(item.source, "gamerpower");
  assert.equal(item.sourceId, "42");
  assert.equal(item.store, "Epic Games Store");
  assert.equal(item.sourceStore, "Epic Games Store");
  assert.equal(item.discount, "Worth $24.99");
  assert.equal(item.originalPrice, "24.99");
  assert.equal(item.salePrice, "0.00");
  assert.equal(item.active, true);
  assert.equal(item.priceCurrency, "USD");
  assert.equal(generatedGamerPowerItem({ id: 43, worth: "24.99" }).originalPrice, "");
});

test("Frankfurter metadata accepts only a valid USD to INR reference rate", () => {
  assert.deepEqual(normalizeCurrencyConversion([
    { date: "2026-08-13", base: "USD", quote: "INR", rate: 95.35 }
  ]), {
    base: "USD",
    quote: "INR",
    rate: 95.35,
    date: "2026-08-13",
    source: "Frankfurter",
    sourceUrl: "https://frankfurter.dev/"
  });
  assert.equal(normalizeCurrencyConversion({ date: "2026-08-13", base: "EUR", quote: "INR", rate: 110 }), null);
  assert.equal(normalizeCurrencyConversion({ date: "2026-99-99", base: "USD", quote: "INR", rate: 95 }), null);
  assert.equal(normalizeCurrencyConversion({ date: "2026-08-13", base: "USD", quote: "INR", rate: 0 }), null);
});

test("collection output preserves CMS-safe metadata and writes the verified conversion", () => {
  const conversion = normalizeCurrencyConversion({ date: "2026-08-13", base: "USD", quote: "INR", rate: 95.35 });
  const output = buildCollectionOutput(
    { lastUpdated: "old", currencyConversion: { rate: 1 }, editorialNote: "keep me", items: [{ title: "Old" }] },
    [{ title: "New" }],
    "2026-08-14T00:00:00.000Z",
    conversion
  );
  assert.equal(output.lastUpdated, "2026-08-14T00:00:00.000Z");
  assert.equal(output.editorialNote, "keep me");
  assert.equal(output.currencyConversion.rate, 95.35);
  assert.deepEqual(output.items, [{ title: "New" }]);
});

test("CheapShark imports only real paid discounts of at least 50 percent", () => {
  const stores = [
    { storeID: "1", storeName: "Steam", isActive: 1 },
    { storeID: "25", storeName: "Epic Games Store", isActive: 1 },
    { storeID: "99", storeName: "Inactive", isActive: "0" }
  ];
  const deals = [
    { dealID: "best", gameID: "10", storeID: "1", title: "Deep Discount", normalPrice: "59.99", salePrice: "11.99", savings: "80.01", dealRating: "9", lastChange: "1786500000", thumb: "https://example.test/deep.jpg" },
    { dealID: "duplicate-worse", gameID: "10", storeID: "1", title: "Deep Discount", normalPrice: "59.99", salePrice: "17.99", savings: "70", dealRating: "8", lastChange: "1786500000" },
    { dealID: "too-small", gameID: "11", storeID: "25", title: "Small Discount", normalPrice: "20", salePrice: "12", savings: "40" },
    { dealID: "rounds-up", gameID: "14", storeID: "25", title: "Not Quite Half", normalPrice: "20", salePrice: "10.08", savings: "49.6" },
    { dealID: "bad-math", gameID: "15", storeID: "25", title: "Inconsistent Price", normalPrice: "20", salePrice: "15", savings: "80" },
    { dealID: "already-free", gameID: "12", storeID: "25", title: "Free Item", normalPrice: "20", salePrice: "0", savings: "100" },
    { dealID: "inactive-store", gameID: "13", storeID: "99", title: "Unknown", normalPrice: "20", salePrice: "5", savings: "75" }
  ];
  const result = normalizeCheapSharkDeals(deals, stores, { minDiscount: 50, limit: 10 });

  assert.equal(result.length, 1);
  assert.equal(result[0].title, "Deep Discount");
  assert.equal(result[0].discountPercent, 80);
  assert.equal(result[0].store, "Steam");
  assert.equal(result[0].originalPrice, "59.99");
  assert.equal(result[0].salePrice, "11.99");
  assert.equal(result[0].url, "https://store.steampowered.com/search/?term=Deep%20Discount");
});

test("deal Open buttons link directly to the store, not a CheapShark redirect", () => {
  assert.equal(
    directStoreUrl("1", "Steam", "Deep Discount"),
    "https://store.steampowered.com/search/?term=Deep%20Discount"
  );
  assert.equal(
    directStoreUrl("25", "Epic Games Store", "Hades II"),
    "https://store.epicgames.com/en-US/browse?q=Hades%20II"
  );
  assert.equal(
    directStoreUrl("7", "GOG", "Curved Space: Soundtrack"),
    "https://www.gog.com/en/games?query=Curved%20Space%3A%20Soundtrack"
  );
  // Unknown stores fall back to a neutral web search, never a redirect.
  assert.equal(
    directStoreUrl("99", "Some Store", "Mystery Game"),
    "https://duckduckgo.com/?q=Mystery%20Game%20Some%20Store"
  );
  assert.equal(directStoreUrl("1", "Steam", ""), "");
});

test("automation preserves manual records, priority, visibility, custom images, and overrides", () => {
  const existing = [
    { id: "manual", source: "manual", title: "Manual Listing", url: "https://example.test/manual" },
    { id: "auto-1", source: "gamerpower", sourceId: "1", title: "Old title", image: "/assets/uploads/custom.jpg", order: 20, hidden: true, active: false, manualOverride: false },
    { id: "auto-2", source: "gamerpower", sourceId: "2", title: "Editor title", url: "https://example.test/editor", manualOverride: true },
    { id: "auto-old", source: "gamerpower", sourceId: "old", title: "Retained override", manualOverride: true },
    { id: "cheap", source: "cheapshark", sourceId: "game:1", title: "Other automation source" }
  ];
  const incoming = [
    { id: "new-1", source: "gamerpower", sourceId: "1", title: "Fresh title", image: "https://example.test/upstream.jpg", active: true, manualOverride: false },
    { id: "new-2", source: "gamerpower", sourceId: "2", title: "Should not overwrite", manualOverride: false }
  ];
  const merged = mergeSource(existing, incoming, "gamerpower");

  assert.ok(merged.some((item) => item.id === "manual"));
  assert.ok(merged.some((item) => item.id === "cheap"));
  const refreshed = merged.find((item) => item.sourceId === "1");
  assert.equal(refreshed.title, "Fresh title");
  assert.equal(refreshed.image, "/assets/uploads/custom.jpg");
  assert.equal(refreshed.order, 20);
  assert.equal(refreshed.hidden, true);
  assert.equal(refreshed.active, false);
  assert.equal(merged.find((item) => item.sourceId === "2").title, "Editor title");
  assert.ok(merged.some((item) => item.sourceId === "old"));
});

test("collection sorting uses priority and then newest date", () => {
  const result = sortCollection([
    { title: "A", order: 0, date: "2026-08-13" },
    { title: "B", order: 5, date: "2020-01-01" },
    { title: "C", order: 0, date: "2026-08-14" }
  ]);
  assert.deepEqual(result.map((item) => item.title), ["B", "C", "A"]);
});

test("giveaway classification: full games, in-game DLC, songs and unknowns", () => {
  assert.equal(classifyGiveaway({ type: "Game", title: "Rival Stars Horse Racing (Epic Games) Giveaway", description: "A relaxing horse racing game with a breeding system." }), "game");
  assert.equal(classifyGiveaway({ type: "DLC", title: "DragonSword: Awakening - Abyssal Direwolf (Steam)", description: "Claim this familiar DLC for free." }), "in-game");
  assert.equal(classifyGiveaway({ type: "DLC", title: "Microsoft Flight Simulator Suite: Themes Reimagined (Steam)", description: "Score the soundtrack for free." }), "song-theme");
  assert.equal(classifyGiveaway({ type: "Game", title: "Mystery Drop", description: "" }), "game");
  assert.equal(classifyGiveaway({ type: "Beta", title: "Closed beta access", description: "Try the beta." }), "other");
  // A full game whose description merely mentions a soundtrack stays a game.
  assert.equal(classifyGiveaway({ type: "Game", title: "Cool Racer (Epic Games) Giveaway", description: "Includes the full soundtrack." }), "game");
  // Titles decide song-theme even for game-typed records.
  assert.equal(classifyGiveaway({ type: "Game", title: "Piano Song Collection Giveaway", description: "" }), "song-theme");
});

test("giveaway type normalization accepts only known values", () => {
  assert.equal(normalizeGiveawayType("Song-Theme"), "song-theme");
  assert.equal(normalizeGiveawayType("in_game"), "in-game");
  assert.equal(normalizeGiveawayType("free skins"), "");
  assert.equal(normalizeGiveawayType(undefined), "");
});

test("migration strips automated GamerPower offers but keeps manual overrides", () => {
  const items = [
    { source: "gamerpower", sourceId: "1", manualOverride: false, title: "Automated DLC" },
    { source: "gamerpower", sourceId: "2", manualOverride: true, title: "Editor-pinned DLC" },
    { source: "cheapshark", sourceId: "3", title: "Cheap deal" },
    { source: "manual", title: "Handmade offer" }
  ];
  assert.deepEqual(stripAutomatedGamerPowerOffers(items).map((item) => item.title), [
    "Editor-pinned DLC",
    "Cheap deal",
    "Handmade offer"
  ]);
});

test("Epic direct source: only live 100%-off promos become game listings", () => {
  const now = Date.parse("2026-08-30T12:00:00Z");
  const payload = {
    data: { Catalog: { searchStore: { elements: [
      {
        id: "abc123", title: "Epic Racer", description: "A racing game free this week.",
        productSlug: "epic-racer",
        keyImages: [{ type: "OfferImageWide", url: "https://example.test/wide.jpg" }],
        price: { totalPrice: { basePrice: 149900, fiatPrice: { currency: "INR", currencyInfo: { decimals: 2 }, integerAmounts: [{ amount: 149900 }] } } },
        promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: "2026-08-28T00:00:00Z", endDate: "2026-09-04T00:00:00Z", discountSetting: { discountPercentage: 0 } }] }] }
      },
      {
        id: "paid456", title: "Paid Game", productSlug: "paid-game",
        promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: "2026-08-28T00:00:00Z", endDate: "2026-09-04T00:00:00Z", discountSetting: { discountPercentage: 30 } }] }] }
      },
      {
        id: "future789", title: "Future Drop", productSlug: "future-drop",
        promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: "2026-12-01T00:00:00Z", endDate: "2026-12-08T00:00:00Z", discountSetting: { discountPercentage: 0 } }] }] }
      }
    ] } } }
  };

  const items = normalizeEpicFreeGames(payload, { now });
  assert.equal(items.length, 1);
  const item = items[0];
  assert.equal(item.source, "epic");
  assert.equal(item.title, "Epic Racer");
  assert.equal(item.store, "Epic Games Store");
  assert.equal(item.giveawayType, "game");
  assert.equal(item.url, "https://store.epicgames.com/en-US/p/epic-racer");
  assert.equal(item.originalPrice, "1499.00");
  assert.equal(item.priceCurrency, "INR");
  assert.equal(item.salePrice, "0.00");
  assert.equal(item.endDate, "2026-09-04T00:00:00.000Z");
  assert.equal(normalizeEpicFreeGames({ data: null }).length, 0);
});

test("YouTube research hook scans channels and keeps the freshest giveaway videos", async () => {
  const channelPage = '<html><head><link rel="alternate" type="application/rss+xml" href="https://www.youtube.com/feeds/videos.xml?channel_id=UCABC123def456ghi789jklm"></head></html>';
  const feed = `<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015">
      <entry><yt:videoId>vidFree0001</yt:videoId><title>FREE game this week!</title><published>2026-08-29T10:00:00Z</published><link href="https://www.youtube.com/watch?v=vidFree0001"/></entry>
      <entry><yt:videoId>vidOld10001</yt:videoId><title>100% OFF giveaway claim guide</title><published>2026-08-28T10:00:00Z</published><link href="https://www.youtube.com/watch?v=vidOld10001"/></entry>
      <entry><yt:videoId>vidCook0001</yt:videoId><title>I cooked dinner</title><published>2026-08-30T09:00:00Z</published><link href="https://www.youtube.com/watch?v=vidCook0001"/></entry>
    </feed>`;
  const fetchImpl = async (url) => {
    if (String(url).includes("feeds/videos.xml")) return { ok: true, text: async () => feed };
    return { ok: true, text: async () => channelPage };
  };

  const videos = await collectChannelVideos([
    { name: "Deal Hunter", url: "https://www.youtube.com/@dealhunter" },
    { name: "Not YouTube", url: "https://example.com/videos" },
    { name: "No name channel", url: "https://www.youtube.com/@noname" }
  ], fetchImpl);

  assert.deepEqual(videos.map((video) => video.title), [
    "FREE game this week!",
    "100% OFF giveaway claim guide"
  ]);
  assert.equal(videos[0].channel, "Deal Hunter");
  assert.equal(videos[0].url, "https://www.youtube.com/watch?v=vidFree0001");
});

test("CheapShark free-to-play: only real $0 games, best-rated per store", () => {
  const stores = [
    { storeID: "1", storeName: "Steam", isActive: 1 },
    { storeID: "7", storeName: "GOG", isActive: 1 }
  ];
  const deals = [
    { dealID: "d1", gameID: "g1", title: "War Thunder", salePrice: 0, normalPrice: 0, storeID: "1", steamRatingPercent: 80, lastChange: 1756500000 },
    { dealID: "d2", gameID: "g2", title: "Paid Game", salePrice: 9.99, normalPrice: 19.99, storeID: "1", lastChange: 1756500000 },
    { dealID: "d3", gameID: "g3", title: "Free Dungeon", salePrice: 0, normalPrice: 9.99, storeID: "1", steamRatingPercent: 95, lastChange: 1756500000 }
  ];
  const items = normalizeCheapSharkFreeGames(deals, stores);
  assert.deepEqual(items.map((item) => item.title), ["Free Dungeon", "War Thunder"]);
  assert.equal(items[0].salePrice, "0.00");
  assert.equal(items[0].discount, "Free to play");
  assert.equal(items[0].giveawayType, "game");
  assert.equal(items[0].endDate, "");
  assert.equal(items[0].store, "Steam");
});

test("curated evergreen catalog keeps popular free-to-play games available", () => {
  const items = curatedAlwaysFreeGames();
  const titles = items.map((item) => item.title);
  assert.ok(titles.includes("VALORANT"));
  assert.ok(titles.includes("Roblox"));
  assert.ok(titles.includes("Fortnite"));
  assert.ok(titles.includes("Counter-Strike 2"));
  assert.ok(items.length >= 20, "the catalog covers more than just one or two games");
  assert.ok(items.every((item) => item.source === "curated-f2p"));
  assert.ok(items.every((item) => item.endDate === "" && item.salePrice === "0.00"));
});

test("deletion rule: expired listings are purged after the retention window", () => {
  const now = Date.parse("2026-08-30T00:00:00Z");
  const items = [
    { title: "Still fresh", endDate: "2026-08-01T00:00:00Z" },
    { title: "Expired 6 months ago", endDate: "2026-02-01T00:00:00Z" },
    { title: "Editor keeps me", endDate: "2026-01-01T00:00:00Z", manualOverride: true },
    { title: "Always free has no end", endDate: "" }
  ];
  assert.deepEqual(purgeExpiredListings(items, { now, retentionDays: 180 }).map((item) => item.title), [
    "Still fresh",
    "Editor keeps me",
    "Always free has no end"
  ]);
});

test("AAA detection: franchises and full-price blockbusters count", () => {
  assert.equal(isAAAItem({ title: "Cyberpunk 2077 (Steam)", originalPrice: "29.99" }), true);
  assert.equal(isAAAItem({ title: "Some Indie Puzzle", originalPrice: "9.99" }), false);
  assert.equal(isAAAItem({ title: "Cozy Garden Simulator", originalPrice: "34.99" }), true);
  assert.equal(isAAAItem({ title: "Battlefield V", originalPrice: "19.99" }), true);
});

test("Steam India specials: paisa → ₹ prices, 60–99% band, famous floor, priority", () => {
  const payload = {
    specials: {
      items: [
        { id: "570", name: "Dota 2", discount_percent: 0, original_price: 0, discounted_price: 0 },
        { id: "1091500", name: "Cyberpunk 2077", discount_percent: 50, original_price: 349900, discounted_price: 174900 },
        { id: "1245620", name: "ELDEN RING", discount_percent: 60, original_price: 399900, discounted_price: 159900, header_image: "https://example.test/elden.jpg" },
        { id: "1174180", name: "Red Dead Redemption 2", discount_percent: 75, original_price: 289900, discounted_price: 72475, header_image: "https://example.test/rdr.jpg" },
        { id: "632360", name: "Risk of Rain 2", discount_percent: 67, original_price: 99900, discounted_price: 32900, header_image: "https://example.test/ror.jpg" }
      ]
    }
  };

  const items = normalizeSteamSpecials(payload);
  // Cyberpunk 2077 at 50% now rides the famous-game floor (25%): big
  // franchises belong on Offers + Home even below the 60% band. Dota 2 at 0%
  // is not a discount at all and stays out.
  assert.deepEqual(items.map((item) => item.title), ["Red Dead Redemption 2", "Risk of Rain 2", "ELDEN RING", "Cyberpunk 2077"]);
  const cyberpunk = items[3];
  assert.equal(cyberpunk.popular, true, "a famous franchise is flagged so the site can pin it");
  assert.equal(cyberpunk.discountPercent, 50, "the real discount is shown, never inflated to 60");
  const rdr = items[0];
  assert.equal(rdr.source, "steam");
  assert.equal(rdr.store, "Steam");
  assert.equal(rdr.discountPercent, 75);
  assert.equal(rdr.originalPrice, "2899.00", "paisa → rupees");
  assert.equal(rdr.salePrice, "724.75");
  assert.equal(rdr.priceCurrency, "INR", "Steam India prices are real ₹");
  assert.equal(rdr.url, "https://store.steampowered.com/app/1174180/");
  assert.equal(rdr.isAAA, true);
  assert.equal(rdr.order, 110); // famous (60) + AAA (40) + Steam (10)
  const ror = items[1];
  assert.equal(ror.isAAA, false, "₹999 is below the ₹2499 AAA bar");
  assert.equal(ror.order, 10); // Steam only
  assert.equal(items[2].isAAA, true);
  assert.equal(normalizeSteamSpecials(null).length, 0);
});

test("Steam price parsing rejects bad feed values without ever creating NaN", () => {
  assert.equal(parseSteamFeedPrice(499900), 4999);
  assert.equal(parseSteamFeedPrice("499900"), 4999);
  assert.equal(parseSteamFeedPrice("1,249.75"), 1249.75);
  assert.equal(parseSteamFeedPrice("₹ 4,999"), 4999);
  assert.equal(Number.isNaN(parseSteamFeedPrice(undefined)), true);
  assert.equal(Number.isNaN(parseSteamFeedPrice("N/A")), true);

  const [item] = normalizeSteamSpecials({
    specials: {
      items: [{
        id: "987654",
        name: "Future Steam Game",
        discount_percent: 80,
        original_price: "N/A",
        discounted_price: "N/A"
      }]
    }
  });
  assert.equal(item.originalPrice, "");
  assert.equal(item.salePrice, "");
  assert.equal(item.needsPagePrice, true);
  assert.equal(/nan/i.test(JSON.stringify(item)), false);

  const [derived] = normalizeSteamSpecials({
    specials: {
      items: [{
        id: "112233",
        name: "Readable Full Price",
        discount_percent: 75,
        original_price: "499900",
        discounted_price: "not available"
      }]
    }
  });
  assert.equal(derived.originalPrice, "4999.00");
  assert.equal(derived.salePrice, "1249.75");
  assert.equal(derived.needsPagePrice, false);
});

test("Steam page-copy fallback reads both INR prices for any game", async () => {
  const [item] = normalizeSteamSpecials({
    specials: {
      items: [{
        id: "987654",
        name: "Future Steam Game",
        discount_percent: 75,
        original_price: "N/A",
        discounted_price: "N/A"
      }]
    }
  });
  const calls = [];
  const result = await repairSteamPrices([item], async (appId, country) => {
    calls.push([appId, country]);
    return country === "in"
      ? '<div class="discount_block"><div class="discount_original_price">₹ 4,999</div><div class="discount_final_price">₹ 1,249.75</div></div>'
      : null;
  });

  assert.deepEqual(calls, [["987654", "in"]]);
  assert.equal(result.repaired, 1);
  assert.equal(result.items[0].originalPrice, "4999.00");
  assert.equal(result.items[0].salePrice, "1249.75");
  assert.equal(result.items[0].priceCurrency, "INR");
  assert.equal(result.items[0].needsPagePrice, false);
});

test("Steam page-copy fallback tries US and drops a game when both prices remain unreadable", async () => {
  const [item] = normalizeSteamSpecials({
    specials: {
      items: [{
        id: "246810",
        name: "Another Future Game",
        discount_percent: 70,
        original_price: "N/A",
        discounted_price: "N/A"
      }]
    }
  });
  const calls = [];
  const result = await repairSteamPrices([item], async (appId, country) => {
    calls.push([appId, country]);
    if (country === "us") return '<div class="discount_block"><div class="discount_original_price">$59.99</div><div class="discount_final_price">$17.99</div></div>';
    return null;
  });
  assert.deepEqual(calls, [["246810", "in"], ["246810", "us"]]);
  assert.equal(result.repaired, 1);
  assert.equal(result.items[0].originalPrice, "59.99");
  assert.equal(result.items[0].salePrice, "17.99");
  assert.equal(result.items[0].priceCurrency, "USD");

  const dropped = await repairSteamPrices([item], async () => null);
  assert.equal(dropped.items.length, 0);
  assert.equal(dropped.repaired, 0);
});

test("Steam page parser supports newer paisa attributes and embedded prices", () => {
  assert.deepEqual(parsePagePrices('<div class="discount_block" data-price-final="499900" data-price-final="124975"></div>'), {
    original: 4999,
    sale: 1249.75
  });
  assert.deepEqual(parsePagePrices('{"price_overview":{"initial":499900,"final":124975}}'), {
    original: 4999,
    sale: 1249.75
  });
});

test("AAA price bar is currency-aware: $30+ or ₹2499+", () => {
  assert.equal(isAAAItem({ title: "Some Indie", originalPrice: "2498.00", priceCurrency: "INR" }), false);
  assert.equal(isAAAItem({ title: "Some Indie", originalPrice: "2499.00", priceCurrency: "INR" }), true);
  assert.equal(isAAAItem({ title: "Some Indie", originalPrice: "29.98" }), false);
  assert.equal(isAAAItem({ title: "Some Indie", originalPrice: "29.99" }), true);
});

// ---- Cross-source duplicate check (CheapShark deal + Steam special = ONE card) ----
test("same game from two sources collapses into one listing — best deal kept", () => {
  const merged = dedupeByTitle([
    { source: "cheapshark", sourceId: "521", title: "ELDEN RING", discountPercent: 60, url: "https://cheapshark.test/a", originalPrice: "59.99" },
    { source: "steam", sourceId: "steam-specials-1245620", title: "Elden  Ring!", discountPercent: 60, url: "https://store.steampowered.com/app/1245620/" },
    { source: "cheapshark", sourceId: "99", title: "Red Dead Redemption 2", discountPercent: 67, url: "https://cheapshark.test/b" },
    { source: "steam", sourceId: "steam-specials-1174180", title: "Red Dead Redemption 2", discountPercent: 60, url: "https://store.steampowered.com/app/1174180/" },
    { source: "cheapshark", sourceId: "7", title: "Only On CheapShark", discountPercent: 80, url: "https://cheapshark.test/c" }
  ]);

  assert.equal(merged.length, 3, "duplicates removed");
  const elden = merged.find((item) => /elden/i.test(item.title));
  assert.equal(elden.source, "steam", "equal discount → Steam's own feed wins");
  const rdr = merged.find((item) => /red dead/i.test(item.title));
  assert.equal(rdr.source, "cheapshark", "bigger discount wins regardless of source");
  assert.equal(rdr.discountPercent, 67);
  assert.ok(merged.some((item) => item.title === "Only On CheapShark"), "unique games untouched");
});

test("title keys ignore case, spacing and punctuation", () => {
  assert.equal(normalizeTitleKey("GTA V: Premium Edition!"), normalizeTitleKey("gta  v   premium… edition"));
  assert.notEqual(normalizeTitleKey("Halo"), normalizeTitleKey("Halo 2"));
});

// ---- Giveaways page = extras only; full games live on the Free Games page ----
test("full-game giveaways are stripped from the giveaways collection, loot kept", () => {
  const kept = stripAutomatedFullGamesFromGiveaways([
    { source: "gamerpower", giveawayType: "game", title: "Automated full game" },
    { source: "epic", giveawayType: "game", title: "Epic weekly" },
    { giveawayType: "game", title: "Legacy record without a source" },
    { source: "gamerpower", giveawayType: "in-game", title: "Loot pack" },
    { source: "gamerpower", giveawayType: "song-theme", title: "Soundtrack" },
    { source: "gamerpower", giveawayType: "other", title: "Mystery drop" },
    { source: "gamerpower", giveawayType: "game", title: "Editor-pinned game", manualOverride: true }
  ]);
  assert.deepEqual(kept.map((item) => item.title), [
    "Loot pack",
    "Soundtrack",
    "Mystery drop",
    "Editor-pinned game"
  ], "only automated full games are removed; loot + editor picks stay");
});

// ---- Always-free 60-day rule (launch-date based) ----
test("always-free: proven purely by the game's own launch date", () => {
  const now = Date.parse("2026-09-01T00:00:00Z");
  const day = 24 * 60 * 60 * 1000;
  const gated = applyLaunchGate([
    { sourceId: "old-launch", title: "Launched 90 days ago", releasedMs: now - 90 * day },
    { sourceId: "exactly-60", title: "Launched exactly 60 days ago", releasedMs: now - 60 * day },
    { sourceId: "new-launch", title: "Launched last week", releasedMs: now - 7 * day },
    { sourceId: "no-date", title: "No release date known", releasedMs: "" }
  ], now);

  const by = Object.fromEntries(gated.map((item) => [item.sourceId, item]));
  assert.equal(by["old-launch"].provenFree, true);
  assert.equal(by["exactly-60"].provenFree, true, "60 days is the bar");
  assert.equal(by["new-launch"].provenFree, false, "too recent — waits");
  assert.equal(by["no-date"].provenFree, false, "unknown launch — waits");
});

test("always-free: a game that stops being free is deleted by the merge", () => {
  const existing = [{ source: "cheapshark", sourceId: "gone", title: "Went Paid" }];
  assert.equal(mergeSource(existing, [], "cheapshark").length, 0, "dropped from the zero-price feed → removed");
});

/* ---------------------------------------------------------------------------
   Offers band + famous games (60–99% for everything, famous pins on top)
   --------------------------------------------------------------------------- */

test("offers band defaults: every discount from 60% to 99% is an offer", () => {
  assert.equal(CHEAPSHARK_MIN_DISCOUNT, 60);
  assert.equal(CHEAPSHARK_MAX_DISCOUNT, 99, "100% off is a free game, not an offer");
  assert.equal(FAMOUS_MIN_DISCOUNT, 25, "big franchises ride a lower floor");

  const stores = [
    { storeID: "1", storeName: "Steam", isActive: 1 },
    { storeID: "25", storeName: "Epic Games Store", isActive: 1 },
    { storeID: "15", storeName: "WinGameStore", isActive: 1 }
  ];
  const deal = (id, title, savings, storeID = "1") => ({
    dealID: id, gameID: id, storeID, title,
    normalPrice: "100", salePrice: String(100 - savings), savings: String(savings),
    dealRating: "8", lastChange: "1786500000"
  });
  const result = normalizeCheapSharkDeals([
    deal("ninety-nine", "Peak Discount Game", 99),
    deal("sixty", "Band Edge Game", 60),
    deal("fifty-nine", "Just Under The Band", 59),
    deal("free", "Actually Free Game", 100),
    deal("reseller", "Cheap Reseller Keys", 75, "15")
  ], stores);

  const titles = result.map((item) => item.title).sort();
  assert.deepEqual(titles, ["Band Edge Game", "Cheap Reseller Keys", "Peak Discount Game"],
    "everything inside 60–99% from every store stays; 100% and below-band go");
  assert.equal(result.find((item) => item.title === "Band Edge Game").discountPercent, 60,
    "the real discount is published, never rounded up to a fake 50 floor");
});

test("famous franchises are imported below the band and flagged popular", () => {
  const stores = [{ storeID: "1", storeName: "Steam", isActive: 1 }];
  const deal = (id, title, savings) => ({
    dealID: id, gameID: id, storeID: "1", title,
    normalPrice: "100", salePrice: String(100 - savings), savings: String(savings),
    dealRating: "8", lastChange: "1786500000"
  });
  const result = normalizeCheapSharkDeals([
    deal("ark", "ARK: Survival Ascended", 45),
    deal("no-name", "Obscure Puzzle Bundle", 45),
    deal("tiny", "Grand Theft Auto V", 10)
  ], stores);

  const byTitle = Object.fromEntries(result.map((item) => [item.title, item]));
  assert.ok(byTitle["ARK: Survival Ascended"], "a famous game at 45% still reaches Offers + Home");
  assert.equal(byTitle["ARK: Survival Ascended"].popular, true, "flagged so the site can pin it");
  assert.equal(byTitle["ARK: Survival Ascended"].discountPercent, 45);
  assert.equal(byTitle["Obscure Puzzle Bundle"], undefined, "an unknown game at 45% stays out");
  assert.equal(byTitle["Grand Theft Auto V"], undefined, "10% off is not a deal even for GTA");
});

test("trusted stores rank above the reseller tail", () => {
  assert.equal(isFamousTitle("Red Dead Redemption 2"), true);
  assert.equal(isFamousTitle("Cozy Garden Simulator"), false);
  assert.equal(famousRank({ title: "Elden Ring" }), 60);
  assert.equal(famousRank({ title: "Cozy Garden Simulator" }), 0);
  assert.ok(trustedStoreRank({ store: "Steam" }) > trustedStoreRank({ store: "WinGameStore" }));
  assert.ok(trustedStoreRank({ store: "Epic Games Store" }) > 0);
});

test("band walk pages through CheapShark and stops when deals leave the band", async () => {
  const calls = [];
  const page = (savings) => savings.map((value, index) => ({
    dealID: `deal-${value}-${index}`, title: `Game ${value}`, savings: String(value)
  }));
  const fetchImpl = async (url) => {
    calls.push(url);
    return { ok: true, json: async () => (calls.length === 1 ? page([95, 85, 75]) : page([70, 65, 55])) };
  };

  const deals = await fetchCheapSharkDealPages(10, { pageSize: 3, delayMs: 0, fetchImpl });
  assert.equal(calls.length, 2, "the third page is never requested — 55% is below the band");
  assert.match(calls[0], /pageNumber=0/);
  assert.match(calls[1], /pageNumber=1/);
  assert.equal(deals.length, 6);
});

test("band walk aborts when the very first page fails", async () => {
  const fetchImpl = async () => { throw new Error("offline"); };
  await assert.rejects(() => fetchCheapSharkDealPages(10, { delayMs: 0, fetchImpl }), /offline/,
    "a dead first page must fail the run instead of wiping offers.json");
});

test("famous-game lookups keep only real discounts on famous titles", async () => {
  assert.ok(POPULAR_DEAL_TITLES.includes("ark survival ascended"), "the watchlist covers the big franchises");
  const fetchImpl = async () => ({
    ok: true,
    json: async () => ([
      { dealID: "a1", title: "ARK: Survival Ascended", savings: "40" },
      { dealID: "a2", title: "Some Fuzzy Indie Match", savings: "80" },
      { dealID: "a3", title: "Red Dead Redemption 2", savings: "10" },
      { dealID: "a4", title: "Elden Ring", savings: "100" }
    ])
  });

  const deals = await fetchPopularWatchlistDeals(["ark"], { delayMs: 0, fetchImpl });
  assert.deepEqual(deals.map((deal) => deal.dealID), ["a1"],
    "famous + inside 25–99% only: no indie fuzzy matches, no 10% cuts, no 100%-off freebies");
});

test("famous-game lookups never break the sync when a lookup fails", async () => {
  const fetchImpl = async () => { throw new Error("rate limited"); };
  const deals = await fetchPopularWatchlistDeals(["ark", "gta"], { delayMs: 0, fetchImpl });
  assert.deepEqual(deals, [], "a failed lookup is skipped, the rest of the sync continues");
});
