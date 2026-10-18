import test from "node:test";
import assert from "node:assert/strict";

const files = {
  "free-games.json": {
    currencyConversion: {
      base: "USD",
      quote: "INR",
      rate: 95.35,
      date: "2026-08-13",
      source: "Frankfurter",
      sourceUrl: "https://frankfurter.dev/",
    },
    items: [
      {
        title: "Newest trusted",
        url: "https://www.gamerpower.com/open/a",
        platform: "PC, Epic Games Store",
        date: "2099-08-13",
        endDate: "2099-09-01",
      },
      {
        title: "Older trusted",
        url: "https://store.steampowered.com/app/1",
        platform: "PC",
        date: "2099-08-12",
      },
      {
        title: "Steam words are not metadata",
        url: "https://example.test/claim",
        platform: "PC",
        date: "2099-08-14",
      },
      {
        title: "Expired",
        url: "https://gog.com/game/a",
        store: "GOG",
        date: "2020-01-01",
        endDate: "2020-01-02",
      },
      { title: "Hidden", url: "https://gog.com/game/b", store: "GOG", hidden: true },
      { title: "Inactive", url: "https://gog.com/game/c", store: "GOG", active: false },
    ],
  },
  "offers.json": {
    items: [
      {
        title: "String discount",
        url: "https://example.test/one",
        discountPercent: "",
        discount: "75% OFF",
        date: "2099-01-01",
      },
      {
        title: "Numeric discount",
        url: "https://example.test/two",
        discountPercent: 60,
        date: "2099-01-02",
      },
    ],
  },
  "giveaways.json": {
    items: [
      {
        title: "Mystery drop",
        url: "https://example.test/g3",
        source: "gamerpower",
        giveawayType: "other",
        date: "2099-08-10",
      },
      {
        title: "Full game drop",
        url: "https://example.test/g0",
        source: "gamerpower",
        giveawayType: "game",
        date: "2099-08-01",
      },
      {
        title: "Skin pack drop",
        url: "https://example.test/g1",
        source: "gamerpower",
        giveawayType: "in-game",
        date: "2099-08-13",
        endDate: "2099-08-20T00:00:00Z",
      },
      {
        title: "Theme song drop",
        url: "https://example.test/g2",
        source: "gamerpower",
        giveawayType: "song-theme",
        date: "2099-08-12",
      },
      {
        title: "Expired giveaway",
        url: "https://example.test/g4",
        source: "gamerpower",
        giveawayType: "game",
        date: "2020-01-01",
        endDate: "2020-02-01",
      },
    ],
  },
};

globalThis.window = {
  location: { href: "https://example.test/index.html" },
  SGUContent: { get: async (file) => files[file] || { items: [] } },
  dispatchEvent() {},
};
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
await import(`../games.js?test=${Date.now()}`);
await window.GamesUtils.ready;

test("public listing validity filters hidden, inactive, and expired records", () => {
  assert.deepEqual(
    window.GamesUtils.byType("free").map((item) => item.title),
    ["Newest trusted", "Older trusted", "Steam words are not metadata"]
  );
});

test("trusted storefront normalization never reads listing titles", () => {
  const titleOnly = files["free-games.json"].items[2];
  assert.equal(window.GamesUtils.normalizeStore(titleOnly), "PC");
  assert.equal(window.GamesUtils.isTrustedStore(titleOnly), false);
  assert.equal(
    window.GamesUtils.normalizeStore({ url: "https://store.epicgames.com/en-US/p/example" }),
    "Epic Games Store"
  );
  assert.equal(window.GamesUtils.normalizeStore({ sourceStore: "Uplay" }), "Ubisoft Connect");
});

test("homepage selection is newest-first, trusted-only, and limited", () => {
  assert.deepEqual(
    window.GamesUtils.trustedHomepage("free", 2).map((item) => item.title),
    ["Newest trusted", "Older trusted"]
  );
});

