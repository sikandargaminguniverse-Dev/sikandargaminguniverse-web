/* Apply the saved theme before the page paints, preventing a light/dark flash. */
(function () {
  var theme = "dark";
  try {
    if (localStorage.getItem("sgu_theme") === "light") theme = "light";
  } catch (error) {}
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
})();
