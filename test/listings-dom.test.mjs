import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
const code = await readFile(new URL("../games.js", import.meta.url), "utf8");
class Element {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.attrs = {};
    this.events = {};
    this.hidden = false;
    this.className = "";
    this._text = "";
    this.classList = {
      add: (...names) => {
        this.className = [...new Set(this.className.split(" ").concat(names))].join(" ").trim();
      },
      remove: (name) => {
        this.className = this.className
          .split(" ")
          .filter((x) => x !== name)
          .join(" ");
      },
      toggle: (name, active) => (active ? this.classList.add(name) : this.classList.remove(name)),
    };
  }
  set textContent(value) {
    this._text = String(value);
    this.children.forEach((x) => {
      x.parent = null;
    });
    this.children = [];
  }
  get textContent() {
    return this._text + this.children.map((x) => x.textContent).join("");
  }
  get childNodes() {
    return this.children;
  }
  get lastChild() {
    return this.children.at(-1);
  }
  appendChild(node) {
    if (node.tagName === "#fragment") {
      [...node.children].forEach((n) => this.appendChild(n));
      return node;
    }
    node.remove();
    this.children.push(node);
    node.parent = this;
    return node;
  }
  append(...nodes) {
    nodes.forEach((n) => this.appendChild(n));
  }
  remove() {
    if (this.parent) {
      this.parent.children = this.parent.children.filter((x) => x !== this);
      this.parent = null;
    }
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  addEventListener(name, fn) {
    (this.events[name] ||= []).push(fn);
  }
  click() {
    (this.events.click || []).forEach((fn) => fn({ preventDefault() {} }));
  }
  matches(selector) {
    const cls = selector.match(/^\.([\w-]+)/)?.[1];
    const attr = selector.match(/\[([\w-]+)\]/)?.[1];
    return (!cls || this.className.split(" ").includes(cls)) && (!attr || attr in this.attrs);
  }
  querySelectorAll(selector) {
    return this.children.flatMap((node) => [
      ...(node.matches(selector) ? [node] : []),
      ...node.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}
async function runtime(rawStorage = "{}") {
  let storageReads = 0,
    saved = rawStorage;
  const document = new Element("document");
  document.createElement = (tag) => new Element(tag);
  document.createDocumentFragment = () => new Element("#fragment");
  const context = {
    document,
    console,
    URL,
    Date,
    setTimeout,
    clearTimeout,
    setInterval() {},
    navigator: { userAgent: "" },
    CustomEvent: class {
      constructor(name) {
        this.type = name;
      }
    },
    localStorage: {
      getItem() {
        storageReads++;
        return saved;
      },
      setItem(_, value) {
        saved = value;
      },
    },
  };
  context.window = {
    location: { href: "https://example.test/" },
    dispatchEvent() {},
    SGUContent: { get: async () => ({ items: [] }) },
  };
  vm.runInNewContext(code, context);
  await context.window.GamesUtils.ready;
  const root = new Element("div");
  document.appendChild(root);
  return {
    GU: context.window.GamesUtils,
    window: context.window,
    root,
    document,
    reads: () => storageReads,
  };
}
const game = (i = 0) => ({
  id: `game-${i}`,
  title: `Game ${i}`,
  type: "free",
  accessKind: "free-to-keep",
  store: "Steam",
  url: `https://store.steampowered.com/app/${i + 1}/`,
  endDate: "2099-09-15T17:30:00Z",
});

test("5000 games render in batches of 24, show-more works and filtering resets the batch", async () => {
  const { GU, root } = await runtime();
  GU.renderList(
    root,
    Array.from({ length: 5000 }, (_, i) => game(i))
  );
  assert.equal(root.querySelectorAll(".game-card").length, 24);
  assert.match(root.querySelector(".listing-page-count").textContent, /24 of 5000/);
  root.querySelector(".listing-pagination").children[1].click();
  assert.equal(root.querySelectorAll(".game-card").length, 48);
  GU.renderList(root, [game(900)]);
  assert.equal(root.querySelectorAll(".game-card").length, 1);
  assert.equal(root.querySelector(".listing-pagination"), null);
  GU.renderList(root, []);
  assert.equal(root.querySelectorAll(".game-card").length, 0);
  assert.match(root.textContent, /Nothing to show/);
});

test("cards show exact IST deadlines, access labels and working details", async () => {
  const { GU, root } = await runtime();
  GU.renderList(root, [{ ...game(), accessKind: "free-weekend" }]);
  assert.match(
    root.querySelector(".game-availability").textContent,
    /Free to play till .*15 Sept? 2099.*11:00 pm IST/
  );
  assert.equal(root.querySelector(".game-deal-badge").textContent, "FREE TRIAL");
  assert.equal(root.querySelector(".game-details").hidden, true);
  root.querySelector(".game-details-toggle").click();
  assert.equal(root.querySelector(".game-details").hidden, false);
  assert.match(GU.availabilityText({ ...game(), endDate: "" }), /deadline not listed/);
  assert.match(
    GU.availabilityText({ ...game(), endDate: undefined, endsAt: "2099-09-15T17:30:00Z" }),
    /11:00 pm IST/
  );
});

test("open cards become ended and cannot claim when the timer expires", async () => {
  const { GU, root } = await runtime();
  GU.renderList(root, [game()]);
  root.querySelector(".game-card").setAttribute("data-listing-end", "2000-01-01");
  root.querySelector(".game-date-end").setAttribute("data-end", "2000-01-01");
  GU.tickListings();
  assert.equal(root.querySelector(".game-open").getAttribute("aria-disabled"), "true");
  assert.equal(root.querySelector(".game-deal-badge").textContent, "ENDED");
  assert.equal(root.querySelector(".game-date-end").textContent, "Ended");
});

test("corrupt click storage cannot break trending; large ranking uses one read", async () => {
  for (const storage of [
    "null",
    "false",
    "{bad json",
    '{"listings":{"bad":7,"alsoBad":{},"game-3":[1,"oops"]}}',
  ]) {
    const { GU } = await runtime(storage);
    assert.doesNotThrow(() => GU.trackClick("listings", "game-3"));
    assert.equal(GU.mostClicked([game(3)])?.id, "game-3");
  }
  const { GU, reads } = await runtime(JSON.stringify({ listings: { "game-3": [Date.now()] } }));
  const before = reads();
  assert.equal(GU.mostClicked(Array.from({ length: 5000 }, (_, i) => game(i)))?.id, "game-3");
  assert.equal(reads() - before, 1);
});

test("famous games lead homepage offers and stale automated offers stop claiming to be live", async () => {
  const { GU, window } = await runtime();
  window.GAMES_DATA = [
    { ...game(1), type: "offer", title: "Unknown", discountPercent: 90 },
    { ...game(2), type: "offer", title: "Cyberpunk 2077", discountPercent: 50 },
    { ...game(3), type: "offer", title: "Old deal", source: "gog", lastVerified: "2000-01-01" },
    {
      ...game(4),
      type: "offer",
      title: "Editor kept",
      discountPercent: 50,
      source: "gog",
      lastVerified: "2000-01-01",
      manualOverride: true,
    },
  ];
  assert.equal(GU.homepageOffers(2)[0].title, "Cyberpunk 2077");
  assert.equal(
    GU.byType("offer").some((x) => x.title === "Old deal"),
    false
  );
  assert.equal(
    GU.byType("offer").some((x) => x.title === "Editor kept"),
    true
  );
});
