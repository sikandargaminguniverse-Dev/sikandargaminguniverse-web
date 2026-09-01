import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");

test("the room key only appears when the locked room is clicked", async () => {
  const [html, js, css] = await Promise.all([read("voice.html"), read("voice.js"), read("voice.css")]);

  // Nothing key-related is visible on page load.
  assert.match(html, /id="voiceKeyTop"[^>]*hidden/, "top key box starts hidden");
  assert.match(html, /id="voiceKeySide"[^>]*hidden/, "sidebar key box starts hidden");
  assert.ok(!html.includes("voicePasswordModal"), "no popup that can open by itself");

  // Only the click handler reveals it.
  assert.ok(js.includes("if (room && room.locked && !state.joined) return requestKey(room)"));
  assert.ok(js.includes("hidden = !(box && state.keyRevealed)"));
  assert.equal((js.match(/keyRevealed = true/g) || []).length, 1, "exactly one place reveals the key");
  assert.ok(js.includes("function requestKey(room) {"), "revealing lives in requestKey()");

  // Class-level `display:` must not defeat the hidden attribute.
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/, "hidden stays hidden");

  // Clicking a locked room asks for the key instead of joining blind.
  assert.ok(js.includes("if (room.locked && !password) return requestKey(room)"));
});

test("OG Corner is the only locked room shipped to the page", async () => {
  const config = JSON.parse(await read("content/voice.json"));
  const locked = config.rooms.filter((room) => room.locked);
  assert.equal(locked.length, 1);
  assert.equal(locked[0].name, "OG Corner");
  assert.equal(config.rooms.length, 7);
  assert.equal(JSON.stringify(config).includes("sikandar_gaming_universe"), false,
    "the key itself is never written into site files");
});
