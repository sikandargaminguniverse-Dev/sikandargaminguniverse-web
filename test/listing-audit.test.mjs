import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  auditBudgetMs,
  MAX_AUDIT_MS,
  auditSaved,
  auditSite,
  compareCoverage,
  fetchSnapshots,
  loadSaved,
  renderReport,
  runAudit,
  statusFor,
} from "../scripts/audit-listings.mjs";
import { summarize } from "../scripts/summarize-listing-audits.mjs";
const now = Date.parse("2026-09-14T00:00:00+05:30"),
  time = new Date(now).toISOString();
const base = {
  id: "game-1",
  source: "steam-search",
  sourceId: "1",
  title: "Game",
  store: "Steam",
  url: "https://store.steampowered.com/app/1/",
  originalPrice: "100",
  salePrice: "50",
  discountPercent: 50,
  priceCurrency: "INR",
  lastVerified: time,
};
const collection = (items) => ({
  items,
  lastUpdated: time,
  sourceStatus: { steam: { complete: true } },
});
const snapshot = (fields = {}) => ({ name: "steam", complete: true, checkedAt: time, ...fields });
const codes = (result) => result.map((f) => f.code);
async function workspace(fn) {
  const root = await mkdtemp(join(tmpdir(), "sgu-audit-"));
  try {
    await mkdir(join(root, "content"));
    for (const file of ["offers", "free-games", "free-to-play", "giveaways", "videos"])
      await writeFile(
        join(root, "content", file + ".json"),
        JSON.stringify(collection(file === "offers" ? [base] : []))
      );
    await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("each audit has a 175-minute checking budget inside the 180-minute job ceiling", () => {
  for (const value of ["", "-5", "NaN", "180", "999"])
    assert.equal(auditBudgetMs(value), MAX_AUDIT_MS);
  assert.equal(auditBudgetMs("2"), 120000);
});

test("unreadable collections are explicit problems, not valid empty feeds", async () =>
  workspace(async (root) => {
    await writeFile(join(root, "content/offers.json"), "{");
    await writeFile(join(root, "content/free-games.json"), '{"items":[null]}');
    const loaded = await loadSaved(root);
    assert.equal(loaded.findings.length, 2);
    assert.ok(loaded.findings.every((f) => f.code === "unreadable-collection"));
  }));

test("saved-data audit detects invalid paid/free prices, duplicates, stale feeds and unknown trial deadlines", () => {
  const collections = {
    offer: {
      ...collection([
        { ...base, discountPercent: 25 },
        { ...base, salePrice: "0", priceCurrency: "" },
      ]),
      lastUpdated: "2020-01-01",
      sourceStatus: {},
    },
    free: collection([
      { ...base, accessKind: "free-to-keep" },
      { ...base, id: "trial", accessKind: "free-weekend", salePrice: "0", endDate: "" },
    ]),
  };
  const found = codes(auditSaved(collections, now, ["offer", "free"]));
  for (const code of [
    "outside-offer-band",
    "duplicate-id",
    "stale-collection",
    "missing-coverage-status",
    "invalid-offer-price",
    "missing-currency",
    "paid-in-free-games",
    "unknown-free-deadline",
  ])
    assert.ok(found.includes(code), code);
});

test("same game on the same store can match across sources but not across editions or stores", () => {
  const saved = {
    offer: collection([{ ...base, source: "steam", sourceId: "other", title: "GAME!" }]),
  };
  const result = compareCoverage(
    saved,
    [
      snapshot({
        offer: [
          base,
          { ...base, sourceId: "2", title: "Game Deluxe" },
          { ...base, sourceId: "3", store: "GOG", url: "https://www.gog.com/en/game/game" },
        ],
      }),
    ],
    ["offer"],
    now
  );
  assert.equal(result.matched, 1);
  assert.equal(result.findings.filter((f) => f.code === "missing-listing").length, 2);
});

test("free-to-keep never matches a temporary trial or a permanently free game", () => {
  const free = {
    ...base,
    salePrice: "0",
    discountPercent: 100,
    endDate: "2099-01-01",
    accessKind: "free-to-keep",
  };
  const saved = {
    free: collection([{ ...free, accessKind: "free-weekend" }]),
    f2p: collection([free]),
  };
  const result = compareCoverage(saved, [snapshot({ free: [free] })], ["free", "f2p"], now);
  assert.ok(result.findings.some((f) => f.code === "missing-listing" && f.kind === "free"));
  assert.equal(result.matched, 0);
});

test("hidden and editorial exclusions are counted, not misreported as missing games", () => {
  const result = compareCoverage(
    { offer: collection([{ ...base, hidden: true, manualOverride: true }]) },
    [snapshot({ offer: [base] })],
    ["offer"],
    now
  );
  assert.equal(result.editorialExclusions, 1);
  assert.equal(result.findings.length, 0);
});

test("an expired or stale saved card does not satisfy a fresh source observation", () => {
  for (const change of [{ endDate: "2000-01-01" }, { lastVerified: "2000-01-01" }]) {
    const result = compareCoverage(
      { offer: collection([{ ...base, ...change }]) },
      [snapshot({ offer: [base] })],
      ["offer"],
      now
    );
    assert.ok(result.findings.some((f) => f.code === "missing-listing"));
  }
});

test("partial feeds report observed missing games but never declare unseen games expired", () => {
  const result = compareCoverage(
    { offer: collection([base]) },
    [
      snapshot({
        complete: false,
        error: "429",
        offer: [{ ...base, sourceId: "2", title: "New Game" }],
      }),
    ],
    ["offer"],
    now
  );
  assert.ok(codes(result.findings).includes("missing-listing"));
  assert.ok(codes(result.findings).includes("audit-source-incomplete"));
  assert.ok(codes(result.findings).includes("saved-listing-not-reconfirmed"));
  assert.ok(result.findings.every((f) => !f.code.includes("expired")));
});

test("old resumed observations cannot become fresh verification or a confirmed missing game", () => {
  const result = compareCoverage(
    { offer: collection([base]) },
    [snapshot({ offer: [{ ...base, lastVerified: "2020-01-01" }] })],
    ["offer"],
    now
  );
  assert.equal(result.matched, 0);
  assert.ok(codes(result.findings).includes("old-audit-observation"));
  assert.ok(codes(result.findings).includes("saved-listing-not-reconfirmed"));
  assert.equal(codes(result.findings).includes("missing-listing"), false);
});

test("changed prices are reported only for comparable currencies", () => {
  const sameCurrency = compareCoverage(
    { offer: collection([base]) },
    [snapshot({ offer: [{ ...base, salePrice: "25" }] })],
    ["offer"],
    now
  );
  assert.ok(codes(sameCurrency.findings).includes("price-changed"));
  const otherCurrency = compareCoverage(
    { offer: collection([base]) },
    [snapshot({ offer: [{ ...base, salePrice: "25", priceCurrency: "USD" }] })],
    ["offer"],
    now
  );
  assert.equal(codes(otherCurrency.findings).includes("price-changed"), false);
});

test("coverage comparisons include all 12,060 missing games, not just a report preview", () => {
  const offers = Array.from({ length: 12060 }, (_, i) => ({
    ...base,
    sourceId: String(i),
    title: `Game ${i}`,
  }));
  const result = compareCoverage(
    { offer: collection([]) },
    [snapshot({ offer: offers })],
    ["offer"],
    now
  );
  assert.equal(result.observed, 12060);
  assert.equal(result.findings.length, 12060);
});

test("site checker catches broken local files without treating external links as validated", async () =>
  workspace(async (root) => {
    await writeFile(
      join(root, "index.html"),
      '<a href="missing.html">Broken</a><a href="https://example.test/">External</a><script src="missing.js"></script><script>const x = "href=not-a-tag"</script>'
    );
    const { collections } = await loadSaved(root);
    const found = await auditSite(root, collections, now);
    assert.equal(found.filter((f) => f.code === "missing-local-target").length, 2);
    assert.ok(!JSON.stringify(found).includes("not-a-tag"));
  }));

test("active adapters complete while CheapShark is deferred without requests (offline fixtures)", async () =>
  workspace(async (root) => {
    const fixtures = JSON.parse(
      await readFile(new URL("fixtures/store-catalogues.json", import.meta.url))
    );
    const urls = [];
    const results = await fetchSnapshots(
      "free",
      { free: collection([]) },
      {
        root,
        now,
        clock: () => now,
        delayMs: 0,
        retryDelayMs: 0,
        fetchImpl: async (url) => {
          urls.push(String(url));
          let data;
          if (String(url).includes("/stores"))
            data = [{ storeID: "1", storeName: "Steam", isActive: 1 }];
          else if (String(url).includes("cheapshark"))
            data = [
              {
                dealID: "free",
                gameID: "free",
                title: "Paid Game Free",
                storeID: "1",
                normalPrice: "100",
                salePrice: "0",
              },
              {
                dealID: "f2p",
                gameID: "f2p",
                title: "Permanent",
                storeID: "1",
                normalPrice: "0",
                salePrice: "0",
                steamReleaseDate: 1000000000,
              },
            ];
          else if (String(url).includes("/search/results")) data = fixtures.steam;
          else if (String(url).includes("catalog.gog")) data = fixtures.gog;
          else if (String(url).includes("featuredcategories")) data = { specials: { items: [] } };
          else if (String(url).includes("freeGamesPromotions"))
            data = { data: { Catalog: { searchStore: { elements: [] } } } };
          else data = [];
          return {
            ok: true,
            json: async () => data,
            text: async () => '<div class="apphub_AppName">Fixture game, no trial</div>',
          };
        },
      }
    );
    assert.ok(results.filter((result) => !result.deferred).every((result) => result.complete));
    const cheap = results.find((result) => result.name === "cheapshark");
    assert.equal(cheap.deferred, true);
    assert.equal(cheap.complete, false);
    assert.ok(!urls.some((url) => url.includes("cheapshark")));
  }));

test("read-only bots retry incomplete comparisons, preserve content, and save every pass", async () =>
  workspace(async (root) => {
    const before = await readFile(join(root, "content/offers.json"), "utf8");
    let passes = 0;
    const report = await runAudit("offers", {
      root,
      now,
      clock: () => now,
      recheckDelayMs: 0,
      fetchSnapshots: async () => {
        passes++;
        return [
          passes < 3
            ? snapshot({ complete: false, error: "offline" })
            : snapshot({ offer: [base] }),
        ];
      },
    });
    assert.equal(passes, 3);
    assert.equal(report.attempts.length, 3);
    assert.equal(report.status, "ok");
    assert.equal(await readFile(join(root, "content/offers.json"), "utf8"), before);
    const saved = JSON.parse(await readFile(join(root, ".listing-audit/reports/offers.json")));
    assert.equal(saved.attempts[0].sources[0].complete, false);
    assert.equal(saved.attempts[2].sources[0].complete, true);
  }));

test("audits finish early when complete and mark insufficient recheck time as incomplete", async () =>
  workspace(async (root) => {
    const options = {
      root,
      now,
      clock: () => now,
      fetchSnapshots: async () => [snapshot({ offer: [base] })],
    };
    assert.equal((await runAudit("offers", options)).attempts.length, 1);
    const partial = await runAudit("offers", {
      ...options,
      budgetMs: 10,
      recheckDelayMs: 20,
      fetchSnapshots: async () => [snapshot({ complete: false })],
    });
    assert.equal(partial.attempts.length, 1);
    assert.ok(codes(partial.findings).includes("audit-budget-exhausted"));
    assert.notEqual(partial.status, "ok");
  }));

test("an already exhausted budget does not start a network pass", async () =>
  workspace(async (root) => {
    let clock = now;
    const report = await runAudit("offers", {
      root,
      now,
      budgetMs: 1,
      clock: () => clock++,
      fetchSnapshots: async () => {
        throw new Error("must not fetch");
      },
    });
    assert.equal(report.attempts.length, 0);
    assert.ok(codes(report.findings).includes("audit-budget-exhausted"));
  }));

test("reports cap only human previews, escape source text, and do not hide findings in JSON", () => {
  const report = {
    bot: "offers",
    status: "issues",
    asOf: time,
    budgetMinutes: 175,
    attempts: [],
    summary: { error: 150 },
    limitations: [],
    findings: Array.from({ length: 150 }, () => ({
      severity: "error",
      code: "missing-listing",
      title: "<script>@all ![x](https://evil.test)</script>",
      message: "Missing",
    })),
  };
  const markdown = renderReport(report);
  assert.match(markdown, /Showing 100 of 150/);
  assert.equal(markdown.includes("<script>"), false);
  assert.equal(markdown.includes("@all"), false);
  assert.equal(markdown.includes("![x]("), false);
  assert.equal(report.findings.length, 150);
});

test("summaries never turn a missing report, failed test job or failed collection into green", async () =>
  workspace(async (root) => {
    const dir = join(root, ".listing-audit/reports");
    assert.equal(
      (await summarize(dir, { collectionResult: "success", checksResult: "success" })).ok,
      false
    );
    for (const bot of ["offers", "free", "site"])
      await writeFile(
        join(dir, `${bot}.json`),
        JSON.stringify({
          bot,
          status: "ok",
          findings: [],
          attempts: [],
          summary: {},
          limitations: [],
        })
      );
    assert.equal(
      (await summarize(dir, { collectionResult: "failure", checksResult: "success" })).ok,
      false
    );
    assert.equal(
      (await summarize(dir, { collectionResult: "success", checksResult: "failure" })).ok,
      false
    );
    assert.equal(
      (await summarize(dir, { collectionResult: "success", checksResult: "success" })).ok,
      true
    );
    await writeFile(
      join(dir, "offers.json"),
      JSON.stringify({
        bot: "offers",
        status: "ok",
        findings: [{ severity: "error" }],
        attempts: [],
        summary: {},
        limitations: [],
      })
    );
    assert.equal(
      (await summarize(dir, { collectionResult: "success", checksResult: "success" })).ok,
      false
    );
  }));

test("checker workflow runs after daily collection, uses independent limits, uploads failures and reports one issue", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/update-gamerpower.yml", import.meta.url),
    "utf8"
  );
  for (const pattern of [
    /cron: "17 2 \* \* \*"/,
    /needs: update-listings/,
    /bot: \[offers, free, site\]/,
    /timeout-minutes: 180/,
    /fail-fast: false/,
    /SGU_AUDIT_BUDGET_MINUTES: "175"/,
    /issues: write/,
    /github.rest.issues.update/,
    /include-hidden-files: true/,
    /needs: \[update-listings, check-listings\]/,
  ])
    assert.match(workflow, pattern);
  for (const file of [".gitignore", ".assetsignore"])
    assert.match(
      await readFile(new URL("../" + file, import.meta.url), "utf8"),
      /^\.listing-audit\/$/m
    );
  assert.equal(statusFor([{ severity: "unverified" }]), "incomplete");
});

