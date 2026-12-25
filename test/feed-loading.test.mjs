import test from "node:test";
import assert from "node:assert/strict";

/* Regression cover for the "free games page shows nothing" bug.
   Every listing page used to fetch all four catalogues (offers.json alone was
   ~39 MB) before rendering a single card, so a slow connection or a stale
   catalogue left the grid empty. Pages now declare the feeds they need. */

const requested = [];
const files = {
  "free-games.json": {
    lastUpdated: "2026-12-19T07:57:02.131Z",
    items: [
      { title: "Live drop", url: "https://store.epicgames.com/p/a", endDate: "2099-01-01" },
      { title: "Ended drop", url: "https://store.steampowered.com/app/2", endDate: "2026-12-20" },
    ],
  },
  "giveaways.json": {
    lastUpdated: "2026-12-19T07:57:02.131Z",
    items: [{ title: "Key drop", url: "https://example.test/key", giveawayType: "game" }],
  },
};

globalThis.window = {
  location: { href: "https://example.test/free-games.html" },
  SGU_FEEDS: ["free"],
  SGUContent: {
    get: async (file) => {
      requested.push(file);
      return files[file] || { items: [] };
    },
  },
  dispatchEvent() {},
};
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
await import(`../games.js?feeds=${Date.now()}`);
await window.GamesUtils.ready;

test("a page only downloads the catalogue it asked for", () => {
  assert.deepEqual(requested, ["free-games.json"]);
  assert.equal(window.GamesUtils.byType("free").length, 1);
  assert.equal(window.GamesUtils.byType("offer").length, 0);
  assert.equal(window.GamesUtils.hasFeed("offer"), false);
});

test("extra catalogues can be loaded later without refetching", async () => {
  await window.GamesUtils.loadFeeds(["giveaway"]);
  assert.equal(window.GamesUtils.byType("giveaway").length, 1);
  await window.GamesUtils.loadFeeds(["giveaway", "free"]);
  assert.deepEqual(requested, ["free-games.json", "giveaways.json"]);
  assert.equal(window.GamesUtils.hasFeed("giveaway"), true);
});

test("a stale catalogue is reported as stale, a fresh one is not", () => {
  const status = { lastUpdated: "2026-12-19T07:57:02.131Z" };
  const at = Date.parse("2026-12-25T00:00:00Z");
  assert.equal(window.GamesUtils.feedFreshness(status, at), "stale");
  assert.equal(
    window.GamesUtils.feedFreshness({ lastUpdated: "2026-12-24T23:00:00Z" }, at),
    "fresh"
  );
  assert.equal(window.GamesUtils.feedFreshness({}, at), "unknown");
  assert.match(window.GamesUtils.statusLine(status, at), /has not run since/i);
  assert.match(window.GamesUtils.statusLine({}, at), /unavailable/i);
});

test("recently ended drops are offered as a fallback, oldest hops excluded", () => {
  const at = Date.parse("2026-12-25T00:00:00Z");
  const ended = window.GamesUtils.recentlyEnded("free", 6, at);
  assert.deepEqual(
    ended.map((item) => item.title),
    ["Ended drop"]
  );
  assert.equal(
    window.GamesUtils.recentlyEnded("free", 6, Date.parse("2027-06-01")).length,
    0,
    "drops older than the 14-day fallback window are not resurrected"
  );
});
