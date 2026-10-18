import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  paginate,
  request,
  fetchCheapSharkPages,
  eligibleOffer,
  collectionBudgetMs,
  MAX_COLLECTION_MS,
  checkSteamTrials,
  normalizeGog,
  steamSearchListings,
  normalizeSteamFree,
} from "../scripts/store-sources.mjs";
import { fileCheckpoint } from "../scripts/listing-checkpoints.mjs";
import {
  normalizeCheapSharkDeals,
  normalizeCheapSharkFreeGames,
  normalizeSteamSpecials,
  repairSteamPrices,
  mergeRefresh,
} from "../scripts/update-gamerpower.mjs";
const response = (data) => ({ ok: true, json: async () => data, text: async () => data });
const epoch = Date.parse("2026-09-12T02:17:00Z");
const stores = [{ storeID: "1", storeName: "Steam", isActive: 1 }];
const deal = (id, percent = 50) => ({
  dealID: String(id),
  gameID: String(id),
  storeID: "1",
  title: `Game ${id}`,
  savings: percent,
  normalPrice: "100",
  salePrice: String(100 - percent),
});
function memoryCheckpoint() {
  let state;
  return {
    load: async () => state && structuredClone(state),
    save: async (value) => {
      state = structuredClone(value);
    },
    clear: async () => {
      state = undefined;
    },
  };
}

test("production pagination passes 100 pages and 10,000 entries without truncation", async () => {
  let calls = 0;
  const result = await fetchCheapSharkPages({
    delayMs: 0,
    fetchImpl: async (url) => {
      calls++;
      const page = Number(new URL(url).searchParams.get("pageNumber"));
      return response(page < 201 ? Array.from({ length: 60 }, (_, i) => deal(page * 60 + i)) : []);
    },
  });
  assert.equal(calls, 202);
  assert.equal(result.items.length, 12060);
  assert.equal(result.complete, true);
  assert.equal(normalizeCheapSharkDeals(result.items, stores).length, 12060);
  const specials = result.items.map((item, i) => ({
    id: i + 1,
    name: item.title,
    original_price: 10000,
    final_price: 5000,
    discount_percent: 50,
  }));
  assert.equal(normalizeSteamSpecials({ specials: { items: specials } }).length, 12060);
  assert.equal(
    normalizeCheapSharkFreeGames(
      result.items.map((item) => ({ ...item, normalPrice: "0", salePrice: "0" })),
      stores
    ).length,
    12060
  );
});

test("50% rows are included and a descending savings scan stops only below 50%", async () => {
  const pages = [
    [deal(1, 99), deal(2, 50)],
    [deal(3, 49), deal(4, 25)],
  ];
  let calls = 0;
  const result = await fetchCheapSharkPages({
    pageSize: 2,
    delayMs: 0,
    fetchImpl: async () => response(pages[calls++]),
  });
  assert.equal(calls, 2);
  assert.equal(result.complete, true);
  assert.deepEqual(
    normalizeCheapSharkDeals(result.items, stores).map((item) => item.discountPercent),
    [99, 50]
  );
});

test("shared budget defaults to 115 minutes, can shorten, and cannot exceed 115", () => {
  assert.equal(collectionBudgetMs(""), MAX_COLLECTION_MS);
  assert.equal(collectionBudgetMs("broken"), MAX_COLLECTION_MS);
  assert.equal(collectionBudgetMs("120"), MAX_COLLECTION_MS);
  assert.equal(collectionBudgetMs("0.5"), 30000);
});

test("budget exhaustion saves the actual offset and resumes without renewing old verification times", async () => {
  let clock = epoch;
  const checkpoint = memoryCheckpoint(),
    starts = [];
  const options = {
    url: "https://example.test/catalog",
    offset: true,
    parse: (x) => x,
    delayMs: 0,
    pageSize: 60,
    checkpoint,
    clock: () => clock,
    fetchImpl: async (url) => {
      const start = Number(new URL(url).searchParams.get("start"));
      starts.push(start);
      clock += 100;
      return response({
        items: Array.from({ length: 2 }, (_, i) => ({ id: start + i + 1 })),
        total: 6,
      });
    },
  };
  const partial = await paginate({ ...options, deadline: epoch + 100 });
  assert.equal(partial.complete, false);
  assert.equal(partial.nextOffset, 2);
  assert.equal(partial.nextPage, 1);
  const oldTime = partial.items[0].collectedAt;
  clock += 86400000;
  const done = await paginate({ ...options, deadline: clock + 10000 });
  assert.equal(done.complete, true);
  assert.equal(done.resumed, true);
  assert.deepEqual(starts, [0, 2, 4]);
  assert.equal(done.items.length, 6);
  assert.equal(done.items[0].collectedAt, oldTime);
  assert.notEqual(done.items[2].collectedAt, oldTime);
  assert.equal(await checkpoint.load(), undefined);
});

