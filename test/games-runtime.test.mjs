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
      sourceUrl: "https://frankfurter.dev/"
    },
    items: [
      { title: "Newest trusted", url: "https://www.gamerpower.com/open/a", platform: "PC, Epic Games Store", date: "2099-08-13", endDate: "2099-09-01" },
      { title: "Older trusted", url: "https://store.steampowered.com/app/1", platform: "PC", date: "2099-08-12" },
      { title: "Steam words are not metadata", url: "https://example.test/claim", platform: "PC", date: "2099-08-14" },
      { title: "Expired", url: "https://gog.com/game/a", store: "GOG", date: "2020-01-01", endDate: "2020-01-02" },
      { title: "Hidden", url: "https://gog.com/game/b", store: "GOG", hidden: true },
      { title: "Inactive", url: "https://gog.com/game/c", store: "GOG", active: false }
    ]
  },
  "offers.json": {
    items: [
      { title: "String discount", url: "https://example.test/one", discountPercent: "", discount: "75% OFF", date: "2099-01-01" },
      { title: "Numeric discount", url: "https://example.test/two", discountPercent: 60, date: "2099-01-02" }
    ]
  }
};

globalThis.window = {
  location: { href: "https://example.test/index.html" },
  SGUContent: { get: async (file) => files[file] || { items: [] } },
  dispatchEvent() {}
};
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init) { this.type = type; this.detail = init?.detail; }
};
await import(`../games.js?test=${Date.now()}`);
await window.GamesUtils.ready;

test("public listing validity filters hidden, inactive, and expired records", () => {
  assert.deepEqual(window.GamesUtils.byType("free").map((item) => item.title), [
    "Newest trusted",
    "Older trusted",
    "Steam words are not metadata"
  ]);
});

test("trusted storefront normalization never reads listing titles", () => {
  const titleOnly = files["free-games.json"].items[2];
  assert.equal(window.GamesUtils.normalizeStore(titleOnly), "PC");
  assert.equal(window.GamesUtils.isTrustedStore(titleOnly), false);
  assert.equal(window.GamesUtils.normalizeStore({ url: "https://store.epicgames.com/en-US/p/example" }), "Epic Games Store");
  assert.equal(window.GamesUtils.normalizeStore({ sourceStore: "Uplay" }), "Ubisoft Connect");
});

test("homepage selection is newest-first, trusted-only, and limited", () => {
  assert.deepEqual(window.GamesUtils.trustedHomepage("free", 2).map((item) => item.title), [
    "Newest trusted",
    "Older trusted"
  ]);
});

test("highest-discount sorting falls back to the display label", () => {
  const sorted = window.GamesUtils.sortItems(window.GamesUtils.byType("offer"), "discount");
  assert.deepEqual(sorted.map((item) => item.title), ["String discount", "Numeric discount"]);
});

test("public dates use English (India) and Asia/Kolkata", () => {
  assert.equal(window.GamesUtils.formatDate("2026-08-13T20:00:00Z"), "14 Aug 2026");
});

test("verified USD source prices receive a clearly labelled approximate INR value", () => {
  const item = { priceCurrency: "USD", originalPrice: "59.99", salePrice: "11.99" };
  const approximate = window.GamesUtils.approximateInr(item);
  assert.equal(window.GamesUtils.formatMoney(item.salePrice, item.priceCurrency), "$11.99");
  assert.equal(approximate.text, "Approx. sale price ₹1,143");
  assert.equal(approximate.date, "2026-08-13");

  const freeValue = window.GamesUtils.approximateInr({ priceCurrency: "USD", discount: "Worth $24.99" });
  assert.equal(freeValue.text, "Approx. value ₹2,383");
});

test("INR conversion is omitted for unsupported or invalid source currencies", () => {
  assert.equal(window.GamesUtils.formatMoney("€10.00", ""), "€10.00");
  assert.equal(window.GamesUtils.formatMoney("10.00", ""), "10.00");
  assert.equal(window.GamesUtils.approximateInr({ priceCurrency: "EUR", salePrice: "10.00" }), null);
  assert.equal(window.GamesUtils.approximateInr({ salePrice: "10.00" }), null);
  window.GamesUtils.setCurrencyConversion({ base: "USD", quote: "INR", rate: 0, date: "2026-08-13" });
  assert.equal(window.GamesUtils.approximateInr({ priceCurrency: "USD", salePrice: "10.00" }), null);
});
