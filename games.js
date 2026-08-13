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
   Shared helpers — used by index.html, free-games.html, and offers.html.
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
    if (item.url) {
      el.href = item.url;
      el.target = "_blank";
      el.rel = "noopener";
    }

    const top = document.createElement("div");
    top.className = "game-row-top";
    const title = document.createElement("span");
    title.className = "game-title";
    title.textContent = item.title || "";
    const dateTime = document.createElement("span");
    dateTime.className = "game-datetime";
    dateTime.textContent = formatDateTime(item);
    top.append(title, dateTime);
    el.appendChild(top);

    const meta = document.createElement("div");
    meta.className = "game-meta";
    if (item.platform) {
      const platform = document.createElement("span");
      platform.className = "game-platform";
      platform.textContent = item.platform;
      meta.appendChild(platform);
    }
    if (item.discount) {
      const discount = document.createElement("span");
      discount.className = "game-discount";
      discount.textContent = item.discount;
      meta.appendChild(discount);
    }
    el.appendChild(meta);

    if (item.note) {
      const note = document.createElement("div");
      note.className = "game-note";
      note.textContent = item.note;
      el.appendChild(note);
    }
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
