/* Popup UI. All store data is rendered with textContent — never innerHTML —
   and every outbound link went through the https + known-host guard in
   lib/sources.js before it was stored. */

import {
  timeLeftLabel,
  SOURCE_IDS,
  SOURCE_LABELS,
  safeStoreUrl,
  safeImageUrl,
} from "./lib/sources.js";

const KIND_LABELS = {
  keep: "FREE TO KEEP",
  weekend: "FREE WEEKEND",
  f2p: "FREE TO PLAY",
  other: "GIVEAWAY",
};

const STORE_FALLBACK_LINKS = [
  ["Epic Games Store", "https://store.epicgames.com/en-US/free-games"],
  ["Steam", "https://store.steampowered.com/search/?maxprice=free&specials=1"],
  ["GOG", "https://www.gog.com/en/games?priceRange=0,0"],
  ["itch.io", "https://itch.io/games/free"],
  ["IndieGala", "https://www.indiegala.com/store"],
];

const el = {
  updatedAt: document.getElementById("updatedAt"),
  notice: document.getElementById("notice"),
  filters: document.getElementById("filters"),
  list: document.getElementById("list"),
  summary: document.getElementById("summary"),
  refresh: document.getElementById("refresh"),
  optionsLink: document.getElementById("optionsLink"),
  openAll: document.getElementById("openAll"),
};

let currentState = { items: [], updatedAt: "", errors: [], counts: {} };
let seen = [];
let activeSource = "";

function send(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(response || { ok: false, error: "No response from the background worker" });
    });
  });
}

function relativeTime(iso) {
  if (!iso) return "never";
  const delta = Date.now() - Date.parse(iso);
  if (!Number.isFinite(delta)) return "unknown";
  const minutes = Math.round(delta / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function showNotice(text, kind) {
  el.notice.hidden = !text;
  el.notice.textContent = text || "";
  el.notice.className = kind === "info" ? "notice info" : "notice";
}

function node(tag, className, text) {
  const created = document.createElement(tag);
  if (className) created.className = className;
  if (text !== undefined) created.textContent = text;
  return created;
}

function renderFilters() {
  el.filters.textContent = "";
  const counts = currentState.counts || {};
  const options = [["", "All", currentState.items.length]].concat(
    SOURCE_IDS.filter((id) => counts[id] > 0).map((id) => [id, SOURCE_LABELS[id], counts[id]])
  );
  options.forEach(([value, label, count]) => {
    const chip = node("button", "chip", `${label} ${count ? `(${count})` : ""}`.trim());
    chip.type = "button";
    chip.setAttribute("data-source", value);
    chip.setAttribute("aria-pressed", String(activeSource === value));
    chip.addEventListener("click", () => {
      activeSource = value;
      renderFilters();
      renderList();
    });
    el.filters.appendChild(chip);
  });
  el.filters.hidden = currentState.items.length === 0;
}

function renderCard(item) {
  const card = node("article", "card");
  if (!seen.includes(item.id)) card.classList.add("is-new");

  // Defence in depth: the worker already filtered these, but a tampered or
  // stale snapshot must never turn into a javascript: link or image.
  const imageUrl = safeImageUrl(item.image);
  const claimUrl = safeStoreUrl(item.url);
  if (imageUrl) {
    const image = document.createElement("img");
    image.className = "thumb";
    image.src = imageUrl;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", () => {
      image.replaceWith(node("div", "thumb-fallback", "SGU"));
    });
    card.appendChild(image);
  } else {
    card.appendChild(node("div", "thumb-fallback", "SGU"));
  }

  const body = node("div", "card-body");
  body.appendChild(node("h2", "card-title", item.title));

  const meta = node("div", "meta");
  meta.appendChild(node("span", "badge store", item.store));
  meta.appendChild(
    node("span", `badge ${item.kind}`, KIND_LABELS[item.kind] || KIND_LABELS.other)
  );
  const worth = item.worthText || (item.worth ? `$${item.worth}` : "");
  if (worth) meta.appendChild(node("span", "badge other", `worth ${worth}`));
  body.appendChild(meta);

  const when = node("span", "when", timeLeftLabel(item.endsAt));
  if (item.endsAt && Date.parse(item.endsAt) - Date.now() < 48 * 3600000)
    when.classList.add("urgent");
  body.appendChild(when);

  if (claimUrl) {
    const claim = node("a", "claim", "Claim ↗");
    claim.href = claimUrl;
    claim.target = "_blank";
    claim.rel = "noopener noreferrer";
    body.appendChild(claim);
  } else {
    body.appendChild(node("span", "when", "Open the store to claim"));
  }

  card.appendChild(body);
  return card;
}

