import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isDeferredListing, isDeferredSource, deferredStatus } from "../scripts/listing-policy.mjs";
const exec = promisify(execFile);

test("supported release explicitly defers providers without claiming successful verification", () => {
  for (const source of ["cheapshark", "cheapshark-free", "epic-paid-direct"]) {
    assert.equal(isDeferredListing({ source, manualOverride: true }), true);
    assert.equal(isDeferredSource(source), true);
    const status = deferredStatus(source);
    assert.equal(status.complete, false);
    assert.equal(status.enabled, false);
    assert.equal(status.deferred, true);
    assert.ok(status.reason);
  }
  for (const source of [
    "steam",
    "steam-search",
    "steam-weekend",
    "gog",
    "epic",
    "gamerpower",
    "curated-f2p",
    "manual",
  ]) {
    assert.equal(isDeferredListing({ source }), false);
    assert.equal(isDeferredSource(source), false);
  }
});

test("PR network scripts call only active sources and do not modify content (offline integration)", async () => {
  const root = await mkdtemp(join(tmpdir(), "sgu-supported-"));
  try {
    await mkdir(join(root, "content"));
    const sentinel = '{"keep":"saved data"}';
    await writeFile(join(root, "content/offers.json"), sentinel);
    for (const file of ["probe-listing-sources.mjs", "validate-listing-catalogues.mjs"]) {
      const module = new URL("../scripts/" + file, import.meta.url).href;
      const script = `
        const requested = [];
        globalThis.fetch = async url => {
          requested.push(String(url));
          let data = [];
          if (String(url).includes('featuredcategories')) data = { specials: { items: [] } };
          if (String(url).includes('/search/results')) data = { results_html: '', total_count: 0 };
          if (String(url).includes('catalog.gog')) data = { products: [], productCount: 0 };
          if (String(url).includes('freeGamesPromotions')) data = { data: { Catalog: { searchStore: { elements: [] } } } };
          return { ok: true, json: async () => data, headers: new Headers() };
        };
        await import(${JSON.stringify(module)});
        if (requested.some(url => (url.includes('cheapshark') || url.includes('/graphql')))) throw new Error('Deferred network request');
        if (!requested.length) throw new Error('Active checks must still run');
      `;
      await exec(process.execPath, ["--input-type=module", "-e", script], {
        cwd: root,
        timeout: 10000,
      });
      assert.equal(await readFile(join(root, "content/offers.json"), "utf8"), sentinel);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
