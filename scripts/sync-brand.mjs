#!/usr/bin/env node
// Generate crawlable identity markup, rather than relying on Google to run a fetch.
import { readFile, writeFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const brand = JSON.parse(await readFile(new URL('content/brand.json', root), 'utf8'));
const socials = JSON.parse(await readFile(new URL('content/socials.json', root), 'utf8')).items;
const pages = ['index.html', 'about.html', 'free-games.html', 'offers.html', 'giveaways.html', 'always-free.html', 'videos.html'];
const base = brand.siteUrl.replace(/\/$/, '');
const esc = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const profiles = socials.filter(item => ['YouTube', 'Instagram', 'TikTok'].includes(item.platform) && /^https:\/\//.test(item.url)).map(item => item.url);
let changed = false;
for (const page of pages) {
  const file = new URL(page, root);
  let html = await readFile(file, 'utf8');
  const original = html;
  const url = `${base}/${page === 'index.html' ? '' : page}`;
  const graph = [
    { '@type': 'Person', '@id': `${base}/#sikandar`, name: brand.name, url: `${base}/about.html`, jobTitle: brand.jobTitle, description: brand.description, sameAs: profiles, ...(brand.photo ? { image: new URL(brand.photo, base + '/').href } : {}), worksFor: { '@id': `${base}/#organization` } },
    { '@type': 'Organization', '@id': `${base}/#organization`, name: brand.brand, url: base + '/', logo: new URL(brand.logo, base + '/').href, founder: { '@id': `${base}/#sikandar` } },
    { '@type': 'WebSite', '@id': `${base}/#website`, name: brand.brand, url: base + '/', publisher: { '@id': `${base}/#organization` }, inLanguage: 'en-IN' },
    { '@type': page === 'about.html' ? 'AboutPage' : 'WebPage', '@id': url + '#webpage', url, name: html.match(/<title>([^<]+)<\/title>/)?.[1], isPartOf: { '@id': `${base}/#website` }, ...(page === 'about.html' || page === 'index.html' ? { about: { '@id': `${base}/#sikandar` } } : {}) }
  ];
  const markup = `<!-- SGU BRAND START -->\n<link rel="canonical" href="${esc(url)}">\n<meta property="og:site_name" content="${esc(brand.brand)}">\n<meta property="og:url" content="${esc(url)}">\n<meta property="og:type" content="website">\n<meta property="og:title" content="${esc(graph[3].name)}">\n<meta property="og:description" content="${esc(brand.shortDescription)}">\n<meta property="og:image" content="${esc(new URL(brand.photo || brand.logo, base + '/').href)}">\n<meta name="twitter:card" content="summary_large_image">\n<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>\n<!-- SGU BRAND END -->`;
  html = html.replace(/<!-- SGU BRAND START -->[\s\S]*?<!-- SGU BRAND END -->\s*/g, '').replace('</head>', markup + '\n</head>');
  if (page === 'about.html') {
    const image = brand.photo ? `<img class="about-photo" src="${esc(brand.photo)}" alt="${esc(brand.name)}" width="240" height="240">` : '';
    const creations = brand.creations.filter(item => item.name && item.description).map(item => `<section><h2>Creator of ${esc(item.name)}</h2><p>${esc(item.description)}</p></section>`).join('');
    const content = `<div class="about-profile">${image}<div><p class="eyebrow">${esc(brand.jobTitle)}</p><h1>${esc(brand.name)}</h1><p>${esc(brand.description)}</p></div></div>\n<section><h2>Good games. More time to play.</h2><p>I make gaming videos and bring my uploads, free-game finds and offers together here. Watch something new, find your next game, or come say hello.</p><div class="about-start"><a href="videos.html"><strong>Watch my videos ↗</strong><span>Long videos, quick Shorts and past streams.</span></a><a href="free-games.html"><strong>Find a free game ↗</strong><span>Games to keep and limited-time free trials, clearly labelled.</span></a><a href="offers.html"><strong>Browse game deals ↗</strong><span>50–99% off, with trusted stores and popular games first.</span></a></div></section><section><h2>Know what you’re getting</h2><p><strong>Free to keep</strong> means you claim a game for your library. <strong>Free to play till…</strong> means access ends at the listed time. Games that are normally free to play have their own <a class="inline-link" href="always-free.html">Always Free page</a>.</p><p>Prices and availability can change. Steam prices use the India store; other currencies are labelled, with ₹ estimates where available. Check the store before you claim or buy.</p></section>\n${creations}\n<section><h2>Find me online</h2><p>Come for the games. Stay for the conversation.</p><div class="about-socials">${socials.map(item => `<a class="btn btn-primary" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.platform)} ↗</a>`).join('')}</div></section>`;
    html = html.replace(/<!-- ABOUT CONTENT START -->[\s\S]*?<!-- ABOUT CONTENT END -->/, `<!-- ABOUT CONTENT START -->\n${content}\n<!-- ABOUT CONTENT END -->`);
  }
  if (html !== original) { changed = true; if (!process.argv.includes('--check')) await writeFile(file, html); }
}
if (process.argv.includes('--check') && changed) { console.error('Brand markup is out of date. Run npm run sync:brand.'); process.exitCode = 1; }
