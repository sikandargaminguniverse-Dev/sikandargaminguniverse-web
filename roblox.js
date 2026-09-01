/* =========================================================================
   ROBLOX ZONE — free items & codes, the experiences to try this week,
   the creator corner, and a community board where visitors write with
   their in-game name (ask / suggest / answer).

   Data lives in content/roblox.json (editable in the CMS). The community
   board is stored per browser in localStorage until a shared backend is
   wired up — every string is written with textContent, never innerHTML.
   ========================================================================= */
window.SGURoblox = (function () {
  const DATA_FILE = "roblox.json";
  const BOARD_KEY = "sgu-roblox-board-v1";
  const WEEKLY_PICKS = 3;
  const KINDS = {
    question: { label: "Question", icon: "❓" },
    suggestion: { label: "Suggestion", icon: "💡" },
    answer: { label: "Answer", icon: "✅" }
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function link(href, className, text) {
    const node = el("a", className, text);
    node.href = href;
    node.target = "_blank";
    node.rel = "noopener";
    return node;
  }

  /* Roblox search deep link — used when a card has no exact game URL yet. */
  function searchUrl(title) {
    return `https://www.roblox.com/search?keyword=${encodeURIComponent(String(title || "").trim())}`;
  }

  /* ISO week number: the weekly picks rotate every Monday, all year round. */
  function weekNumber(date) {
    const value = date ? new Date(date) : new Date();
    const target = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
    const day = target.getUTCDay() || 7;
    target.setUTCDate(target.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
    return Math.ceil(((target - yearStart) / 86400000 + 1) / 7);
  }

  /* Deterministic rotation: the same week always shows the same three, and
     next Monday the list moves on by itself. */
  function weeklyExperiences(list, count, date) {
    const items = (Array.isArray(list) ? list : []).filter((item) => item && item.active !== false);
    if (!items.length) return [];
    const take = Math.max(1, Math.min(items.length, Number(count) || WEEKLY_PICKS));
    const start = (weekNumber(date) * take) % items.length;
    const picks = [];
    for (let index = 0; index < take; index += 1) picks.push(items[(start + index) % items.length]);
    return picks;
  }

  function activeItems(data, key) {
    return (Array.isArray(data && data[key]) ? data[key] : []).filter((item) => item && item.active !== false);
  }

  /* Top items first (CMS flag), then the rest in file order. */
  function orderedItems(list) {
    const items = Array.isArray(list) ? list : [];
    return items.filter((item) => item && item.top === true).concat(items.filter((item) => item && item.top !== true));
  }

  function topItems(data, count) {
    const items = orderedItems(activeItems(data, "items"));
    return count ? items.slice(0, Math.max(1, Number(count))) : items;
  }

  async function loadData() {
    try {
      const loader = window.SGUContent && window.SGUContent.get;
      const data = loader
        ? await loader(DATA_FILE, {})
        : await fetch(`content/${DATA_FILE}`, { cache: "no-cache" }).then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json();
        });
      return data && typeof data === "object" ? data : {};
    } catch (error) {
      console.warn(`Could not load content/${DATA_FILE}`, error);
      return {};
    }
  }

  async function loadVideos() {
    try {
      const loader = window.SGUContent && window.SGUContent.get;
      const data = loader
        ? await loader("videos.json", { items: [] })
        : await fetch("content/videos.json", { cache: "no-cache" }).then((response) => response.json());
      const items = Array.isArray(data && data.items) ? data.items : [];
      return items.filter((video) => video && video.hidden !== true && video.active !== false);
    } catch (error) {
      console.warn("Could not load content/videos.json", error);
      return [];
    }
  }

  /* ---------------------------------------------------------------------
     Community board (localStorage — one shared board per browser)
     --------------------------------------------------------------------- */
  function readBoard() {
    try {
      const raw = window.localStorage ? window.localStorage.getItem(BOARD_KEY) : null;
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && Array.isArray(parsed.posts)) return parsed;
    } catch (error) {
      console.warn("Roblox board could not be read", error);
    }
    return null;
  }

  function writeBoard(board) {
    try {
      if (window.localStorage) window.localStorage.setItem(BOARD_KEY, JSON.stringify(board));
    } catch (error) {
      console.warn("Roblox board could not be saved", error);
    }
    return board;
  }

  function seedBoard(data) {
    const seeds = Array.isArray(data && data.communitySeed) ? data.communitySeed : [];
    return writeBoard({ seeded: true, posts: seeds.slice() });
  }

  function loadBoard(data) {
    return readBoard() || seedBoard(data || {});
  }

  function newId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function cleanText(value, max) {
    const limit = Number(max) || 240;
    return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
  }

  function addPost(data, entry) {
    const board = loadBoard(data);
    const name = cleanText(entry && entry.name, 24) || "Anonymous_Player";
    const text = cleanText(entry && entry.text, 240);
    const kind = KINDS[String(entry && entry.kind).toLowerCase()] ? String(entry.kind).toLowerCase() : "question";
    if (!text) return board;
    board.posts.unshift({
      id: newId("post"),
      name,
      kind,
      text,
      createdAt: new Date().toISOString(),
      replies: []
    });
    return writeBoard(board);
  }

  function addReply(data, postId, entry) {
    const board = loadBoard(data);
    const post = board.posts.find((item) => item.id === postId);
    const text = cleanText(entry && entry.text, 240);
    if (!post || !text) return board;
    post.replies = Array.isArray(post.replies) ? post.replies : [];
    post.replies.push({
      id: newId("reply"),
      name: cleanText(entry && entry.name, 24) || "Anonymous_Player",
      text,
      createdAt: new Date().toISOString()
    });
    return writeBoard(board);
  }

  function timeAgo(value) {
    const then = new Date(value).getTime();
    if (!Number.isFinite(then)) return "";
    const minutes = Math.round((Date.now() - then) / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    return days < 30 ? `${days}d ago` : new Date(value).toLocaleDateString("en-IN");
  }

  /* ---------------------------------------------------------------------
     Cards
     --------------------------------------------------------------------- */
  function itemCard(item) {
    const card = el("article", "roblox-card");
    card.appendChild(el("span", "roblox-chip", item.kind || "Free item"));
    card.appendChild(el("h5", "roblox-card-title", item.title));
    if (item.code) {
      const codeRow = el("div", "roblox-code-row");
      const code = el("code", "roblox-code", item.code);
      const copy = el("button", "roblox-copy", "Copy");
      copy.type = "button";
      copy.addEventListener("click", function () {
        if (navigator.clipboard) navigator.clipboard.writeText(item.code).catch(() => {});
        copy.textContent = "Copied!";
        setTimeout(function () { copy.textContent = "Copy"; }, 1400);
      });
      codeRow.appendChild(code);
      codeRow.appendChild(copy);
      card.appendChild(codeRow);
    }
    if (item.note) card.appendChild(el("p", "roblox-card-note", item.note));
    if (item.url) card.appendChild(link(item.url, "roblox-claim", "Claim it ↗"));
    return card;
  }

  function experienceCard(item) {
    const card = el("article", "roblox-card roblox-card-experience");
    const head = el("div", "roblox-card-head");
    head.appendChild(el("span", "roblox-chip roblox-chip-game", item.genre || "Experience"));
    if (item.vibe) head.appendChild(el("span", "roblox-chip roblox-chip-vibe", item.vibe));
    card.appendChild(head);
    card.appendChild(el("h5", "roblox-card-title", item.title));
    if (item.blurb) card.appendChild(el("p", "roblox-card-note", item.blurb));
    if (Array.isArray(item.tags) && item.tags.length) {
      const tags = el("div", "roblox-tags");
      item.tags.slice(0, 4).forEach(function (tag) { tags.appendChild(el("span", "roblox-tag", `#${tag}`)); });
      card.appendChild(tags);
    }
    card.appendChild(link(item.url || searchUrl(item.title), "roblox-claim", "Play now ↗"));
    return card;
  }

  function videoCard(video) {
    const card = el("article", "roblox-card roblox-card-video");
    if (video.thumbnail) {
      const image = el("img", "roblox-video-thumb");
      image.src = video.thumbnail;
      image.alt = video.title ? `${video.title} thumbnail` : "Video thumbnail";
      image.loading = "lazy";
      card.appendChild(image);
    }
    card.appendChild(el("h5", "roblox-card-title", video.title || "Latest upload"));
    const meta = el("div", "roblox-card-head");
    meta.appendChild(el("span", "roblox-chip roblox-chip-game", video.type === "short" ? "Short" : "Video"));
    card.appendChild(meta);
    if (video.url) card.appendChild(link(video.url, "roblox-claim", "Watch ↗"));
    return card;
  }

  /* ---------------------------------------------------------------------
     The board UI
     --------------------------------------------------------------------- */
  function renderBoard(root, data) {
    if (!root) return;
    root.textContent = "";

    const form = el("form", "roblox-form");
    const nameInput = el("input", "roblox-input");
    nameInput.type = "text";
    nameInput.maxLength = 24;
    nameInput.placeholder = "Your in-game name";
    nameInput.setAttribute("aria-label", "Your in-game name");
    nameInput.required = true;

    const kindSelect = el("select", "roblox-select");
    Object.keys(KINDS).forEach(function (kind) {
      const option = el("option", null, `${KINDS[kind].icon} ${KINDS[kind].label}`);
      option.value = kind;
      kindSelect.appendChild(option);
    });

    const textInput = el("textarea", "roblox-textarea");
    textInput.maxLength = 240;
    textInput.placeholder = "Ask a question, suggest a video, or answer someone…";
    textInput.setAttribute("aria-label", "Your message");
    textInput.required = true;

    const submit = el("button", "roblox-submit", "Post it");
    submit.type = "submit";

    const row = el("div", "roblox-form-row");
    row.appendChild(nameInput);
    row.appendChild(kindSelect);
    form.appendChild(row);
    form.appendChild(textInput);
    form.appendChild(submit);

    const list = el("div", "roblox-posts");

    function paint() {
      const board = loadBoard(data);
      list.textContent = "";
      if (!board.posts.length) {
        list.appendChild(el("p", "roblox-empty", "No posts yet — be the first to ask something."));
        return;
      }
      board.posts.forEach(function (post) {
        const kind = KINDS[post.kind] || KINDS.question;
        const article = el("article", "roblox-post");
        const head = el("div", "roblox-post-head");
        head.appendChild(el("span", "roblox-post-kind", `${kind.icon} ${kind.label}`));
        head.appendChild(el("span", "roblox-post-name", post.name));
        head.appendChild(el("span", "roblox-post-time", timeAgo(post.createdAt)));
        article.appendChild(head);
        article.appendChild(el("p", "roblox-post-text", post.text));

        (Array.isArray(post.replies) ? post.replies : []).forEach(function (reply) {
          const item = el("div", "roblox-reply");
          item.appendChild(el("span", "roblox-reply-name", reply.name));
          item.appendChild(el("span", "roblox-reply-text", reply.text));
          item.appendChild(el("span", "roblox-post-time", timeAgo(reply.createdAt)));
          article.appendChild(item);
        });

        const replyRow = el("div", "roblox-reply-row");
        const replyName = el("input", "roblox-input roblox-input-small");
        replyName.type = "text";
        replyName.maxLength = 24;
        replyName.placeholder = "In-game name";
        replyName.setAttribute("aria-label", "Your in-game name for the reply");
        const replyText = el("input", "roblox-input roblox-input-grow");
        replyText.type = "text";
        replyText.maxLength = 240;
        replyText.placeholder = "Answer this…";
        replyText.setAttribute("aria-label", "Your reply");
        const replyButton = el("button", "roblox-reply-send", "Reply");
        replyButton.type = "button";
        replyButton.addEventListener("click", function () {
          if (!replyText.value.trim()) return;
          addReply(data, post.id, { name: replyName.value, text: replyText.value });
          paint();
        });
        replyText.addEventListener("keydown", function (event) {
          if (event.key === "Enter") { event.preventDefault(); replyButton.click(); }
        });
        replyRow.appendChild(replyName);
        replyRow.appendChild(replyText);
        replyRow.appendChild(replyButton);
        article.appendChild(replyRow);
        list.appendChild(article);
      });
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!textInput.value.trim()) return;
      addPost(data, { name: nameInput.value, kind: kindSelect.value, text: textInput.value });
      textInput.value = "";
      paint();
    });

    if (data && data.boardNote) root.appendChild(el("p", "roblox-note", data.boardNote));
    root.appendChild(form);
    root.appendChild(list);
    paint();
  }

  /* ---------------------------------------------------------------------
     Full Roblox Zone (below the free games list)
     --------------------------------------------------------------------- */
  function renderZone(root, data, videos) {
    if (!root) return;
    root.textContent = "";
    const now = new Date();

    const head = el("div", "roblox-head");
    head.appendChild(el("span", "roblox-badge", (data && data.label) || "ROBLOX ZONE"));
    head.appendChild(el("h3", "roblox-title", (data && data.title) || "Roblox Zone"));
    head.appendChild(el("p", "roblox-sub", (data && data.intro) || ""));
    const pill = el("span", "roblox-week-pill", `Week ${weekNumber(now)} · three new picks every Monday`);
    head.appendChild(pill);
    root.appendChild(head);

    /* 1 — free items & codes */
    const items = topItems(data);
    if (items.length) {
      const block = el("section", "roblox-block");
      block.appendChild(el("h4", "roblox-block-title", "🎁 Free items & codes"));
      const grid = el("div", "roblox-grid");
      const first = items.slice(0, 3);
      const rest = items.slice(3);
      first.forEach(function (item) { grid.appendChild(itemCard(item)); });
      block.appendChild(grid);
      if (rest.length) {
        const more = el("div", "roblox-grid roblox-extra", "");
        rest.forEach(function (item) { more.appendChild(itemCard(item)); });
        more.hidden = true;
        const toggle = el("button", "roblox-more", `Show ${rest.length} more items ▾`);
        toggle.type = "button";
        toggle.addEventListener("click", function () {
          more.hidden = !more.hidden;
          toggle.textContent = more.hidden ? `Show ${rest.length} more items ▾` : "Show less ▴";
        });
        block.appendChild(toggle);
        block.appendChild(more);
      }
      root.appendChild(block);
    }

    /* 2 — this week's experiences */
    const all = activeItems(data, "experiences");
    if (all.length) {
      const picks = weeklyExperiences(all, WEEKLY_PICKS, now);
      const pickIds = new Set(picks.map((item) => item.id || item.title));
      const backCatalogue = all.filter((item) => !pickIds.has(item.id || item.title));
      const block = el("section", "roblox-block");
      const title = el("h4", "roblox-block-title", "🎮 Try this week");
      title.appendChild(el("span", "roblox-block-note", "3 picks · rotates every Monday"));
      block.appendChild(title);
      const grid = el("div", "roblox-grid");
      picks.forEach(function (item) { grid.appendChild(experienceCard(item)); });
      block.appendChild(grid);

      if (backCatalogue.length) {
        const more = el("div", "roblox-grid roblox-extra", "");
        backCatalogue.forEach(function (item) { more.appendChild(experienceCard(item)); });
        more.hidden = true;
        const toggle = el("button", "roblox-more", `Show ${backCatalogue.length} more experiences ▾`);
        toggle.type = "button";
        toggle.addEventListener("click", function () {
          more.hidden = !more.hidden;
          toggle.textContent = more.hidden ? `Show ${backCatalogue.length} more experiences ▾` : "Show less ▴";
        });
        block.appendChild(toggle);
        block.appendChild(more);
      }
      root.appendChild(block);
    }

    /* 3 — creator corner */
    const block = el("section", "roblox-block");
    const creatorTitle = el("h4", "roblox-block-title", "🎬 Creator corner");
    block.appendChild(creatorTitle);
    const robloxVideos = (videos || []).filter((video) => /roblox/i.test(`${video.title || ""} ${video.description || ""}`));
    const featured = robloxVideos.length ? robloxVideos.slice(0, 3) : (videos || []).slice(0, 3);
    if (featured.length) {
      const grid = el("div", "roblox-grid");
      featured.forEach(function (video) { grid.appendChild(videoCard(video)); });
      block.appendChild(grid);
    } else {
      block.appendChild(el("p", "roblox-note", "New Roblox videos land here automatically as soon as they are on the channel."));
    }
    const links = el("div", "roblox-links");
    if (data && data.channelUrl) links.appendChild(link(data.channelUrl, "btn-gamer btn-small", "▶ Subscribe on YouTube"));
    if (data && data.discordUrl) links.appendChild(link(data.discordUrl, "btn-gamer btn-small", "💬 Join the Discord"));
    if (links.childNodes.length) block.appendChild(links);
    root.appendChild(block);

    /* 4 — community board */
    const boardBlock = el("section", "roblox-block");
    const boardTitle = el("h4", "roblox-block-title", "💬 Community board");
    boardBlock.appendChild(boardTitle);
    const boardRoot = el("div", "roblox-board");
    boardBlock.appendChild(boardRoot);
    renderBoard(boardRoot, data);
    root.appendChild(boardBlock);
  }

  /* ---------------------------------------------------------------------
     Compact homepage card: top items + one experience to try
     --------------------------------------------------------------------- */
  function renderHomeCard(root, data) {
    if (!root) return;
    root.textContent = "";
    const items = topItems(data, 3);
    const picks = weeklyExperiences(activeItems(data, "experiences"), 1, new Date());

    const head = el("div", "roblox-home-head");
    head.appendChild(el("span", "roblox-badge", (data && data.label) || "ROBLOX ZONE"));
    head.appendChild(el("a", "roblox-home-link", "Open the zone →"));
    const anchor = head.querySelector("a");
    if (anchor) { anchor.href = "free-games.html#roblox"; anchor.className = "roblox-home-link"; }
    root.appendChild(head);

    if (items.length) {
      const list = el("ul", "roblox-home-items");
      items.forEach(function (item) {
        const row = el("li", "roblox-home-item");
        row.appendChild(el("span", "roblox-home-item-kind", item.kind || "Free"));
        const title = item.url ? link(item.url, "roblox-home-item-title", item.title) : el("span", "roblox-home-item-title", item.title);
        row.appendChild(title);
        list.appendChild(row);
      });
      root.appendChild(list);
    }

    if (picks.length) {
      const pick = picks[0];
      const card = el("div", "roblox-home-pick");
      card.appendChild(el("span", "roblox-home-pick-label", "🎮 Experience of the week"));
      card.appendChild(el("strong", "roblox-home-pick-title", pick.title));
      if (pick.blurb) card.appendChild(el("p", "roblox-home-pick-blurb", pick.blurb));
      card.appendChild(link(pick.url || searchUrl(pick.title), "roblox-claim", "Play now ↗"));
      root.appendChild(card);
    }
  }

  const ready = Promise.all([loadData(), loadVideos()]);

  return {
    ready,
    searchUrl,
    weekNumber,
    weeklyExperiences,
    topItems,
    activeItems,
    orderedItems,
    loadBoard,
    addPost,
    addReply,
    cleanText,
    renderZone,
    renderHomeCard,
    renderBoard
  };
})();
