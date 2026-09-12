import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const brand = JSON.parse(await read("content/brand.json"));

/* A tiny browser stand-in so brand.js can run under node --test. */
function makeDom({ href = "https://sikandar.in/about.html", title = "About Sikandar" } = {}) {
  const nodes = [];
  const element = (tag) => ({
    tagName: tag.toUpperCase(),
    attributes: {},
    children: [],
    dataset: {},
    classList: { add() {}, toggle() {} },
    hidden: false,
    textContent: "",
    setAttribute(key, value) { this.attributes[key] = value; },
    getAttribute(key) { return this.attributes[key] ?? null; },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  });
  const head = element("head");
  const document = {
    title,
    head,
    documentElement: element("html"),
    createElement: (tag) => { const node = element(tag); nodes.push(node); return node; },
    querySelectorAll: () => [],
    querySelector: () => null,
    getElementById: () => null
  };
  const loc = { href, origin: new URL(href).origin, pathname: new URL(href).pathname };
  globalThis.location = loc;
  globalThis.document = document;
  globalThis.window = { document, location: loc, addEventListener() {} };
  globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(await read("content/brand.json")) });
  return { document, head, nodes };
}

test("brand file carries the public identity only — no legal/real name", () => {
  assert.equal(brand.name, "Sikandar", "the stage name is the public name");
  assert.equal(brand.legalName, undefined, "no legal name is ever published");
  assert.equal(brand.birthName, undefined);
  assert.equal(brand.realName, undefined);
  assert.ok(brand.brand && brand.handle && brand.jobTitle);
  assert.match(brand.jobTitle, /creator/i, "described as a creator");
  assert.match(brand.description, /social media creator/i);
  assert.match(brand.description, /content creator/i);
});

test("every page loads brand.js and links to About", async () => {
  const pages = ["index.html", "videos.html", "free-games.html", "offers.html",
    "giveaways.html", "always-free.html", "roblox.html", "404.html"];
  for (const page of pages) {
    const html = await read(page);
    assert.ok(html.includes("brand.js"), `${page} loads brand.js`);
    if (page !== "404.html") {
      assert.ok(html.includes('href="about.html"'), `${page} links to About`);
    }
  }
});

test("structured data: Person + Organization + WebSite, cross-linked", async () => {
  const { head, nodes } = makeDom();
  await import(`../brand.js?test=${Date.now()}`);
  // let the module finish its boot (fills slots, injects the schema)
  await globalThis.window.SGUBrand.ready;
  await new Promise((resolve) => setTimeout(resolve, 0));
  const graph = globalThis.window.SGUBrand.buildGraph(brand, "https://sikandar.in/about.html", "About Sikandar");

  assert.equal(graph["@context"], "https://schema.org");
  const types = graph["@graph"].map((node) => node["@type"]);
  assert.ok(types.includes("Person"), "Person node present");
  assert.ok(types.includes("Organization"), "Organization node present");
  assert.ok(types.includes("WebSite"), "WebSite node present");
  assert.ok(types.includes("AboutPage"), "about.html is typed as an AboutPage");
  assert.ok(types.includes("FAQPage"), "about.html carries FAQPage data");

  const person = graph["@graph"].find((node) => node["@type"] === "Person");
  const organization = graph["@graph"].find((node) => node["@type"] === "Organization");
  const website = graph["@graph"].find((node) => node["@type"] === "WebSite");

  assert.equal(person.name, "Sikandar");
  assert.equal(person.jobTitle, "Social Media Creator");
  assert.deepEqual(person.sameAs, brand.socials.map((item) => item.url), "every social profile is listed");
  assert.equal(person.founderOf["@id"], organization["@id"], "creator is tied to the brand");
  assert.equal(organization.founder["@id"], person["@id"], "brand is tied to the creator");
  assert.equal(website.publisher["@id"], organization["@id"]);
  assert.ok(JSON.stringify(graph).includes("youtube.com/@SikandarGamingUniverse"));

  // No empty or undefined values reach Google.
  assert.ok(!/"(?:[^"]*)":\s*(?:null|undefined)/.test(JSON.stringify(graph)));
  assert.ok(!/: ""/.test(JSON.stringify(graph).replace(/"@id":\s*"" /g, "")));

  // The script tag is actually injected into the page head.
  assert.ok(nodes.some((node) => node.type === "application/ld+json"), "schema script injected");
  assert.ok(head);
});

test("Roblox Zone is parked: live pages do not link to it", async () => {
  // Roblox is a future project — roblox.html stays in the repo, but nothing in
  // the live navigation points at it until it is switched back on.
  const live = ["index.html", "videos.html", "free-games.html", "offers.html",
    "giveaways.html", "always-free.html", "about.html", "404.html"];
  for (const page of live) {
    const html = await read(page);
    assert.ok(!/href="roblox\.html"/.test(html), `${page} must not link to the parked Roblox page`);
  }
  const sitemap = await read("sitemap.xml");
  assert.ok(!sitemap.includes("roblox.html"), "parked page is out of the sitemap");

  const parked = await read("roblox.html");
  assert.ok(/name="robots" content="noindex/.test(parked), "parked page is noindexed");
  assert.ok(parked.includes("ON HOLD"), "the file still documents how to relaunch it");
});

test("the same brand file feeds the sitemap and manifest", async () => {
  const sitemap = await read("sitemap.xml");
  const manifest = JSON.parse(await read("manifest.webmanifest"));
  assert.ok(sitemap.includes("about.html"), "About is in the sitemap");
  assert.ok(sitemap.includes("https://sikandar.in/"), "sitemap uses the real domain");
  assert.equal(manifest.name, brand.brand, "app name matches the brand");
  assert.ok(manifest.description.toLowerCase().includes("sikandar"));
});

test("placeholder sections stay invisible until they are filled", () => {
  assert.deepEqual(brand.creations, [], "no invented projects are published");
  assert.equal(brand.contact.email, "", "no invented email is published");
  assert.ok(Array.isArray(brand.faq) && brand.faq.length >= 3);
  brand.faq.forEach((entry) => {
    assert.ok(entry.question && entry.answer, "every FAQ entry is complete");
  });
  assert.ok(brand.facts.length >= 3);
  brand.facts.forEach((fact) => assert.ok(fact.label && fact.value));
});

test("socials match the site's own social list", async () => {
  const socials = JSON.parse(await read("content/socials.json"));
  const brandUrls = brand.socials.map((item) => item.url.replace(/\/$/, ""));
  socials.items.forEach((item) => {
    assert.ok(brandUrls.includes(item.url.replace(/\/$/, "")), `${item.platform} is in brand.json`);
  });
});
