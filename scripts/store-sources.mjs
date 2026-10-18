// Store adapters are deliberately independent of the writer. No network work on import.
export const FAMOUS_TITLES = [
  "Grand Theft Auto",
  "Red Dead Redemption",
  "Cyberpunk",
  "Elden Ring",
  "Baldur's Gate",
  "Hogwarts",
  "Forza",
  "God of War",
  "The Witcher",
  "Resident Evil",
  "Assassin's Creed",
  "ARK",
  "Hades",
  "Hollow Knight",
  "Stardew Valley",
  "Terraria",
  "Sons of the Forest",
  "Helldivers",
  "Spider-Man",
  "Fallout",
  "Skyrim",
  "Call of Duty",
  "Battlefield",
  "Final Fantasy",
  "Subnautica",
];
export function isFamousTitle(title) {
  const key = String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return FAMOUS_TITLES.some((name) =>
    ` ${key} `.includes(` ${name.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `)
  );
}
export const MIN_OFFER_DISCOUNT = 50;
export const STEAM_SEARCH_DELAY_MS = 2500; // Stay below the observed search request-rate ceiling.
export const MAX_COLLECTION_MS = 115 * 60 * 1000; // Leave five minutes for publication in a two-hour job.
export function eligibleOffer(title, percent, floor = MIN_OFFER_DISCOUNT) {
  return (
    Number.isFinite(percent) && percent <= 99 && percent >= Math.max(MIN_OFFER_DISCOUNT, floor)
  );
}
export function collectionBudgetMs(minutes = process.env.SGU_SYNC_BUDGET_MINUTES) {
  const value = Number(minutes);
  return Number.isFinite(value) && value > 0
    ? Math.min(MAX_COLLECTION_MS, value * 60000)
    : MAX_COLLECTION_MS;
}
export function collectionDeadlineError() {
  const error = new Error(
    "Collection time budget reached; the unfinished source will resume on the next run"
  );
  error.code = "SGU_DEADLINE";
  return error;
}
export function endDate(value) {
  if (value === undefined || value === null || value === "") return "";
  const time = /^\d+(\.\d+)?$/.test(String(value)) ? Number(value) * 1000 : Date.parse(value);
  return Number.isFinite(time) && time > 0 ? new Date(time).toISOString() : "";
}
export function freeAccessKind(title, description = "") {
  return /\bfree (?:weekend|week|trial)|play for free|free to play (?:until|till)\b/i.test(
    `${title} ${description}`
  )
    ? "free-weekend"
    : "free-to-keep";
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function request(url, fetchImpl = fetch, asText = false, options = {}) {
  const clock = options.clock || Date.now;
  const deadline = options.deadline ?? clock() + MAX_COLLECTION_MS;
  const attempts = options.attempts ?? 3;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const remaining = deadline - clock();
    if (remaining <= 0) throw collectionDeadlineError();
    let retryAfter = 0;
    try {
      const response = await fetchImpl(String(url), {
        signal: AbortSignal.timeout(Math.max(1, Math.min(15000, Math.floor(remaining)))),
        headers: {
          "user-agent": "SikandarGamingUniverse-listings/3.0",
          accept: asText ? "text/html" : "application/json",
        },
      });
      if (!response.ok) {
        const header = response.headers?.get?.("retry-after");
        retryAfter = header
          ? /^\d+$/.test(header)
            ? Number(header) * 1000
            : Math.max(0, Date.parse(header) - clock())
          : response.status === 429
            ? 60000
            : 0;
        const error = new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
        error.noRetry =
          response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status);
        throw error;
      }
      const data = await (asText ? response.text() : response.json());
      return options.withResponse ? { data, headers: response.headers } : data;
    } catch (error) {
      lastError = error;
      if (error.noRetry || attempt + 1 >= attempts) throw error;
      const delay = Math.max(retryAfter || 0, (options.retryDelayMs ?? 1000) * 2 ** attempt);
      if (delay >= deadline - clock()) throw collectionDeadlineError();
      if (delay) await (options.sleepImpl || sleep)(delay);
    }
  }
  throw lastError;
}

