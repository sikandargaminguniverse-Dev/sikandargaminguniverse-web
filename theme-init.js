/* Apply the saved theme before the page paints, preventing a light/dark flash. */
(function () {
  var theme = "dark";
  try {
    if (localStorage.getItem("sgu_theme") === "light") theme = "light";
  } catch (error) {}
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
})();

/* First-visit black screen: decide before the first paint so the site never
   flashes before the intro. experience.js replaces this with the real overlay
   (which can be peeled open) and clears the attribute; if any script fails,
   the timer removes it so nobody is left on a black page. */
(function () {
  try {
    var root = document.documentElement;
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    var params = new URLSearchParams((window.location && window.location.search) || "");
    if (params.get("intro") === "0") return;
    var seen = false;
    try {
      seen = localStorage.getItem("sgu_first_look_v1") === "1";
    } catch (error) {}
    if (params.get("intro") !== "1" && seen) return;
    root.setAttribute("data-intro", "pending");
    setTimeout(function () {
      root.removeAttribute("data-intro");
    }, 4000);
  } catch (error) {}
})();
