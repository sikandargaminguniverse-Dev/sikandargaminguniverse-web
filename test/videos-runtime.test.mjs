import test from "node:test";
import assert from "node:assert/strict";

const files = {
  "videos.json": {
    items: [
      {
        title: "Older long form",
        url: "https://www.youtube.com/watch?v=AbCdEfGhI12",
        type: "long",
        date: "2026-08-10",
      },
      {
        title: "Newest short",
        url: "https://youtube.com/shorts/ZyXwVuTsR98",
        type: "shorts",
        date: "2026-08-12",
      },
      {
        title: "Middle upload",
        url: "https://youtu.be/OldVideo001",
        type: "long",
        date: "2026-08-11",
      },
      {
        title: "Hidden upload",
        url: "https://youtu.be/HiddenVid01",
        hidden: true,
        date: "2026-08-13",
      },
      { title: "Unsafe URL", url: "javascript:alert(1)", date: "2026-08-14" },
    ],
  },
};

globalThis.window = {
  SGUContent: { get: async (file) => files[file] || { items: [] } },
};
await import(`../videos.js?test=${Date.now()}`);

test("video runtime keeps valid YouTube uploads, newest first", () => {
  const videos = window.SGUVideos.visibleItems(files["videos.json"].items);
  assert.deepEqual(
    videos.map((item) => item.title),
    ["Newest short", "Middle upload", "Older long form"]
  );
  assert.equal(videos[0].type, "short");
});

test("video runtime derives official YouTube thumbnails", () => {
  assert.equal(
    window.SGUVideos.youtubeThumbnail("https://youtu.be/AbCdEfGhI12"),
    "https://i.ytimg.com/vi/AbCdEfGhI12/hqdefault.jpg"
  );
});

test("video publish dates use English (India) and Asia/Kolkata", () => {
  assert.equal(window.SGUVideos.formatDate("2026-08-13T20:00:00Z"), "14 Aug 2026");
});

test("video runtime exposes the homepage Shorts scroller helpers", () => {
  assert.equal(typeof window.SGUVideos.renderScroller, "function");
  assert.equal(typeof window.SGUVideos.createScrollerCard, "function");
});

const at = Date.parse("2026-09-12T12:00:00Z");
function broadcast(id, extra = {}) {
  return {
    title: id,
    sourceId: id,
    url: `https://www.youtube.com/watch?v=${id}`,
    type: "long",
    date: "2026-09-12T10:00:00Z",
    broadcastStatus: "live",
    liveCheckedAt: "2026-09-12T11:55:00Z",
    liveStartedAt: "2026-09-12T11:00:00Z",
    ...extra,
  };
}

test("homepage live selection is capped at two, newest first, and ignores hidden/stale/upcoming streams", () => {
  const list = [
    broadcast("LiveVideo01"),
    broadcast("LiveVideo02", { liveStartedAt: "2026-09-12T11:30:00Z" }),
    broadcast("LiveVideo03", { liveStartedAt: "2026-09-12T11:45:00Z" }),
    broadcast("LiveVideo04", { hidden: true }),
    broadcast("LiveVideo05", { liveCheckedAt: "2026-09-12T11:00:00Z" }),
    broadcast("LiveVideo06", { broadcastStatus: "upcoming" }),
    broadcast("LiveVideo07", { liveEndedAt: "2026-09-12T11:59:00Z" }),
  ];
  assert.deepEqual(
    window.SGUVideos.liveItems(list, at).map((item) => item.sourceId),
    ["LiveVideo03", "LiveVideo02"]
  );
  assert.ok(window.SGUVideos.liveItems(list, at).every((item) => item.type === "live"));
});

test("active or unconfirmed streams are not long-form; confirmed replays are", () => {
  const list = [
    broadcast("LiveVideo01"),
    broadcast("LiveVideo02", { liveCheckedAt: "2000-01-01" }),
    broadcast("LiveVideo03", { broadcastStatus: "upcoming" }),
    broadcast("LiveVideo04", { broadcastStatus: "ended", type: "short" }),
    broadcast("LiveVideo05", { broadcastStatus: "unknown" }),
  ];
  const visible = window.SGUVideos.visibleItems(list);
  assert.deepEqual(
    visible.map((item) => item.sourceId),
    ["LiveVideo04"]
  );
  assert.equal(visible[0].type, "long");
  assert.equal(window.SGUVideos.liveItems(list, at + 24 * 3600000).length, 0);
});