test("expired budget never starts a request; premature empty pages remain incomplete at the same cursor", async () => {
  let calls = 0;
  const options = {
    url: "https://example.test/",
    parse: (x) => x,
    clock: () => epoch,
    delayMs: 0,
    fetchImpl: async () => {
      calls++;
      return response({ items: [], total: 100 });
    },
  };
  const expired = await paginate({ ...options, deadline: epoch });
  assert.equal(calls, 0);
  assert.equal(expired.complete, false);
  const empty = await paginate(options);
  assert.equal(empty.complete, false);
  assert.equal(empty.nextPage, 0);
  assert.match(empty.error, /empty page/);
});

test("429 Retry-After and transient errors retry with bounded backoff", async () => {
  let calls = 0,
    clock = epoch;
  const delays = [];
  const result = await request(
    "https://example.test/",
    async () => {
      calls++;
      if (calls === 1) return { ok: false, status: 429, headers: { get: () => "2" } };
      if (calls === 2) throw new Error("connection reset");
      return response({ done: true });
    },
    false,
    {
      deadline: epoch + 10000,
      clock: () => clock,
      sleepImpl: async (ms) => {
        delays.push(ms);
        clock += ms;
      },
    }
  );
  assert.deepEqual(result, { done: true });
  assert.equal(calls, 3);
  assert.deepEqual(delays, [2000, 2000]);
});

test("permanent HTTP errors are not hammered and retries cannot cross the deadline", async () => {
  let calls = 0;
  await assert.rejects(
    request(
      "https://example.test/",
      async () => {
        calls++;
        return { ok: false, status: 403 };
      },
      false,
      { retryDelayMs: 0 }
    ),
    /403/
  );
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(
    request(
      "https://example.test/",
      async () => {
        calls++;
        return { ok: false, status: 429, headers: { get: () => "100" } };
      },
      false,
      { deadline: epoch + 1000, clock: () => epoch }
    ),
    { code: "SGU_DEADLINE" }
  );
  assert.equal(calls, 1);
});

