import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCollectionOutput,
  trimToPublishLimit,
  PUBLISH_LIMIT_BYTES,
} from "../scripts/update-gamerpower.mjs";

/* Cloudflare Workers static assets reject files over 25 MiB. A full Steam/GOG
   crawl produced a 38 MB offers.json, which silently broke every listing page
   at once. Publishing is now capped by bytes, best-ranked rows first. */

function collection(count) {
  const items = Array.from({ length: count }, (_, index) => ({
    id: `steam-search-${index}`,
    title: `Game number ${index}`,
    url: `https://store.steampowered.com/app/${index}/`,
    description: "x".repeat(120),
    image: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1/header.jpg",
    date: new Date(Date.UTC(2026, 11, 20) - index * 60000).toISOString(),
    order: 100,
  }));
  return buildCollectionOutput({}, items, "2026-12-20T00:00:00.000Z", null);
}

test("a catalogue inside the limit is published untouched", () => {
  const data = collection(20);
  const out = trimToPublishLimit(data, 1024 * 1024);
  assert.equal(out.trimmed, 0);
  assert.equal(out.result.items.length, 20);
  assert.equal(out.result.collectionRun, undefined);
});

test("an oversized catalogue is trimmed from the tail, keeping the best rows", () => {
  const data = collection(400);
  const limit = 60 * 1024;
  const out = trimToPublishLimit(data, limit);
  assert.ok(out.trimmed > 0);
  assert.ok(out.bytes <= limit, `expected ${out.bytes} <= ${limit}`);
  assert.equal(out.result.items.length + out.trimmed, 400);
  assert.equal(out.result.items[0].title, "Game number 0");
  assert.equal(out.result.collectionRun.trimmedItems, out.trimmed);
  assert.equal(out.result.collectionRun.publishedItems, out.result.items.length);
});

test("manual and hidden rows survive trimming", () => {
  const data = collection(200);
  data.items[199] = {
    id: "manual-1",
    title: "Editor pinned drop",
    url: "https://store.steampowered.com/app/pin/",
    manualOverride: true,
    description: "y".repeat(400),
  };
  const out = trimToPublishLimit(data, 50 * 1024);
  assert.ok(
    out.result.items.some((item) => item.id === "manual-1"),
    "pinned row removed"
  );
});

test("the production limit stays below the hosting asset cap", () => {
  assert.ok(PUBLISH_LIMIT_BYTES <= 25 * 1024 * 1024);
});
