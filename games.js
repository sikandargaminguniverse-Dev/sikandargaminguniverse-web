/* =========================================================================
   SIKANDAR GAMING UNIVERSE — MANAGED FREE GAMES & OFFERS
   -------------------------------------------------------------------------
   Content lives in content/free-games.json and content/offers.json. The
   homepage uses only trusted storefronts; the full pages show every active,
   valid listing regardless of store.
   ========================================================================= */

window.GAMES_DATA = [];

window.GamesUtils = (function () {
  const TRUSTED_STORES = new Set([
    "Epic Games Store",
    "Steam",
    "Ubisoft Connect",
    "GOG"
  ]);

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

  function discountPercent(item) {
    const rawDirect = item && item.discountPercent;
    const direct = rawDirect === "" || rawDirect === null || rawDirect === undefined ? NaN : Number(rawDirect);
    if (Number.isFinite(direct)) return Math.max(0, Math.min(100, Math.round(direct)));
    const match = String(item && item.discount || "").match(/(\d{1,3}(?:\.\d+)?)\s*%/);
    return match ? Math.max(0, Math.min(100, Math.round(Number(match[1])))) : 0;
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

  function sortByDiscount(list) {
    return [...list].sort(function (a, b) {
      return discountPercent(b) - discountPercent(a) || toTimestamp(b) - toTimestamp(a);
    });
  }

  function sortItems(list, order) {
    if (order === "priority") return sortByPriority(list);
    if (order === "discount") return sortByDiscount(list);
    return sortByDateTime(list, order);
  }

  function hostname(value) {
    if (!value) return "";
    try {
      return new URL(value, window.location.href).hostname.toLowerCase().replace(/^www\./, "");
    } catch (error) {
      return "";
    }
  }

  /* Store detection deliberately does not inspect titles. It uses the explicit
     store/source-store fields, GamerPower platform metadata, and destination
     hostname, in that order. */
  function normalizeStore(item) {
    const urlHost = hostname(item && item.url);
    const candidates = [
      item && item.store,
      item && item.sourceStore,
      item && item.platform
    ].filter(Boolean).map(function (value) { return String(value).toLowerCase(); });
    const metadata = candidates.join(" | ");

    if (/store\.steampowered\.com$/.test(urlHost) || /(^|[^a-z])steam([^a-z]|$)/.test(metadata)) return "Steam";
    if (/(^|\.)epicgames\.com$/.test(urlHost) || /epic games(?: store)?/.test(metadata)) return "Epic Games Store";
    if (/(^|\.)ubisoft\.com$/.test(urlHost) || /ubisoft|uplay/.test(metadata)) return "Ubisoft Connect";
    if (/(^|\.)gog\.com$/.test(urlHost) || /(^|[^a-z])gog([^a-z]|$)/.test(metadata)) return "GOG";

    return String(item && (item.store || item.sourceStore || item.platform || item.sourceType) || "Gaming offer").trim();
  }

  function isTrustedStore(item) {
    return TRUSTED_STORES.has(normalizeStore(item));
  }

  function isExpired(item, at) {
    if (!item || !item.endDate) return false;
    const end = new Date(item.endDate).getTime();
    return Number.isFinite(end) && end < (at || Date.now());
  }

  function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  function formatMoney(value, currency) {
    if (value === undefined || value === null || value === "") return "";
    if (typeof value === "string" && /[^\d.,\s-]/.test(value)) return value;
    const amount = Number(value);
    if (!Number.isFinite(amount)) return String(value);
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: currency || "USD",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(amount);
    } catch (error) {
      return `$${amount.toFixed(2)}`;
    }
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

    const badge = textElement("span", "game-deal-badge", "");
    const percent = discountPercent(item);
    if (item.type === "free") {
      badge.textContent = "FREE NOW";
      badge.classList.add("game-deal-badge-free");
    } else if (percent) {
      badge.textContent = `${percent}% OFF`;
    } else {
      badge.textContent = item.discount || item.sourceType || "OFFER";
    }
    media.appendChild(badge);

    const body = document.createElement("div");
    body.className = "game-card-body";
    body.appendChild(textElement("h3", "game-card-title", item.title || "Untitled drop"));

    const metadata = document.createElement("div");
    metadata.className = "game-card-meta";
    metadata.appendChild(textElement("span", "game-store", normalizeStore(item)));
    body.appendChild(metadata);

    const original = formatMoney(item.originalPrice, item.priceCurrency);
    const sale = formatMoney(item.salePrice, item.priceCurrency);
    if (original || sale) {
      const prices = document.createElement("div");
      prices.className = "game-prices";
      if (original) prices.appendChild(textElement("span", "game-price-original", original));
      if (sale) prices.appendChild(textElement("span", "game-price-sale", sale));
      body.appendChild(prices);
    }

    if (item.description || item.note) {
      body.appendChild(textElement("p", "game-card-description", item.description || item.note));
    }

    const dates = document.createElement("div");
    dates.className = "game-dates";
    if (item.date) dates.appendChild(textElement("span", "game-date-chip", `Added ${formatDate(item.date)}`));
    if (item.endDate) dates.appendChild(textElement("span", "game-date-chip game-date-end", `Ends ${formatDate(item.endDate)}`));
    if (dates.childNodes.length) body.appendChild(dates);

    const footer = document.createElement("div");
    footer.className = "game-card-footer";
    if (item.url) {
      const open = document.createElement("a");
      open.className = "btn btn-primary game-open";
      open.href = item.url;
      open.target = "_blank";
      open.rel = item.source === "cheapshark" ? "noopener sponsored" : "noopener";
      open.textContent = "Open ↗";
      open.setAttribute("aria-label", `Open ${item.title || "listing"}`);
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
      const empty = document.createElement("div");
      empty.className = "games-empty";
      empty.appendChild(textElement("strong", "games-empty-title", "No active drops right now"));
      empty.appendChild(textElement("span", "games-empty-copy", emptyText || "Nothing verified is available yet. Check back after the next update."));
      containerEl.appendChild(empty);
      return;
    }
    items.forEach(function (item) { containerEl.appendChild(renderCard(item)); });
  }

  function byType(type) {
    return (window.GAMES_DATA || []).filter(function (game) {
      return game && game.title && game.url && game.type === type && game.hidden !== true && game.active !== false && !isExpired(game);
    });
  }

  function trustedHomepage(type, limit) {
    return sortByDateTime(byType(type).filter(isTrustedStore), "newest").slice(0, limit || 2);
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
    discountPercent,
    sortByDateTime,
    sortByPriority,
    sortByDiscount,
    sortItems,
    normalizeStore,
    isTrustedStore,
    isExpired,
    renderCard,
    renderList,
    byType,
    trustedHomepage
  };
})();
