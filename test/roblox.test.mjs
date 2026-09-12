import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";

const data = JSON.parse(await readFile(new URL("../content/roblox.json", import.meta.url), "utf8"));

const store = new Map();
globalThis.window = {
  SGUContent: {
    get: async (file) => (file === "roblox.json" ? data : { items: [] })
  },
  localStorage: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key)
  }
};

const { SGURoblox } = globalThis.window;
await import("../roblox.js");
const R = globalThis.window.SGURoblox;

test("Roblox data ships the pieces the zone renders", () => {
  assert.ok(R.topItems(data, 3).length === 3, "homepage card shows three free items");
  assert.ok(R.activeItems(data, "experiences").length >= 6, "enough experiences to rotate weekly");
  assert.ok(R.topItems(data)[0].top === true, "CMS 'top' items lead");
  assert.ok(Array.isArray(data.communitySeed) && data.communitySeed.length > 0, "board starts with seed posts");
  assert.ok(R.topItems(data).every((item) => item.id && item.title), "every item has an id and a title");
});

test("weekly picks are stable inside a week and rotate every Monday", () => {
  const tuesday = new Date("2026-09-01T12:00:00Z");
  const sunday = new Date("2026-09-06T12:00:00Z");
  const nextMonday = new Date("2026-09-07T12:00:00Z");

  assert.equal(R.weekNumber(tuesday), R.weekNumber(sunday), "same ISO week");
  assert.equal(R.weekNumber(nextMonday), R.weekNumber(tuesday) + 1, "Monday starts a new week");

  const weekA = R.weeklyExperiences(R.activeItems(data, "experiences"), 3, tuesday).map((item) => item.id);
  const weekALater = R.weeklyExperiences(R.activeItems(data, "experiences"), 3, sunday).map((item) => item.id);
  const weekB = R.weeklyExperiences(R.activeItems(data, "experiences"), 3, nextMonday).map((item) => item.id);

  assert.deepEqual(weekA, weekALater, "the three picks hold steady all week");
  assert.equal(weekA.length, 3);
  assert.notDeepEqual(weekA, weekB, "Monday brings three new experiences");
  assert.equal(new Set(weekA).size, 3, "never the same game twice in one week");
});

test("the rotation walks the whole catalogue instead of sticking to the first three", () => {
  const list = R.activeItems(data, "experiences");
  const seen = new Set();
  for (let week = 1; week <= list.length; week += 1) {
    const date = new Date(Date.UTC(2026, 0, 5 + (week - 1) * 7));
    R.weeklyExperiences(list, 3, date).forEach((item) => seen.add(item.id));
  }
  assert.equal(seen.size, list.length, "every experience gets its week in the spotlight");
});

test("community board seeds once, then keeps new posts and replies", () => {
  const seeded = R.loadBoard(data);
  assert.equal(seeded.posts.length, data.communitySeed.length, "seed posts appear on first visit");

  const withPost = R.addPost(data, { name: "Test_Player", kind: "question", text: "Which obby should I play?" });
  assert.equal(withPost.posts.length, data.communitySeed.length + 1);
  assert.equal(withPost.posts[0].name, "Test_Player", "newest post first");
  assert.equal(withPost.posts[0].kind, "question");

  const replied = R.addReply(data, withPost.posts[0].id, { name: "Helper_01", text: "Tower of Hell!" });
  assert.equal(replied.posts[0].replies.length, 1);
  assert.equal(replied.posts[0].replies[0].name, "Helper_01");

  const reread = R.loadBoard(data);
  assert.equal(reread.posts.length, data.communitySeed.length + 1, "board survives a page reload");
  assert.equal(reread.posts[0].replies.length, 1);
});

test("board input is sanitised: empty posts refused, names and text trimmed", () => {
  const before = R.loadBoard(data).posts.length;
  const after = R.addPost(data, { name: "   ", kind: "nonsense", text: "   " });
  assert.equal(after.posts.length, before, "blank posts are never stored");

  const weird = R.addPost(data, { name: "  Spacey  ", kind: "nonsense", text: "  x  ".repeat(400) });
  assert.equal(weird.posts.length, before + 1);
  assert.equal(weird.posts[0].name, "Spacey", "name trimmed, anonymous fallback stays unused");
  assert.equal(weird.posts[0].kind, "question", "unknown kinds fall back to question");
  assert.ok(weird.posts[0].text.length <= 240, "post text is capped");
});

test("experience links fall back to a Roblox search when no URL is stored", () => {
  assert.equal(R.searchUrl("Blox Fruits"), "https://www.roblox.com/search?keyword=Blox%20Fruits");
  assert.equal(R.searchUrl(""), "https://www.roblox.com/search?keyword=");
  assert.ok(R.activeItems(data, "experiences").every((item) => /^https:\/\/(www\.)?roblox\.com|create\.roblox\.com/.test(item.url || "")),
    "every seeded experience links to Roblox");
});

/* The Roblox Zone is its own page — free-games.html must stay a pure
   free-games listing, and every Roblox link must point at roblox.html. */
test("Roblox Zone lives on its own page, not inside Free Games", async () => {
  const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
  const [page, freeGames, index] = await Promise.all([read("roblox.html"), read("free-games.html"), read("index.html")]);

  assert.match(page, /<title>Roblox Zone/, "the page has its own title");
  assert.match(page, /id="robloxZone"/, "the page renders the zone into its own container");
  assert.match(page, /src="roblox\.js/, "the page loads roblox.js");
  assert.match(page, /href="roblox\.html" class="active"/, "the Roblox tab is marked as the current page");

  assert.ok(!/robloxZone|roblox\.js/.test(freeGames), "free-games.html no longer carries the Roblox section");
  // Parked for a future update: the page is kept, but nothing links to it yet.
  assert.ok(!/href="roblox\.html"/.test(freeGames), "free games does not link to a parked page");
  assert.ok(!/free-games\.html#roblox/.test(freeGames), "no stale in-page anchor left behind");

  assert.ok(!/href="roblox\.html"/.test(index), "the homepage does not link to a parked page");
  assert.ok(!/free-games\.html#roblox/.test(index));
  assert.ok(!/robloxZone|roblox\.js/.test(index), "the homepage teaser card is gone");
});

test("the homepage card links to the standalone Roblox page", () => {
  const source = readFileSync(new URL("../roblox.js", import.meta.url), "utf8");
  assert.match(source, /anchor\.href = "roblox\.html"/, "home card button opens roblox.html");
});
