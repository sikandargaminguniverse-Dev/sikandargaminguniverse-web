import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  extractChannelId,
  mergeVideos,
  parseAtomFeed,
  resolveChannelId,
  videoIdFromUrl,
} from "../scripts/update-youtube-videos.mjs";

const CHANNEL_ID = "UCabcdefghijklmnopqrstuv";

async function fixture(name) {
  return readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
}

test("resolves the channel ID from a saved official-channel HTML fixture", async () => {
  const html = await fixture("youtube-channel.html");
  assert.equal(extractChannelId(html), CHANNEL_ID);

  const original = process.env.YOUTUBE_CHANNEL_ID;
  delete process.env.YOUTUBE_CHANNEL_ID;
  try {
    const fetchFixture = async () => new Response(html, { status: 200 });
    assert.equal(await resolveChannelId(fetchFixture), CHANNEL_ID);
  } finally {
    if (original === undefined) delete process.env.YOUTUBE_CHANNEL_ID;
    else process.env.YOUTUBE_CHANNEL_ID = original;
  }
});

test("channel resolution prefers the official RSS link over embedded JSON IDs", async () => {
  const html = await fixture("youtube-channel.html");
  // The fixture embeds a decoy channelId for a different channel BEFORE the
  // real one, reproducing the original wrong-channel import bug.
  assert.match(html, /UCzzyxwvutsrqponmlkjihgf/);
  assert.equal(extractChannelId(html), CHANNEL_ID);
});

test("rejects a channel page whose title does not match the expected channel", async () => {
  const html = (await fixture("youtube-channel.html")).replaceAll(
    "Sikandar Gaming Universe",
    "Some Other Channel"
  );
  const fetchFixture = async () => new Response(html, { status: 200 });
  await assert.rejects(resolveChannelId(fetchFixture), /Channel identity guard failed/);
});

test("honors and validates an optional configured channel ID", async () => {
  const original = process.env.YOUTUBE_CHANNEL_ID;
  try {
    process.env.YOUTUBE_CHANNEL_ID = CHANNEL_ID;
    assert.equal(
      await resolveChannelId(() => {
        throw new Error("network must not run");
      }),
      CHANNEL_ID
    );
    process.env.YOUTUBE_CHANNEL_ID = "not-a-channel";
    await assert.rejects(resolveChannelId(), /not a valid YouTube channel ID/);
  } finally {
    if (original === undefined) delete process.env.YOUTUBE_CHANNEL_ID;
    else process.env.YOUTUBE_CHANNEL_ID = original;
  }
});

test("parses official Atom entries and XML entities", async () => {
  const entries = parseAtomFeed(await fixture("youtube-feed.xml"));
  assert.equal(entries.length, 2);
  assert.equal(entries[0].sourceId, "AbCdEfGhI12");
  assert.equal(entries[0].title, "Long Adventure & Boss Fight");
  assert.equal(entries[1].title, "Quick Short!");
  assert.match(entries[1].thumbnail, /ZyXwVuTsR98/);
});

test("video URL IDs support watch, short, and youtu.be links", () => {
  assert.equal(videoIdFromUrl("https://www.youtube.com/watch?v=AbCdEfGhI12"), "AbCdEfGhI12");
  assert.equal(videoIdFromUrl("https://youtube.com/shorts/ZyXwVuTsR98"), "ZyXwVuTsR98");
  assert.equal(videoIdFromUrl("https://youtu.be/AbCdEfGhI12"), "AbCdEfGhI12");
});

test("video merging deduplicates and preserves CMS corrections and custom media", async () => {
  const entries = parseAtomFeed(await fixture("youtube-feed.xml"));
  const existing = {
    items: [
      {
        id: "youtube-AbCdEfGhI12",
        source: "youtube",
        sourceId: "AbCdEfGhI12",
        title: "Old title",
        url: "https://www.youtube.com/shorts/AbCdEfGhI12",
        type: "short",
        date: "2026-01-01T00:00:00Z",
        thumbnail: "/assets/uploads/custom.jpg",
        hidden: true,
        order: 9,
        manualOverride: false,
      },
      {
        title: "Manual copy already managed",
        url: "https://youtu.be/ZyXwVuTsR98",
        type: "long",
        source: "manual",
      },
      {
        id: "youtube-OldVideo001",
        source: "youtube",
        sourceId: "OldVideo001",
        title: "Older archive upload",
        url: "https://www.youtube.com/watch?v=OldVideo001",
        type: "long",
        date: "2025-01-01T00:00:00Z",
      },
    ],
  };
  const types = new Map([
    ["AbCdEfGhI12", "long"],
    ["ZyXwVuTsR98", "short"],
  ]);
  const merged = mergeVideos(existing, entries, types, CHANNEL_ID);

  assert.equal(merged.items.length, 3);
  const updated = merged.items.find((item) => item.sourceId === "AbCdEfGhI12");
  assert.equal(updated.title, "Long Adventure & Boss Fight");
  assert.equal(updated.type, "short", "CMS classification correction is preserved");
  assert.equal(updated.thumbnail, "/assets/uploads/custom.jpg");
  assert.equal(updated.hidden, true);
  assert.equal(updated.order, 9);
  assert.ok(
    merged.items.some((item) => item.sourceId === "OldVideo001"),
    "archive entries accumulate after leaving the feed"
  );
});

test("drops imported videos left over from a different channel", () => {
  const existing = {
    channelId: "UCzzzzzzzzzzzzzzzzzzzzzz",
    items: [
      {
        id: "youtube-OldWrong001",
        source: "youtube",
        sourceId: "OldWrong001",
        title: "Wrong channel upload",
        url: "https://www.youtube.com/watch?v=OldWrong001",
        type: "long",
        date: "2026-01-01T00:00:00Z",
      },
      {
        title: "Manual entry",
        url: "https://youtu.be/ManualVid01",
        source: "manual",
        type: "long",
        date: "2026-01-02T00:00:00Z",
      },
    ],
  };
  const entries = [
    {
      sourceId: "AbCdEfGhI12",
      title: "Long Adventure & Boss Fight",
      date: "2026-08-12T10:00:00+00:00",
      url: "https://www.youtube.com/watch?v=AbCdEfGhI12",
    },
    {
      sourceId: "ZyXwVuTsR98",
      title: "Quick Short!",
      date: "2026-08-13T11:00:00Z",
      url: "https://www.youtube.com/watch?v=ZyXwVuTsR98",
    },
  ];
  const merged = mergeVideos(
    existing,
    entries,
    new Map([
      ["AbCdEfGhI12", "long"],
      ["ZyXwVuTsR98", "short"],
    ]),
    CHANNEL_ID
  );

  assert.ok(
    !merged.items.some((item) => item.sourceId === "OldWrong001"),
    "other-channel leftovers are dropped"
  );
  assert.ok(
    merged.items.some((item) => item.url.includes("ManualVid01")),
    "manual entries always survive"
  );
  assert.equal(merged.channelId, CHANNEL_ID);
});
