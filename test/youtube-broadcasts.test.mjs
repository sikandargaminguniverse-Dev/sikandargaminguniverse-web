import test from "node:test";
import assert from "node:assert/strict";
import {
  parseBroadcastStatus,
  discoverStreamEntries,
  embeddedJson,
  checkBroadcasts,
  applyBroadcastStatuses,
} from "../scripts/youtube-broadcasts.mjs";
import { mergeVideos } from "../scripts/update-youtube-videos.mjs";
const channel = "UCabcdefghijklmnopqrstuv";
const id = "LiveVideo01";
const now = Date.parse("2026-09-12T12:00:00Z");
function player(extraVideo = {}, extraBroadcast = {}, playability = {}) {
  return {
    videoDetails: {
      videoId: id,
      channelId: channel,
      title: "Hanging out {with} the squad",
      isLiveContent: true,
      ...extraVideo,
    },
    microformat: {
      playerMicroformatRenderer: {
        liveBroadcastDetails: { startTimestamp: "2026-09-12T11:00:00Z", ...extraBroadcast },
      },
    },
    playabilityStatus: playability,
  };
}
const html = (data) =>
  `<script>var ytInitialPlayerResponse = ${JSON.stringify(data)}; var other = {"isLiveNow":true};</script>`;

test("broadcast parsing distinguishes live, scheduled, ended and ordinary uploads", () => {
  assert.equal(
    parseBroadcastStatus(html(player({}, { isLiveNow: true })), id, channel, now).broadcastStatus,
    "live"
  );
  const ended = parseBroadcastStatus(
    html(player({}, { isLiveNow: false, endTimestamp: "2026-09-12T11:50:00Z" })),
    id,
    channel,
    now
  );
  assert.equal(ended.broadcastStatus, "ended");
  assert.equal(ended.liveEndedAt, "2026-09-12T11:50:00.000Z");
  assert.equal(
    parseBroadcastStatus(html(player({ isUpcoming: true })), id, channel, now).broadcastStatus,
    "upcoming"
  );
  assert.equal(
    parseBroadcastStatus(html(player()), id, channel, now).broadcastStatus,
    "unknown",
    "isLiveContent alone is not live"
  );
  assert.equal(
    parseBroadcastStatus(
      html({
        videoDetails: {
          videoId: id,
          channelId: channel,
          isLiveContent: false,
          title: "My LIVE stream highlights",
        },
      }),
      id,
      channel,
      now
    ).broadcastStatus,
    "none"
  );
});

test("broadcast status requires matching video and channel, not sidebar metadata or titles", () => {
  assert.equal(
    parseBroadcastStatus(
      html(player({ videoId: "AnotherVid1" }, { isLiveNow: true })),
      id,
      channel,
      now
    ).broadcastStatus,
    "unknown"
  );
  assert.equal(
    parseBroadcastStatus(
      html(player({ channelId: "UCzzzzzzzzzzzzzzzzzzzzzz" }, { isLiveNow: true })),
      id,
      channel,
      now
    ).broadcastStatus,
    "unknown"
  );
  assert.equal(
    parseBroadcastStatus('<h1>LIVE NOW</h1> "isLiveNow":true', id, channel, now).broadcastStatus,
    "unknown"
  );
  assert.equal(
    embeddedJson(html(player()), "ytInitialPlayerResponse").videoDetails.title,
    "Hanging out {with} the squad"
  );
});

test("stream discovery reads only primary channel contents and deduplicates", () => {
  const entry = { videoRenderer: { videoId: id, title: { runs: [{ text: "Stream" }] } } };
  const data = {
    contents: { twoColumnBrowseResultsRenderer: { tabs: [entry, entry] } },
    sidebar: { videoRenderer: { videoId: "ForeignVid1", title: { simpleText: "Foreign" } } },
  };
  const found = discoverStreamEntries(
    `<script>var ytInitialData = ${JSON.stringify(data)};</script>`
  );
  assert.equal(found.length, 1);
  assert.equal(found[0].sourceId, id);
  assert.equal(found[0].broadcastCandidate, true);
});

test("previous broadcasts outside RSS are still checked and failures cannot mark them ended", async () => {
  const previous = [
    {
      source: "youtube",
      sourceId: id,
      broadcastStatus: "live",
      liveCheckedAt: "2026-09-12T11:45:00Z",
    },
  ];
  const requests = [];
  const statuses = await checkBroadcasts(
    [],
    previous,
    channel,
    async (url) => {
      requests.push(url);
      return {
        ok: true,
        text: async () =>
          html(player({}, { isLiveNow: false, endTimestamp: "2026-09-12T11:59:00Z" })),
      };
    },
    now
  );
  assert.equal(requests.length, 1);
  const archive = applyBroadcastStatuses(previous, statuses)[0];
  assert.equal(archive.broadcastStatus, "ended");
  assert.equal(archive.type, "long");
  assert.equal(archive.url, `https://www.youtube.com/watch?v=${id}`);
  const unknown = new Map([[id, { broadcastStatus: "unknown" }]]);
  assert.deepEqual(applyBroadcastStatuses(previous, unknown), previous);
});

test("live metadata survives RSS merging; finished streams become long without duplicate records", () => {
  const previous = {
    source: "youtube",
    sourceId: id,
    id: "saved-id",
    title: "Custom title",
    url: `https://www.youtube.com/shorts/${id}`,
    type: "short",
    thumbnail: "/my-image.jpg",
    hidden: true,
    manualOverride: true,
    broadcastStatus: "live",
    liveCheckedAt: "2026-09-12T11:45:00Z",
  };
  const entries = [
    { sourceId: id, title: "New source title", url: `https://www.youtube.com/watch?v=${id}` },
  ];
  const merged = mergeVideos(
    { channelId: channel, items: [previous] },
    entries,
    new Map(),
    channel
  );
  assert.equal(merged.items[0].broadcastStatus, "live");
  const statuses = new Map([
    [
      id,
      parseBroadcastStatus(
        html(player({}, { endTimestamp: "2026-09-12T11:50:00Z" })),
        id,
        channel,
        now
      ),
    ],
  ]);
  const updated = applyBroadcastStatuses(merged.items, statuses);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].type, "long");
  assert.equal(updated[0].title, "Custom title");
  assert.equal(updated[0].thumbnail, "/my-image.jpg");
  assert.equal(updated[0].hidden, true);
  const next = mergeVideos({ channelId: channel, items: updated }, entries, new Map(), channel);
  assert.equal(next.items[0].broadcastStatus, "ended");
});

test("unknown newly discovered streams stay out of ordinary long-form classification", () => {
  const merged = mergeVideos(
    { items: [] },
    [
      {
        sourceId: id,
        title: "Scheduled stream",
        url: `https://www.youtube.com/watch?v=${id}`,
        broadcastCandidate: true,
      },
    ],
    new Map(),
    channel
  );
  assert.equal(merged.items[0].broadcastStatus, "unknown");
});

test("an explicitly non-live playable recording becomes a replay without inventing an end time", () => {
  const result = parseBroadcastStatus(
    html(player({ lengthSeconds: "3600" }, { isLiveNow: false }, { status: "OK" })),
    id,
    channel,
    now
  );
  assert.equal(result.broadcastStatus, "ended");
  assert.equal(result.liveEndedAt, undefined);
});