test("homepage offers promote only famous games under ₹500 with heavy discounts", () => {
  const deals = [
    {
      title: "Unknown Indie",
      priceCurrency: "INR",
      originalPrice: "1000.00",
      salePrice: "100.00",
      discountPercent: 90,
      url: "https://example.test/indie",
    },
    {
      title: "Red Dead Redemption 2",
      priceCurrency: "INR",
      originalPrice: "4999.00",
      salePrice: "390.00",
      discountPercent: 75,
      url: "https://example.test/rdr2",
    },
    {
      title: "ELDEN RING",
      priceCurrency: "INR",
      originalPrice: "3999.00",
      salePrice: "501.00",
      discountPercent: 90,
      url: "https://example.test/elden",
    },
    {
      title: "Hades",
      priceCurrency: "INR",
      originalPrice: "2499.00",
      salePrice: "500.00",
      discountPercent: 59,
      url: "https://example.test/hades",
    },
  ];
  assert.equal(window.GamesUtils.isPopularGame(deals[0]), false);
  assert.equal(window.GamesUtils.isPopularGame(deals[1]), true);
  assert.deepEqual(
    window.GamesUtils.popularBudgetDeals(deals).map((item) => item.title),
    ["Red Dead Redemption 2", "Hades"]
  );
});

test("Steam search cards upgrade tiny capsules to official header art and keep other sources intact", () => {
  assert.equal(
    window.GamesUtils.listingImageUrl({
      source: "steam-search",
      sourceId: "1465260",
      image:
        "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1465260/capsule_231x87.jpg",
    }),
    "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1465260/header.jpg"
  );
  assert.equal(
    window.GamesUtils.listingImageUrl({
      source: "epic",
      image: "https://cdn.example.test/game-wide.jpg",
    }),
    "https://cdn.example.test/game-wide.jpg"
  );
});

test("soundtracks and sound-effect packs stay out of game picks and have their own product classification", () => {
  const sfx = { title: "Cyberpunk SFX", popular: true, type: "offer" };
  const soundtrack = { title: "Outward OST", popular: false, type: "offer" };
  assert.equal(window.GamesUtils.isAudioProduct(sfx), true);
  assert.equal(window.GamesUtils.isAudioProduct(soundtrack), true);
  assert.equal(window.GamesUtils.isPopularGame(sfx), false);
  assert.equal(window.GamesUtils.isAudioProduct({ title: "Red Dead Redemption 2" }), false);
});

test("homepageOffers puts a popular budget deal before normal offers", () => {
  const regular = {
    title: "Normal Offer",
    priceCurrency: "INR",
    originalPrice: "1000.00",
    salePrice: "700.00",
    discountPercent: 30,
    url: "https://example.test/normal",
    store: "Steam",
  };
  const featured = {
    title: "Sons Of The Forest",
    priceCurrency: "INR",
    originalPrice: "1300.00",
    salePrice: "390.00",
    discountPercent: 70,
    url: "https://example.test/sons",
    store: "Steam",
  };
  const originalData = window.GAMES_DATA;
  try {
    window.GAMES_DATA = [
      { ...regular, type: "offer", date: "2099-08-14", active: true },
      { ...featured, type: "offer", date: "2099-08-01", active: true },
    ];
    assert.equal(window.GamesUtils.homepageOffers(2)[0].title, "Sons Of The Forest");
  } finally {
    window.GAMES_DATA = originalData;
  }
});

test("highest-discount sorting falls back to the display label", () => {
  const sorted = window.GamesUtils.sortItems(window.GamesUtils.byType("offer"), "discount");
  assert.deepEqual(
    sorted.map((item) => item.title),
    ["String discount", "Numeric discount"]
  );
});

test("public dates use English (India) and Asia/Kolkata", () => {
  assert.equal(window.GamesUtils.formatDate("2026-08-13T20:00:00Z"), "14 Aug 2026");
});

test("USD prices are converted to rupees for display (Steam India ₹ passes through)", () => {
  const item = { priceCurrency: "USD", originalPrice: "59.99", salePrice: "11.99" };
  const approximate = window.GamesUtils.approximateInr(item);
  assert.equal(Math.round(approximate.originalAmount), 5720); // 59.99 × 95.35
  assert.equal(Math.round(approximate.saleAmount), 1143); // 11.99 × 95.35
  assert.equal(approximate.date, "2026-08-13");

  const freeValue = window.GamesUtils.approximateInr({
    priceCurrency: "USD",
    discount: "Worth $24.99",
  });
  assert.equal(Math.round(freeValue.originalAmount), 2383);

  // Real ₹ items (Steam India) are never converted — exact as posted.
  assert.equal(
    window.GamesUtils.approximateInr({ priceCurrency: "INR", salePrice: "1599.00" }),
    null
  );
});

