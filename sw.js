/* =========================================================================
   SGU service worker — makes the site installable as an app.
   • Static files: cache-first (fast app feel), updated in the background.
   • content/*.json + HTML: network-first so fresh deals always win.
   • /admin is never touched (CMS must always be live).
   ========================================================================= */
const VERSION = "sgu-supported-v18";
const CORE = [
  "./",
  "index.html",
  "about.html",
  "about.css",
  "free-games.html",
  "offers.html",
  "giveaways.html",
  "always-free.html",
  "videos.html",
  "404.html",
  "theme-init.js",
  "content.js",
  "games.js?v=23",
  "videos.js",
  "intel.js",
  "experience.js?v=5",
  "experience.css?v=5",
  "listings.css?v=19",
  "assets/logo.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/admin")) return;

  const isData =
    url.pathname.startsWith("/content/") ||
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith("/");

  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      const network = fetch(request)
        .then((response) => {
          if (response && response.status === 200) cache.put(request, response.clone());
          return response;
        })
        .catch(() => null);

      if (isData) {
        // Fresh first — deals and pages must always be current.
        const fresh = await network;
        if (fresh) return fresh;
        const cached = await cache.match(request);
        return cached || Response.error();
      }

      // Static assets: instant from cache, quietly updated in the background.
      const cached = await cache.match(request);
      if (cached) {
        network.catch(() => {});
        return cached;
      }
      const fresh = await network;
      return fresh || Response.error();
    })()
  );
});