// Enumerate to the source's end, not an arbitrary 100-page/10,000-game ceiling.
// Checkpoints contain accumulated rows AND a cursor, so a partial run cannot
// cause the tail of a catalogue to be permanently starved by restarting page 0.
export async function paginate({
  url,
  parse,
  pageSize = 60,
  maxPages = Infinity,
  offset = false,
  fetchImpl = fetch,
  delayMs = 200,
  stop,
  checkpoint,
  deadline,
  clock = Date.now,
  retryDelayMs = 1000,
  sleepImpl = sleep,
  onProgress,
}) {
  deadline ??= clock() + MAX_COLLECTION_MS;
  const saved = await checkpoint?.load();
  const items = Array.isArray(saved?.items) ? [...saved.items] : [];
  const seen = new Set(items.map((item) => String(item.dealID || item.id || item.sourceId || "")));
  let received = saved?.received || 0,
    page = saved?.nextPage || 0,
    pagesThisRun = 0,
    total = saved?.total,
    lastPage = saved?.lastPage;
  const startedAt = saved?.startedAt || new Date(clock()).toISOString();
  async function finish(complete, error) {
    const progress = {
      items,
      nextPage: page,
      received,
      startedAt,
      ...(Number.isFinite(total) ? { total } : {}),
      ...(Number.isSafeInteger(lastPage) ? { lastPage } : {}),
    };
    try {
      if (complete) await checkpoint?.clear();
      else await checkpoint?.save(progress);
    } catch (cacheError) {
      console.warn(`Checkpoint could not be saved: ${cacheError.message}`);
    }
    return {
      items,
      complete,
      error,
      pagesFetched: pagesThisRun,
      pagesCollected: page,
      received,
      total,
      ...(Number.isSafeInteger(lastPage) ? { lastPage } : {}),
      resumed: !!saved,
      cycleStartedAt: startedAt,
      ...(complete ? {} : { nextPage: page, nextOffset: received }),
    };
  }
  try {
    while (pagesThisRun < maxPages) {
      if (clock() >= deadline) return await finish(false, collectionDeadlineError().message);
      const next = new URL(url);
      if (offset) {
        next.searchParams.set("start", received);
        next.searchParams.set("count", pageSize);
      } else {
        next.searchParams.set(
          next.hostname.includes("gog.com") ? "page" : "pageNumber",
          next.hostname.includes("gog.com") ? page + 1 : page
        );
        next.searchParams.set(next.hostname.includes("gog.com") ? "limit" : "pageSize", pageSize);
      }
      const { data, headers } = await request(next, fetchImpl, false, {
        deadline,
        clock,
        retryDelayMs,
        sleepImpl,
        withResponse: true,
      });
      const result = parse(data, headers);
      if (!Array.isArray(result.items)) throw new Error("Unexpected source response");
      const boundary = result.lastPage ?? lastPage;
      if (!result.items.length && Number.isSafeInteger(boundary) && page < boundary)
        return await finish(false, "Source returned an empty page before its advertised last page");
      if (!result.items.length && Number.isFinite(result.total) && received < result.total)
        return await finish(false, "Source returned an empty page before its reported total");
      let added = 0;
      const collectedAt = new Date(clock()).toISOString();
      for (const item of result.items) {
        const key = String(item.dealID || item.id || item.sourceId || "");
        if (key && !seen.has(key)) {
          seen.add(key);
          items.push({ ...item, collectedAt });
          added++;
        }
      }
      if (result.items.length && !added) return await finish(false, "Source repeated a page");
      received += result.items.length;
      if (Number.isFinite(result.total)) total = result.total;
      if (Number.isSafeInteger(result.lastPage)) lastPage = result.lastPage;
      page++;
      pagesThisRun++;
      if (
        (Number.isSafeInteger(lastPage) && page > lastPage) ||
        !result.items.length ||
        (!Number.isFinite(total) &&
          !Number.isSafeInteger(lastPage) &&
          result.items.length < pageSize) ||
        (Number.isFinite(total) && received >= total) ||
        stop?.(result.items)
      )
        return await finish(true);
      if (pagesThisRun % 10 === 0) {
        onProgress?.({ pagesCollected: page, received, total });
        try {
          await checkpoint?.save({ items, nextPage: page, received, startedAt, total, lastPage });
        } catch (error) {
          console.warn(`Checkpoint: ${error.message}`);
        }
      }
      if (clock() + delayMs >= deadline)
        return await finish(false, collectionDeadlineError().message);
      if (delayMs) await sleepImpl(delayMs);
    }
    return await finish(false, `Explicit test/operator limit of ${maxPages} pages reached`);
  } catch (error) {
    return await finish(false, error.message);
  }
}
export async function fetchCheapSharkPages(options = {}) {
  const url = options.url || "https://www.cheapshark.com/api/1.0/deals?onSale=1&sortBy=Savings";
  const query = new URL(url).searchParams;
  const sortedBySavings =
    query.get("sortBy")?.toLowerCase() === "savings" && query.get("desc") !== "1";
  const result = await paginate({
    url,
    parse: (payload, headers) => {
      if (!Array.isArray(payload)) throw new Error("Expected a deals array");
      // CheapShark documents this header as the maximum 0-indexed pageNumber.
      // A full final page need not be followed by an empty page (it returns 400).
      const raw = headers?.get?.("x-total-page-count");
      const lastPage = raw !== undefined && raw !== null && raw !== "" ? Number(raw) : undefined;
      if (lastPage !== undefined && (!Number.isSafeInteger(lastPage) || lastPage < 0))
        throw new Error("Invalid CheapShark page boundary");
      return { items: payload, lastPage };
    },
    stop: (rows) =>
      sortedBySavings &&
      rows.every(
        (row) => Number.isFinite(Number(row.savings)) && Number(row.savings) < MIN_OFFER_DISCOUNT
      ),
    ...options,
  });
  return { ...result, scope: "advertised-api-page-range" };
}

