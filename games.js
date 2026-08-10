/* =========================================================================
   SIKANDAR GAMING UNIVERSE — FREE GAMES & OFFERS
   -------------------------------------------------------------------------
   This is the file you edit every time a new free game or a new deal
   shows up. It's used by BOTH the homepage (index.html) and the
   All Offers page (offers.html) — edit it once, both pages update.

   HOW TO EDIT ON GITHUB (no software needed):
   1. Go to your repo on github.com
   2. Click games.js
   3. Click the pencil (✏️) icon top-right to edit
   4. Copy one { ... } block below and fill in your own game/offer
   5. Scroll down, click "Commit changes"
   6. Wait ~30 seconds — both pages update automatically

   FIELD GUIDE:
   title      -> name of the game/app
   type       -> "free"  = fully free right now
                  "offer" = discounted / on sale
   platform   -> where to get it, e.g. "Steam", "Epic Games", "Play Store"
   date       -> "YYYY-MM-DD"  (used to sort newest-first, keep this format)
   time       -> "HH:MM" 24-hour, optional — leave "" if you don't know it
   url        -> the link viewers should click
   discount   -> only for "offer" type, e.g. "60% OFF" — leave "" for free games
   note       -> one short line about it (optional)

   Newest date+time always shows first automatically — you don't need to
   reorder this list yourself, just add new entries anywhere.
   ========================================================================= */

window.GAMES_DATA = [
  {
    title: "Sample Free Game 1",
    type: "free",
    platform: "Epic Games",
    date: "2026-08-09",
    time: "18:00",
    url: "https://store.epicgames.com/",
    discount: "",
    note: "Sample entry — replace with your real free game and link."
  },
  {
    title: "Sample Free Game 2",
    type: "free",
    platform: "Steam",
    date: "2026-08-05",
    time: "12:00",
    url: "https://store.steampowered.com/",
    discount: "",
    note: "Sample entry — replace with your real free game and link."
  },
  {
    title: "Sample Game Offer 1",
    type: "offer",
    platform: "Steam",
    date: "2026-08-08",
    time: "20:00",
    url: "https://store.steampowered.com/",
    discount: "60% OFF",
    note: "Sample entry — replace with your real offer and link."
  },
  {
    title: "Sample Game Offer 2",
    type: "offer",
    platform: "PlayStation Store",
    date: "2026-08-02",
    time: "10:00",
    url: "https://store.playstation.com/",
    discount: "40% OFF",
    note: "Sample entry — replace with your real offer and link."
  }
];

/* =========================================================================
   Shared helpers — used by index.html and offers.html.
   No need to edit anything below this line.
   ========================================================================= */
window.GamesUtils = (function () {

  function toTimestamp(item) {
    const t = item.time && /^\d{1,2}:\d{2}$/.test(item.time) ? item.time : "00:00";
    const ts = new Date(`${item.date}T${t}:00`).getTime();
    return isNaN(ts) ? 0 : ts;
  }

  function sortByDateTime(list, order) {
    const sorted = [...list].sort((a, b) => toTimestamp(a) - toTimestamp(b));
    return order === "oldest" ? sorted : sorted.reverse(); // default newest first
  }

  function formatDateTime(item) {
    if (!item.date) return "";
    const d = new Date(`${item.date}T${item.time || "00:00"}:00`);
    if (isNaN(d.getTime())) return item.date;
    const datePart = d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    const timePart = item.time ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "";
    return timePart ? `${datePart} · ${timePart}` : datePart;
  }

  function renderRow(item) {
    const el = document.createElement(item.url ? "a" : "div");
    el.className = "game-row";
    if (item.url) { el.href = item.url; el.target = "_blank"; el.rel = "noopener"; }
    el.innerHTML = `
      <div class="game-row-top">
        <span class="game-title">${item.title || ""}</span>
        <span class="game-datetime">${formatDateTime(item)}</span>
      </div>
      <div class="game-meta">
        ${item.platform ? `<span class="game-platform">${item.platform}</span>` : ""}
        ${item.discount ? `<span class="game-discount">${item.discount}</span>` : ""}
      </div>
      ${item.note ? `<div class="game-note">${item.note}</div>` : ""}
    `;
    return el;
  }

  function renderList(containerEl, items, emptyText) {
    containerEl.innerHTML = "";
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "games-empty";
      empty.textContent = emptyText || "Nothing here yet — check back soon.";
      containerEl.appendChild(empty);
      return;
    }
    items.forEach(item => containerEl.appendChild(renderRow(item)));
  }

  function byType(type) {
    return (window.GAMES_DATA || []).filter(g => g.title && g.type === type);
  }

  return { toTimestamp, sortByDateTime, formatDateTime, renderRow, renderList, byType };
})();