test("invalid price text is hidden instead of rendered as NaN", () => {
  assert.equal(window.GamesUtils.formatMoney("NaN", "INR"), "");
  assert.equal(window.GamesUtils.formatMoney("NaN", ""), "");
  assert.equal(window.GamesUtils.formatMoney("N/A", "USD"), "");
});

test("INR conversion is omitted for unsupported or invalid source currencies", () => {
  assert.equal(window.GamesUtils.formatMoney("€10.00", ""), "€10.00");
  assert.equal(window.GamesUtils.formatMoney("10.00", ""), "10.00");
  assert.equal(
    window.GamesUtils.approximateInr({ priceCurrency: "EUR", salePrice: "10.00" }),
    null
  );
  assert.equal(window.GamesUtils.approximateInr({ salePrice: "10.00" }), null);
  window.GamesUtils.setCurrencyConversion({
    base: "USD",
    quote: "INR",
    rate: 0,
    date: "2026-08-13",
  });
  assert.equal(
    window.GamesUtils.approximateInr({ priceCurrency: "USD", salePrice: "10.00" }),
    null
  );
});

test("giveaways.json loads as its own listing type with classified chips", () => {
  assert.deepEqual(
    window.GamesUtils.byType("giveaway").map((item) => item.title),
    ["Mystery drop", "Full game drop", "Skin pack drop", "Theme song drop"]
  );
  const giveaway = window.GamesUtils.byType("giveaway").find(
    (item) => item.title === "Skin pack drop"
  );
  assert.equal(window.GamesUtils.giveawayTypeOf(giveaway), "in-game");
  assert.equal(window.GamesUtils.giveawayTypeLabel(giveaway), "In-game");
  assert.equal(window.GamesUtils.giveawayTypeLabel({ title: "Unknown thing" }), "Other");
});

test("relative end dates read gamer-style and mark ended giveaways", () => {
  const now = new Date("2099-08-15T10:00:00Z").getTime();
  assert.equal(
    window.GamesUtils.endsInText({ endDate: "2099-08-17T10:00:00Z" }, now),
    "2 days left"
  );
  assert.equal(
    window.GamesUtils.endsInText({ endDate: "2099-08-16T10:00:00Z" }, now),
    "1 day left"
  );
  assert.equal(window.GamesUtils.endsInText({ endDate: "2099-08-15T12:30:00Z" }, now), "3 hr left");
  assert.equal(window.GamesUtils.endsInText({ endDate: "2099-08-15T09:00:00Z" }, now), "expired");
  assert.equal(window.GamesUtils.endsInText({ endDate: "" }, now), "");
});

test("expiring-soon and store sorting work alongside the classic orders", () => {
  const giveaways = window.GamesUtils.byType("giveaway");
  const soonest = window.GamesUtils.sortByExpiring(giveaways)[0];
  assert.equal(soonest.endDate, "2099-08-20T00:00:00Z");
  const byStore = window.GamesUtils.sortByStore(giveaways).map((item) =>
    window.GamesUtils.normalizeStore(item)
  );
  assert.deepEqual(
    byStore,
    [...byStore].sort((a, b) => a.localeCompare(b))
  );
});

test("store chip list is ordered by the trusted starter set", () => {
  const stores = window.GamesUtils.allStores(
    window.GamesUtils.byType("free").concat(window.GamesUtils.byType("giveaway"))
  );
  assert.deepEqual(stores, ["Epic Games Store", "Steam", "Gaming offer", "PC"]);
});

test("games-first sorting puts full games above in-game, songs and other", () => {
  const sorted = window.GamesUtils.sortByGamesFirst(window.GamesUtils.byType("giveaway")).map(
    (item) => item.title
  );
  assert.deepEqual(sorted, ["Full game drop", "Skin pack drop", "Theme song drop", "Mystery drop"]);
  // And it is wired into sortItems for the dropdown.
  assert.deepEqual(
    window.GamesUtils.sortItems(window.GamesUtils.byType("giveaway"), "games")[0].title,
    "Full game drop"
  );
});

test("urgent flag fires for drops ending within 48 hours", () => {
  const now = new Date("2099-08-15T10:00:00Z").getTime();
  assert.equal(window.GamesUtils.endsInUrgent({ endDate: "2099-08-16T10:00:00Z" }, now), true);
  assert.equal(window.GamesUtils.endsInUrgent({ endDate: "2099-08-25T10:00:00Z" }, now), false);
  assert.equal(window.GamesUtils.endsInUrgent({ endDate: "" }, now), false);
});

