/* Live featured game panel shared by Free Games and Offers. */
(function () {
  "use strict";
  const panel = document.getElementById("sguFeatured");
  if (!panel || !window.GamesUtils) return;
  const utils = window.GamesUtils;
  const kind =
    document.body.dataset.storefront || (document.getElementById("offer") ? "offers" : "free");
  const image = document.getElementById("sguFeaturedImage");
  const title = document.getElementById("sguFeaturedTitle");
  const meta = document.getElementById("sguFeaturedMeta");
  const deadline = document.getElementById("sguFeaturedDeadline");
  const link = document.getElementById("sguFeaturedLink");
  const counter = document.getElementById("sguFeaturedCount");
  const pause = document.getElementById("sguFeaturedPause");
  if (kind === "offers" && new URLSearchParams(window.location.search).get("view") === "extras")
    return;
  let picks = [];
  let current = 0;
  let timer = 0;
  let paused = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (paused && pause) {
    pause.setAttribute("aria-pressed", "true");
    pause.textContent = "Play";
  }

  function render() {
    if (!picks.length) return;
    const game = picks[current];
    const imageUrl = utils.listingImageUrl ? utils.listingImageUrl(game) : game.image;
    image.src = imageUrl || "";
    image.alt = `${game.title} game artwork`;
    image.onerror = function () {
      if (game.image && image.src !== game.image) image.src = game.image;
      else image.removeAttribute("src");
      image.onerror = null;
    };
    title.textContent = game.title || "Featured game";
    meta.textContent = [
      utils.normalizeStore(game),
      game.platform || "PC",
      kind === "offers"
        ? `${utils.discountPercent(game)}% off`
        : game.accessKind === "free-weekend"
          ? "Free weekend"
          : "Free to claim",
    ]
      .filter(Boolean)
      .join(" · ");
    deadline.textContent = utils.availabilityText(game);
    link.href = game.url;
    link.textContent =
      kind === "offers"
        ? "See game deal ↗"
        : game.accessKind === "free-weekend"
          ? "Play free ↗"
          : "Claim free ↗";
    counter.textContent = `${current + 1} / ${picks.length}`;
    panel.hidden = false;
  }

  function step(delta) {
    current = (current + delta + picks.length) % picks.length;
    render();
  }
  function stopTimer() {
    window.clearInterval(timer);
    timer = 0;
  }
  function runTimer() {
    stopTimer();
    if (!paused && picks.length > 1)
      timer = window.setInterval(function () {
        step(1);
      }, 9000);
  }

  utils.ready
    .then(function () {
      let candidates = utils.byType(kind === "offers" ? "offer" : "free").filter(function (game) {
        return !utils.isAudioProduct(game) && game.image && game.url && !utils.isExpired(game);
      });
      if (kind === "offers") candidates = candidates.filter(utils.isPopularGame);
      candidates = utils.sortItems(candidates, kind === "offers" ? "priority" : "newest");
      picks = candidates.slice(0, 8);
      if (!picks.length) return;
      render();
      document.getElementById("sguFeaturedPrev")?.addEventListener("click", function () {
        step(-1);
        runTimer();
      });
      document.getElementById("sguFeaturedNext")?.addEventListener("click", function () {
        step(1);
        runTimer();
      });
      pause?.addEventListener("click", function () {
        paused = !paused;
        pause.setAttribute("aria-pressed", String(paused));
        pause.textContent = paused ? "Play" : "Pause";
        runTimer();
      });
      panel.addEventListener("mouseenter", stopTimer);
      panel.addEventListener("mouseleave", runTimer);
      panel.addEventListener("focusin", stopTimer);
      panel.addEventListener("focusout", runTimer);
      runTimer();
    })
    .catch(function (error) {
      console.warn("Featured game panel could not load", error);
    });
})();
