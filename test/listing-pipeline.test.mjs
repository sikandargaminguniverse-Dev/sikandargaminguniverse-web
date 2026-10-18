import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile);
test("full updater writes separate source collections and preserves manual edits (offline integration)", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sgu-listings-"));
  try {
    await mkdir(join(directory, "content"));
    await writeFile(
      join(directory, "content/free-games.json"),
      JSON.stringify({
        items: [
          {
            source: "manual",
            title: "Editor pick",
            url: "https://example.test/",
            manualOverride: true,
          },
        ],
      })
    );
    await writeFile(
      join(directory, "content/offers.json"),
      JSON.stringify({
        items: [
          {
            source: "cheapshark",
            sourceId: "old",
            title: "Old popular 25% deal",
            discountPercent: 25,
            originalPrice: "100",
            salePrice: "75",
          },
          {
            source: "cheapshark",
            sourceId: "editor",
            title: "Editor record",
            discountPercent: 25,
            originalPrice: "100",
            salePrice: "75",
            manualOverride: true,
          },
        ],
      })
    );
    const fixtures = JSON.parse(
      await readFile(new URL("fixtures/store-catalogues.json", import.meta.url))
    );
    const module = new URL("../scripts/update-gamerpower.mjs", import.meta.url).href;
    const script = `
      const fixtures = ${JSON.stringify(fixtures)};
      const requested = [];
      globalThis.fetch = async (url) => {
        requested.push(String(url));
        let data = [];
        if (String(url).includes('featuredcategories')) data = { specials: { items: [] } };
        else if (String(url).includes('freeGamesPromotions')) data = { data: { Catalog: { searchStore: { elements: [] } } } };
        else if (String(url).includes('/stores')) data = [{ storeID: '1', storeName: 'Steam', isActive: 1 }];
        else if (String(url).includes('cheapshark.com/api/1.0/deals')) {
          data = new URL(url).searchParams.has('upperPrice')
            ? [{ dealID: 'f2p', gameID: 'f2p', title: 'Permanent Zero', storeID: '1', normalPrice: '0', salePrice: '0', steamReleaseDate: 1000000000 }]
            : [25, 49, 50, 99, 100].map(percent => ({ dealID: String(percent), gameID: String(percent), title: 'Discount ' + percent, storeID: '1', savings: percent, normalPrice: '100', salePrice: String(100 - percent) }));
        }
        else if (String(url).includes('/search/results')) data = fixtures.steam;
        else if (String(url).includes('catalog.gog.com')) data = fixtures.gog;
        return { ok: true, json: async () => data, text: async () => '<html></html>' };
      };
      await (await import(${JSON.stringify(module)})).main();
      if (requested.some(url => url.includes('cheapshark') || url.includes('/graphql'))) throw new Error('Deferred network request');
    `;
    await exec(process.execPath, ["--input-type=module", "-e", script], {
      cwd: directory,
      timeout: 20000,
    });
    const free = JSON.parse(await readFile(join(directory, "content/free-games.json")));
    const offers = JSON.parse(await readFile(join(directory, "content/offers.json")));
    assert.ok(free.items.some((x) => x.title === "Editor pick"));
    assert.ok(free.items.some((x) => x.source === "gog" && x.title === "A Gift"));
    assert.ok(free.items.some((x) => x.source === "steam-search" && x.title === "A & B"));
    assert.ok(offers.items.some((x) => x.title === "Cyberpunk 2077"));
    assert.ok(offers.items.every((x) => Number(x.salePrice) > 0));
    assert.equal(free.sourceStatus.gog.complete, true);
    assert.equal(free.collectionRun.minimumOfferDiscount, 50);
    assert.equal(free.collectionRun.budgetMinutes, 115);
    assert.deepEqual(
      offers.items.find((item) => item.title === "Old popular 25% deal"),
      {
        source: "cheapshark",
        sourceId: "old",
        title: "Old popular 25% deal",
        discountPercent: 25,
        originalPrice: "100",
        salePrice: "75",
      },
      "deferred records stay unchanged for later"
    );
    assert.equal(offers.sourceStatus.cheapshark.deferred, true);
    assert.equal(offers.sourceStatus.cheapshark.complete, false);
    assert.equal(offers.sourceStatus["epic-paid-direct"].deferred, true);
    assert.equal(
      offers.items.some((item) => item.title === "Editor record" && item.manualOverride),
      true
    );
    assert.ok(
      offers.items
        .filter((item) => !item.manualOverride && item.source !== "cheapshark")
        .every((item) => item.discountPercent >= 50 && item.discountPercent <= 99)
    );
    assert.equal(
      free.items.some((item) => item.title === "Discount 100"),
      false,
      "no new deferred-provider items collected"
    );
    const f2p = JSON.parse(await readFile(join(directory, "content/free-to-play.json")));
    assert.equal(
      f2p.items.some((item) => item.title === "Permanent Zero"),
      false
    );
    assert.ok(f2p.items.some((item) => item.source === "curated-f2p"));
    assert.equal(
      f2p.items.some((item) => item.title === "Discount 100"),
      false
    );
    assert.ok(free.items.filter((x) => x.source !== "manual").every((x) => x.lastVerified));
    assert.equal(
      new Set(free.items.map((x) => x.source + ":" + x.sourceId)).size,
      free.items.length
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("all-source failure leaves saved files and timestamps byte-for-byte unchanged", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sgu-failed-sync-"));
  try {
    await mkdir(join(directory, "content"));
    const saved = JSON.stringify({
      lastUpdated: "2026-09-01",
      items: [{ title: "Saved game", source: "manual", url: "https://example.test/" }],
    });
    const names = ["free-games", "offers", "giveaways", "free-to-play", "giveaway-channels"];
    for (const name of names) await writeFile(join(directory, `content/${name}.json`), saved);
    const module = new URL("../scripts/update-gamerpower.mjs", import.meta.url).href;
    const script = `
      globalThis.fetch = async () => { throw new Error('offline'); };
      await (await import(${JSON.stringify(module)})).main();
    `;
    await assert.rejects(
      exec(process.execPath, ["--input-type=module", "-e", script], {
        cwd: directory,
        timeout: 10000,
        env: { ...process.env, SGU_SYNC_BUDGET_MINUTES: "0.000001" },
      }),
      /All listing sources failed/
    );
    for (const name of names)
      assert.equal(await readFile(join(directory, `content/${name}.json`), "utf8"), saved);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