test("store app deep links: Steam, Epic and GOG map to their desktop apps", () => {
  assert.equal(
    window.GamesUtils.storeAppUrl({
      url: "https://store.steampowered.com/app/570/Dota_2/",
      store: "Steam",
    }),
    "steam://openurl/https://store.steampowered.com/app/570/Dota_2/"
  );
  assert.equal(
    window.GamesUtils.storeAppUrl({
      url: "https://store.epicgames.com/en-US/p/rival-stars-horse-racing-dd09de",
      store: "Epic Games Store",
    }),
    "com.epicgames.launcher://store/en-US/p/rival-stars-horse-racing-dd09de"
  );
  assert.equal(
    window.GamesUtils.storeAppUrl({ url: "https://www.gog.com/game/witcher_3", store: "GOG" }),
    "goggalaxy://openUrl/https://www.gog.com/game/witcher_3"
  );
  assert.equal(
    window.GamesUtils.storeAppUrl({ url: "https://www.amazon.ae/dp/B086ZSLPN1", store: "Amazon" }),
    ""
  );
  assert.equal(window.GamesUtils.storeAppUrl({ url: "" }), "");
});

test("friendlyDescription strips source boilerplate like a friend retelling it", () => {
  const item = {
    title: "Rival Stars Horse Racing (Epic Games) Giveaway",
    description:
      "Ever wished you could get a horse? Well, you can grab Rival Stars Horse Racing: Desktop Edition for free on the Epic Games Store instead! Rival Stars Horse Racing: Desktop Edition is a 3d relaxing Horse racing game with a breeding system and several gameplay modes.",
    store: "Epic Games Store",
    type: "free",
  };
  const text = window.GamesUtils.friendlyDescription(item);
  assert.ok(!/ever wished|well, you can grab/i.test(text), "boilerplate removed");
  assert.ok(/relaxing Horse racing game/i.test(text), "real game info kept");
  assert.ok(text.length <= 160, "kept short");

  // CheapShark discount boilerplate is dropped too, and empties get a warm fallback.
  assert.equal(
    window.GamesUtils.friendlyDescription({
      description: "NoRush is currently 0% off at Epic Games Store.",
      store: "Epic Games Store",
      type: "free",
    }),
    "Check Epic Games Store for the claim details and availability."
  );
});

// ---- Trending tracker (localStorage click counts powering the homepage tiles) ----
globalThis.localStorage = {
  __store: new Map(),
  getItem(key) {
    return this.__store.has(key) ? this.__store.get(key) : null;
  },
  setItem(key, value) {
    this.__store.set(key, String(value));
  },
  removeItem(key) {
    this.__store.delete(key);
  },
};

test("trending tracker counts clicks and respects the 24h window", () => {
  window.GamesUtils.trackClick("listings", "deal-a");
  const raw = JSON.parse(localStorage.getItem("sgu-trends-v1"));
  raw.listings["deal-a"].push(Date.now() - 3 * 24 * 60 * 60 * 1000); // a 3-day-old tap
  localStorage.setItem("sgu-trends-v1", JSON.stringify(raw));

  const day = 24 * 60 * 60 * 1000;
  assert.equal(
    window.GamesUtils.clickCount("listings", "deal-a", day),
    1,
    "old tap falls outside the window"
  );
  assert.equal(window.GamesUtils.clickCount("listings", "deal-a"), 2, "all-time keeps both");

  const top = window.GamesUtils.mostClicked(
    [
      { id: "deal-a", title: "A" },
      { id: "deal-b", title: "B" },
    ],
    day
  );
  assert.equal(top.title, "A");
  assert.equal(
    window.GamesUtils.mostClicked([{ id: "never-tapped" }], day),
    null,
    "no clicks → null fallback"
  );
});

test("most-watched videos key on sourceId and need at least one watch", () => {
  window.GamesUtils.trackClick("videos", "abc12345678");
  window.GamesUtils.trackClick("videos", "abc12345678");

  const top = window.GamesUtils.mostWatched([
    { sourceId: "abc12345678", title: "Short A" },
    { sourceId: "def45678901", title: "Short B" },
  ]);
  assert.equal(top.title, "Short A");
  assert.equal(window.GamesUtils.mostWatched([{ sourceId: "untapped" }]), null);
});

