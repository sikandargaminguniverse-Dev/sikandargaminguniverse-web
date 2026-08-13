/* =========================================================================
   SIKANDAR GAMING UNIVERSE — FREE GAMES & OFFERS
   -------------------------------------------------------------------------
   Add a new { ... } block anytime a real free game or deal drops.
   Newest date+time always shows first automatically.
   ========================================================================= */

window.GAMES_DATA = [
  // Add real free games and offers here. Example:
  // {
  //   title: "Game Name",
  //   type: "free",          // or "offer"
  //   platform: "Epic Games",
  //   date: "2026-08-13",
  //   time: "18:00",
  //   url: "https://store.epicgames.com/",
  //   discount: "",
  //   note: "Claim before it rotates out."
  // }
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
