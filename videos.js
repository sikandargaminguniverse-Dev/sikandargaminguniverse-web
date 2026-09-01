/* Shared renderer for CMS-managed and automatically imported YouTube videos. */
window.SGUVideos = (function () {
  function normalizeType(value) {
    return ["short", "shorts"].includes(String(value || "").toLowerCase()) ? "short" : "long";
  }

  function timestamp(item) {
    const value = new Date(item && item.date || 0).getTime();
    return Number.isFinite(value) ? value : 0;
  }

  function visibleItems(items) {
    return (Array.isArray(items) ? items : [])
      .filter(function (item) {
        return item && item.title && /^[A-Za-z0-9_-]{11}$/.test(videoId(item.url)) && item.hidden !== true;
      })
      .map(function (item) { return Object.assign({}, item, { type: normalizeType(item.type) }); })
      .sort(function (a, b) {
        return timestamp(b) - timestamp(a) || Number(b.order || 0) - Number(a.order || 0);
      });
  }

  function videoId(value) {
    try {
      const url = new URL(value);
      const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
      if (host === "youtu.be") return url.pathname.split("/").filter(Boolean)[0] || "";
      if (["youtube.com", "music.youtube.com"].includes(host)) {
        if (url.pathname === "/watch") return url.searchParams.get("v") || "";
        const parts = url.pathname.split("/").filter(Boolean);
        if (["shorts", "embed", "live"].includes(parts[0])) return parts[1] || "";
      }
    } catch (error) {
      return "";
    }
    return "";
  }

  function youtubeThumbnail(value) {
    const id = videoId(value);
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "";
  }

  function formatDate(value) {
    if (!value) return "Date unavailable";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? String(value)
      : date.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kolkata"
        });
  }

  function createCard(item) {
    const card = document.createElement("article");
    card.className = "video-card";

    const media = document.createElement("div");
    media.className = "video-thumb";
    const badge = document.createElement("span");
    badge.className = "video-type";
    badge.textContent = item.type === "short" ? "SHORT" : "LONG FORM";
    media.appendChild(badge);

    const thumbnail = item.thumbnail || youtubeThumbnail(item.url);
    if (thumbnail) {
      const image = document.createElement("img");
      image.src = thumbnail;
      image.alt = `${item.title} thumbnail`;
      image.loading = "lazy";
      image.addEventListener("error", function () {
        image.remove();
        media.classList.add("video-thumb-fallback");
        media.append("YOUTUBE");
      });
      media.appendChild(image);
    } else {
      media.classList.add("video-thumb-fallback");
      media.append("YOUTUBE");
    }

    const body = document.createElement("div");
    body.className = "video-body";
    const title = document.createElement("h3");
    title.className = "video-title";
    title.textContent = item.title;

    const footer = document.createElement("div");
    footer.className = "video-footer";
    const date = document.createElement("time");
    date.className = "video-date";
    date.dateTime = item.date || "";
    date.textContent = formatDate(item.date);
    const open = document.createElement("a");
    open.className = "btn btn-primary game-open";
    open.href = item.url;
    open.target = "_blank";
    open.rel = "noopener";
    open.textContent = "Open ↗";
    open.setAttribute("aria-label", `Open ${item.title} on YouTube`);
    open.addEventListener("click", function () {
      // counts toward the homepage "most-watched" trending tiles
      if (window.GamesUtils) window.GamesUtils.trackClick("videos", item.sourceId || item.url);
    });
    footer.append(date, open);
    body.append(title, footer);
    card.append(media, body);
    return card;
  }

  // Horizontal (landscape) card used inside the homepage Shorts scroller.
  function createScrollerCard(item) {
    const card = createCard(item);
    card.classList.add("short-card");
    return card;
  }

  // Auto-advancing horizontal Shorts scroller. Pauses while the visitor is
  // hovering or touching it, respects prefers-reduced-motion, and stays
  // swipeable on phones.
  function renderScroller(container, items, limit) {
    if (!container) return;
    if (container.__shortsTimer) clearInterval(container.__shortsTimer);
    container.__shortsTimer = null;

    const shorts = visibleItems(items).filter(function (item) { return item.type === "short"; });
    const shown = Number.isFinite(Number(limit)) ? shorts.slice(0, Number(limit)) : shorts;
    const track = document.createElement("div");
    track.className = "shorts-track";
    shown.forEach(function (item) { track.appendChild(createScrollerCard(item)); });
    container.textContent = "";
    container.appendChild(track);

    if (!shown.length) {
      container.appendChild(emptyState(false, "short"));
      return;
    }

    const reduceMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion || shown.length < 2) return;

    let index = 0;
    let timer = null;
    const step = function () {
      index = (index + 1) % shown.length;
      const card = track.children[index];
      container.scrollTo({ left: index === 0 ? 0 : card.offsetLeft, behavior: "smooth" });
    };
    const start = function () {
      if (timer === null) {
        timer = setInterval(step, 3200);
        container.__shortsTimer = timer;
      }
    };
    const stop = function () {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
        container.__shortsTimer = null;
      }
    };
    container.addEventListener("pointerenter", stop);
    container.addEventListener("pointerleave", start);
    container.addEventListener("touchstart", stop, { passive: true });
    container.addEventListener("touchend", function () { window.setTimeout(start, 2200); }, { passive: true });
    document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); else start(); });
    start();
  }

  function emptyState(hasVideos, filter) {
    const empty = document.createElement("div");
    empty.className = "videos-empty";
    const title = document.createElement("strong");
    title.textContent = hasVideos ? `No ${filter === "short" ? "Shorts" : "long videos"} here yet` : "No videos yet";
    const copy = document.createElement("span");
    copy.textContent = hasVideos
      ? "Try the All tab, or check the channel for the latest upload."
      : "New uploads will show up here automatically — meanwhile, check the channel!";
    empty.append(title, copy);
    return empty;
  }

  function render(container, items, options) {
    if (!container) return;
    const settings = options || {};
    const all = visibleItems(items);
    let filter = settings.filter || "all";

    function draw() {
      container.textContent = "";
      const filtered = filter === "all" ? all : all.filter(function (item) { return item.type === filter; });
      const shown = settings.limit ? filtered.slice(0, settings.limit) : filtered;
      if (!shown.length) {
        container.appendChild(emptyState(all.length > 0, filter));
        return;
      }
      shown.forEach(function (item) { container.appendChild(createCard(item)); });
    }

    const controls = settings.controls ? document.querySelectorAll(settings.controls) : [];
    controls.forEach(function (button) {
      button.addEventListener("click", function () {
        filter = button.dataset.filter || "all";
        controls.forEach(function (candidate) {
          const active = candidate === button;
          candidate.classList.toggle("active", active);
          candidate.setAttribute("aria-pressed", String(active));
        });
        draw();
      });
    });

    draw();
    return { items: all, redraw: draw };
  }

  async function load() {
    const loader = window.SGUContent && window.SGUContent.get;
    if (loader) return loader("videos.json", { items: [] });
    try {
      const response = await fetch("content/videos.json", { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    } catch (error) {
      console.warn("Could not load content/videos.json", error);
      return { items: [] };
    }
  }

  return { normalizeType, visibleItems, videoId, youtubeThumbnail, formatDate, createCard, createScrollerCard, render, renderScroller, load };
})();