test("offers hide retained old sub-50 cards and 100% cards without deleting editorial data", () => {
  const previous = window.GAMES_DATA;
  try {
    window.GAMES_DATA = [25, 49, 50, 99, 100].map((discountPercent) => ({
      type: "offer",
      title: "Cyberpunk 2077",
      discountPercent,
      url: "https://example.test/",
      manualOverride: true,
    }));
    assert.deepEqual(
      window.GamesUtils.byType("offer").map((item) => item.discountPercent),
      [50, 99]
    );
    assert.equal(window.GAMES_DATA.length, 5);
  } finally {
    window.GAMES_DATA = previous;
  }
});

test("Best first ranks trusted stores, then fame, then discount instead of stale order/date values", () => {
  const rows = [
    {
      title: "New indie",
      type: "offer",
      store: "Steam",
      discountPercent: 99,
      order: 9999,
      date: "2099-01-01",
    },
    {
      title: "Cyberpunk 2077",
      type: "offer",
      store: "Steam",
      discountPercent: 50,
      order: 999,
      date: "2099-01-01",
    },
    {
      title: "Red Dead Redemption 2",
      type: "offer",
      store: "Steam",
      discountPercent: 75,
      order: 0,
      date: "2026-01-01",
    },
    { title: "ELDEN RING", type: "offer", store: "Other shop", discountPercent: 90, order: 9999 },
    { title: "Another indie", type: "offer", store: "GOG", discountPercent: 60, order: 9999 },
  ];
  assert.deepEqual(
    window.GamesUtils.sortItems(rows, "priority").map((row) => row.title),
    ["Red Dead Redemption 2", "Cyberpunk 2077", "New indie", "Another indie", "ELDEN RING"]
  );
  assert.equal(
    window.GamesUtils.sortItems(rows, "discount")[0].title,
    "New indie",
    "explicit highest-discount choice remains available"
  );
  const previous = window.GAMES_DATA;
  try {
    window.GAMES_DATA = rows.map((row) => ({ ...row, url: "https://example.test/" }));
    assert.deepEqual(
      window.GamesUtils.homepageOffers(5).map((row) => row.title),
      window.GamesUtils.sortItems(rows, "priority").map((row) => row.title)
    );
  } finally {
    window.GAMES_DATA = previous;
  }
});

test("automated descriptions do not promise that free-to-play services will be free forever", () => {
  assert.doesNotMatch(
    window.GamesUtils.friendlyDescription({
      type: "f2p",
      description: "Game is free forever. There is no expiry.",
    }),
    /free forever|no expiry/i
  );
  assert.match(
    window.GamesUtils.friendlyDescription({
      type: "f2p",
      description: "An editor note.",
      manualOverride: true,
    }),
    /editor note/
  );
});

test("mixed-type priority sorting is independent of input order and retains non-offer slots", () => {
  const a = {
    title: "Trusted offer",
    type: "offer",
    store: "Steam",
    discountPercent: 75,
    order: 0,
  };
  const b = { title: "Free game", type: "free", order: 50 };
  const c = {
    title: "Other offer",
    type: "offer",
    store: "Other shop",
    discountPercent: 90,
    order: 100,
  };
  for (const rows of [
    [a, b, c],
    [a, c, b],
    [b, a, c],
    [b, c, a],
    [c, a, b],
    [c, b, a],
  ]) {
    const original = [...rows];
    assert.deepEqual(window.GamesUtils.sortItems(rows, "priority"), [a, b, c]);
    assert.deepEqual(rows, original, "sorting must not mutate saved data");
  }
});

test("supported-source release holds deferred deals out of public lists without deleting records", () => {
  const previous = window.GAMES_DATA;
  try {
    for (const type of ["offer", "free", "f2p", "giveaway"]) {
      window.GAMES_DATA = [
        "cheapshark",
        "cheapshark-free",
        "epic-paid-direct",
        "steam-search",
        "epic",
        "gog",
        "manual",
      ].map((source) => ({
        source,
        type,
        title: source,
        url: "https://example.test/",
        discountPercent: 75,
        manualOverride: true,
      }));
      assert.deepEqual(
        window.GamesUtils.byType(type).map((item) => item.source),
        ["steam-search", "epic", "gog", "manual"]
      );
      assert.equal(window.GAMES_DATA.length, 7);
    }
  } finally {
    window.GAMES_DATA = previous;
  }
});
