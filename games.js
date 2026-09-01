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
    if (minutes <= 0) return "expired";
    const hours = Math.round(minutes / 60);
    if (hours < 1) return `${minutes} min left`;
    const days = Math.round(hours / 24);
    if (hours < 24) return `${hours} hr left`;
    if (days === 1) return "ends today";
    if (days <= 30) return `${days} days left`;
    return "";
  }

  function endsInUrgent(item, at) {
    const text = endsInText(item, at);
    if (!text || text === "expired") return false;
    if (/min|hr|today/.test(text)) return true;
    const days = parseInt(text, 10);
    return Number.isFinite(days) && days <= 2;
  }

  /* ---------------------------------------------------------------------
     friendlyDescription: turns source boilerplate into how a friend would
     say it. GamerPower/CheapShark send templated sentences like "Ever
     wished you could get a horse? Well, you can grab …" — we drop those,
     keep the real game info, and shorten it. Automated for every game.
     ------------------------------------------------------------------ */
  const BOILERPLATE_PATTERNS = [
    /^ever wished .*$/i,
    /^well, you can grab .*$/i,
    /^no rush to claim .*$/i,
    /^grab .* for free .*$/i,
    /^claim .* for free .*$/i,
    /^score .* for free .*$/i,
    /^.* is currently \d+% off at [^.]*\.$/i,
    /^please note .*$/i,
    /^free now\.?$/i
  ];

  function friendlyDescription(item) {
    const raw = String(item && (item.description || item.note) || "").replace(/\s+/g, " ").trim();
    const store = normalizeStore(item);
    const keep = raw
      .split(/(?<=[.!?])\s+/)
      .filter(function (sentence) {
        return sentence && !BOILERPLATE_PATTERNS.some(function (pattern) { return pattern.test(sentence); });
      })
      .join(" ");

    let text = keep;
    if (!text) {
      if (item && item.type === "f2p") text = "Free to play forever — jump in whenever you feel like it.";
      else if (item && item.type === "offer") text = `A big discount live on ${store} right now — deal while it lasts.`;
      else text = `Free on ${store} right now — grab it before it's gone!`;
    }
    if (text.length > 160) text = text.slice(0, 157).replace(/[,;:.!?\s]+$/, "") + "…";
    return text;
  }

  /* Tiny vibe category for the card face — one or two words, colour-coded.
     Guessed from the title first (most honest), then the description.
     Fallback is a neutral "Game" — never a fake specific genre. */
  const GENRE_PATTERNS = [
    ["racing", /\b(racing|racer|drift|moto(r)?|kart|car\b|cars\b|speed|horse racing)\b/i],
    ["shooter", /\b(shooter|shoot(er)?|fps|zombie|zombies|gun|warfare|strike|battle royale|survival shooter)\b/i],
    ["horror", /\b(horror|scary|haunted|creepy|nightmare|fear)\b/i],
    ["rpg", /\b(rpg|role[- ]play|dungeon|souls|fantasy|magic|dragon|quest|loot|rune)\b/i],
    ["strategy", /\b(strategy|tactics|tower defense|tycoon|empire|kingdom|builder|colony|army)\b/i],
    ["simulation", /\b(simulator|simulation|farming|farm\b|flight|truck|bus|life sim|hospital|school)\b/i],
    ["sports", /\b(football|soccer|cricket|basketball|golf|tennis|hockey|skate|boxing|wrestling)\b/i],
    ["puzzle", /\b(puzzle|match[- ]3|block|brain|logic|maze|sudoku|minesweeper)\b/i],
    ["platformer", /\b(platformer|side[- ]scroll|jump|runner|parkour)\b/i],
    ["adventure", /\b(adventure|explore|island|survival|craft|world|story|journey|open[- ]world|mystery)\b/i],
    ["action", /\b(action|fight|combat|ninja|samurai|arena|boss)\b/i]
  ];

  function guessGenre(item) {
    if (!item) return "game";
    if (item.type === "f2p" || /free[- ]to[- ]play/i.test(String(item.sourceType || ""))) return "f2p";
    const title = String(item.title || "");
    const text = `${title} ${item.description || ""}`;
    for (const [genre, pattern] of GENRE_PATTERNS) {
      if (pattern.test(title)) return genre;
    }
    for (const [genre, pattern] of GENRE_PATTERNS) {
      if (pattern.test(text)) return genre;
    }
    return "game";
  }

  const GENRE_LABELS = {
    racing: "🏎️ Racing", shooter: "🎯 Shooter", horror: "👻 Horror", rpg: "🐉 RPG",
    strategy: "♟️ Strategy", simulation: "🛠️ Simulator", sports: "⚽ Sports",
    puzzle: "🧩 Puzzle", platformer: "🕹️ Platformer", adventure: "🗺️ Adventure",
    action: "💥 Action", f2p: "♾️ Free-to-Play", game: "🎮 Game"
  };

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
    // Bad upstream prices must disappear, not be rendered as user-facing
    // text. The listing updater also filters these before writing content, but
    // this guard protects visitors from stale or manually edited JSON.
    if (/^(?:nan|n\/a|null|undefined|[+-]?infinity)$/i.test(String(value).trim())) return "";
    const amount = moneyAmount(value);
    if (!Number.isFinite(amount)) return "";
    if (!currency && typeof value === "string" && /[^\d.,\s-]/.test(value)) return value;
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

  /* Indian gamer mode: EVERY price is shown in rupees. Steam India items are
     already ₹ and pass through exactly; USD items (global stores) are
     converted with the daily reference rate and marked "≈". Without a rate
     the USD price falls back to its original display. */
  function approximateInr(item, details) {
    const conversion = currencyConversion;
    if (!conversion || conversion.base !== "USD" || itemCurrency(item) !== "USD") return null;
    const prices = details || priceDetails(item);
    const rate = Number(conversion.rate);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    const convert = (amount) => (Number.isFinite(amount) ? amount * rate : undefined);
    const originalAmount = convert(prices.originalAmount);
    const saleAmount = convert(prices.saleAmount);
    if (!Number.isFinite(originalAmount) && !Number.isFinite(saleAmount)) return null;
    return { originalAmount, saleAmount, rate, date: conversion.date };
  }

  function rupeeText(amount) {
    return `≈ ${formatMoney(amount, "INR", { approximate: true })}`;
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

  /* ---------------------------------------------------------------------
     Open in the store's own DESKTOP APP when it exists (Steam, Epic, GOG).
     If the app is not installed, the plain website opens instead — the
     visitor never hits a dead end. Phones always get the website directly.
     ------------------------------------------------------------------ */
  function storeAppUrl(item) {
    const url = String(item && item.url || "");
    const store = normalizeStore(item);
    if (!url) return "";
    if (store === "Steam" && /store\.steampowered\.com/i.test(url)) {
      return `steam://openurl/${url}`;
    }
    const epic = url.match(/store\.epicgames\.com\/(?:[a-z-]+\/)?p\/([a-z0-9-]+)/i);
    if (store === "Epic Games Store" && epic) {
      return `com.epicgames.launcher://store/en-US/p/${epic[1]}`;
    }
    if (store === "GOG" && /gog\.com/i.test(url)) {
      return `goggalaxy://openUrl/${url}`;
    }
    return "";
  }

  function isDesktopBrowser() {
    const finePointer = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
    const notTouch = !(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    return Boolean(finePointer && notTouch);
  }

  function openListing(item) {
    const webUrl = String(item && item.url || "");
    const appUrl = isDesktopBrowser() ? storeAppUrl(item) : "";
    if (!appUrl || !webUrl) {
      if (webUrl) window.open(webUrl, "_blank", "noopener");
      return;
    }
    // App first: if the store app takes over, the page hides and the web
    // fallback is cancelled. Otherwise the website opens after a beat.
    let fallbackTimer = setTimeout(function () {
      window.open(webUrl, "_blank", "noopener");
    }, 1400);
    document.addEventListener("visibilitychange", function onHide() {
      if (document.hidden) clearTimeout(fallbackTimer);
      document.removeEventListener("visibilitychange", onHide);
    });
    try {
      window.location.href = appUrl;
    } catch (error) {
      clearTimeout(fallbackTimer);
      if (webUrl) window.open(webUrl, "_blank", "noopener");
    }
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

    // Minimal vibe row: colour-coded genre chip + store chip (+ giveaway type)
    const metadata = document.createElement("div");
    metadata.className = "game-card-meta";
    const genre = guessGenre(item);
    card.setAttribute("data-genre", genre);
    metadata.appendChild(textElement("span", "game-genre-chip", GENRE_LABELS[genre] || "Game"));
    metadata.lastChild.setAttribute("data-genre", genre);
    metadata.appendChild(textElement("span", "game-store", normalizeStore(item)));
    if (item.isAAA) metadata.appendChild(textElement("span", "game-aaa-chip", "⭐ AAA"));
    if (item.type === "offer" && isPopularGame(item)) metadata.appendChild(textElement("span", "game-famous-chip", "🔥 FAMOUS"));
    if (item.type === "giveaway") {
      metadata.appendChild(textElement("span", "game-type-chip", GIVEAWAY_TYPE_LABELS[giveawayTypeOf(item)] || "Other"));
    }
    body.appendChild(metadata);

    // Live countdown pill: ticks every second (setInterval ticker below).
    const endsIn = endsInText(item);
    if (endsIn && endsIn !== "expired") {
      const dates = document.createElement("div");
      dates.className = "game-dates";
      const pill = textElement("span", "game-date-chip game-date-end", (endsInUrgent(item) ? "⚡ " : "⏳ ") + endsIn);
      pill.setAttribute("data-end", item.endDate);
      if (endsInUrgent(item)) pill.classList.add("urgent");
      dates.appendChild(pill);
      body.appendChild(dates);
    }

    // One compact price line on the face — visible before AND after hover.
    {
      const faceDetails = priceDetails(item);
      const faceCurrency = itemCurrency(item);
      const faceInr = approximateInr(item, faceDetails);
      const faceMoney = (value, amount) => (faceInr && Number.isFinite(amount) ? rupeeText(amount) : formatMoney(value, faceCurrency));
      const faceWorth = faceMoney(faceDetails.originalValue, faceInr && faceInr.originalAmount);
      const faceWorthFree = faceDetails.valueFromBadge
        || (Number.isFinite(faceDetails.originalAmount) && faceDetails.originalAmount > 0 && faceDetails.saleAmount === 0);
      const facePrices = document.createElement("div");
      facePrices.className = "game-prices face-prices";
      if (item.type === "offer") {
        const original = faceMoney(faceDetails.originalValue, faceInr && faceInr.originalAmount);
        const sale = faceMoney(faceDetails.saleValue, faceInr && faceInr.saleAmount);
        if (original) facePrices.appendChild(textElement("span", "game-price-original", original));
        if (sale) facePrices.appendChild(textElement("span", "game-price-sale", sale));
      } else if (item.type === "f2p") {
        facePrices.appendChild(textElement("span", "game-price-sale", "Free forever"));
        if (faceWorth && !faceWorthFree) facePrices.appendChild(textElement("span", "game-price-original", faceWorth));
      } else {
        facePrices.appendChild(textElement("span", "game-price-sale", "Free"));
        if (faceWorth) facePrices.appendChild(textElement("span", faceWorthFree ? "game-price-value" : "game-price-original", `Worth ${faceWorth}`));
      }
      if (facePrices.childNodes.length) body.appendChild(facePrices);
    }

    const footer = document.createElement("div");
    footer.className = "game-card-footer";
    if (item.url) {
      const open = document.createElement("a");
      open.className = "btn btn-primary game-open";
      open.href = item.url;
      open.target = "_blank";
      open.rel = "noopener";
      open.textContent = "GET IT ↗";
      open.setAttribute("aria-label", `Open ${item.title || "listing"}`);
      open.addEventListener("click", function (event) {
        trackClick("listings", item.id || item.url); // counts toward trending
        const appUrl = isDesktopBrowser() ? storeAppUrl(item) : "";
        if (!appUrl) return; // no store app on this device → normal website link
        event.preventDefault();
        openListing(item);
      });
      footer.appendChild(open);
    }
    const more = document.createElement("button");
    more.type = "button";
    more.className = "game-details-toggle";
    more.textContent = "Details";
    more.setAttribute("aria-expanded", "false");
    more.setAttribute("aria-label", `Show details for ${item.title || "listing"}`);
    footer.appendChild(more);
    body.appendChild(footer);

    /* ---- Details: a calm slide-open section under the buttons. No overlay,
       no hover tricks — nothing can flash, stick or lag. The buttons above
       never move. ---- */
    const details = document.createElement("div");
    details.className = "game-details";
    details.hidden = true;

    details.appendChild(textElement("p", "game-card-description", friendlyDescription(item)));

    const fullDetails = priceDetails(item);
    const fullCurrency = itemCurrency(item);
    const fullInr = approximateInr(item, fullDetails);
    const fullMoney = (value, amount) => (fullInr && Number.isFinite(amount) ? rupeeText(amount) : formatMoney(value, fullCurrency));
    const fullOriginal = fullMoney(fullDetails.originalValue, fullInr && fullInr.originalAmount);
    const fullIsFreeValue = fullDetails.valueFromBadge
      || (Number.isFinite(fullDetails.originalAmount) && fullDetails.originalAmount > 0 && fullDetails.saleAmount === 0);
    const fullSale = fullIsFreeValue ? "Free" : fullMoney(fullDetails.saleValue, fullInr && fullInr.saleAmount);
    if (fullOriginal || fullSale) {
      const prices = document.createElement("div");
      prices.className = "game-prices";
      if (fullOriginal) {
        prices.appendChild(textElement("span", fullIsFreeValue ? "game-price-value" : "game-price-original",
          fullIsFreeValue ? `Worth ${fullOriginal}` : fullOriginal));
      }
      if (fullSale) prices.appendChild(textElement("span", "game-price-sale", fullSale));
      details.appendChild(prices);
      if (fullInr) {
        prices.title = `Converted from USD at ${fullInr.rate} (reference rate dated ${formatDate(`${fullInr.date}T00:00:00Z`)}). Steam India prices need no conversion.`;
      }
    }

    const detailDates = document.createElement("div");
    detailDates.className = "game-dates";
    if (item.date) detailDates.appendChild(textElement("span", "game-date-chip", `Added ${formatDate(item.date)}`));
    if (item.endDate) {
      detailDates.appendChild(textElement("span", "game-date-chip game-date-end", `Ends ${formatDate(item.endDate)}`));
    }
    if (detailDates.childNodes.length) details.appendChild(detailDates);

    if (settings.showHowTo && item.type === "giveaway" && giveawayTypeOf(item) === "game") {
      details.appendChild(buildHowToStrip(item));
    }

    more.addEventListener("click", function (event) {
      event.preventDefault();
      const openNow = details.hidden;
      details.hidden = !openNow;
      details.classList.toggle("open", openNow);
      more.textContent = openNow ? "Close" : "Details";
      more.setAttribute("aria-expanded", openNow ? "true" : "false");
    });

    body.appendChild(details);
    card.append(media, body);
    return card;
  }

  /* Live countdown ticker: every pill with data-end ticks every second.
     Starts lazily the first time a list renders — one interval for the page. */
  let tickerStarted = false;

  function startTicker() {
    if (tickerStarted) return;
    tickerStarted = true;
    setInterval(function () {
      document.querySelectorAll(".game-date-end[data-end]").forEach(function (pill) {
        const end = Date.parse(pill.getAttribute("data-end"));
        if (!Number.isFinite(end)) return;
        const diff = end - Date.now();
        if (diff <= 0) {
          pill.remove();
          return;
        }
        const seconds = Math.floor(diff / 1000);
        const days = Math.floor(seconds / 86400);
        const hours = Math.floor((seconds % 86400) / 3600);
        const mins = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;
        const clock = `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
        pill.textContent = days >= 1 ? `⚡ ${days}d ${clock} left` : `⚡ ${clock} left`;
        pill.classList.add("urgent");
      });
    }, 1000);
  }

  function renderList(containerEl, items, emptyText, options) {
    if (!containerEl) return;
    containerEl.textContent = "";
    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "games-empty";
      empty.appendChild(textElement("strong", "games-empty-title", "No active drops right now"));
      empty.appendChild(textElement("span", "games-empty-copy", emptyText || "Nothing here right now — new drops land every day."));
      containerEl.appendChild(empty);
      return;
    }
    items.forEach(function (item) { containerEl.appendChild(renderCard(item, options)); });
    startTicker();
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

  /* ---- Trending tracker: counts game/video clicks ON THIS DEVICE (there is
     no backend). Powers the homepage "Trending right now" tiles — the free
     game and deal you tap most in 24h, plus your most-watched videos. ---- */
  const TRENDS_KEY = "sgu-trends-v1";
  const TRENDS_KEEP_MS = 30 * 24 * 60 * 60 * 1000; // keep 30 days of history

  function readTrends() {
    try {
      return JSON.parse(localStorage.getItem(TRENDS_KEY) || "{}") || {};
    } catch (error) {
      return {};
    }
  }

  function writeTrends(data) {
    try {
      localStorage.setItem(TRENDS_KEY, JSON.stringify(data));
    } catch (error) {
      /* private browsing — trending just stays on today's picks */
    }
  }

  function trackClick(kind, key) {
    if (!kind || !key) return;
    const data = readTrends();
    const bucket = data[kind] || (data[kind] = {});
    const hits = bucket[key] || (bucket[key] = []);
    hits.push(Date.now());
    const cutoff = Date.now() - TRENDS_KEEP_MS;
    bucket[key] = hits.filter(function (ts) { return ts >= cutoff; }).slice(-40);
    writeTrends(data);
  }

  function clickCount(kind, key, windowMs) {
    if (!kind || !key) return 0;
    const hits = (readTrends()[kind] || {})[key] || [];
    const since = windowMs ? Date.now() - windowMs : 0;
    return hits.filter(function (ts) { return ts >= since; }).length;
  }

  function mostClicked(items, windowMs) {
    let best = null;
    let bestCount = 0;
    (items || []).forEach(function (item) {
      const count = clickCount("listings", (item && item.id) || (item && item.url), windowMs);
      if (count > bestCount) { best = item; bestCount = count; }
    });
    return bestCount > 0 ? best : null;
  }

  function mostWatched(items, windowMs) {
    let best = null;
    let bestCount = 0;
    (items || []).forEach(function (item) {
      const count = clickCount("videos", (item && item.sourceId) || (item && item.url), windowMs);
      if (count > bestCount) { best = item; bestCount = count; }
    });
    return bestCount > 0 ? best : null;
  }

  function byType(type) {
    return (window.GAMES_DATA || []).filter(function (game) {
      // Always-free 60-day rule: games still inside their 60-day proof window
    // (provenFree === false) wait in the data but never reach the page.
    return game && game.title && game.url && game.type === type && game.hidden !== true && game.active !== false && game.provenFree !== false && !isExpired(game);
    });
  }

  /* Homepage offer rule: surface a genuinely popular game when it is a
     serious deal (sale price ₹1–₹500 and at least 60% off). Popularity is
     deliberately conservative — a curated franchise/title list or an
     explicit editor flag — so a cheap unknown game cannot take over the
     homepage just because its discount is large. USD offers are checked
     after the verified USD→INR conversion above. */
  const POPULAR_GAME_PATTERN = /\b(?:apex legends|ark(?:\s*:\s*survival)?|assassin'?s creed|baldur'?s gate|battlefield|borderlands|call of duty|civilization|cyberpunk|dark souls|days gone|death stranding|destiny|diablo|doom|dragon age|dragon ball|dying light|elden ring|fallout|far cry|fifa|final fantasy|forza|ghost of tsushima|god of war|grand theft auto|gta\b|hades|halo|helldivers|hogwarts|hollow knight|horizon|hunger games|kingdom hearts|like a dragon|madden|mario|mass effect|metro|minecraft|monster hunter|mortal kombat|need for speed|nfs\b|overwatch|persona|pokemon|pubg|red dead|resident evil|rdr2|rainbow six|rust\b|saints row|sea of thieves|sekiro|silent hill|skyrim|sons? of the forest|spider-?man|star wars|starfield|stardew valley|street fighter|subnautica|tekken|terraria|the last of us|the witcher|tomb raider|total war|undertale|valorant|watch dogs|world of warcraft|yakuza)\b/i;

  function isPopularGame(item) {
    if (!item) return false;
    if (item.popular === true || item.isPopular === true) return true;
    return POPULAR_GAME_PATTERN.test(String(item.title || ""));
  }

  function salePriceInr(item) {
    const details = priceDetails(item);
    if (itemCurrency(item) === "INR") return details.saleAmount;
    const converted = approximateInr(item, details);
    return converted ? converted.saleAmount : NaN;
  }

  /* Famous games: the big franchises people search for by name. They are
     pinned to the top of the Offers page and given the homepage card even
     when their discount sits below the 60% band (GTA at 40% still matters). */
  function famousPicks(items, limit) {
    const pool = (Array.isArray(items) ? items : [])
      .filter(function (item) { return isPopularGame(item) && discountPercent(item) > 0; })
      .sort(function (a, b) {
        return discountPercent(b) - discountPercent(a)
          || toTimestamp(b) - toTimestamp(a);
      });
    return limit ? pool.slice(0, Math.max(1, Number(limit))) : pool;
  }

  function dedupeById(items) {
    const seen = new Set();
    return (Array.isArray(items) ? items : []).filter(function (item) {
      const key = item && (item.id || item.url);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /* Stable "famous first" partition — keeps whatever order the caller
     already sorted by, just lifts the famous cards above the rest. */
  function famousFirst(list) {
    const items = Array.isArray(list) ? [...list] : [];
    return items.filter(function (item) { return isPopularGame(item); })
      .concat(items.filter(function (item) { return !isPopularGame(item); }));
  }

  function popularBudgetDeals(items) {
    return (Array.isArray(items) ? items : [])
      .filter(function (item) {
        const saleInr = salePriceInr(item);
        return isPopularGame(item)
          && discountPercent(item) >= 60
          && Number.isFinite(saleInr)
          && saleInr > 0
          && saleInr <= 500;
      })
      .sort(function (a, b) {
        return discountPercent(b) - discountPercent(a)
          || salePriceInr(a) - salePriceInr(b)
          || toTimestamp(b) - toTimestamp(a);
      });
  }

  function homepageOffers(limit) {
    const max = Math.max(1, Number(limit) || 2);
    const all = byType("offer");
    // Trusted stores lead, but the homepage never goes empty just because a
    // famous deal lives on a smaller store.
    const pool = all.filter(isTrustedStore);
    const source = pool.length ? pool : all;
    const featured = famousPicks(source);
    const budget = popularBudgetDeals(source);
    const used = new Set(featured.concat(budget).map(function (item) { return item.id || item.url; }));
    const rest = sortByDateTime(source, "newest").filter(function (item) {
      return !used.has(item.id || item.url);
    });
    return dedupeById(featured.concat(budget, rest)).slice(0, max);
  }

  function trustedHomepage(type, limit) {
    if (type === "offer") return homepageOffers(limit);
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
    isPopularGame,
    famousPicks,
    famousFirst,
    dedupeById,
    popularBudgetDeals,
    homepageOffers,
    trustedHomepage,
    trackClick,
    clickCount,
    mostClicked,
    mostWatched,
    giveawayTypeOf,
    friendlyDescription,
    storeAppUrl,
    openListing,
    endsInUrgent,
    guessGenre,
    genreLabel: function (item) { return GENRE_LABELS[guessGenre(item)] || "Game"; },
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