export function text(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code) => {
      const n = code[0].toLowerCase() === "x" ? parseInt(code.slice(1), 16) : Number(code);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&(?:apos|#39);/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function attribute(html, name) {
  return html.match(new RegExp(`\\b${name}=["']([^"']*)["']`, "i"))?.[1] || "";
}
function classText(html, name) {
  return text(
    html.match(
      new RegExp(`<[^>]*class=["'][^"']*\\b${name}\\b[^"']*["'][^>]*>([\\s\\S]*?)<\\/`, "i")
    )?.[1]
  );
}
function amount(value) {
  if (value === undefined || value === null || value === "") return NaN;
  const numeric = String(value).replace(/[^0-9.-]/g, "");
  return /\d/.test(numeric) ? Number(numeric) : NaN;
}
function itemBase(source, id, title, store, url, now) {
  return {
    id: `${source}-${id}`,
    source,
    sourceId: String(id),
    title,
    store,
    sourceStore: store,
    url,
    platform: "PC",
    date: new Date(now).toISOString(),
    endDate: "",
    image: "",
    hidden: false,
    active: true,
    manualOverride: false,
    popular: isFamousTitle(title),
    order: isFamousTitle(title) ? 100 : 25,
  };
}
// Steam's featured categories are a sample. Search results provide the paged catalogue.
export function parseSteamSearch(payload, now = Date.now()) {
  if (
    !payload ||
    typeof payload.results_html !== "string" ||
    !Number.isFinite(Number(payload.total_count))
  )
    throw new Error("Unexpected Steam search response");
  const rows =
    payload.results_html.match(
      /<a\b[^>]*class=["'][^"']*search_result_row[^"']*["'][\s\S]*?<\/a>/gi
    ) || [];
  if (!rows.length && Number(payload.total_count) > 0 && payload.results_html.trim())
    throw new Error("Steam result markup changed");
  const items = rows.map((row) => {
    const id = attribute(row, "data-ds-appid");
    const title = classText(row, "title");
    // Packages and bundles are not individual full games.
    if (!/^\d+$/.test(id) || !title)
      return { id: attribute(row, "href") || row, unsupported: true };
    const originalRaw = attribute(row, "data-price-original");
    const saleRaw = attribute(row, "data-price-final");
    const original = originalRaw
      ? amount(originalRaw) / 100
      : amount(classText(row, "discount_original_price"));
    const sale = saleRaw ? amount(saleRaw) / 100 : amount(classText(row, "discount_final_price"));
    const percent = Math.abs(
      amount(attribute(row, "data-discount") || classText(row, "discount_pct"))
    );
    return {
      ...itemBase(
        "steam-search",
        id,
        title,
        "Steam",
        `https://store.steampowered.com/app/${id}/`,
        now
      ),
      image: attribute(row.match(/<img\b[^>]*>/i)?.[0] || "", "src"),
      originalPrice: Number.isFinite(original) ? original.toFixed(2) : "",
      salePrice: Number.isFinite(sale) ? sale.toFixed(2) : "",
      priceCurrency: "INR",
      discountPercent: percent,
      accessKind: /free weekend|play for free/i.test(text(row)) ? "free-weekend" : "",
      endDate: endDate(attribute(row, "data-discount-expiration")),
    };
  });
  return { items, total: Number(payload.total_count) };
}
export function fetchSteamSearch(options = {}) {
  return paginate({
    url: "https://store.steampowered.com/search/results/?specials=1&category1=998&infinite=1&json=1&cc=in&l=english",
    parse: (payload) => parseSteamSearch(payload),
    offset: true,
    pageSize: 50,
    delayMs: STEAM_SEARCH_DELAY_MS,
    ...options,
  });
}
export function steamSearchListings(rows, now = Date.now()) {
  const offers = [],
    free = [];
  for (const row of rows) {
    if (row.unsupported || !row.title || (row.endDate && Date.parse(row.endDate) <= now)) continue;
    const original = amount(row.originalPrice),
      sale = amount(row.salePrice);
    if (
      sale === 0 &&
      ((original > 0 && row.discountPercent === 100) || row.accessKind === "free-weekend")
    ) {
      free.push({
        ...row,
        lastVerified: row.collectedAt,
        accessKind: row.accessKind || "free-to-keep",
        giveawayType: "game",
        discount: "Free now",
      });
    } else if (
      original > sale &&
      sale > 0 &&
      eligibleOffer(row.title, row.discountPercent) &&
      eligibleOffer(row.title, (1 - sale / original) * 100)
    ) {
      offers.push({
        ...row,
        lastVerified: row.collectedAt,
        discount: `${row.discountPercent}% off`,
        description: `${row.title} is on sale on Steam. Check the store before buying.`,
      });
    }
  }
  return { offers, free };
}
export function normalizeSteamFree(payload, now = Date.now()) {
  return (payload?.specials?.items || []).flatMap((entry) => {
    const sale = amount(entry.final_price ?? entry.discounted_price),
      original = amount(entry.original_price);
    const end = endDate(entry.discount_expiration);
    const trial = entry.is_free_weekend === true;
    if (
      !/^\d+$/.test(String(entry.id)) ||
      !entry.name ||
      (end && Date.parse(end) <= now) ||
      !(trial || (sale === 0 && original > 0 && Number(entry.discount_percent) === 100))
    )
      return [];
    return [
      {
        ...itemBase(
          "steam-free",
          entry.id,
          entry.name,
          "Steam",
          `https://store.steampowered.com/app/${entry.id}/`,
          now
        ),
        accessKind: trial ? "free-weekend" : "free-to-keep",
        giveawayType: "game",
        image: entry.header_image || entry.large_capsule_image || "",
        endDate: end,
        originalPrice: original > 0 ? (original / 100).toFixed(2) : "",
        salePrice: "0.00",
        priceCurrency: "INR",
        discount: "Free now",
      },
    ];
  });
}
// Only an explicitly labelled trial purchase block can establish a free weekend.
// Never guess its end time from a paid discount countdown elsewhere on the page.
export function parseSteamFreeWeekend(html, candidate, now = Date.now()) {
  for (const block of html.split(
    /(?=<div[^>]*class=["'][^"']*game_area_purchase_game(?:\s|["']))/i
  )) {
    if (!/^<div[^>]*class=["\'][^"\']*game_area_purchase_game(?:\s|["\'])/i.test(block)) continue;
    if (!/play for free!|free weekend (?:ends|access|trial)|free to play until/i.test(text(block)))
      continue;
    const stamp =
      attribute(block, "data-timestamp") || block.match(/FreeWeekend[^\d]*(\d{10})/i)?.[1];
    const end = endDate(stamp);
    if (!end || Date.parse(end) <= now) continue;
    return {
      ...candidate,
      source: "steam-weekend",
      sourceId: String(candidate.sourceDealId || candidate.sourceId),
      id: `steam-weekend-${candidate.sourceDealId || candidate.sourceId}`,
      accessKind: "free-weekend",
      giveawayType: "game",
      endDate: end,
      salePrice: "0.00",
      discountPercent: 100,
      discount: "Free weekend",
    };
  }
  return null;
}
export function parseGogPage(payload) {
  if (!Array.isArray(payload?.products)) throw new Error("Unexpected GOG catalogue response");
  // Drop screenshots, tags and translations before accumulating a large catalogue.
  const fields = [
    "id",
    "title",
    "slug",
    "productType",
    "price",
    "discountEndDate",
    "storeLink",
    "coverHorizontal",
    "coverVertical",
  ];
  return {
    items: payload.products.map((product) =>
      Object.fromEntries(
        fields.filter((key) => product?.[key] !== undefined).map((key) => [key, product[key]])
      )
    ),
    total: Number(payload.productCount ?? payload.totalProducts),
  };
}
export function fetchGogPages(options = {}) {
  return paginate({
    url: "https://catalog.gog.com/v1/catalog?order=desc:discount&discounted=eq:true&productType=in:game&countryCode=IN&locale=en-US&currencyCode=USD",
    parse: parseGogPage,
    pageSize: 48,
    ...options,
  });
}
export function normalizeGog(products, now = Date.now()) {
  const offers = [],
    free = [];
  for (const product of products) {
    if (!product?.id || !product.title || (product.productType && product.productType !== "game"))
      continue;
    const price = product.price || {};
    const original = amount(price.baseMoney?.amount ?? price.basePrice),
      sale = amount(price.finalMoney?.amount ?? price.finalPrice);
    const currency = price.finalMoney?.currency || price.currency;
    if (price.baseMoney?.currency && price.baseMoney.currency !== currency) continue;
    if (!(original > 0 && sale >= 0 && sale < original) || !/^[A-Z]{3}$/.test(currency || ""))
      continue;
    const percent = (1 - sale / original) * 100;
    const url =
      product.storeLink || (product.slug ? `https://www.gog.com/en/game/${product.slug}` : "");
    if (!/^https:\/\/(?:www\.)?gog\.com\/(?:en\/)?game\//.test(url)) continue;
    const end = endDate(price.discountEndDate || product.discountEndDate);
    if (end && Date.parse(end) <= now) continue;
    const item = {
      ...itemBase("gog", product.id, product.title, "GOG", url, now),
      lastVerified: product.collectedAt,
      image: product.coverHorizontal || product.coverVertical || "",
      endDate: end,
      originalPrice: original.toFixed(2),
      salePrice: sale.toFixed(2),
      priceCurrency: currency,
      discountPercent: Math.min(99, Math.round(percent)),
      description: `${product.title} is on sale on GOG. Check the price and regional availability there.`,
    };
    if (sale === 0)
      free.push({
        ...item,
        accessKind: "free-to-keep",
        giveawayType: "game",
        discountPercent: 100,
        discount: "Free now",
      });
    else if (eligibleOffer(item.title, percent)) offers.push(item);
  }
  return { offers, free };
}

// A cache-backed scan of all discovered app pages. Four requests at a time,
// with a pacing delay; no sampling by popularity or by a fixed item count.
export async function checkSteamTrials(candidates, options = {}) {
  const clock = options.clock || Date.now,
    deadline = options.deadline ?? clock() + MAX_COLLECTION_MS;
  const checkpoint = options.checkpoint,
    saved = await checkpoint?.load();
  const byId = new Map();
  for (const candidate of candidates) {
    const id = String(candidate.url || "").match(
      /^https:\/\/store\.steampowered\.com\/app\/(\d+)\//
    )?.[1];
    if (id) byId.set(id, { ...candidate, sourceDealId: id, sourceId: id });
  }
  const checked = new Set(saved?.checkedIds || []);
  const found = new Map(
    (saved?.items || [])
      .filter((item) => !item.endDate || Date.parse(item.endDate) > clock())
      .map((item) => [item.sourceId, item])
  );
  const pending = [...byId].filter(([id]) => !checked.has(id));
  const errors = [];
  const startedAt = saved?.startedAt || new Date(clock()).toISOString();
  let inspectedThisRun = 0;
  async function persist(complete) {
    try {
      if (complete) await checkpoint?.clear();
      else
        await checkpoint?.save({
          items: [...found.values()],
          checkedIds: [...checked],
          nextPage: 0,
          received: checked.size,
          startedAt,
        });
    } catch (error) {
      console.warn(`Steam trial checkpoint: ${error.message}`);
    }
  }
  for (let index = 0; index < pending.length; index += 4) {
    if (clock() >= deadline) break;
    await Promise.all(
      pending.slice(index, index + 4).map(async ([id, candidate]) => {
        try {
          const html = await request(
            candidate.url + "?cc=in&l=english",
            options.fetchImpl || fetch,
            true,
            { ...options, deadline, clock }
          );
          // Consent/bot/login pages are not proof that a previously found trial ended.
          if (!/game_area_purchase_game|apphub_AppName/.test(html))
            throw new Error("Steam app page could not be verified");
          const trial = parseSteamFreeWeekend(html, candidate, clock());
          if (trial) found.set(id, { ...trial, lastVerified: new Date(clock()).toISOString() });
          else found.delete(id);
          checked.add(id);
          inspectedThisRun++;
        } catch (error) {
          if (errors.length < 10) errors.push(`${id}: ${error.message}`);
        }
      })
    );
    if (index % 40 === 0) {
      await persist(false);
      options.onProgress?.({ checked: checked.size, candidates: byId.size });
    }
    const delay = options.delayMs ?? 200;
    if (clock() + delay >= deadline) break;
    if (delay) await (options.sleepImpl || sleep)(delay);
  }
  const remaining = [...byId.keys()].filter((id) => !checked.has(id)).length;
  await persist(remaining === 0);
  return {
    items: [...found.values()],
    checkedIds: [...checked],
    complete: remaining === 0,
    candidates: byId.size,
    inspectedThisRun,
    remaining,
    resumed: !!saved,
    cycleStartedAt: startedAt,
    errors,
    ...(remaining && clock() >= deadline ? { error: collectionDeadlineError().message } : {}),
  };
}
