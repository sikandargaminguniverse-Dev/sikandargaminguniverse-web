/* Shared loader for content managed in Sveltia CMS. */
window.SGUContent = (function () {
  async function get(file, fallback) {
    try {
      const response = await fetch(`content/${file}`, { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      console.warn(`Could not load content/${file}`, error);
      return fallback;
    }
  }

  return { get };
})();