function renderList() {
  el.list.textContent = "";
  const items = visibleItems();
  if (!items.length) {
    const empty = node("div", "empty");
    empty.appendChild(
      node("strong", "", activeSource ? "Nothing from this store yet" : "No free games right now")
    );
    empty.appendChild(
      node(
        "span",
        "",
        activeSource
          ? "Try another store, or refresh in a few minutes."
          : "New drops appear within 30 minutes of a store announcing them. Check the stores directly in the meantime:"
      )
    );
    const links = node("div", "store-links");
    STORE_FALLBACK_LINKS.forEach(([label, url]) => {
      const link = node("a", "", label);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      links.appendChild(link);
    });
    empty.appendChild(links);
    el.list.appendChild(empty);
  } else {
    const fragment = document.createDocumentFragment();
    items.slice(0, 60).forEach((item) => fragment.appendChild(renderCard(item)));
    el.list.appendChild(fragment);
    if (items.length > 60) {
      const more = node("p", "updated", `Showing the 60 soonest-ending of ${items.length}.`);
      el.list.appendChild(more);
    }
  }
  const keep = currentState.items.filter((item) => item.kind === "keep").length;
  el.summary.textContent = currentState.items.length
    ? `${currentState.items.length} live · ${keep} free to keep`
    : "";
  if (el.openAll) el.openAll.disabled = visibleItems().length === 0;
}

/** Items currently on screen (respects the store filter). */
function visibleItems() {
  return currentState.items.filter((item) => !activeSource || item.source === activeSource);
}

function render() {
  el.updatedAt.textContent = currentState.updatedAt
    ? `Last checked ${relativeTime(currentState.updatedAt)}`
    : "Not checked yet";
  const failed = (currentState.errors || []).filter(
    (error) => !activeSource || error.source === activeSource
  );
  if (failed.length) {
    const names = failed.map((error) => SOURCE_LABELS[error.source] || error.source).join(", ");
    showNotice(
      `${names} could not be read just now${currentState.items.length ? " — showing the last good list" : ""}.`,
      currentState.items.length ? "info" : ""
    );
  } else if (!currentState.updatedAt) {
    showNotice("No data yet — press ↻ to check the stores.", "info");
  } else {
    showNotice("");
  }
  renderFilters();
  renderList();
}

async function load() {
  const response = await send({ type: "state" });
  if (!response.ok) {
    showNotice(`Could not read saved data: ${response.error}`);
    return;
  }
  currentState = response.state;
  seen = response.seen || [];
  render();
  // Opening the popup counts as "seen" — the toolbar badge clears.
  if (response.unseen) {
    const marked = await send({ type: "markSeen" });
    if (marked.ok) seen = currentState.items.map((item) => item.id);
  }
}

async function refreshNow() {
  el.refresh.classList.add("spinning");
  el.refresh.disabled = true;
  showNotice("Checking Epic, Steam, GOG and the giveaway feeds…", "info");
  const response = await send({ type: "refresh" });
  el.refresh.classList.remove("spinning");
  el.refresh.disabled = false;
  if (!response.ok) {
    showNotice(`Refresh failed: ${response.error}`);
    return;
  }
  currentState = response.state;
  render();
}

/* Closest honest thing to "auto-claim": open every claim page at once in
   background tabs, so claiming is one click per tab. No store lets an
   extension finish a claim without your logged-in session and an explicit
   "Get / Add to account" click, so this is deliberately one step short. */
const OPEN_ALL_LIMIT = 10;

el.openAll?.addEventListener("click", () => {
  const targets = visibleItems()
    .filter((item) => safeStoreUrl(item.url))
    .slice(0, OPEN_ALL_LIMIT);
  if (!targets.length) {
    showNotice("Nothing to open right now.", "info");
    return;
  }
  targets.forEach((item) => chrome.tabs.create({ url: item.url, active: false }));
  showNotice(
    `Opened ${targets.length} claim page${targets.length > 1 ? "s" : ""} in background tabs — press “Get” or “Add to account” on each to finish.`,
    "info"
  );
});

el.refresh.addEventListener("click", refreshNow);
el.optionsLink.addEventListener("click", (event) => {
  // Options page opens in a tab; keep the click inside the extension.
  event.preventDefault();
  chrome.tabs.create({ url: chrome.runtime.getURL("options.html") });
  window.close();
});

// The worker may finish a scheduled refresh while the popup is open.
chrome.storage.onChanged.addListener((changes) => {
  if (changes["sgu.radar.state.v1"]) load();
});

load();