test("file checkpoints survive later daily runs, reject invalid states, and clear atomically", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sgu-checkpoint-"));
  try {
    let clock = epoch;
    const file = join(directory, "state.json"),
      cache = fileCheckpoint(file, "query-v2", { clock: () => clock });
    const state = {
      startedAt: new Date(epoch).toISOString(),
      nextPage: 4,
      received: 2,
      items: [{ id: "a", collectedAt: new Date(epoch).toISOString() }],
    };
    assert.equal(await cache.load(), null);
    await cache.save(state);
    clock += 2 * 86400000;
    assert.equal((await cache.load()).nextPage, 4, "not discarded before a third daily run");
    assert.equal(await fileCheckpoint(file, "changed-query", { clock: () => clock }).load(), null);
    clock = epoch + 8 * 86400000;
    assert.equal(await cache.load(), null);
    clock = epoch;
    for (const change of [
      { nextPage: -1 },
      { received: 0.1 },
      { startedAt: new Date(epoch + 1).toISOString() },
      { items: [null] },
      { items: [{ id: "a" }] },
    ]) {
      await cache.save({ ...state, ...change });
      assert.equal(await cache.load(), null);
    }
    await writeFile(file, "{");
    assert.equal(await cache.load(), null);
    await cache.save(state);
    assert.equal((await cache.load()).items[0].collectedAt, state.items[0].collectedAt);
    await cache.clear();
    assert.equal(await cache.load(), null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("49/50/99/100 boundaries are the same for popular and unknown titles", () => {
  for (const title of ["Cyberpunk 2077", "Unknown Game"]) {
    for (const [percent, expected] of [
      [25, false],
      [49, false],
      [49.99, false],
      [50, true],
      [99, true],
      [100, false],
    ]) {
      assert.equal(eligibleOffer(title, percent), expected);
      assert.equal(
        normalizeCheapSharkDeals([{ ...deal(1, percent), title }], stores).length,
        Number(expected)
      );
      const payload = {
        specials: {
          items: [
            {
              id: 1,
              name: title,
              original_price: 10000,
              final_price: (100 - percent) * 100,
              discount_percent: percent,
            },
          ],
        },
      };
      assert.equal(normalizeSteamSpecials(payload).length, Number(expected));
      if (percent === 100) assert.equal(normalizeSteamFree(payload).length, 1);
    }
  }
});

test("GOG, Steam search and CheapShark keep original page verification times through publishing", () => {
  const collectedAt = "2026-09-11T02:17:00.000Z";
  const cheap = normalizeCheapSharkDeals([{ ...deal(1), collectedAt }], stores);
  const steam = steamSearchListings(
    [
      {
        title: "Game",
        source: "steam-search",
        sourceId: "1",
        originalPrice: "100",
        salePrice: "50",
        discountPercent: 50,
        collectedAt,
      },
    ],
    epoch
  ).offers;
  const gog = normalizeGog(
    [
      {
        id: "1",
        title: "Game",
        slug: "game",
        price: {
          baseMoney: { amount: "100", currency: "USD" },
          finalMoney: { amount: "50", currency: "USD" },
        },
        collectedAt,
      },
    ],
    epoch
  ).offers;
  for (const [items, source] of [
    [cheap, "cheapshark"],
    [steam, "steam-search"],
    [gog, "gog"],
  ]) {
    const merged = mergeRefresh([], { complete: true, items }, source, epoch);
    assert.equal(merged[0].lastVerified, collectedAt);
  }
});

test("trial scan checks beyond 40 apps, saves progress and resumes the tail", async () => {
  let clock = epoch,
    calls = 0;
  const checkpoint = memoryCheckpoint();
  const candidates = Array.from({ length: 53 }, (_, i) => ({
    title: `Game ${i}`,
    url: `https://store.steampowered.com/app/${i + 1}/`,
  }));
  const options = {
    checkpoint,
    clock: () => clock,
    delayMs: 0,
    fetchImpl: async () => {
      calls++;
      clock += 10;
      return response(
        '<div class="game_area_purchase_game"><p>Play for free!</p><span data-timestamp="4093194600"></span></div>'
      );
    },
  };
  const partial = await checkSteamTrials(candidates, { ...options, deadline: epoch + 20 });
  assert.equal(partial.complete, false);
  assert.equal(partial.items.length, 2);
  const time = partial.items[0].lastVerified;
  clock += 86400000;
  const done = await checkSteamTrials(candidates, { ...options, deadline: clock + 10000 });
  assert.equal(done.complete, true);
  assert.equal(done.items.length, 53);
  assert.equal(done.items[0].lastVerified, time);
  assert.equal(done.inspectedThisRun, 51);
  assert.equal(calls, 53);
  assert.equal(await checkpoint.load(), undefined);
});

test("unverified Steam consent pages leave trial coverage incomplete", async () => {
  const result = await checkSteamTrials(
    [{ title: "Game", url: "https://store.steampowered.com/app/1/" }],
    { delayMs: 0, fetchImpl: async () => response("<html>Please sign in</html>") }
  );
  assert.equal(result.complete, false);
  assert.equal(result.remaining, 1);
  assert.equal(result.checkedIds.length, 0);
});

test("Steam price repair has no 20-item cap and respects an exhausted budget", async () => {
  const items = Array.from({ length: 45 }, (_, i) => ({
    title: `Game ${i}`,
    sourceDealId: String(i),
    discountPercent: 50,
    needsPagePrice: true,
  }));
  const fetcher = async () =>
    '<div class="discount_original_price">₹100</div><div class="discount_final_price">₹50</div>';
  const result = await repairSteamPrices(items, fetcher);
  assert.equal(result.items.length, 45);
  assert.equal(result.unresolved, 0);
  const partial = await repairSteamPrices(
    items,
    () => {
      throw new Error("must not request");
    },
    { deadline: 0 }
  );
  assert.equal(partial.unresolved, 45);
  assert.equal(partial.items.length, 0);
});

test("workflow retains daily cadence, two-hour limit and private resume cache", async () => {
  const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
  const workflow = await read(".github/workflows/update-gamerpower.yml");
  assert.match(workflow, /cron: "17 2 \* \* \*"/);
  assert.match(workflow, /timeout-minutes: 120/);
  assert.match(workflow, /SGU_SYNC_BUDGET_MINUTES: "115"/);
  assert.match(workflow, /actions\/cache\/restore@v4/);
  assert.match(workflow, /if: always\(\)\s+uses: actions\/cache\/save@v4/);
  assert.match(workflow, /touch .listing-sync\/state/);
  for (const file of [".gitignore", ".assetsignore"])
    assert.match(await read(file), /^\.listing-sync\/$/m);
  assert.match(
    await read("offers.html"),
    /50–99% off, with trusted stores and popular games first/
  );
});

test("Steam price rechecks enforce the new band if a deal changes during a long run", async () => {
  const item = {
    title: "Cyberpunk 2077",
    sourceDealId: "1",
    discountPercent: 75,
    needsPagePrice: true,
  };
  for (const sale of [100, 51, 0]) {
    const result = await repairSteamPrices(
      [item],
      async () =>
        `<div class="discount_original_price">₹100</div><div class="discount_final_price">₹${sale}</div>`
    );
    assert.equal(result.items.length, 0);
    assert.equal(result.unresolved, 0, "readable ineligible prices are confirmed removals");
  }
  const result = await repairSteamPrices(
    [item],
    async () =>
      '<div class="discount_original_price">₹100</div><div class="discount_final_price">₹50</div>'
  );
  assert.equal(result.items[0].discountPercent, 50);
  assert.equal(result.items[0].discount, "50% OFF");
  assert.equal(
    normalizeSteamSpecials({
      specials: {
        items: [
          {
            id: 1,
            name: item.title,
            original_price: 10000,
            final_price: 7500,
            discount_percent: 75,
          },
        ],
      },
    }).length,
    0
  );
});

test("rate limiting without Retry-After waits a full minute instead of rapid retries", async () => {
  let calls = 0,
    clock = epoch;
  const delays = [];
  await request(
    "https://example.test/",
    async () => (++calls === 1 ? { ok: false, status: 429 } : response([])),
    false,
    {
      clock: () => clock,
      deadline: epoch + 120000,
      sleepImpl: async (ms) => {
        delays.push(ms);
        clock += ms;
      },
    }
  );
  assert.deepEqual(delays, [60000]);
});
