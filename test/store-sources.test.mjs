import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  paginate,
  fetchCheapSharkPages,
  fetchSteamSearch,
  parseSteamSearch,
  steamSearchListings,
  normalizeSteamFree,
  parseSteamFreeWeekend,
  parseGogPage,
  normalizeGog,
  eligibleOffer,
  endDate,
} from "../scripts/store-sources.mjs";
import {
  mergeRefresh,
  dedupeByTitle,
  normalizeCheapSharkDeals,
  normalizeSteamSpecials,
  normalizeEpicFreeGames,
} from "../scripts/update-gamerpower.mjs";
const fixtures = JSON.parse(
  await readFile(new URL("fixtures/store-catalogues.json", import.meta.url))
);
const now = Date.parse("2099-09-12T00:00:00Z");
const response = (data) => ({ ok: true, json: async () => data });

test("CheapShark walks real pageNumber parameters, honours pageSize and stops below the band", async () => {
  const urls = [];
  const result = await fetchCheapSharkPages({
    pageSize: 2,
    delayMs: 0,
    fetchImpl: async (url) => {
      urls.push(new URL(url));
      return response(
        urls.length === 1
          ? [
              { dealID: "a", savings: 90 },
              { dealID: "b", savings: 80 },
            ]
          : [{ dealID: "c", savings: 50 }]
      );
    },
  });
  assert.equal(result.complete, true);
  assert.equal(result.items.length, 3);
  assert.deepEqual(
    urls.map((u) => u.searchParams.get("pageNumber")),
    ["0", "1"]
  );
  assert.ok(
    urls.every((u) => u.searchParams.get("pageSize") === "2" && !u.searchParams.has("page"))
  );
});

test("failed, malformed and repeated pages report partial data rather than empty success", async () => {
  let calls = 0;
  const result = await fetchCheapSharkPages({
    pageSize: 1,
    delayMs: 0,
    fetchImpl: async () => {
      if (++calls > 1) throw new Error("offline");
      return response([{ dealID: "a", savings: 80 }]);
    },
  });
  assert.equal(result.complete, false);
  assert.equal(result.items.length, 1);
  const repeated = await fetchCheapSharkPages({
    pageSize: 1,
    delayMs: 0,
    fetchImpl: async () => response([{ dealID: "a", savings: 80 }]),
  });
  assert.match(repeated.error, /repeated/);
  const malformed = await fetchCheapSharkPages({
    delayMs: 0,
    fetchImpl: async () => response({ error: true }),
  });
  assert.equal(malformed.complete, false);
});

test("Steam pagination handles servers that clamp the requested page size", async () => {
  const starts = [];
  const result = await paginate({
    url: "https://example.test/",
    offset: true,
    pageSize: 100,
    delayMs: 0,
    parse: (x) => x,
    fetchImpl: async (url) => {
      const start = Number(new URL(url).searchParams.get("start"));
      starts.push(start);
      return response({ items: [{ id: start + 1 }, { id: start + 2 }], total: 6 });
    },
  });
  assert.deepEqual(starts, [0, 2, 4]);
  assert.equal(result.items.length, 6);
  assert.equal(result.complete, true);
});

test("Steam search preserves INR, 50% deals and free-to-keep separately", () => {
  const parsed = parseSteamSearch(fixtures.steam, now);
  const result = steamSearchListings(parsed.items, now);
  assert.equal(result.offers[0].title, "Cyberpunk 2077");
  assert.equal(result.offers[0].salePrice, "1749.00");
  assert.equal(result.offers[0].priceCurrency, "INR");
  assert.deepEqual(
    result.free.map((x) => x.title),
    ["A & B"]
  );
  assert.equal(result.free[0].accessKind, "free-to-keep");
  assert.equal(result.free[0].endDate, "", "no invented deadline");
  assert.throws(() => parseSteamSearch({ results_html: "<div>new markup</div>", total_count: 2 }));
});

