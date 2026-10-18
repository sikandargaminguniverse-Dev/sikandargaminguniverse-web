/* =========================================================================
   SGU DAY THEMES — the site's corners quietly dress up for the day.
   Special calendar days change the corner rounding + a faint corner glow
   and drop a tiny label in the footer. Weekends get a softer look.
   No servers, no tracking — it just reads today's date on YOUR device.
   ========================================================================= */
(function (global) {
  "use strict";

  var DAY_THEMES = [
    { id: "new-year", label: "New Year \u2726", md: "01-01", radius: "20px", glow: "#7dd3fc" },
    {
      id: "republic-day",
      label: "Republic Day \u{1F1EE}\u{1F1F3}",
      md: "01-26",
      radius: "14px",
      glow: "#ff9933",
    },
    {
      id: "april-fools",
      label: "April Fools \u{1F0CF}",
      md: "04-01",
      radius: "22px",
      glow: "#f472b6",
    },
    {
      id: "star-wars",
      label: "May the 4th \u{1F680}",
      md: "05-04",
      radius: "4px",
      glow: "#22d3ee",
    },
    {
      id: "independence",
      label: "Independence Day \u{1F1EE}\u{1F1F3}",
      md: "08-15",
      radius: "14px",
      glow: "#ff9933",
    },
    { id: "halloween", label: "Halloween \u{1F383}", md: "10-31", radius: "4px", glow: "#fb923c" },
    { id: "christmas", label: "Christmas \u{1F384}", md: "12-25", radius: "20px", glow: "#4ade80" },
    {
      id: "new-years-eve",
      label: "New Year's Eve \u{1F386}",
      md: "12-31",
      radius: "20px",
      glow: "#facc15",
    },
  ];

  var WEEKEND = { id: "weekend", label: "Weekend mode \u{1F3AE}", radius: "16px", glow: "#f59e0b" };
  var DEFAULT = { id: "sgu", label: "", radius: "", glow: "" };

  function themeFor(date) {
    var d = date instanceof Date ? date : new Date();
    var md = String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    for (var i = 0; i < DAY_THEMES.length; i++) {
      if (DAY_THEMES[i].md === md) return DAY_THEMES[i];
    }
    var weekday = d.getDay();
    if (weekday === 0 || weekday === 6) return WEEKEND;
    return DEFAULT;
  }

  function apply(date) {
    if (typeof document === "undefined") return themeFor(date);
    var theme = themeFor(date);
    if (!theme || theme.id === "sgu") return theme;
    var root = document.documentElement;
    root.setAttribute("data-day", theme.id);
    if (theme.radius) root.style.setProperty("--radius", theme.radius);
    if (theme.glow) root.style.setProperty("--corner-glow", theme.glow);
    var tag = document.getElementById("dayThemeTag");
    if (tag) tag.textContent = theme.label ? theme.label + " \u00B7 " : "";
    return theme;
  }

  global.SGUDayTheme = { themeFor: themeFor, apply: apply, DAY_THEMES: DAY_THEMES };
  if (typeof document !== "undefined") apply(new Date());
})(typeof window !== "undefined" ? window : globalThis);
