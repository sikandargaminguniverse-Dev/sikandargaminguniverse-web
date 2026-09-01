import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {};
globalThis.document = undefined;
await import("../daytheme.js?test=1");

test("day themes: fixed calendar days, weekend mode, plain default", () => {
  assert.equal(window.SGUDayTheme.themeFor(new Date("2026-10-31")).id, "halloween");
  assert.equal(window.SGUDayTheme.themeFor(new Date("2026-08-15")).id, "independence");
  assert.equal(window.SGUDayTheme.themeFor(new Date("2026-05-04")).id, "star-wars");
  assert.equal(window.SGUDayTheme.themeFor(new Date("2026-01-01")).id, "new-year");
  // 2026-09-05 is a Saturday → weekend mode; 2026-09-01 is a Tuesday → default
  assert.equal(window.SGUDayTheme.themeFor(new Date("2026-09-05")).id, "weekend");
  assert.equal(window.SGUDayTheme.themeFor(new Date("2026-09-01")).id, "sgu");
});

test("every special day carries radius + glow values", () => {
  for (const theme of window.SGUDayTheme.DAY_THEMES) {
    assert.ok(theme.radius && theme.glow && theme.label, theme.id);
  }
});