test("site checker parses inline scripts and structured JSON without executing scripts", async () =>
  workspace(async (root) => {
    await writeFile(
      join(root, "index.html"),
      '<script>throw new Error("must not execute");</script><script type="application/ld+json">{"bad":</script><script>var = ;</script>'
    );
    const { collections } = await loadSaved(root);
    const findings = await auditSite(root, collections, now);
    assert.equal(findings.filter((f) => f.code === "invalid-inline-script").length, 2);
    assert.equal(findings.filter((f) => f.code === "missing-core-page").length, 2);
  }));

test("explicit permanent free-to-play records are flagged in limited-time Free Games", () => {
  const result = auditSaved(
    {
      free: collection([
        { ...base, salePrice: "0", sourceType: "Free-to-play game", provenFree: true },
      ]),
    },
    now,
    ["free"]
  );
  assert.ok(codes(result).includes("permanent-in-free-games"));
});

test("deferred providers are explicitly excluded, never marked verified", async () =>
  workspace(async (root) => {
    const snapshots = await fetchSnapshots(
      "offers",
      { offer: collection([]) },
      {
        root,
        now,
        clock: () => now,
        delayMs: 0,
        retryDelayMs: 0,
        fetchImpl: async (url) => {
          let data = [];
          if (String(url).includes("/stores")) data = [{ storeID: "1", storeName: "Steam" }];
          else if (String(url).includes("/search/results"))
            data = { success: 1, results_html: "", total_count: 0 };
          else if (String(url).includes("catalog.gog")) data = { products: [], productCount: 0 };
          else if (String(url).includes("featuredcategories")) data = { specials: { items: [] } };
          return { ok: true, json: async () => data };
        },
      }
    );
    assert.equal(snapshots.find((source) => source.name === "cheapshark").deferred, true);
    const epic = snapshots.find((source) => source.name === "epic-paid-direct");
    assert.equal(epic.complete, false);
    assert.equal(epic.scope, "deferred");
    assert.equal(epic.enabled, false);
    const findings = compareCoverage({ offer: collection([]) }, snapshots, ["offer"], now).findings;
    assert.equal(
      statusFor(findings),
      "ok",
      "active-source checks are scoped to the accepted release"
    );
    assert.equal(findings.filter((f) => f.code === "source-deferred").length, 2);
  }));

