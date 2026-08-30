/* =========================================================================
   SIKANDAR GAMING UNIVERSE — MANAGED FREE GAMES & OFFERS
   -------------------------------------------------------------------------
   Content lives in content/free-games.json and content/offers.json. The
   homepage uses only trusted storefronts; the full pages show every active,
   valid listing regardless of store.
   ========================================================================= */

window.GAMES_DATA = [];

window.GamesUtils = (function () {
  const PUBLIC_LOCALE = "en-IN";
  const PUBLIC_TIME_ZONE = "Asia/Kolkata";
  let currencyConversion = null;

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

  function sortByExpiring(list) {
    return [...list].sort(function (a, b) {
      const endA = a && a.endDate ? new Date(a.endDate).getTime() : Infinity;
      const endB = b && b.endDate ? new Date(b.endDate).getTime() : Infinity;
      const validA = Number.isFinite(endA);
      const validB = Number.isFinite(endB);
      if (validA !== validB) return validA ? -1 : 1;
      if (validA && endA !== endB) return endA - endB;
      return toTimestamp(b) - toTimestamp(a);
    });
  }

  function sortByStore(list) {
    return [...list].sort(function (a, b) {
      return String(normalizeStore(a)).localeCompare(String(normalizeStore(b)))
        || toTimestamp(b) - toTimestamp(a);
    });
  }

  /* "Games first": full games always outrank in-game extras, songs/themes,
     and other items — requested default so drops never bury the games. */
  function gamesFirstRank(item) {
    if (item.type !== "giveaway") return 0;
    const type = giveawayTypeOf(item);
    if (type === "game") return 0;
    if (type === "in-game") return 1;
    if (type === "song-theme") return 2;
    return 3;
  }

  function sortByGamesFirst(list) {
    return [...list].sort(function (a, b) {
      const difference = gamesFirstRank(a) - gamesFirstRank(b);
      if (difference) return difference;
      return toTimestamp(b) - toTimestamp(a)
        || String(a.title || "").localeCompare(String(b.title || ""));
    });
  }

  function sortItems(list, order) {
    if (order === "priority") return sortByPriority(list);
    if (order === "discount") return sortByDiscount(list);
    if (order === "expiring") return sortByExpiring(list);
    if (order === "store") return sortByStore(list);
    if (order === "games") return sortByGamesFirst(list);
    return sortByDateTime(list, order);
  }

  /* Giveaway type: Game / In-game / Song-Theme / Other. The stored
     giveawayType wins; unknown manual records get a cautious fallback of
     "other" so they are never shown as full games without evidence. */
  const GIVEAWAY_TYPE_LABELS = {
    "game": "Game",
    "in-game": "In-game",
    "song-theme": "Song-Theme",
    "other": "Other"
  };

  function giveawayTypeOf(item) {
    const raw = String(item && (item.giveawayType || item.sourceType) || "").trim().toLowerCase().replace(/[\s_]+/g, "-");
    if (GIVEAWAY_TYPE_LABELS[raw]) return raw;
    if (raw === "dlc") return "in-game";
    if (raw === "beta") return "other";
    if (raw === "early access") return "other";
    return "other";
  }

  function endsInText(item, at) {
    if (!item || !item.endDate) return "";
    const end = new Date(item.endDate).getTime();
    if (!Number.isFinite(end)) return "";
    const now = at || Date.now();
    const minutes = Math.round((end - now) / 60000);
    if (minutes <= 0) return "Ended";
    const hours = Math.round(minutes / 60);
    if (hours < 1) return `Ends in ${minutes} min`;
    const days = Math.round(hours / 24);
    if (hours < 24) return `Ends in ${hours} hr`;
    if (days === 1) return "Ends in 1 day";
    if (days <= 30) return `Ends in ${days} days`;
    return `Ends ${formatDate(item.endDate)}`;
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
    return date.toLocaleDateString(PUBLIC_LOCALE, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: PUBLIC_TIME_ZONE
    });
  }

  function moneyAmount(value) {
    if (value === undefined || value === null || value === "") return NaN;
    if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
    const match = String(value).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
    const amount = Number(match?.[0]);
    return Number.isFinite(amount) ? amount : NaN;
  }

  function formatMoney(value, currency, options) {
    if (value === undefined || value === null || value === "") return "";
    if (!currency && typeof value === "string" && /[^\d.,\s-]/.test(value)) return value;
    const amount = moneyAmount(value);
    if (!Number.isFinite(amount)) return String(value);
    const settings = options || {};
    try {
      if (!currency) {
        return new Intl.NumberFormat(PUBLIC_LOCALE, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        }).format(amount);
      }
      return new Intl.NumberFormat(PUBLIC_LOCALE, {
        style: "currency",
        currency: currency,
        currencyDisplay: "symbol",
        minimumFractionDigits: settings.approximate ? 0 : 2,
        maximumFractionDigits: settings.approximate ? 0 : 2
      }).format(amount);
    } catch (error) {
      if (!currency) return amount.toFixed(2);
      return currency === "INR" ? `₹${Math.round(amount)}` : `${currency} ${amount.toFixed(2)}`;
    }
  }

  function normalizeCurrencyConversion(value) {
    const rate = Number(value && value.rate);
    const date = String(value && value.date || "");
    const parsedDate = new Date(`${date}T00:00:00Z`);
    const dateIsValid = /^\d{4}-\d{2}-\d{2}$/.test(date)
      && !Number.isNaN(parsedDate.getTime())
      && parsedDate.toISOString().slice(0, 10) === date;
    if (String(value && value.base || "").toUpperCase() !== "USD"
      || String(value && value.quote || "").toUpperCase() !== "INR"
      || !Number.isFinite(rate)
      || rate <= 0
      || !dateIsValid) return null;
    return Object.assign({}, value, { base: "USD", quote: "INR", rate: rate, date: date });
  }

  function setCurrencyConversion(value) {
    currencyConversion = normalizeCurrencyConversion(value);
    return currencyConversion;
  }

  function itemCurrency(item) {
    const explicit = String(item && item.priceCurrency || "").toUpperCase();
    if (/^[A-Z]{3}$/.test(explicit)) return explicit;
    if (["gamerpower", "cheapshark"].includes(String(item && item.source || "").toLowerCase())) return "USD";
    if (/^Worth\s+(?:USD\s*)?\$/i.test(String(item && item.discount || ""))) return "USD";
    return "";
  }

  function priceDetails(item) {
    let originalValue = item && item.originalPrice;
    let saleValue = item && item.salePrice;
    let valueFromBadge = false;
    if ((originalValue === undefined || originalValue === null || originalValue === "")
      && (saleValue === undefined || saleValue === null || saleValue === "")
      && itemCurrency(item) === "USD") {
      const worth = String(item && item.discount || "").replace(/,/g, "").match(/^Worth\s+(?:USD\s*)?\$?\s*(\d+(?:\.\d+)?)/i);
      if (worth) {
        originalValue = worth[1];
        valueFromBadge = true;
      }
    }
    return {
      originalValue,
      saleValue,
      originalAmount: moneyAmount(originalValue),
      saleAmount: moneyAmount(saleValue),
      valueFromBadge
    };
  }

  function approximateInr(item, details) {
    const conversion = currencyConversion;
    if (!conversion || itemCurrency(item) !== conversion.base) return null;
    const prices = details || priceDetails(item);
    const saleIsPaid = Number.isFinite(prices.saleAmount) && prices.saleAmount > 0;
    const sourceAmount = saleIsPaid ? prices.saleAmount : prices.originalAmount;
    if (!Number.isFinite(sourceAmount) || sourceAmount <= 0) return null;
    const converted = sourceAmount * conversion.rate;
    return {
      amount: converted,
      text: `${saleIsPaid ? "Approx. sale price" : "Approx. value"} ${formatMoney(converted, "INR", { approximate: true })}`,
      date: conversion.date,
      rate: conversion.rate
    };
  }

  function textElement(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  }

  /* "How to get" strip for game cards on the Giveaways page: three short
     steps plus a Watch video button that opens a YouTube search for the
     game. Editors can replace the generic search with a specific link later
     via the item's howToVideoUrl field. */
  function buildHowToStrip(item) {
    const strip = document.createElement("div");
    strip.className = "how-to-strip";
    strip.appendChild(textElement("span", "how-to-title", "How to get"));
    const steps = document.createElement("ol");
    steps.className = "how-to-steps";
    ["Open the link", "Claim / download", "Play"].forEach(function (step) {
      steps.appendChild(textElement("li", "how-to-step", step));
    });
    strip.appendChild(steps);
    const watch = document.createElement("a");
    watch.className = "btn btn-ghost how-to-watch";
    watch.target = "_blank";
    watch.rel = "noopener";
    watch.href = item.howToVideoUrl
      || `https://www.youtube.com/results?search_query=${encodeURIComponent(`how to get ${item.title || ""} free`)}`;
    watch.textContent = "▶ Watch video";
    watch.setAttribute("aria-label", `Watch how to get ${item.title || "this game"}`);
    strip.appendChild(watch);
    return strip;
  }

  function renderCard(item, options) {
    const settings = options || {};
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
    if (item.type === "f2p") {
      badge.textContent = "FREE TO PLAY";
      badge.classList.add("game-deal-badge-free");
    } else if (item.type === "free") {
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
    if (item.type === "giveaway") {
      metadata.appendChild(textElement("span", "game-type-chip", GIVEAWAY_TYPE_LABELS[giveawayTypeOf(item)] || "Other"));
    }
    body.appendChild(metadata);

    const details = priceDetails(item);
    const sourceCurrency = itemCurrency(item);
    const original = formatMoney(details.originalValue, sourceCurrency);
    const isFreeValue = details.valueFromBadge
      || (Number.isFinite(details.originalAmount) && details.originalAmount > 0 && details.saleAmount === 0);
    const sale = isFreeValue ? "Free" : formatMoney(details.saleValue, sourceCurrency);
    if (original || sale) {
      const prices = document.createElement("div");
      prices.className = "game-prices";
      if (original) {
        const originalLabel = isFreeValue ? `Value ${original}` : original;
        const originalClass = isFreeValue ? "game-price-value" : "game-price-original";
        prices.appendChild(textElement("span", originalClass, originalLabel));
      }
      if (sale) prices.appendChild(textElement("span", "game-price-sale", sale));
      body.appendChild(prices);
    }

    const approximate = approximateInr(item, details);
    if (approximate) {
      const inr = textElement("div", "game-price-inr", approximate.text);
      inr.title = `Reference conversion using Frankfurter's USD/INR rate dated ${formatDate(`${approximate.date}T00:00:00Z`)}. This is not an Indian regional store or checkout price.`;
      body.appendChild(inr);
    }

    if (item.description || item.note) {
      body.appendChild(textElement("p", "game-card-description", item.description || item.note));
    }

    const dates = document.createElement("div");
    dates.className = "game-dates";
    if (item.date) dates.appendChild(textElement("span", "game-date-chip", `Added ${formatDate(item.date)}`));
    if (item.endDate) {
      const endsIn = endsInText(item);
      const endLabel = /^Ends in/.test(endsIn) ? `${endsIn} (${formatDate(item.endDate)})` : endsIn || `Ends ${formatDate(item.endDate)}`;
      dates.appendChild(textElement("span", "game-date-chip game-date-end", endLabel));
    }
    if (dates.childNodes.length) body.appendChild(dates);

    if (settings.showHowTo && item.type === "giveaway" && giveawayTypeOf(item) === "game") {
      body.appendChild(buildHowToStrip(item));
    }

    const footer = document.createElement("div");
    footer.className = "game-card-footer";
    if (item.url) {
      const open = document.createElement("a");
      open.className = "btn btn-primary game-open";
      open.href = item.url;
      open.target = "_blank";
      open.rel = "noopener";
      open.textContent = "Open ↗";
      open.setAttribute("aria-label", `Open ${item.title || "listing"}`);
      footer.appendChild(open);
    }
    if (item.type === "giveaway" && !settings.showHowTo) {
      const watch = document.createElement("a");
      watch.className = "btn btn-ghost game-open";
      watch.target = "_blank";
      watch.rel = "noopener";
      watch.href = item.howToVideoUrl
        || `https://www.youtube.com/results?search_query=${encodeURIComponent(`how to get ${item.title || ""} free`)}`;
      watch.textContent = "▶ Video";
      watch.setAttribute("aria-label", `Watch how to get ${item.title || "this giveaway"}`);
      footer.appendChild(watch);
    }
    body.appendChild(footer);
    card.append(media, body);
    return card;
  }

  function renderList(containerEl, items, emptyText, options) {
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
    items.forEach(function (item) { containerEl.appendChild(renderCard(item, options)); });
  }

  /* "From the channel": shows the channel's own latest uploads (from
     content/videos.json) as friendly tips on the listing pages, linking to
     the real videos — the site stays connected to the YouTube channel. */
  function renderChannelVideos(boxEl, limit) {
    if (!boxEl || !window.SGUContent) return Promise.resolve();
    const max = Math.max(1, Math.min(5, Number(limit) || 2));
    return window.SGUContent.get("videos.json", { items: [] }).then(function (data) {
      const videos = (Array.isArray(data && data.items) ? data.items : [])
        .filter(function (video) { return video && video.title && video.url; })
        .slice(0, max);
      if (!videos.length) return;
      const list = document.createElement("ul");
      list.className = "channel-tips-videos";
      videos.forEach(function (video) {
        const item = document.createElement("li");
        const link = document.createElement("a");
        link.href = video.url;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = "\u25B6 ".concat(video.title);
        item.appendChild(link);
        list.appendChild(item);
      });
      boxEl.appendChild(list);
      boxEl.hidden = false;
    });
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
      return {
        currencyConversion: normalizeCurrencyConversion(data.currencyConversion),
        items: (Array.isArray(data.items) ? data.items : []).map(function (item) {
          return Object.assign({}, item, { type: type });
        })
      };
    } catch (error) {
      console.warn(`Could not load content/${file}`, error);
      return { currencyConversion: null, items: [] };
    }
  }

  const ready = Promise.all([
    loadFile("free-games.json", "free"),
    loadFile("offers.json", "offer"),
    loadFile("giveaways.json", "giveaway"),
    loadFile("free-to-play.json", "f2p")
  ]).then(function (lists) {
    const conversions = lists.map(function (list) { return list.currencyConversion; }).filter(Boolean).sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });
    setCurrencyConversion(conversions[0] || null);
    window.GAMES_DATA = lists[0].items.concat(lists[1].items, lists[2].items, lists[3].items);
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
    sortByExpiring,
    sortByStore,
    sortByGamesFirst,
    sortItems,
    normalizeStore,
    isTrustedStore,
    isExpired,
    formatDate,
    formatMoney,
    normalizeCurrencyConversion,
    setCurrencyConversion,
    itemCurrency,
    priceDetails,
    approximateInr,
    renderCard,
    renderList,
    byType,
    trustedHomepage,
    giveawayTypeOf,
    giveawayTypeLabel: function (item) { return GIVEAWAY_TYPE_LABELS[giveawayTypeOf(item)] || "Other"; },
    renderChannelVideos,
    endsInText,
    allStores: function (items) {
      const seen = new Set();
      const stores = [];
      (Array.isArray(items) ? items : []).forEach(function (item) {
        const store = normalizeStore(item);
        if (store && !seen.has(store.toLowerCase())) {
          seen.add(store.toLowerCase());
          stores.push(store);
        }
      });
      const order = [
        "Epic Games Store", "Steam", "GOG", "Ubisoft Connect", "Humble",
        "Fanatical", "GamerPower", "itch.io", "Prime Gaming", "PlayStation",
        "Xbox", "Android", "iOS"
      ];
      return stores.sort(function (a, b) {
        const indexA = order.findIndex(function (name) { return a.toLowerCase().includes(name.toLowerCase()); });
        const indexB = order.findIndex(function (name) { return b.toLowerCase().includes(name.toLowerCase()); });
        if (indexA !== indexB) return (indexA < 0 ? order.length : indexA) - (indexB < 0 ? order.length : indexB);
        return a.localeCompare(b);
      });
    }
  };
})();
