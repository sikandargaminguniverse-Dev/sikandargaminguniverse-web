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
  assert.doesNotMatch(script, /https?:\/\//);
  assert.match(script, /AudioContext|webkitAudioContext/);
  assert.match(script, /playChord/);
  assert.match(script, /pointermove/);
  assert.match(script, /sgu_sound_enabled_v1/);
  assert.match(script, /soundStartedAt/);
  assert.match(script, /resumeWantedSound/);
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
