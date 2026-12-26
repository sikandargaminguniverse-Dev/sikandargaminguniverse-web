/* =========================================================================
   SGU FREE GAMES RADAR — BACKGROUND SERVICE WORKER (MV3)
   -------------------------------------------------------------------------
   • Refreshes every 30 minutes (chrome.alarms) and on demand from the popup.
   • Merges results with the last good snapshot, so one broken store never
     empties the list.
   • Badges the toolbar with the number of drops you have not seen yet and
     (optionally) raises a notification for new free-to-keep games.
   ========================================================================= */

import { collectFreeGames, DEFAULT_SETTINGS, SOURCE_IDS } from "./lib/sources.js";

const STATE_KEY = "sgu.radar.state.v1";
const SETTINGS_KEY = "sgu.radar.settings.v1";
const SEEN_KEY = "sgu.radar.seen.v1";

async function readSettings() {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  const saved = stored[SETTINGS_KEY] || {};
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    sources: { ...DEFAULT_SETTINGS.sources, ...(saved.sources || {}) },
  };
}

async function writeSettings(settings) {
  const merged = {
    ...DEFAULT_SETTINGS,
    ...settings,
    sources: { ...DEFAULT_SETTINGS.sources, ...(settings.sources || {}) },
  };
  await chrome.storage.local.set({ [SETTINGS_KEY]: merged });
  await chrome.alarms.clear("sgu-refresh");
  chrome.alarms.create("sgu-refresh", {
    periodInMinutes: Math.max(15, Number(merged.refreshMinutes) || 30),
    delayInMinutes: 1,
  });
  return merged;
}

async function readState() {
  const stored = await chrome.storage.local.get([STATE_KEY, SEEN_KEY]);
  return {
    state: stored[STATE_KEY] || { items: [], updatedAt: "", errors: [], counts: {} },
    seen: Array.isArray(stored[SEEN_KEY]?.ids) ? stored[SEEN_KEY].ids : [],
  };
}

/**
 * Keeps the previous rows for any source that failed this round (and anything
 * with no end date), so a 503 from one store cannot wipe the whole list.
 */
function mergeResults(previousItems, fresh, failedSources) {
  const keepFromFailed = (previousItems || []).filter((item) => {
    if (!failedSources.has(item.source)) return false;
    if (!item.endsAt) return true;
    return Date.parse(item.endsAt) > Date.now();
  });
  const byId = new Map();
  fresh.forEach((item) => byId.set(item.id, item));
  keepFromFailed.forEach((item) => {
    if (!byId.has(item.id)) byId.set(item.id, item);
  });
  return [...byId.values()].sort((a, b) => {
    const rank = { keep: 0, weekend: 1, other: 2, f2p: 3 };
    const byKind = (rank[a.kind] ?? 2) - (rank[b.kind] ?? 2);
    if (byKind) return byKind;
    const endA = a.endsAt ? Date.parse(a.endsAt) : Infinity;
    const endB = b.endsAt ? Date.parse(b.endsAt) : Infinity;
    if (endA !== endB) return endA - endB;
    return String(a.title).localeCompare(String(b.title));
  });
}

async function refresh({ manual = false } = {}) {
  const settings = await readSettings();
  const { state: previousState, seen } = await readState();
  const result = await collectFreeGames({ settings });
  const failedSources = new Set(result.errors.map((error) => error.source));
  const items = mergeResults(previousState.items, result.items, failedSources);

  const seenSet = new Set(seen);
  const newItems = items.filter((item) => !seenSet.has(item.id) && item.kind === "keep");
  const state = {
    items,
    updatedAt: result.updatedAt,
    errors: result.errors,
    counts: SOURCE_IDS.reduce((map, id) => {
      map[id] = items.filter((item) => item.source === id).length;
      return map;
    }, {}),
  };
  await chrome.storage.local.set({ [STATE_KEY]: state });

  await updateBadge(state, seenSet);
  if (settings.notify && newItems.length) notifyNew(items, newItems, previousState, manual);
  return state;
}

async function updateBadge(state, seenSet) {
  const settings = await readSettings();
  if (!settings.badge) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }
  const unseen = state.items.filter((item) => !seenSet.has(item.id)).length;
  await chrome.action.setBadgeText({ text: unseen ? String(Math.min(unseen, 99)) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#ffb100" });
}

function notifyNew(items, newItems, previousState, manual) {
  // Only announce genuinely new drops, and never on the very first run.
  if (!previousState.updatedAt) return;
  const headline =
    newItems.length === 1
      ? `${newItems[0].title} is free to keep`
      : `${newItems.length} new free games to claim`;
  const detail = newItems
    .slice(0, 3)
    .map((item) => `${item.title} — ${item.store}`)
    .join("\n");
  chrome.notifications.create(`sgu-free-${Date.now()}`, {
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: manual ? `${headline} (checked now)` : headline,
    message: detail || `${items.length} free drops listed right now.`,
    priority: 1,
  });
}

async function markAllSeen() {
  const { state } = await readState();
  await chrome.storage.local.set({
    [SEEN_KEY]: { ids: state.items.map((item) => item.id), at: Date.now() },
  });
  await chrome.action.setBadgeText({ text: "" });
  return state;
}

/** Old snapshots are pruned so storage never grows without bound. */
async function pruneSeen() {
  const { state, seen } = await readState();
  const live = new Set(state.items.map((item) => item.id));
  const trimmed = seen.filter((id) => live.has(id));
  if (trimmed.length !== seen.length)
    await chrome.storage.local.set({ [SEEN_KEY]: { ids: trimmed, at: Date.now() } });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("sgu-refresh", { periodInMinutes: 30, delayInMinutes: 1 });
  refresh().catch((error) => console.warn("SGU radar: first refresh failed", error));
});

chrome.runtime.onStartup.addListener(() => {
  refresh().catch((error) => console.warn("SGU radar: startup refresh failed", error));
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== "sgu-refresh") return;
  refresh()
    .then(pruneSeen)
    .catch((error) => console.warn("SGU radar: scheduled refresh failed", error));
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const type = message && message.type;
  if (type === "refresh") {
    refresh({ manual: true })
      .then((state) => sendResponse({ ok: true, state }))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true; // async response
  }
  if (type === "state") {
    readState()
      .then(({ state, seen }) =>
        sendResponse({
          ok: true,
          state,
          seen,
          unseen: state.items.filter((item) => !seen.includes(item.id)).length,
        })
      )
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  }
  if (type === "markSeen") {
    markAllSeen()
      .then((state) => sendResponse({ ok: true, state }))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  }
  if (type === "settings:get") {
    readSettings().then((settings) => sendResponse({ ok: true, settings }));
    return true;
  }
  if (type === "settings:set") {
    writeSettings(message.settings || {})
      .then((settings) => sendResponse({ ok: true, settings }))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  }
  return false;
});

// Keep the storage snapshot tidy even if no refresh has run in a while.
pruneSeen().catch(() => {});
