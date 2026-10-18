import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
const read = (name) => readFile(new URL("../" + name, import.meta.url), "utf8");
const code = await read("videos.js");
class Element {
  constructor(tag = "div") {
    this.tag = tag;
    this.children = [];
    this.attrs = {};
    this.events = {};
    this.className = "";
    this.hidden = true;
    this._text = "";
    this.classList = {
      add: (name) => {
        this.className += " " + name;
      },
    };
  }
  set textContent(value) {
    this._text = value;
    this.children = [];
  }
  get textContent() {
    return this._text + this.children.map((node) => node.textContent).join("");
  }
  setAttribute(name, value) {
    this.attrs[name] = value;
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  appendChild(node) {
    this.children.push(node);
    return node;
  }
  addEventListener(name, fn) {
    this.events[name] = fn;
  }
  removeEventListener(name) {
    delete this.events[name];
  }
  querySelector(selector) {
    const attr = selector.slice(1, -1);
    return this.children.find((node) => attr in node.attrs);
  }
}
function setup() {
  const section = new Element("section"),
    grid = new Element(),
    note = new Element("p"),
    indicator = new Element("a");
  grid.attrs["data-live-grid"] = "";
  note.attrs["data-live-checked"] = "";
  section.append(grid, note);
  const document = new Element("document");
  document.hidden = false;
  document.createElement = (tag) => new Element(tag);
  document.getElementById = (id) => (id === "homeLiveIndicator" ? indicator : null);
  const intervals = new Map();
  let counter = 0;
  const window = {};
  vm.runInNewContext(code, {
    window,
    document,
    URL,
    Date,
    AbortSignal,
    console,
    setInterval(fn) {
      intervals.set(++counter, fn);
      return counter;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
  });
  return { GU: window.SGUVideos, section, grid, note, indicator, document, intervals };
}
function live(id, now = Date.now()) {
  return {
    sourceId: id,
    title: "Live with Sikandar",
    url: `https://www.youtube.com/watch?v=${id}`,
    broadcastStatus: "live",
    liveCheckedAt: new Date(now).toISOString(),
    liveStartedAt: new Date(now - 3600000).toISOString(),
  };
}

test("live section hides offline, renders no more than two live cards, and hides on replay transition", () => {
  const { GU, section, grid, note } = setup();
  GU.renderLive(section, []);
  assert.equal(section.hidden, true);
  const items = [live("LiveVideo01"), live("LiveVideo02"), live("LiveVideo03")];
  GU.renderLive(section, items);
  assert.equal(section.hidden, false);
  assert.equal(grid.children.length, 2);
  assert.match(grid.textContent, /LIVE NOW/);
  assert.match(grid.textContent, /Watch live/);
  assert.match(note.textContent, /IST/);
  const ended = items.map((item) => ({
    ...item,
    broadcastStatus: "ended",
    liveEndedAt: new Date().toISOString(),
  }));
  GU.renderLive(section, ended);
  assert.equal(section.hidden, true);
  assert.equal(grid.children.length, 0);
  assert.equal(GU.visibleItems(ended).length, 3);
  assert.ok(GU.visibleItems(ended).every((item) => item.type === "long"));
});

test("homepage polling replaces live with replay, keeps its identity and cleans up listeners", async () => {
  const { GU, section, grid, indicator, intervals, document } = setup();
  const item = live("LiveVideo01");
  const replay = { ...item, broadcastStatus: "ended", liveEndedAt: new Date().toISOString() };
  let changed = null;
  const controller = GU.watchHomepage(
    section,
    { items: [item] },
    (items) => {
      changed = items;
    },
    {
      fetchImpl: async (url) => {
        assert.equal(url, "content/videos.json");
        return { ok: true, json: async () => ({ items: [replay] }) };
      },
    }
  );
  assert.equal(indicator.hidden, false);
  assert.equal(grid.children.length, 1);
  await controller.refresh();
  assert.equal(section.hidden, true);
  assert.equal(indicator.hidden, true);
  assert.equal(changed[0].sourceId, item.sourceId);
  assert.equal(GU.visibleItems(changed)[0].type, "long");
  assert.equal(intervals.size, 1);
  controller.stop();
  assert.equal(intervals.size, 0);
  assert.equal(document.events.visibilitychange, undefined);
});

test("Live block and hero indicator exist only on Home and start hidden", async () => {
  const html = await read("index.html");
  assert.match(html, /<section[^>]*id="liveNow"[^>]*hidden/);
  assert.match(html, /id="homeLiveIndicator"[^>]*hidden/);
  assert.doesNotMatch(html, /live-dot[^\n]+ONLINE/);
  for (const page of [
    "videos.html",
    "free-games.html",
    "offers.html",
    "about.html",
    "giveaways.html",
    "always-free.html",
  ]) {
    assert.doesNotMatch(await read(page), /id="liveNow"|data-live-grid|watchHomepage\(/);
  }
  assert.match(await read("listings.css"), /\[hidden\]\s*\{\s*display:\s*none !important/);
});
