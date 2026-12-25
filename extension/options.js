/* Settings page: reads and writes the same chrome.storage keys as the worker. */

import { DEFAULT_SETTINGS, SOURCE_IDS } from "./lib/sources.js";

const SETTINGS_KEY = "sgu.radar.settings.v1";
const STATE_KEY = "sgu.radar.state.v1";
const SEEN_KEY = "sgu.radar.seen.v1";

const status = document.getElementById("status");
const inputs = {
  notify: document.getElementById("notify"),
  badge: document.getElementById("badge"),
  refreshMinutes: document.getElementById("refreshMinutes"),
};
const sourceInputs = Object.fromEntries(
  SOURCE_IDS.map((id) => [id, document.getElementById(`src-${id}`)])
);

let saveTimer = null;

function flash(text) {
  status.textContent = text;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    status.textContent = "";
  }, 2200);
}

function readForm() {
  return {
    ...DEFAULT_SETTINGS,
    notify: inputs.notify.checked,
    badge: inputs.badge.checked,
    refreshMinutes: Number(inputs.refreshMinutes.value) || 30,
    sources: Object.fromEntries(SOURCE_IDS.map((id) => [id, sourceInputs[id].checked])),
  };
}

function fillForm(settings) {
  const merged = {
    ...DEFAULT_SETTINGS,
    ...settings,
    sources: { ...DEFAULT_SETTINGS.sources, ...(settings.sources || {}) },
  };
  inputs.notify.checked = merged.notify !== false;
  inputs.badge.checked = merged.badge !== false;
  inputs.refreshMinutes.value = String(merged.refreshMinutes || 30);
  SOURCE_IDS.forEach((id) => {
    sourceInputs[id].checked = merged.sources[id] !== false;
  });
}

function save() {
  const settings = readForm();
  if (!SOURCE_IDS.some((id) => settings.sources[id])) {
    flash("Keep at least one store switched on.");
    return;
  }
  chrome.runtime.sendMessage({ type: "settings:set", settings }, () => {
    if (chrome.runtime.lastError) {
      flash(`Could not save: ${chrome.runtime.lastError.message}`);
      return;
    }
    flash("Saved. Refreshing in the background…");
    chrome.runtime.sendMessage({ type: "refresh" });
  });
}

chrome.storage.local.get(SETTINGS_KEY, (stored) => {
  fillForm(stored[SETTINGS_KEY] || {});
});

Object.values(inputs).forEach((input) => input.addEventListener("change", save));
Object.values(sourceInputs).forEach((input) => input.addEventListener("change", save));

document.getElementById("clear").addEventListener("click", () => {
  chrome.storage.local.remove([STATE_KEY, SEEN_KEY], () => {
    flash("Saved data cleared. Scanning the stores again…");
    chrome.runtime.sendMessage({ type: "refresh" });
  });
});