test("100% off is not a paid offer; permanent F2P and trials are not conflated", () => {
  const payload = {
    specials: {
      items: [
        {
          id: 1,
          name: "Keep Me",
          original_price: 99900,
          final_price: 0,
          discount_percent: 100,
          discount_expiration: now / 1000 + 3600,
        },
        {
          id: 2,
          name: "Trial",
          original_price: 99900,
          final_price: 49900,
          discount_percent: 50,
          is_free_weekend: true,
          discount_expiration: now / 1000 + 3600,
        },
        { id: 3, name: "Permanent", original_price: 0, final_price: 0, discount_percent: 0 },
        {
          id: 4,
          name: "Expired",
          original_price: 99900,
          final_price: 0,
          discount_percent: 100,
          discount_expiration: now / 1000,
        },
      ],
    },
  };
  assert.deepEqual(
    normalizeSteamSpecials(payload).map((item) => item.title),
    ["Trial"]
  );
  const free = normalizeSteamFree(payload, now);
  assert.deepEqual(
    free.map((x) => x.accessKind),
    ["free-to-keep", "free-weekend"]
  );
  assert.ok(free.every((x) => x.endDate));
  assert.equal(eligibleOffer("Random", 59.9), true);
  assert.equal(eligibleOffer("Cyberpunk 2077", 25), false);
  assert.equal(eligibleOffer("Cyberpunk 2077", 100), false);
});

test("Steam free-weekend deadline must come from the explicitly free purchase block", () => {
  const candidate = {
    sourceId: "123",
    title: "Test Game",
    url: "https://store.steampowered.com/app/123/",
  };
  const trial = parseSteamFreeWeekend(fixtures.steamWeekend, candidate, Date.parse("2099-01-01"));
  assert.equal(trial.accessKind, "free-weekend");
  assert.equal(trial.endDate, endDate(4093194600));
  assert.equal(
    parseSteamFreeWeekend(
      '<meta content="Free Weekend"><div class="game_area_purchase_game"><p data-timestamp="4100000000">Buy now! Discount ends soon</p></div>',
      candidate
    ),
    null
  );
  assert.equal(
    parseSteamFreeWeekend(fixtures.steamWeekend, candidate, Date.parse("2101-01-01")),
    null
  );
});

test("GOG actual money-object shape preserves source currency and separates free claims", () => {
  const parsed = parseGogPage(fixtures.gog);
  assert.equal(parsed.total, 4);
  const { offers, free } = normalizeGog(parsed.items, now);
  assert.equal(offers.length, 1);
  assert.equal(offers[0].salePrice, "4.99");
  assert.equal(offers[0].priceCurrency, "USD");
  assert.equal(free.length, 1);
  assert.equal(free[0].endDate, "2099-09-15T17:30:00.000Z");
  assert.throws(() => parseGogPage({ message: "rate limited" }));
});

test("partial refresh retains unseen records without refreshing their verification time", () => {
  const old = [
    { source: "gog", sourceId: "a", title: "A", lastVerified: "2026-01-01" },
    { source: "gog", sourceId: "b", title: "B", manualOverride: true },
    { source: "epic", sourceId: "c", title: "C" },
  ];
  const partial = mergeRefresh(old, { items: [], complete: false }, "gog", now);
  assert.equal(partial.length, 3);
  assert.equal(partial.find((x) => x.title === "A").lastVerified, "2026-01-01");
  const empty = mergeRefresh(old, { items: [], complete: true }, "gog", now);
  assert.deepEqual(empty.map((x) => x.title).sort(), ["B", "C"]);
  assert.deepEqual(mergeRefresh(old, null, "gog"), old);
});

test("dedupe retains other stores, different access types and editor overrides", () => {
  const rows = [
    { title: "Same Game", store: "Steam", source: "steam", discountPercent: 80 },
    { title: "Same Game", store: "Steam", source: "cheapshark", discountPercent: 60 },
    { title: "Same Game", store: "GOG", source: "gog", discountPercent: 80 },
    { title: "Same Game", store: "Steam", accessKind: "free-weekend" },
    { title: "Same Game", store: "Steam", accessKind: "free-to-keep" },
  ];
  assert.equal(dedupeByTitle(rows).length, 4);
  assert.equal(
    dedupeByTitle([
      { ...rows[0], manualOverride: true },
      { ...rows[1], discountPercent: 90 },
    ])[0].manualOverride,
    true
  );
});

