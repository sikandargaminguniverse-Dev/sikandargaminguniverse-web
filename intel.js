/* =========================================================================
   SGU INTEL — hidden channel easter egg
   -------------------------------------------------------------------------
   Type "sgu" anywhere on the page (or tap the SGU logo 5 times) to open the
   Intel Terminal: stats and the latest uploads from the Sikandar Gaming
   Universe channel, read live from content/videos.json (the bot refreshes
   that every 2 hours). The "Daily Intel" line is picked by the calendar
   date, so it changes exactly once per day — as requested.
   ========================================================================= */
(function () {
  var SECRET = "sgu";
  var buffer = "";
  var taps = 0;
  var tapTimer = null;

  window.addEventListener("keydown", function (event) {
    if (!event.key || event.key.length !== 1) return;
    if (event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    buffer = (buffer + event.key.toLowerCase()).slice(-SECRET.length);
    if (buffer === SECRET) {
      buffer = "";
      openIntel();
    }
  });

  document.addEventListener("click", function (event) {
    var logo = event.target.closest(".nav-logo");
    if (!logo) return;
    taps += 1;
    clearTimeout(tapTimer);
    tapTimer = setTimeout(function () { taps = 0; }, 2500);
    if (taps >= 5) {
      taps = 0;
      openIntel();
    }
  });

  function openIntel() {
    if (document.getElementById("sguIntelBackdrop")) return;
    var loader = window.SGUContent && window.SGUContent.get;
    var data = loader
      ? window.SGUContent.get("videos.json", { items: [], lastUpdated: "" })
      : Promise.resolve({ items: [], lastUpdated: "" });
    data.then(render);
  }

  function dailyLine(latestTitle) {
    var lines = [
      "Intel report: new drops are checked for you every single day. You never miss a freebie.",
      "Intel report: giveaways get labelled Game / In-game / Song-Theme — no more guessing.",
      "Intel report: the Always Free arcade never expires. Jump in any time.",
      "Intel report: claim limited-time games early — they disappear fast.",
      "Intel report: the Cookie Golem grows +10 HP every defeat. Legends only.",
      latestTitle
        ? "Intel report: the squad is watching \"" + latestTitle + "\" right now. Are you?"
        : "Intel report: stay tuned — fresh uploads land here first."
    ];
    var dayIndex = Math.floor(Date.now() / 86400000);
    return lines[dayIndex % lines.length];
  }

  function statCell(value, label) {
    var cell = document.createElement("div");
    cell.className = "intel-stat";
    var num = document.createElement("span");
    num.className = "intel-stat-num";
    num.textContent = value;
    var lab = document.createElement("span");
    lab.className = "intel-stat-label";
    lab.textContent = label;
    cell.append(num, lab);
    return cell;
  }

  function render(data) {
    var items = (Array.isArray(data && data.items) ? data.items : [])
      .filter(function (video) { return video && video.title && video.url; });

    var backdrop = document.createElement("div");
    backdrop.id = "sguIntelBackdrop";

    var panel = document.createElement("div");
    panel.className = "intel-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "SGU Intel Terminal");

    var head = document.createElement("div");
    head.className = "intel-head";
    head.appendChild(document.createTextNode("🕵️ SGU INTEL TERMINAL"));
    var close = document.createElement("button");
    close.type = "button";
    close.className = "intel-close";
    close.textContent = "✕";
    close.setAttribute("aria-label", "Close intel");
    close.addEventListener("click", function () { backdrop.remove(); });
    head.appendChild(close);
    panel.appendChild(head);

    var daily = document.createElement("p");
    daily.className = "intel-daily";
    var latest = items[0];
    daily.textContent = "[" + new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) + "] " + dailyLine(latest && latest.title);
    panel.appendChild(daily);

    var longCount = items.filter(function (v) { return v.type === "long"; }).length;
    var shortCount = items.filter(function (v) { return v.type === "short"; }).length;
    var stats = document.createElement("div");
    stats.className = "intel-stats";
    stats.appendChild(statCell(String(items.length), "videos tracked"));
    stats.appendChild(statCell(String(longCount), "long form"));
    stats.appendChild(statCell(String(shortCount), "shorts"));
    panel.appendChild(stats);

    if (items.length) {
      var latestBox = document.createElement("div");
      latestBox.className = "intel-latest";
      var latestLabel = document.createElement("span");
      latestLabel.className = "intel-latest-label";
      latestLabel.textContent = "LATEST UPLOAD";
      var latestLink = document.createElement("a");
      latestLink.href = latest.url;
      latestLink.target = "_blank";
      latestLink.rel = "noopener";
      latestLink.textContent = "▶ " + latest.title;
      latestBox.append(latestLabel, latestLink);
      panel.appendChild(latestBox);
    }

    var updated = document.createElement("p");
    updated.className = "intel-updated";
    var updatedDate = data && data.lastUpdated ? new Date(data.lastUpdated) : null;
    updated.textContent = "Intel synced: " + (updatedDate && !Number.isNaN(updatedDate.getTime())
      ? updatedDate.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
      : "waiting for the next bot run") + " · refreshes automatically";
    panel.appendChild(updated);

    var hint = document.createElement("p");
    hint.className = "intel-hint-line";
    hint.textContent = "You found the hidden terminal — re-open any time by typing \"sgu\".";
    panel.appendChild(hint);

    backdrop.appendChild(panel);
    backdrop.addEventListener("click", function (event) {
      if (event.target === backdrop) backdrop.remove();
    });
    document.addEventListener("keydown", function onEsc(event) {
      if (event.key === "Escape") {
        backdrop.remove();
        document.removeEventListener("keydown", onEsc);
      }
    });
    document.body.appendChild(backdrop);
  }

  // Console breadcrumb for the curious ones.
  if (window.console && console.log) {
    console.log("%cSGU %c— psst… type \"sgu\" on the page for channel intel 🕵️",
      "color:#ffb100;font-weight:800;font-size:16px", "color:#8a93a6");
  }
})();
