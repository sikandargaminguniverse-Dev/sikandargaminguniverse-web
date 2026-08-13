/* =========================================================================
   SIKANDAR GAMING UNIVERSE — MANAGED FREE GAMES & OFFERS
   -------------------------------------------------------------------------
   The lists are stored in content/free-games.json and content/offers.json.
   They can be edited from /admin and are refreshed daily from GamerPower.
   ========================================================================= */

window.GAMES_DATA = [];

window.GamesUtils = (function () {
  function toTimestamp(item) {
    const raw = item && (item.date || item.publishedDate);
    if (!raw) return 0;
    const timestamp = new Date(raw).getTime();
    return Number.isFinite(timestamp) ? timestamp : 0;
  }

  function toPriority(item) {
    const value = Number(item && (item.order ?? item.sortOrder));
    return Number.isFinite(value) ? value : 0;
  }

  function sortByDateTime(list, order) {
    const sorted = [...list].sort(function (a, b) {
      const difference = toTimestamp(a) - toTimestamp(b);
      if (difference) return difference;
      return String(a.title || "").localeCompare(String(b.title || ""));
    });
    return order === "oldest" ? sorted : sorted.reverse();
  }

  function sortByPriority(list) {
    return [...list].sort(function (a, b) {
      return toPriority(b) - toPriority(a) || toTimestamp(b) - toTimestamp(a);
    });
  }

  function sortItems(list, order) {
    return order === "priority" ? sortByPriority(list) : sortByDateTime(list, order);
  }

  function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  function formatDateTime(item) {
    if (!item) return "";
    const raw = item.date || item.publishedDate;
    if (!raw) return "";
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return String(raw);
    const hasTime = /T\d{2}:\d{2}/.test(String(raw));
    const options = { day: "numeric", month: "short", year: "numeric" };
    if (hasTime) {
      options.hour = "2-digit";
      options.minute = "2-digit";
    }
    return date.toLocaleString(undefined, options);
  }

  function textElement(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  }

  function renderCard(item) {
    const card = document.createElement("article");
    card.className = "game-card";

    const media = document.createElement("div");
    media.className = "game-card-media";
    if (item.image) {
      const image = document.createElement("img");
      image.src = item.image;
      image.alt = item.title ? `${item.title} artwork` : "Game artwork";
      image.loading = "lazy";
      image.addEventListener("error", function () {
        image.remove();
        media.classList.add("game-card-media-fallback");
        media.textContent = "SGU DROP";
      });
      media.appendChild(image);
    } else {
      media.classList.add("game-card-media-fallback");
      media.textContent = "SGU DROP";
    }

    const body = document.createElement("div");
    body.className = "game-card-body";
    body.appendChild(textElement("h3", "game-card-title", item.title || "Untitled drop"));

    const metadata = document.createElement("div");
    metadata.className = "game-card-meta";
    if (item.platform) metadata.appendChild(textElement("span", "game-platform", item.platform));
    if (item.discount) metadata.appendChild(textElement("span", "game-discount", item.discount));
    body.appendChild(metadata);

    if (item.description || item.note) {
      body.appendChild(textElement("p", "game-card-description", item.description || item.note));
    }

    const footer = document.createElement("div");
    footer.className = "game-card-footer";
    const dateBits = [];
    if (item.date) dateBits.push(formatDateTime(item));
    if (item.endDate) dateBits.push(`Ends ${formatDate(item.endDate)}`);
    footer.appendChild(textElement("span", "game-datetime", dateBits.join(" · ")));

    if (item.url) {
      const open = document.createElement("a");
      open.className = "btn btn-primary game-open";
      open.href = item.url;
      open.target = "_blank";
      open.rel = "noopener";
      open.textContent = "Open ↗";
      open.setAttribute("aria-label", `Open ${item.title || "game"}`);
      footer.appendChild(open);
    }
    body.appendChild(footer);
    card.append(media, body);
    return card;
  }

  function renderList(containerEl, items, emptyText) {
    if (!containerEl) return;
    containerEl.textContent = "";
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "games-empty";
      empty.textContent = emptyText || "Nothing here yet — check back soon.";
      containerEl.appendChild(empty);
      return;
    }
    items.forEach(function (item) { containerEl.appendChild(renderCard(item)); });
  }

  function byType(type) {
    return (window.GAMES_DATA || []).filter(function (game) {
      return game && game.title && game.type === type && game.hidden !== true && game.active !== false;
    });
  }

  async function loadFile(file, type) {
    try {
      const loader = window.SGUContent && window.SGUContent.get;
      const data = loader
        ? await loader(file, { items: [] })
        : await fetch(`content/${file}`, { cache: "no-cache" }).then(function (response) {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
          });
      return (Array.isArray(data.items) ? data.items : []).map(function (item) {
        return Object.assign({}, item, { type: type });
      });
    } catch (error) {
      console.warn(`Could not load content/${file}`, error);
      return [];
    }
  }

  const ready = Promise.all([
    loadFile("free-games.json", "free"),
    loadFile("offers.json", "offer")
  ]).then(function (lists) {
    window.GAMES_DATA = lists[0].concat(lists[1]);
    window.dispatchEvent(new CustomEvent("sgu:games-ready", { detail: window.GAMES_DATA }));
    return window.GAMES_DATA;
  });

  return {
    ready,
    toTimestamp,
    sortByDateTime,
    sortByPriority,
    sortItems,
    formatDateTime,
    renderCard,
    renderList,
    byType
  };
})();
