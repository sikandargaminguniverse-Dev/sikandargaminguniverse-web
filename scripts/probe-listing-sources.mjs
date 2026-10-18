// Read-only network preflight. A page sample is NOT a catalogue completeness check.
import { mkdir, writeFile } from "node:fs/promises";
import { deferredStatus } from "./listing-policy.mjs";
import { request, parseSteamSearch, parseGogPage } from "./store-sources.mjs";
import {
  CHEAPSHARK_STORES_URL,
  STEAM_SPECIALS_URL,
  EPIC_PROMOTIONS_URL,
  GAMERPOWER_API_URL,
} from "./update-gamerpower.mjs";
const query =
  '{Catalog{searchStore(country:"IN",allowCountries:"IN",locale:"en-US",category:"games/edition/base",onSale:true,count:2,start:0){elements{id namespace title productSlug offerType categories{path} catalogNs{mappings{pageSlug pageType}} keyImages{type url} price(country:"IN"){totalPrice{originalPrice discountPrice currencyCode currencyInfo{decimals}} lineOffers{appliedRules{endDate}}}} paging{count total}}}}';
const epic = new URL("https://store.epicgames.com/graphql");
epic.searchParams.set("query", query);
const sources = [
  [
    "cheapshark-page",
    "https://www.cheapshark.com/api/1.0/deals?onSale=1&sortBy=Savings&pageNumber=0&pageSize=60",
    Array.isArray,
  ],
  ["cheapshark-stores", CHEAPSHARK_STORES_URL, Array.isArray],
  ["steam-featured", STEAM_SPECIALS_URL, (d) => Array.isArray(d?.specials?.items)],
  ["epic-free", EPIC_PROMOTIONS_URL, (d) => Array.isArray(d?.data?.Catalog?.searchStore?.elements)],
  ["gamerpower", GAMERPOWER_API_URL, Array.isArray],
  [
    "gog",
    "https://catalog.gog.com/v1/catalog?limit=2&page=1&order=desc:discount&discounted=eq:true&productType=in:game&countryCode=IN&locale=en-US&currencyCode=USD",
    (d) => Array.isArray(d?.products),
  ],
  [
    "steam-search",
    "https://store.steampowered.com/search/results/?specials=1&category1=998&infinite=1&json=1&cc=in&l=english&start=0&count=2",
    (d) => typeof d?.results_html === "string" && Number.isFinite(Number(d.total_count)),
  ],
  [
    "epic-paid-post",
    epic.href,
    (d) => !d?.errors?.length && Array.isArray(d?.data?.Catalog?.searchStore?.elements),
  ],
  [
    "epic-paid-direct",
    epic.href,
    (d) => !d?.errors?.length && Array.isArray(d?.data?.Catalog?.searchStore?.elements),
  ],
];
await mkdir(".listing-audit/preflight", { recursive: true });
const annotation = (title, value) =>
  console.log(
    `::notice title=${title}::${JSON.stringify(value).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`
  );
const reports = await Promise.all(
  sources
    .filter(([name]) => !name.startsWith("cheapshark") && !name.startsWith("epic-paid"))
    .map(async ([name, url, valid]) => {
      try {
        const fetchImpl = (url, init) =>
          fetch(name === "epic-paid-post" ? "https://store.epicgames.com/graphql" : url, {
            ...init,
            ...(name === "epic-paid-post"
              ? { method: "POST", body: JSON.stringify({ query }) }
              : {}),
            headers: {
              ...init.headers,
              ...(name.startsWith("epic-paid")
                ? {
                    referer: "https://store.epicgames.com/",
                    origin: "https://store.epicgames.com",
                    "content-type": "application/json",
                  }
                : {}),
            },
          });
        const { data, headers } = await request(url, fetchImpl, false, {
          attempts: 2,
          deadline: Date.now() + 60000,
          withResponse: true,
        });
        if (name === "cheapshark-page")
          annotation("CheapShark paging header", {
            maxPage: headers?.get("x-total-page-count"),
            count: data?.length,
            lastSavings: data?.at?.(-1)?.savings,
          });
        await writeFile(`.listing-audit/preflight/${name}.json`, JSON.stringify(data, null, 2));
        if (name === "steam-search") {
          const parsed = parseSteamSearch(data);
          annotation("Steam parsed sample", {
            total: parsed.total,
            returned: parsed.items.length,
            items: parsed.items.slice(0, 2),
          });
        }
        if (name === "gog") annotation("GOG parsed sample", parseGogPage(data));
        if (name.startsWith("epic-paid")) annotation("Epic response", data);
        if (!valid(data))
          throw new Error(
            `Unexpected response schema: ${JSON.stringify(data?.errors || data).slice(0, 1000)}`
          );
        return { name, ok: true, url };
      } catch (error) {
        return { name, ok: false, url, error: error.message };
      }
    })
);
await writeFile(
  ".listing-audit/preflight/summary.json",
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      scope: "Read-only active-source samples, not full catalogue coverage",
      deferred: ["cheapshark", "epic-paid-direct"].map((name) => ({
        name,
        ...deferredStatus(name),
      })),
      reports,
    },
    null,
    2
  )
);
console.log(JSON.stringify(reports, null, 2));
annotation(
  "Store preflight",
  reports.map(({ name, ok, error }) => ({ name, ok, error }))
);
if (reports.some((report) => !report.ok)) process.exitCode = 1;
