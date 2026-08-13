#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const API_URL = process.env.GAMERPOWER_API_URL || "https://www.gamerpower.com/api/giveaways?sort-by=date";
const FREE_GAMES_FILE = resolve("content/free-games.json");
const OFFERS_FILE = resolve("content/offers.json");

async function readCollection(path) {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8"));
    return {
      lastUpdated: parsed.lastUpdated || "",
      items: Array.isArray(parsed.items) ? parsed.items : []
    };
  } catch (error) {
    if (error.code === "ENOENT") return { lastUpdated: "", items: [] };
    throw error;
  }
}

function isoDate(value) {
  if (!value || value === "N/A") return "";
  const normalized = String(value).trim().replace(" ", "T");
  const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized) ? normalized : `${normalized}Z`;
  const date = new Date(withZone);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function generatedItem(entry, previous) {
  const worth = entry.worth && entry.worth !== "N/A" ? `Worth ${entry.worth}` : entry.type || "Giveaway";
  return {
    id: `gamerpower-${entry.id}`,
    source: "gamerpower",
    sourceId: String(entry.id),
    sourceType: entry.type || "",
    image: entry.image || entry.thumbnail || "",
    title: entry.title || "",
    description: entry.description || "",
    url: entry.open_giveaway_url || entry.open_giveaway || entry.gamerpower_url || "",
    platform: entry.platforms || "",
    date: isoDate(entry.published_date),
    endDate: isoDate(entry.end_date),
    discount: worth,
    order: Number.isFinite(Number(previous?.order)) ? Number(previous.order) : 0,
    hidden: previous?.hidden === true,
    manualOverride: false
  };
}

function mergeCollection(existing, apiEntries) {
  const previousAutomated = new Map(
    existing.items
      .filter((item) => item && item.source === "gamerpower" && item.sourceId)
      .map((item) => [String(item.sourceId), item])
  );
  const manualItems = existing.items.filter(
    (item) => item && (item.source !== "gamerpower" || !item.sourceId)
  );
  const seen = new Set();

  const automatedItems = apiEntries.map((entry) => {
    const sourceId = String(entry.id);
    const previous = previousAutomated.get(sourceId);
    seen.add(sourceId);

    if (previous?.manualOverride === true) {
      return {
        ...previous,
        id: previous.id || `gamerpower-${sourceId}`,
        source: "gamerpower",
        sourceId
      };
    }
    return generatedItem(entry, previous);
  });

  // An overridden item remains under the editor's control even after it leaves
  // the active API feed. Turn off the override to let automation remove it.
  const retainedOverrides = [...previousAutomated.entries()]
    .filter(([sourceId, item]) => !seen.has(sourceId) && item.manualOverride === true)
    .map(([, item]) => item);

  return manualItems
    .concat(retainedOverrides, automatedItems)
    .filter((item) => item && item.title)
    .sort((a, b) => {
      const priority = Number(b.order || 0) - Number(a.order || 0);
      if (priority) return priority;
      return new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime();
    });
}

async function fetchGiveaways() {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(API_URL, {
        headers: { "user-agent": "SikandarGamingUniverse-website/1.0" }
      });
      if (!response.ok) throw new Error(`GamerPower request failed: HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolveDelay) => setTimeout(resolveDelay, attempt * 2000));
    }
  }
  throw lastError;
}

async function main() {
  const entries = await fetchGiveaways();
  if (!Array.isArray(entries)) throw new Error("GamerPower returned an unexpected response");

  const active = entries.filter((entry) => entry && entry.status !== "Inactive" && entry.id && entry.title);
  const freeEntries = active.filter((entry) => String(entry.type).toLowerCase() === "game");
  const offerEntries = active.filter((entry) => String(entry.type).toLowerCase() !== "game");
  const [freeGames, offers] = await Promise.all([
    readCollection(FREE_GAMES_FILE),
    readCollection(OFFERS_FILE)
  ]);
  const lastUpdated = new Date().toISOString();

  await Promise.all([
    writeFile(
      FREE_GAMES_FILE,
      `${JSON.stringify({ lastUpdated, items: mergeCollection(freeGames, freeEntries) }, null, 2)}\n`
    ),
    writeFile(
      OFFERS_FILE,
      `${JSON.stringify({ lastUpdated, items: mergeCollection(offers, offerEntries) }, null, 2)}\n`
    )
  ]);

  console.log(`GamerPower sync complete: ${freeEntries.length} free games, ${offerEntries.length} offers.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
