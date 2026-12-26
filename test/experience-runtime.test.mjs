import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const themeInit = await readFile(new URL("../theme-init.js", import.meta.url), "utf8");

function runThemeInit(storedTheme) {
  const attributes = new Map();
  const localStorage = {
    getItem(key) {
      assert.equal(key, "sgu_theme");
      return storedTheme;
    },
  };
  const documentElement = {
    style: {},
    setAttribute(name, value) {
      attributes.set(name, value);
    },
  };
  vm.runInNewContext(themeInit, { document: { documentElement }, localStorage });
  return { attributes, documentElement };
}

test("dark mode is the default and sets the browser color scheme", () => {
  const result = runThemeInit(null);
  assert.equal(result.attributes.get("data-theme"), "dark");
  assert.equal(result.documentElement.style.colorScheme, "dark");
});

test("a visitor's saved light-mode choice is restored before paint", () => {
  const result = runThemeInit("light");
  assert.equal(result.attributes.get("data-theme"), "light");
  assert.equal(result.documentElement.style.colorScheme, "light");
});

function runIntroBootstrap({ search = "", seen = null, reducedMotion = false } = {}) {
  const attributes = new Map();
  const timers = [];
  const documentElement = {
    style: {},
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  };
  vm.runInNewContext(themeInit, {
    document: { documentElement },
    localStorage: { getItem: (key) => (key === "sgu_first_look_v1" ? seen : null) },
    window: { location: { search }, matchMedia: () => ({ matches: reducedMotion }) },
    URLSearchParams,
    setTimeout: (fn) => timers.push(fn),
  });
  return { attributes, timers };
}

test("the intro is armed before the first paint, so the site never flashes", () => {
  const first = runIntroBootstrap();
  assert.equal(first.attributes.get("data-intro"), "pending");
  // The placeholder always clears itself if experience.js never takes over.
  assert.equal(first.timers.length, 1);
  first.timers[0]();
  assert.equal(first.attributes.get("data-intro"), undefined);

  // A repeat visitor, an explicit ?intro=0 and reduced motion all skip it.
  assert.equal(runIntroBootstrap({ seen: "1" }).attributes.get("data-intro"), undefined);
  assert.equal(runIntroBootstrap({ search: "?intro=0" }).attributes.get("data-intro"), undefined);
  assert.equal(runIntroBootstrap({ reducedMotion: true }).attributes.get("data-intro"), undefined);
  // ...while ?intro=1 replays it even for a repeat visitor.
  assert.equal(
    runIntroBootstrap({ search: "?intro=1", seen: "1" }).attributes.get("data-intro"),
    "pending"
  );
});

test("all public pages load the SGU experience layer", async () => {
  for (const file of ["index.html", "free-games.html", "offers.html", "videos.html", "404.html"]) {
    const html = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(html, /theme-init\.js/, `${file} initializes the theme early`);
    assert.match(html, /experience\.css/, `${file} loads the shared visuals`);
    assert.match(html, /experience\.js/, `${file} loads theme, pixels and sounds`);
  }
});