test("free checker discovers new Steam trials and does not restrict itself to saved ones", async () =>
  workspace(async (root) => {
    const visited = [];
    const saved = {
      ...base,
      sourceId: "22",
      url: "https://store.steampowered.com/app/22/",
      accessKind: "free-weekend",
    };
    const results = await fetchSnapshots(
      "free",
      { free: collection([saved]) },
      {
        root,
        now,
        clock: () => now,
        delayMs: 0,
        retryDelayMs: 0,
        fetchImpl: async (url) => {
          const path = String(url);
          visited.push(path);
          let data = [];
          if (path.includes("/stores")) data = [{ storeID: "1", storeName: "Steam" }];
          else if (path.includes("/search/results"))
            data = {
              results_html:
                '<a class="search_result_row" data-ds-appid="11" data-price-original="20000" data-price-final="10000" data-discount="50"><span class="title">New trial</span></a>',
              total_count: 1,
            };
          else if (path.includes("catalog.gog")) data = { products: [], productCount: 0 };
          else if (path.includes("featuredcategories")) data = { specials: { items: [] } };
          else if (path.includes("freeGamesPromotions"))
            data = { data: { Catalog: { searchStore: { elements: [] } } } };
          return {
            ok: true,
            json: async () => data,
            text: async () =>
              '<div class="game_area_purchase_game"><p>Play for free!</p><span data-timestamp="4093194600">Free weekend ends</span></div>',
          };
        },
      }
    );
    const trials = results.find((result) => result.name === "steam-trials");
    assert.equal(trials.complete, true);
    assert.equal(trials.candidates, 2);
    assert.deepEqual(trials.free.map((item) => item.sourceId).sort(), ["11", "22"]);
    assert.ok(visited.some((url) => url.includes("/app/11/")));
    assert.ok(visited.some((url) => url.includes("/app/22/")));
  }));

