/* =========================================================================
   SGU DAILY INTEL — side launcher widget + hidden GOD MODE + app install
   -------------------------------------------------------------------------
   • A small SGU launcher sits on the right edge of every page. Tapping it
     slides in a slim panel with ONE useful gaming/device tip for today
     (changes every day). Tapping anywhere else slides it back — it never
     covers the screen.
   • Hidden easter egg: type "god" anywhere → GOD MODE (rainbow buttons).
   • Registers the service worker so SGU can be installed as an app on
     phones and desktops (Add to Home Screen / Install).
   ========================================================================= */
(function () {
  /* ---- Daily gaming & device intel — one line each, useful for everyone -- */
  var TIPS = [
    "Claim Epic's free game even if you won't play it — once added to your library, it's yours forever.",
    "Steam game crashing? Right-click it → Properties → Installed Files → Verify game files. Fixes most errors.",
    "Turn on Windows Game Mode (Settings → Gaming → Game Mode) — games get priority, background apps get slowed.",
    "Phone heating while gaming? Remove the cover and drop graphics to Medium — FPS becomes stable.",
    "Epic & Steam refunds: under 2 hours played + within 14 days = full refund, no questions asked.",
    "Update your GPU drivers monthly — new drivers give free FPS boosts in new games.",
    "High ping? Use a LAN cable instead of Wi-Fi, or sit closer to the router. Instant fix.",
    "Restart your Wi-Fi router once a week — long uptimes slowly make your ping worse.",
    "Win + Shift + S = instant screenshot of any area. Win + Alt + G = save your last 30 seconds of gameplay.",
    "Close background Chrome tabs before gaming — every tab quietly eats your RAM.",
    "Enable the real 144Hz: Windows Settings → Display → Advanced. Many gamers play on 60Hz by mistake!",
    "Phone storage full? Clear the app CACHE, not data — your logins and progress stay safe.",
    "Keep your phone battery between 20–80% and avoid heavy gaming while charging — battery lives longer.",
    "Steam wishlist + Google Play wishlist both send you automatic sale alerts. Wishlist everything you want.",
    "Old PC? Drop resolution to 1600×900 before touching graphics settings — biggest FPS win per click.",
    "Controller stick drifting? Clean around the stick with a cotton bud and a drop of isopropyl alcohol.",
    "Turn on Do Not Disturb before ranked matches — one notification can kill a clutch.",
    "Warm up 10 minutes in deathmatch before ranked. Cold hands lose rounds.",
    "Discord stream laggy? Toggle Hardware Acceleration off and on — it re-syncs the video encoder.",
    "Use push-to-talk in Discord — saves everyone from your keyboard clacks and background chaos.",
    "Xbox Game Pass & PS Plus Extra: check the catalog before buying any full-price game.",
    "Cloud gaming free tiers (like GeForce Now) let you test heavy games on a weak laptop before paying.",
    "Plug your keyboard into a USB port on the PC directly, not through a hub — fixes key ghosting.",
    "Mute toxic teammates instantly. Calm comms = calm aim.",
    "Night light / eye comfort mode after sunset — your eyes and your sleep will thank you.",
    "Turn off auto-update apps on mobile data — updates eat your pack silently in the background.",
    "Wipe your phone camera lens with a soft cloth before recording gameplay — instant clarity boost.",
    "Enable two-factor login on Steam, Discord and Epic — losing a gaming account hurts more than a phone.",
    "Free game ending today? Claim it NOW — it never comes back for free once it's gone.",
    "Shadows and anti-aliasing are the heaviest graphics settings — lower them first for FPS.",
    "Full-screen (not windowed) usually gives the best FPS — check your game's display mode.",
    "Uninstall games you finished — your SSD stays fast when it's not almost full.",
    "Bookmark SGU's Giveaways page — fresh drops are added every single day.",
    "Watch a pro play your main game once a week — you steal one new trick every time.",
    "If a game feels too hard, lower difficulty without shame — games are for fun.",
    "Follow SGU on YouTube — honest gameplay before you spend money on any game."
  ];

  var CHANNEL_URL = "https://www.youtube.com/@SikandarGamingUniverse";

  function tipForToday() {
    var dayIndex = Math.floor(Date.now() / 86400000);
    return TIPS[dayIndex % TIPS.length];
  }

  /* ---------------- Side launcher + slide-in panel ---------------- */
  var launcher = document.createElement("button");
  launcher.type = "button";
  launcher.className = "sgu-intel-launcher";
  launcher.setAttribute("aria-label", "Open SGU daily gaming intel");
  launcher.innerHTML = "💡";

  var panel = document.createElement("aside");
  panel.className = "sgu-intel-panel";
  panel.setAttribute("aria-hidden", "true");

  function buildPanel() {
    panel.innerHTML = "";

    var head = document.createElement("div");
    head.className = "sgu-intel-head";
    head.textContent = "SGU DAILY INTEL";
    var close = document.createElement("button");
    close.type = "button";
    close.className = "sgu-intel-close";
    close.textContent = "✕";
    close.setAttribute("aria-label", "Close intel");
    close.addEventListener("click", hidePanel);
    head.appendChild(close);
    panel.appendChild(head);

    var date = document.createElement("span");
    date.className = "sgu-intel-date";
    date.textContent = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
    panel.appendChild(date);

    var tip = document.createElement("p");
    tip.className = "sgu-intel-tip";
    tip.textContent = "💡 " + tipForToday();
    panel.appendChild(tip);

    var row = document.createElement("div");
    row.className = "sgu-intel-row";

    var shuffle = document.createElement("button");
    shuffle.type = "button";
    shuffle.className = "sgu-intel-shuffle";
    shuffle.textContent = "↻ another";
    shuffle.addEventListener("click", function (event) {
      event.stopPropagation();
      tip.textContent = "💡 " + TIPS[Math.floor(Math.random() * TIPS.length)];
      tip.classList.remove("flip");
      void tip.offsetWidth;
      tip.classList.add("flip");
    });

    var channel = document.createElement("a");
    channel.className = "sgu-intel-channel";
    channel.href = CHANNEL_URL;
    channel.target = "_blank";
    channel.rel = "noopener";
    channel.textContent = "▶ SGU";

    row.appendChild(shuffle);
    row.appendChild(channel);
    panel.appendChild(row);

    var hint = document.createElement("span");
    hint.className = "sgu-intel-hint";
    hint.textContent = "New intel every day · tap anywhere to close";
    panel.appendChild(hint);
  }

  function showPanel() {
    buildPanel();
    panel.classList.add("open");
    panel.setAttribute("aria-hidden", "false");
    launcher.classList.add("active");
  }

  function hidePanel() {
    panel.classList.remove("open");
    panel.setAttribute("aria-hidden", "true");
    launcher.classList.remove("active");
  }

  launcher.addEventListener("click", function (event) {
    event.stopPropagation();
    if (panel.classList.contains("open")) hidePanel();
    else showPanel();
  });

  document.addEventListener("click", function (event) {
    if (!panel.classList.contains("open")) return;
    if (panel.contains(event.target) || launcher.contains(event.target)) return;
    hidePanel();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") hidePanel();
  });

  function mount() {
    if (!document.body) {
      setTimeout(mount, 60);
      return;
    }
    document.body.appendChild(panel);
    document.body.appendChild(launcher);
  }

  /* ---------------- Hidden GOD MODE easter egg ---------------- */
  var godBuffer = "";

  window.addEventListener("keydown", function (event) {
    if (!event.key || event.key.length !== 1) return;
    if (event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    godBuffer = (godBuffer + event.key.toLowerCase()).slice(-3);
    if (godBuffer === "god") {
      godBuffer = "";
      var on = document.body.classList.toggle("sgu-god-mode");
      toast(on ? "👑 GOD MODE ACTIVATED" : "GOD MODE OFF");
    }
  });

  function toast(message) {
    var pill = document.createElement("div");
    pill.className = "sgu-toast";
    pill.textContent = message;
    document.body.appendChild(pill);
    setTimeout(function () { pill.remove(); }, 2400);
  }

  /* ---------------- Install as app (service worker) ---------------- */
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {
        // Install silently unavailable (e.g. preview sandbox) — never breaks the page.
      });
    });
  }

  /* ---------------- "Install SGU app" chip ----------------
     Browsers that allow install get a small chip; tapping it opens the
     native install prompt. People who installed launch SGU from their home
     screen / desktop — it opens as the app. Everyone else just keeps using
     the website, exactly as before. */
  var deferredInstall = null;
  var installChip = null;

  function showInstallChip() {
    if (installChip || !document.body) return;
    installChip = document.createElement("button");
    installChip.type = "button";
    installChip.className = "sgu-install-chip";
    installChip.innerHTML = '📲 Install SGU app<span class="x">✕</span>';
    installChip.addEventListener("click", function (event) {
      if (event.target.classList.contains("x") || !deferredInstall) {
        installChip.remove();
        installChip = null;
        return;
      }
      deferredInstall.prompt();
      deferredInstall.userChoice.then(function (choice) {
        if (choice && choice.outcome === "accepted") {
          installChip.remove();
          installChip = null;
        }
        deferredInstall = null;
      });
    });
    document.body.appendChild(installChip);
  }

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredInstall = event;
    if (!localStorage.getItem("sgu-install-dismissed")) showInstallChip();
  });

  window.addEventListener("appinstalled", function () {
    if (installChip) {
      installChip.remove();
      installChip = null;
    }
    deferredInstall = null;
    toast("📲 SGU installed — find it on your home screen!");
  });

  document.addEventListener("click", function (event) {
    if (installChip && event.target.classList && event.target.classList.contains("x")) {
      localStorage.setItem("sgu-install-dismissed", "1");
    }
  });

  if (window.console && console.log) {
    console.log("%cSGU %c— psst… try typing \"god\" 👑",
      "color:#ffb100;font-weight:800;font-size:16px", "color:#8a93a6");
  }

  mount();
})();
