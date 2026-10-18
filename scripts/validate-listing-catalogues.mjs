// Read-only full pagination check for integrated Steam/GOG/CheapShark adapters.
// Does not publish content. Epic direct paid coverage remains a separate gate.
import { deferredStatus } from "./listing-policy.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import {
  request,
  collectionBudgetMs,
  fetchCheapSharkPages,
  fetchSteamSearch,
  fetchGogPages,
  steamSearchListings,
  normalizeGog,
  STEAM_SEARCH_DELAY_MS,
} from "./store-sources.mjs";
import {
  CHEAPSHARK_STORES_URL,
  CHEAPSHARK_DEALS_URL,
  normalizeCheapSharkDeals,
} from "./update-gamerpower.mjs";
const deadline = Date.now() + collectionBudgetMs(process.env.SGU_VALIDATION_BUDGET_MINUTES || "10");
const settings = (name) => ({
  deadline,
  delayMs: name === "steam-search" ? STEAM_SEARCH_DELAY_MS : 500,
  onProgress: (state) => console.log(name, JSON.stringify(state)),
});
const dir = ".listing-audit/catalogue-validation";
await mkdir(dir, { recursive: true });
const jobs = [
  [
    "steam-search",
    async () => {
      const result = await fetchSteamSearch(settings("steam-search"));
      return { result, ...steamSearchListings(result.items) };
    },
  ],
  [
    "gog",
    async () => {
      const result = await fetchGogPages(settings("gog"));
      return { result, ...normalizeGog(result.items) };
    },
  ],
  [
    "cheapshark",
    async () => {
      const [result, stores] = await Promise.all([
        fetchCheapSharkPages({ ...settings("cheapshark"), url: CHEAPSHARK_DEALS_URL }),
        request(CHEAPSHARK_STORES_URL, fetch, false, { deadline }),
      ]);
      if (!Array.isArray(stores) || !stores.some((store) => store.storeID && store.storeName))
        throw new Error("Store directory schema changed");
      return { result, offers: normalizeCheapSharkDeals(result.items, stores), free: [] };
    },
  ],
];
const reports = await Promise.all(
  jobs
    .filter(([source]) => source !== "cheapshark")
    .map(async ([source, run]) => {
      try {
        const data = await run();
        await writeFile(`${dir}/${source}.json`, JSON.stringify(data));
        const { items, ...status } = data.result;
        return {
          source,
          ...status,
          count: items.length,
          qualifyingOffers: data.offers.length,
          freeClaims: data.free.length,
          sample: data.offers
            .slice(0, 2)
            .map(({ title, salePrice, originalPrice, priceCurrency, discountPercent, url }) => ({
              title,
              salePrice,
              originalPrice,
              priceCurrency,
              discountPercent,
              url,
            })),
        };
      } catch (error) {
        return { source, complete: false, error: error.message };
      }
    })
);
const summary = {
  checkedAt: new Date().toISOString(),
  scope:
    "Full pagination within bounded budget for active Steam/GOG adapters only; not all stores, trial pages or end-to-end publication validation.",
  deferred: ["cheapshark", "epic-paid-direct"].map((name) => ({ name, ...deferredStatus(name) })),
  reports,
};
await writeFile(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
for (const report of reports)
  console.log(
    `::notice title=Catalogue validation::${JSON.stringify(report).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`
  );
if (reports.some((report) => !report.complete)) process.exitCode = 1;
