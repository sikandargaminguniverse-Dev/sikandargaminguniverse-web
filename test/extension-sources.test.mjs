import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEpic,
  parseSteamHtml,
  normalizeGog,
  normalizeGamerPower,
  collectFreeGames,
  finaliseItems,
  safeStoreUrl,
  safeImageUrl,
  dedupeKey,
  parseMoney,
  toIsoDate,
  timeLeftLabel,
  DEFAULT_SETTINGS,
} from "../extension/lib/sources.js";

/* Cover for the extension's store normalisers. Fixtures mirror the real
   response shapes; the goal is that a schema shift yields fewer rows rather
   than a broken popup or a dangerous link. */

const epicPayload = {
  data: {
    Catalog: {
      searchStore: {
        elements: [
          {
            id: "abc123",
            title: "PlateUp!",
            productSlug: "plateup-a99631",
            keyImages: [{ type: "OfferImageTall", url: "https://cdn1.epicgames.com/a/tall.png" }],
            price: { totalPrice: { originalPrice: 1299, fmtPrice: { originalPrice: "₹1299" } } },
            promotions: {
              promotionalOffers: [
                {
                  promotionalOffers: [
                    {
                      startDate: "2026-12-18T16:00:00.000Z",
                      endDate: "2026-12-19T16:00:00.000Z",
                      discountSetting: { discountPercentage: 0 },
                    },
                  ],
                },
              ],
            },
          },
          {
            id: "paid1",
            title: "Half Price Game",
            productSlug: "half-price",
            price: { totalPrice: { originalPrice: 999, fmtPrice: { originalPrice: "₹999" } } },
            promotions: {
              promotionalOffers: [
                {
                  promotionalOffers: [
                    {
                      endDate: "2026-12-30T16:00:00.000Z",
                      discountSetting: { discountPercentage: 50 },
                    },
                  ],
                },
              ],
            },
          },
          { id: "nopromo", title: "Not on promotion" },
        ],
      },
    },
  },
};

test("Epic: only 0% promotions become free drops, with a real store link", () => {
  const items = normalizeEpic(epicPayload);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "PlateUp!");
  assert.equal(items[0].kind, "keep");
  assert.equal(items[0].url, "https://store.epicgames.com/en-US/p/plateup-a99631");
  assert.equal(items[0].endsAt, "2026-12-19T16:00:00.000Z");
  assert.equal(items[0].worth, "₹1299");
  assert.equal(items[0].image, "https://cdn1.epicgames.com/a/tall.png");
});

const steamHtml = `
<a href="https://store.steampowered.com/app/1/?snr=1" data-ds-appid="1" data-ds-itemkey="App_1" data-discount="100">
  <div class="col search_name"><span class="title">Vampire Party</span></div>
  <div class="col search_price_discount_combined"><span class="discount_original_price">₹199</span></div>
</a>
<a href="https://store.steampowered.com/app/2/" data-ds-appid="2" data-discount="75">
  <span class="title">Just Cheap</span>
</a>
<a href="https://store.steampowered.com/app/3/" data-ds-appid="3" data-discount="100">
  <span class="title">Tom &amp; Jerry&#39;s Party</span>
</a>`;

test("Steam: only 100%-off specials are listed, entities decoded", () => {
  const items = parseSteamHtml(steamHtml);
  assert.deepEqual(
    items.map((item) => item.title),
    ["Vampire Party", "Tom & Jerry's Party"]
  );
  assert.equal(items[0].url, "https://store.steampowered.com/app/1/");
  assert.equal(items[0].worth, "₹199");
  assert.ok(items[0].image.includes("/apps/1/header.jpg"));
});

test("GOG: the free filter still returns paid games, so only $0 rows survive", () => {
  const items = normalizeGog({
    products: [
      {
        id: "1",
        title: "Gwenty Cards",
        url: "/en/game/gwenty",
        image: "//images.gog.com/x.png",
        price: { amount: "9.99", finalAmount: "0.00", isDiscounted: true },
        isGame: true,
      },
      {
        id: "2",
        title: "Still Paid",
        url: "/en/game/paid",
        price: { amount: "5.99", finalAmount: "2.99" },
      },
    ],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].url, "https://www.gog.com/en/game/gwenty");
  assert.equal(items[0].image, "https://images.gog.com/x.png");
  assert.equal(items[0].worth, 9.99);
});

test("GamerPower: active giveaways only, store inferred from platforms", () => {
  const items = normalizeGamerPower([
    {
      id: 3896,
      title: "Vampire Party (Steam) Giveaway",
      platforms: "PC, Steam",
      type: "Game",
      status: "Active",
      open_giveaway_url: "https://www.gamerpower.com/open/vampire-party",
      image: "http://www.gamerpower.com/offers/1b/x.jpg",
      end_date: "2026-12-20 23:59:00",
      worth: "$4.99",
    },
    { id: 1, title: "Old drop", platforms: "PC, GOG", status: "Expired", type: "Game" },
    { id: 2, title: "IndieGala key", platforms: "PC, DRM-Free", type: "Game", status: "Active" },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].store, "Steam");
  assert.equal(items[0].image, "https://www.gamerpower.com/offers/1b/x.jpg");
  assert.equal(items[1].store, "IndieGala");
});

