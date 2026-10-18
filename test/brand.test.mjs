import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (file) => readFile(new URL("../" + file, import.meta.url), "utf8");
const brand = JSON.parse(await read("content/brand.json"));
const normalizeHtml = (html) => html.replace(/\s+/g, " ").replace(/&amp;/g, "&").trim();
const plainText = (html) => normalizeHtml(html.replace(/<[^>]*>/g, " "));
test("every public page has consistent, statically crawlable Person, Organization and WebSite data", async () => {
  for (const file of [
    "index.html",
    "about.html",
    "free-games.html",
    "offers.html",
    "giveaways.html",
    "always-free.html",
    "videos.html",
  ]) {
    const html = await read(file);
    const graphs = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.equal(graphs.length, 1);
    const graph = JSON.parse(graphs[0][1])["@graph"];
    const person = graph.find((x) => x["@type"] === "Person");
    assert.equal(person.name, "Sikandar");
    assert.equal(person.description, brand.description);
    assert.equal(person.legalName, undefined);
    assert.equal(person.image, undefined, "do not pretend a logo is the pending portrait");
    assert.ok(person.sameAs.every((url) => !url.includes("discord.gg")));
    assert.ok(person.sameAs.includes("https://kick.com/sikandargaminguniverse"));
    assert.ok(person.sameAs.includes("https://www.twitch.tv/sikandargaminguniverse"));
    assert.equal(graph.find((x) => x["@type"] === "Organization").founder["@id"], person["@id"]);
    assert.match(html, /href="about.html"/);
    assert.doesNotMatch(html, /href="(?:roblox|voice)\.html"/);
  }
});
test("unconfirmed photo, project description and TikTok are not fabricated", async () => {
  assert.equal(brand.photo, "");
  assert.deepEqual(brand.creations, []);
  const html = await read("about.html");
  assert.doesNotMatch(html, /tiktok\.com|Creator of ___|Bengaluru/);
  assert.match(html, /social media (?:and content )?creator/i);
  assert.doesNotMatch(await read("sitemap.xml"), /roblox|voice/);
});

test("About stays in the existing theme, gives useful paths, and does not revive deferred projects", async () => {
  const html = await read("about.html");
  assert.match(html, /Welcome to Sikandar Gaming Universe/);
  assert.match(html, /Let’s stay in touch/);
  for (const target of ["videos.html", "free-games.html", "offers.html", "always-free.html"])
    assert.ok(html.includes(`href="${target}"`));
  assert.match(html, /experience\.css/);
  assert.doesNotMatch(
    html,
    /free forever|guaranteed|creator of ___|href="(?:roblox|voice)\.html"/i
  );
});

test("frequent video refreshes have a time limit and handle concurrent game publications", async () => {
  const workflow = await read(".github/workflows/update-youtube-videos.yml");
  assert.match(workflow, /timeout-minutes: 15/);
  assert.match(workflow, /group: update-youtube-videos-production/);
  assert.match(workflow, /git pull --rebase origin/);
  assert.match(workflow, /for attempt in 1 2 3/);
});

test("expanded creator-focused About copy stays readable and adds no watch-hour feed", async () => {
  const html = await read("about.html");
  const body = html.match(/<!-- ABOUT CONTENT START -->([\s\S]*?)<!-- ABOUT CONTENT END -->/)[1];
  const prose = body
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  assert.match(prose, /Hi, I’m Sikandar\./);
  assert.match(prose, /social media and content creator/i);
  assert.ok(
    prose.split(" ").length >= 250 && prose.split(" ").length < 500,
    "give more detail without turning the page into an essay"
  );
  assert.doesNotMatch(
    body,
    /watch.hours|watchHours|liveCount|<iframe|Creator of ___|coming soon|Know what you’re getting/i
  );
  const socials = JSON.parse(await read("content/socials.json")).items;
  for (const item of socials) assert.ok(body.includes(`href="${item.url}"`));
  assert.doesNotMatch(body, /tiktok\.com/);
});

test("creator identity, About subject and search description agree across the generated pages", async () => {
  for (const file of [
    "index.html",
    "about.html",
    "free-games.html",
    "offers.html",
    "giveaways.html",
    "always-free.html",
    "videos.html",
  ]) {
    const html = await read(file);
    const graph = JSON.parse(
      html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]
    )["@graph"];
    const person = graph.find((node) => node["@type"] === "Person");
    const organization = graph.find((node) => node["@type"] === "Organization");
    assert.equal(person.jobTitle, brand.jobTitle);
    assert.equal(person.mainEntityOfPage["@id"], `${brand.siteUrl}/about.html#webpage`);
    assert.deepEqual(organization.sameAs, person.sameAs);
    if (file === "about.html") {
      assert.equal(
        graph.find((node) => node["@type"] === "AboutPage").mainEntity["@id"],
        person["@id"]
      );
      const descriptionTag = html.match(/<meta\s+name="description"\s+content="([^"]+)"/s);
      assert.equal(descriptionTag?.[1], brand.description);
    }
  }
});

test("About describes all three YouTube formats with direct, non-embedded channel links", async () => {
  const html = await read("about.html");
  assert.deepEqual(
    brand.aboutFormats.map((format) => format.url),
    ["videos", "shorts", "streams"].map(
      (tab) => `https://www.youtube.com/@SikandarGamingUniverse/${tab}`
    )
  );
  assert.equal((html.match(/class="about-format"/g) || []).length, 3);
  for (const format of brand.aboutFormats) {
    assert.ok(plainText(html).includes(format.description));
    assert.ok(
      normalizeHtml(html).includes(`href="${format.url}" target="_blank" rel="noopener noreferrer"`)
    );
  }
  assert.doesNotMatch(html, /live now|streaming now|watch.hours|<iframe/i);
});

test("About renders the researched game examples and conversational creator story", async () => {
  const html = await read("about.html");
  const games = normalizeHtml(html.match(/<ul class="about-games">([\s\S]*?)<\/ul>/)[1]);
  assert.deepEqual(brand.aboutGames, [
    "GTA 5",
    "Blox Fruits",
    "Roblox RIVALS",
    "Astro’s Playroom",
    "We Were Here Together",
    "Clash Royale",
  ]);
  for (const game of brand.aboutGames) assert.ok(games.includes(`<li>${game}</li>`));
  for (const paragraph of brand.aboutStory) assert.ok(plainText(html).includes(paragraph));
  assert.match(html, /Hindi and English/);
  assert.doesNotMatch(
    games,
    /GTA 6|Witcher/,
    "trailer reactions must not be represented as played games"
  );
});

test("related channels are limited to the two explicitly linked in public video descriptions", async () => {
  const html = await read("about.html");
  assert.deepEqual(
    brand.aboutRelatedChannels.map((channel) => channel.url),
    ["https://www.youtube.com/@gosikandar", "https://www.youtube.com/@sikandartech.official"]
  );
  for (const channel of brand.aboutRelatedChannels) {
    assert.ok(normalizeHtml(html).includes(`href="${channel.url}"`));
    assert.ok(plainText(html).includes(channel.name));
  }
  assert.deepEqual(
    brand.creations,
    [],
    "related channel links do not fill the pending creator-of project brief"
  );
  assert.doesNotMatch(html, /@sikandarcraft|@sikandarbloxofficial/);
});
