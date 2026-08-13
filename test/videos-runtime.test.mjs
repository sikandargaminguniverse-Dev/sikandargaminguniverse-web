import test from "node:test";
import assert from "node:assert/strict";

const files = {
  "videos.json": {
    items: [
      { title: "Older long form", url: "https://www.youtube.com/watch?v=AbCdEfGhI12", type: "long", date: "2026-08-10" },
      { title: "Newest short", url: "https://youtube.com/shorts/ZyXwVuTsR98", type: "shorts", date: "2026-08-12" },
      { title: "Middle upload", url: "https://youtu.be/OldVideo001", type: "long", date: "2026-08-11" },
      { title: "Hidden upload", url: "https://youtu.be/HiddenVid01", hidden: true, date: "2026-08-13" },
      { title: "Unsafe URL", url: "javascript:alert(1)", date: "2026-08-14" }
    ]
  }
};

globalThis.window = {
  SGUContent: { get: async (file) => files[file] || { items: [] } }
};
await import(`../videos.js?test=${Date.now()}`);

test("video runtime keeps valid YouTube uploads, newest first", () => {
  const videos = window.SGUVideos.visibleItems(files["videos.json"].items);
  assert.deepEqual(videos.map((item) => item.title), ["Newest short", "Middle upload", "Older long form"]);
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