test("thousands of eligible offers are no longer truncated to 30 or 50", () => {
  const deals = Array.from({ length: 1200 }, (_, i) => ({
    dealID: String(i + 1),
    gameID: String(i + 1),
    title: `Game ${i}`,
    storeID: "1",
    normalPrice: "10",
    salePrice: "2",
    savings: "80",
  }));
  assert.equal(
    normalizeCheapSharkDeals(deals, [{ storeID: "1", storeName: "Steam", isActive: 1 }]).length,
    1200
  );
});

test("malformed GOG prices never become a fake zero-price giveaway", () => {
  const product = {
    ...fixtures.gog.products[0],
    price: {
      baseMoney: { amount: "9.99", currency: "USD" },
      finalMoney: { amount: "N/A", currency: "USD" },
    },
  };
  assert.deepEqual(normalizeGog([product]), { offers: [], free: [] });
});

test("Epic handles later promotion windows and catalogue mapping links without losing INR", () => {
  const offer = {
    startDate: "2099-09-10",
    endDate: "2099-09-15",
    discountSetting: { discountPercentage: 0 },
  };
  const element = {
    id: "gift",
    title: "Gift",
    catalogNs: { mappings: [{ pageType: "productHome", pageSlug: "gift" }] },
    promotions: {
      promotionalOffers: [{ promotionalOffers: [{ ...offer, endDate: "2099-09-01" }, offer] }],
    },
    price: { totalPrice: { originalPrice: 199900, discountPrice: 0, currencyCode: "INR" } },
  };
  const result = normalizeEpicFreeGames(
    { data: { Catalog: { searchStore: { elements: [element] } } } },
    { now }
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].originalPrice, "1999.00");
  assert.equal(result[0].priceCurrency, "INR");
  assert.equal(result[0].url, "https://store.epicgames.com/en-US/p/gift");
  assert.equal(result[0].accessKind, "free-to-keep");
});

test("CheapShark stops at its advertised last page even when that page is full", async () => {
  const requested = [];
  const result = await fetchCheapSharkPages({
    pageSize: 2,
    delayMs: 0,
    fetchImpl: async (url) => {
      const page = Number(new URL(url).searchParams.get("pageNumber"));
      requested.push(page);
      assert.ok(page <= 1, "must not request the out-of-range page that returns 400");
      return {
        ...response([
          { dealID: `${page}-a`, savings: 90 },
          { dealID: `${page}-b`, savings: 80 },
        ]),
        headers: { get: (name) => (name === "x-total-page-count" ? "1" : null) },
      };
    },
  });
  assert.deepEqual(requested, [0, 1]);
  assert.equal(result.complete, true);
  assert.equal(result.items.length, 4);
  assert.equal(result.lastPage, 1);
});

test("CheapShark malformed page limits cannot produce a false complete result", async () => {
  const result = await fetchCheapSharkPages({
    delayMs: 0,
    fetchImpl: async () => ({ ...response([]), headers: { get: () => "-1" } }),
  });
  assert.equal(result.complete, false);
  assert.match(result.error, /Invalid CheapShark page boundary/);
});

test("advertised page boundaries survive server-clamped page sizes", async () => {
  const result = await fetchCheapSharkPages({
    pageSize: 60,
    delayMs: 0,
    fetchImpl: async (url) => {
      const page = Number(new URL(url).searchParams.get("pageNumber"));
      return { ...response([{ dealID: String(page), savings: 80 }]), headers: { get: () => "2" } };
    },
  });
  assert.equal(result.complete, true);
  assert.equal(result.pagesFetched, 3);
  assert.equal(result.count, undefined);
  assert.equal(result.items.length, 3);
});

test("Steam parsing does not mistake HTTP headers for its date argument", async () => {
  const result = await fetchSteamSearch({
    delayMs: 0,
    fetchImpl: async () => ({
      ...response(fixtures.steam),
      headers: new Headers({ "content-type": "application/json" }),
    }),
  });
  assert.equal(result.complete, true);
  assert.ok(result.items.some((item) => item.title === "Cyberpunk 2077"));
  assert.ok(Number.isFinite(Date.parse(result.items[0].date)));
});
