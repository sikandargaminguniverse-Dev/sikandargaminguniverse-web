/* TEMPORARY diagnostic — removed once the listing sources are fixed.
   Hits every candidate storefront endpoint, records what actually answers,
   and writes the result to tmp/probe.json so it can be read from a branch
   (the sandbox itself has no outbound internet). */
import { writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";

const UA = "SikandarGamingUniverse-website/2.0 (https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web)";
const OUT = process.env.PROBE_OUT || "tmp/probe.json";
const CLIP = 1200;

const TARGETS = [
  { id: "cheapshark-deals", url: "https://www.cheapshark.com/api/1.0/deals?onSale=1&sortBy=Savings&pageSize=60", kind: "json-array", count: (d) => d.length, sample: (d) => d.slice(0, 2).map((x) => `${x.title} | ${x.salePrice} | ${x.savings}%`) },
  { id: "cheapshark-stores", url: "https://www.cheapshark.com/api/1.0/stores", kind: "json-array", count: (d) => d.length, sample: (d) => d.slice(0, 30).map((x) => `${x.storeID}:${x.storeName}`) },
  { id: "steam-featured", url: "https://store.steampowered.com/api/featuredcategories/?cc=in&l=english", kind: "json", count: (d) => Object.keys(d || {}).length, sample: (d) => {
      const specials = d?.specials?.items || [];
      return [`specials=${specials.length}`, ...specials.slice(0, 3).map((x) => `${x.name} | ${x.discount_percent}% | ${x.final_price / 100} ${x.currency} | exp=${x.discount_expiration || "none"}`)];
    } },
  { id: "steam-search-specials", url: "https://store.steampowered.com/search/results/?query&start=0&count=100&dynamic_data=&sort_by=_ASC&specials=1&infinite=1&cc=in&l=english", kind: "json", count: (d) => Number(d?.total_count || 0), sample: (d) => {
      const html = String(d?.results_html || "");
      const rows = html.match(/data-ds-appid="\d+"/g) || [];
      const free = (html.match(/Free To Play|Free Weekend|-100%/g) || []).slice(0, 5);
      return [`total_count=${d?.total_count}`, `rows=${rows.length}`, `html_len=${html.length}`, ...free];
    } },
  { id: "steam-free-weekend-search", url: "https://store.steampowered.com/search/results/?query&start=0&count=50&dynamic_data=&sort_by=_ASC&category1=998&specials=1&infinite=1&cc=in&l=english", kind: "json", count: (d) => Number(d?.total_count || 0), sample: (d) => [`total_count=${d?.total_count}`, `html_len=${String(d?.results_html || "").length}`] },
  { id: "steam-appdetails", url: "https://store.steampowered.com/api/appdetails?appids=730&cc=in&l=english", kind: "json", count: (d) => Object.keys(d || {}).length, sample: (d) => [`success=${d?.["730"]?.success}`, `name=${d?.["730"]?.data?.name}`, `is_free=${d?.["730"]?.data?.is_free}`] },
  { id: "epic-free-games", url: "https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=IN&allowCountries=IN", kind: "json", count: (d) => (d?.data?.Catalog?.searchStore?.elements || []).length, sample: (d) => (d?.data?.Catalog?.searchStore?.elements || []).slice(0, 4).map((x) => {
      const promo = x.promotions?.promotionalOffers?.[0]?.promotionalOffers?.[0] || x.promotions?.upcomingPromotionalOffers?.[0]?.promotionalOffers?.[0];
      return `${x.title} | ${x.effectiveDate ? "" : ""}end=${promo?.endDate || "none"} | price=${x.price?.totalPrice?.discountPrice ?? x.price?.totalPrice?.originalPrice}`;
    }) },
  { id: "epic-free-games-ipv4", url: "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=IN&allowCountries=IN", kind: "json", count: (d) => (d?.data?.Catalog?.searchStore?.elements || []).length, sample: () => [] },
  { id: "gog-catalog-discount", url: "https://catalog.gog.com/v1/catalog?limit=48&order=desc:discount&discount=between:25-100&productType=in:game&page=1&countryCode=IN&locale=en-US&currencyCode=INR", kind: "json", count: (d) => (d?.products || []).length, sample: (d) => (d?.products || []).slice(0, 3).map((x) => `${x.title} | ${x.price?.final?.amount} | -${x.price?.discount}%`) },
  { id: "gog-catalog-free", url: "https://catalog.gog.com/v1/catalog?limit=48&order=desc:discount&productType=in:game&page=1&countryCode=IN&locale=en-US&currencyCode=INR&discount=between:100-100", kind: "json", count: (d) => (d?.products || []).length, sample: (d) => (d?.products || []).slice(0, 3).map((x) => `${x.title} | ${x.price?.final?.amount}`) },
  { id: "gamerpower", url: "https://www.gamerpower.com/api/giveaways?sort-by=date", kind: "json-array", count: (d) => d.length, sample: (d) => d.slice(0, 2).map((x) => `${x.title} | ${x.type} | ${x.end_date || x.endDate || "no end"}`) },
  { id: "cheapshark-f2p", url: "https://www.cheapshark.com/api/1.0/deals?priceRange=0,0&sortBy=Popularity&pageSize=24", kind: "json-array", count: (d) => d.length, sample: (d) => d.slice(0, 2).map((x) => `${x.title} | store=${x.storeID}`) }
];

async function probe(target) {
  const started = Date.now();
  const entry = { id: target.id, url: target.url, ok: false, status: null, ms: 0 };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(target.url, { headers: { "User-Agent": UA, Accept: "application/json, text/html;q=0.9" }, signal: controller.signal });
    const body = await response.text();
    entry.status = response.status;
    entry.bytes = body.length;
    entry.type = response.headers.get("content-type") || "";
    entry.ok = response.ok;
    const clipped = body.slice(0, CLIP);
    try {
      const data = JSON.parse(body);
      try {
        entry.count = target.count ? target.count(data) : null;
        entry.sample = target.sample ? target.sample(data) : [];
      } catch (error) {
        entry.parseError = `sample: ${error.message}`;
      }
    } catch {
      entry.notJson = true;
      entry.excerpt = clipped.replace(/\s+/g, " ").slice(0, CLIP);
    }
  } catch (error) {
    entry.error = `${error.name}: ${error.message}`;
  } finally {
    clearTimeout(timer);
    entry.ms = Date.now() - started;
  }
  return entry;
}

const results = [];
for (const target of TARGETS) {
  results.push(await probe(target));
  console.log(`${target.id.padEnd(28)} ${results.at(-1).ok ? "OK " : "ERR"} status=${results.at(-1).status} count=${results.at(-1).count ?? "-"} ${results.at(-1).error || ""}`);
}

await mkdir(dirname(resolve(OUT)), { recursive: true });
await writeFile(resolve(OUT), JSON.stringify({ probedAt: new Date().toISOString(), results }, null, 2));
console.log(`\nwrote ${OUT}`);