test("finaliseItems drops expired rows, duplicates and unsafe links", () => {
  const now = Date.parse("2026-12-25T00:00:00Z");
  const items = finaliseItems(
    [
      {
        title: "Keep me",
        store: "Steam",
        url: "https://store.steampowered.com/app/9/",
        kind: "keep",
        endsAt: "2027-01-01",
      },
      {
        title: "Keep me",
        store: "Steam",
        url: "https://store.steampowered.com/app/9/",
        kind: "keep",
      },
      {
        title: "Gone",
        store: "Steam",
        url: "https://store.steampowered.com/app/8/",
        endsAt: "2026-12-24",
      },
      { title: "Evil", store: "Steam", url: "javascript:alert(1)" },
      { title: "Off-site", store: "Steam", url: "https://evil.example.com/x" },
    ],
    now
  );
  assert.deepEqual(
    items.map((item) => item.title),
    ["Keep me"]
  );
  assert.equal(items[0].endsAt, "2027-01-01T00:00:00.000Z");
});

test("worth keeps the store's own price text, and unsafe images are dropped twice", () => {
  const items = finaliseItems([
    {
      title: "Currency shown",
      store: "Epic Games Store",
      url: "https://store.epicgames.com/en-US/p/x",
      worth: "₹1299",
      image: "javascript:alert(1)",
    },
    {
      title: "Plain number",
      store: "GOG",
      url: "https://www.gog.com/en/game/y",
      worth: "9.99",
    },
  ]);
  assert.equal(items[0].worthText, "₹1299");
  assert.equal(items[0].worth, 1299);
  assert.equal(items[0].image, "", "javascript: image URL must be dropped");
  assert.equal(items[1].worthText, "", "bare digits are not a currency label");
  assert.equal(items[1].worth, 9.99);
});

test("link and image guards accept only https store/asset URLs", () => {
  assert.equal(
    safeStoreUrl("https://store.steampowered.com/app/1/"),
    "https://store.steampowered.com/app/1/"
  );
  assert.equal(safeStoreUrl("http://store.steampowered.com/app/1/"), "");
  assert.equal(safeStoreUrl("https://store.steampowered.com.evil.test/app/1/"), "");
  assert.equal(safeStoreUrl("data:text/html,<script>"), "");
  assert.equal(
    safeImageUrl("https://cdn1.epicgames.com/a.png"),
    "https://cdn1.epicgames.com/a.png"
  );
  assert.equal(safeImageUrl("javascript:alert(1)"), "");
});

test("helpers: dedupe keys, money, dates and countdown copy", () => {
  assert.equal(
    dedupeKey("Vampire Party (Steam) Giveaway", "Steam"),
    dedupeKey("Vampire Party", "Steam")
  );
  assert.equal(parseMoney("₹1,299.00"), 1299);
  assert.equal(parseMoney("1.299,00"), 1299);
  assert.equal(parseMoney("$4.99"), 4.99);
  assert.equal(parseMoney(""), 0);
  assert.equal(toIsoDate("2026-12-20 23:59:00"), "2026-12-20T23:59:00.000Z");
  assert.equal(toIsoDate(1766271600), new Date(1766271600 * 1000).toISOString());
  assert.equal(toIsoDate("nonsense"), "");
  const now = Date.parse("2026-12-25T00:00:00Z");
  assert.equal(timeLeftLabel("2026-12-25T02:00:00Z", now), "2h 0m left");
  assert.equal(timeLeftLabel("2026-12-28T00:00:00Z", now), "3d 0h left");
  assert.equal(timeLeftLabel("", now), "No end date");
  assert.equal(timeLeftLabel("2026-12-24T00:00:00Z", now), "Ended");
});

test("collectFreeGames keeps working sources when one store fails", async () => {
  const fakeFetch = async (url) => {
    if (url.includes("epicgames")) {
      return { ok: true, status: 200, json: async () => epicPayload };
    }
    if (url.includes("gamerpower")) return { ok: false, status: 503, json: async () => ({}) };
    if (url.includes("gog.com"))
      return { ok: true, status: 200, json: async () => ({ products: [] }) };
    throw new Error("network down");
  };
  const result = await collectFreeGames({
    fetch: fakeFetch,
    settings: DEFAULT_SETTINGS,
    now: Date.parse("2026-12-18T18:00:00Z"),
  });
  assert.deepEqual(
    result.items.map((item) => item.title),
    ["PlateUp!"]
  );
  assert.deepEqual(result.errors.map((error) => error.source).sort(), ["gamerpower", "steam"]);
  assert.equal(result.counts.epic, 1);
  assert.equal(result.counts.gog, 0);
});

test("a disabled source is never requested", async () => {
  const asked = [];
  const fakeFetch = async (url) => {
    asked.push(url);
    if (url.includes("epicgames")) return { ok: true, status: 200, json: async () => epicPayload };
    return { ok: true, status: 200, json: async () => ({ products: [] }) };
  };
  await collectFreeGames({
    fetch: fakeFetch,
    settings: { sources: { epic: true, steam: false, gog: false, gamerpower: false } },
  });
  assert.equal(asked.length, 1);
  assert.ok(asked[0].includes("epicgames"));
});