test("the sound system is original and does not load an external audio player", async () => {
  const script = await readFile(new URL("../experience.js", import.meta.url), "utf8");
  // The only remote URLs allowed in here are the channel's own thumbnails, used
  // as backdrop pictures. No audio, player or other service may be loaded.
  const remoteUrls = script.match(/https?:\/\/[^"'\s)]+/g) || [];
  const unexpected = remoteUrls.filter((url) => !/^https:\/\/i(?:\d*)\.ytimg\.com\//.test(url));
  assert.deepEqual(unexpected, []);
  assert.match(script, /AudioContext|webkitAudioContext/);
  assert.match(script, /playChord/);
  assert.match(script, /pointerover/);
  assert.match(script, /sgu_sound_enabled_v1/);
  assert.match(script, /soundStartedAt/);
  assert.match(script, /resumeWantedSound/);
});

test("the cursor trail is gone and the background reacts to scrolling instead", async () => {
  const script = await readFile(new URL("../experience.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../experience.css", import.meta.url), "utf8");

  // The old pixel trail must not come back: no layer, no spawned pixels.
  assert.doesNotMatch(script, /sgu-pixel-layer|spawnPixel/);
  assert.doesNotMatch(css, /sgu-pixel-layer|\.sgu-pixel\b|sgu-pixel-fade/);

  // One scroll listener, one rAF, and the scene variables it writes.
  assert.match(script, /sgu-scene/);
  assert.match(script, /requestAnimationFrame\(paintScrollScene\)/);
  assert.match(script, /addEventListener\("scroll", requestScrollScene, \{ passive: true \}\)/);
  for (const name of [
    "--scene-shift",
    "--scroll-progress",
    "--scroll-depth",
    "--scene-drift",
    "--scene-hue",
  ]) {
    assert.match(script, new RegExp(name), `${name} is written by the scene`);
    assert.ok(css.includes(name), `${name} is consumed by the stylesheet`);
  }

  // The section mood comes from an observer, not from a scroll handler loop.
  assert.match(script, /IntersectionObserver/);
  assert.match(css, /@property --scene-hue/);

  // Reduced motion and phones opt out of the expensive parts.
  assert.match(css, /prefers-reduced-motion[\s\S]{0,900}\.sgu-scene-veil/);
  assert.match(css, /max-width: 760px[\s\S]{0,300}\.sgu-scene-veil\s*\{\s*display: none/);
});

test("the first-visit black screen is plain black, silent, and one-time only", async () => {
  const script = await readFile(new URL("../experience.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../experience.css", import.meta.url), "utf8");

  // Shown once: a stored flag, a ?intro override, and reduced motion opting out.
  assert.match(script, /sgu_first_look_v1/);
  assert.match(script, /params\.get\("intro"\) === "0"/);
  assert.match(script, /params\.get\("intro"\) === "1"/);
  assert.match(script, /if \(reduceMotion\) return false;/);
  assert.match(script, /localStorage\.setItem\(FIRST_LOOK_KEY, "1"\)/);

  // No words on it at all: no caption, no kicker, no skip button.
  const intro = script.slice(script.indexOf("function startFirstLook()"));
  const introBody = intro.slice(0, intro.indexOf("initFlowReveals();"));
  assert.doesNotMatch(introBody, /textContent/);
  assert.doesNotMatch(introBody, /createElement\("button"\)/);
  assert.doesNotMatch(css, /sgu-first-look-(copy|kicker|line|skip)/);
  assert.doesNotMatch(css, /Skip intro/);

  // It still never traps anyone: it opens itself, then closes on its own.
  assert.match(script, /FIRST_LOOK_HOLD_MS = 2600/);
  assert.match(script, /FIRST_LOOK_AUTO_MS = 1100/);
  assert.match(script, /window\.setTimeout\(close, 8000\)/);
  assert.match(script, /window\.addEventListener\("keydown", close/);

  // The reveal follows the pointer and stays out of the way of the page.
  assert.match(script, /--look-x/);
  assert.match(script, /--look-y/);
  assert.match(css, /\.sgu-first-look-window[\s\S]{0,120}overflow: hidden/);
  assert.match(css, /\.sgu-first-look-fill[\s\S]{0,160}pointer-events: none/);
  assert.match(css, /prefers-reduced-motion[\s\S]{0,600}\.sgu-first-look-fill/);
});

test("flow scrolling eases on desktop only and reveals never hide content without JS", async () => {
  const script = await readFile(new URL("../experience.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../experience.css", import.meta.url), "utf8");

  // Wheel easing: gated, cancellable, and skippable with ?flow=0.
  assert.match(script, /params\.get\("flow"\) === "0"/);
  assert.match(script, /if \(reduceMotion \|\| !finePointer\) return;/);
  assert.match(script, /insideScroller\(event\.target\)/);
  assert.match(script, /addEventListener\("wheel", onFlowWheel, \{ passive: false \}\)/);

  // Every block joins the flow; the ones already on screen are shown at once
  // and the rest lift in with a stagger, with a timer that releases anything
  // the observer missed so content can never be left invisible.
  assert.match(script, /classList\.add\("sgu-flow", "is-in"\)/);
  assert.match(script, /classList\.add\("sgu-flow"\)/);
  assert.match(script, /--flow-index/);
  assert.match(script, /\}, 2600\);/);
  assert.match(css, /\.sgu-flow \{[\s\S]{0,160}opacity: 0/);
  assert.match(css, /\.sgu-flow \{[\s\S]{0,200}blur\(8px\)/);
  assert.match(css, /\.sgu-flow\.is-in[\s\S]{0,120}opacity: 1/);
  assert.match(css, /transition-delay: calc\(var\(--flow-index, 0\) \* 70ms\)/);
  assert.match(css, /prefers-reduced-motion[\s\S]{0,300}\.sgu-flow/);
});

test("the backdrop rotates through the channel's own pictures with their themes", async () => {
  const script = await readFile(new URL("../experience.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../experience.css", import.meta.url), "utf8");
  const videos = JSON.parse(
    await readFile(new URL("../content/videos.json", import.meta.url), "utf8")
  );
  const withArt = videos.items.filter((item) => item.sourceId && item.thumbnail);
  assert.ok(withArt.length > 20, "the channel must supply pictures to rotate through");

  // Sources are the channel's own upload thumbnails, never a paid service.
  assert.match(script, /content\/videos\.json/);
  assert.match(script, /i\.ytimg\.com\/vi\//);
  assert.match(script, /maxresdefault\.jpg/);
  assert.match(script, /sgu_backdrop_turn/);
  assert.match(script, /CHANNEL_THEMES/);
  assert.match(script, /params\.get\("bg"\) === "0"/);

  // Two frames crossfade, one picture and one palette at a time.
  assert.match(script, /CHANNEL_ROTATE_MS = \d+/);
  assert.match(script, /classList\.toggle\("is-live"/);
  assert.match(css, /\.sgu-channel \{[\s\S]{0,160}z-index: -3/);
  assert.match(css, /\.sgu-channel-frame\.is-live/);
  assert.match(css, /@keyframes sgu-channel-drift/);
  // The framing pans from section to section, so the picture visibly changes
  // as the reader moves down the page.
  assert.match(script, /--channel-step/);
  assert.match(css, /var\(--channel-step, 0\)/);
  // The bundled photo steps aside so the two never fight for the same paint.
  assert.match(css, /:root\[data-channel="on"\] body::before/);
  assert.match(css, /prefers-reduced-motion[\s\S]{0,600}\.sgu-channel-img/);
});

test("desktop and mobile backgrounds are present and lightweight", async () => {
  const desktop = await stat(new URL("../assets/backgrounds/sgu-open-world.jpg", import.meta.url));
  const mobile = await stat(
    new URL("../assets/backgrounds/sgu-open-world-mobile.jpg", import.meta.url)
  );
  assert.ok(desktop.size > 50_000 && desktop.size < 320_000);
  assert.ok(mobile.size > 20_000 && mobile.size < 130_000);

  const css = await readFile(new URL("../experience.css", import.meta.url), "utf8");
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /sgu-open-world-mobile\.jpg/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /pointer:\s*coarse/);
});