test("failed Steam candidate discovery cannot yield a complete trial check", async () =>
  workspace(async (root) => {
    const results = await fetchSnapshots(
      "free",
      { free: collection([]) },
      {
        root,
        now,
        clock: () => now,
        delayMs: 0,
        retryDelayMs: 0,
        fetchImpl: async (url) => {
          let data = [];
          if (String(url).includes("/stores")) data = [{ storeID: "1", storeName: "Steam" }];
          else if (String(url).includes("/search/results")) data = { error: "changed schema" };
          else if (String(url).includes("catalog.gog")) data = { products: [], productCount: 0 };
          else if (String(url).includes("featuredcategories")) data = { specials: { items: [] } };
          else if (String(url).includes("freeGamesPromotions"))
            data = { data: { Catalog: { searchStore: { elements: [] } } } };
          return { ok: true, json: async () => data };
        },
      }
    );
    const trials = results.find((result) => result.name === "steam-trials");
    assert.equal(trials.complete, false);
    assert.match(trials.error, /candidate discovery was incomplete/);
  }));

test("PR validation checks the proposed SHA with no publishing credentials or production writes", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/validate-listings-pr.yml", import.meta.url),
    "utf8"
  );
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /contents: read/);
  assert.match(workflow, /ref: \$\{\{ github.event.pull_request.head.sha \}\}/);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(
    workflow,
    /contents: write|issues: write|git push|git commit|default_branch|pull_request_target/
  );
});
