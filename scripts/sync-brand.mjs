#!/usr/bin/env node
// Generate crawlable identity markup, rather than relying on Google to run a fetch.
import { readFile, writeFile } from "node:fs/promises";
const root = new URL("../", import.meta.url);
const brand = JSON.parse(await readFile(new URL("content/brand.json", root), "utf8"));
const socials = JSON.parse(await readFile(new URL("content/socials.json", root), "utf8")).items;
const pages = [
  "index.html",
  "about.html",
  "free-games.html",
  "offers.html",
  "giveaways.html",
  "always-free.html",
  "videos.html",
];
const base = brand.siteUrl.replace(/\/$/, "");
const esc = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
const profiles = socials
  .filter(
    (item) =>
      ["YouTube", "Instagram", "Kick", "Twitch"].includes(item.platform) &&
      /^https:\/\//.test(item.url)
  )
  .map((item) => item.url);
let changed = false;
for (const page of pages) {
  const file = new URL(page, root);
  let html = await readFile(file, "utf8");
  const original = html;
  const url = `${base}/${page === "index.html" ? "" : page}`;
  const graph = [
    {
      "@type": "Person",
      "@id": `${base}/#sikandar`,
      name: brand.name,
      url: `${base}/about.html`,
      jobTitle: brand.jobTitle,
      description: brand.description,
      sameAs: profiles,
      mainEntityOfPage: { "@id": `${base}/about.html#webpage` },
      ...(brand.photo ? { image: new URL(brand.photo, base + "/").href } : {}),
      worksFor: { "@id": `${base}/#organization` },
    },
    {
      "@type": "Organization",
      "@id": `${base}/#organization`,
      name: brand.brand,
      url: base + "/",
      sameAs: profiles,
      logo: new URL(brand.logo, base + "/").href,
      founder: { "@id": `${base}/#sikandar` },
    },
    {
      "@type": "WebSite",
      "@id": `${base}/#website`,
      name: brand.brand,
      url: base + "/",
      publisher: { "@id": `${base}/#organization` },
      inLanguage: "en-IN",
    },
    {
      "@type": page === "about.html" ? "AboutPage" : "WebPage",
      "@id": url + "#webpage",
      url,
      name: html.match(/<title>([^<]+)<\/title>/)?.[1],
      isPartOf: { "@id": `${base}/#website` },
      ...(page === "about.html" || page === "index.html"
        ? { about: { "@id": `${base}/#sikandar` } }
        : {}),
      ...(page === "about.html" ? { mainEntity: { "@id": `${base}/#sikandar` } } : {}),
    },
  ];
  const markup = `<!-- SGU BRAND START -->\n<link rel="canonical" href="${esc(url)}">\n<meta property="og:site_name" content="${esc(brand.brand)}">\n<meta property="og:url" content="${esc(url)}">\n<meta property="og:type" content="website">\n<meta property="og:title" content="${esc(graph[3].name)}">\n<meta property="og:description" content="${esc(brand.shortDescription)}">\n<meta property="og:image" content="${esc(new URL(brand.photo || brand.logo, base + "/").href)}">\n<meta name="twitter:card" content="summary_large_image">\n<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")}</script>\n<!-- SGU BRAND END -->`;
  html = html
    .replace(/<!-- SGU BRAND START -->[\s\S]*?<!-- SGU BRAND END -->\s*/g, "")
    .replace("</head>", markup + "\n</head>");
  if (page === "about.html") {
    const image = brand.photo
      ? `<img class="about-photo" src="${esc(brand.photo)}" alt="${esc(brand.name)}" width="240" height="240">`
      : "";
    const creations = brand.creations
      .filter((item) => item.name && item.description)
      .map(
        (item) =>
          `<section><h2>Creator of ${esc(item.name)}</h2><p>${esc(item.description)}</p></section>`
      )
      .join("");
    const content = `<div class="about-profile">
  ${image}<div>
    <p class="eyebrow">${esc(brand.jobTitle)}</p>
    <h1>${esc(brand.name)}</h1>
    <p class="about-intro">Hi, I’m ${esc(brand.name)}. ${esc(brand.aboutIntro)}</p>
  </div>
</div>
<section aria-labelledby="about-welcome">
  <h2 id="about-welcome">Welcome to ${esc(brand.brand)}</h2>
  ${brand.aboutStory.map((paragraph) => `<p>${esc(paragraph)}</p>`).join("\n  ")}
  <a class="btn btn-primary about-watch" href="videos.html">Explore my videos ↗</a>
</section>
<section aria-labelledby="about-formats-title">
  <h2 id="about-formats-title">Three ways to watch</h2>
  <div class="about-formats">${brand.aboutFormats.map((format) => `<article class="about-format"><h3>${esc(format.name)}</h3><p>${esc(format.description)}</p><a class="inline-link" href="${esc(format.url)}" target="_blank" rel="noopener noreferrer">${esc(format.action)} ↗</a></article>`).join("")}</div>
</section>
<section aria-labelledby="about-games-title">
  <h2 id="about-games-title">Games I’ve shared</h2>
  <p>A few of the games you’ll find across my videos and Shorts:</p>
  <ul class="about-games">${brand.aboutGames.map((game) => `<li>${esc(game)}</li>`).join("")}</ul>
</section>
${creations}
<section aria-labelledby="about-socials-title">
  <h2 id="about-socials-title">Let’s stay in touch</h2>
  <p>${esc(brand.aboutCommunity)}</p>
  <div class="about-socials">${socials
    .filter((item) => item.platform && /^https:\/\//.test(item.url))
    .map(
      (item) =>
        `<a class="btn about-social-link" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.platform)} ↗</a>`
    )
    .join("")}</div>
  <p class="about-related">Beyond the main gaming channel, there’s also ${brand.aboutRelatedChannels.map((channel) => `<a class="inline-link" href="${esc(channel.url)}" target="_blank" rel="noopener noreferrer">${esc(channel.name)}</a> for ${esc(channel.label)}`).join(" and ")}.</p>
</section>
<aside class="about-explore" aria-label="More to explore">
  <p>Looking for something to play? Browse <a class="inline-link" href="free-games.html">free-game finds</a>, <a class="inline-link" href="offers.html">game offers</a> or <a class="inline-link" href="always-free.html">free-to-play games</a>.</p>
</aside>`;
    // Keep the search description and public creator profile in sync.
    html = html.replace(
      /<meta name="description" content="[^"]*">/,
      `<meta name="description" content="${esc(brand.description)}">`
    );
    html = html.replace(
      /<!-- ABOUT CONTENT START -->[\s\S]*?<!-- ABOUT CONTENT END -->/,
      `<!-- ABOUT CONTENT START -->\n${content}\n<!-- ABOUT CONTENT END -->`
    );
  }
  if (html !== original) {
    changed = true;
    if (!process.argv.includes("--check")) await writeFile(file, html);
  }
}
if (process.argv.includes("--check") && changed) {
  console.error("Brand markup is out of date. Run npm run sync:brand.");
  process.exitCode = 1;
}
