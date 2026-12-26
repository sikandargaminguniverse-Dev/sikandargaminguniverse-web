/* Stand-in for the chrome.* APIs so popup.html can be opened in a normal tab
   (extension/tools/preview.html) and reviewed without installing anything.
   It feeds the popup a realistic snapshot and pretends to refresh. */

(function () {
  const now = Date.now();
  const hours = (n) => new Date(now + n * 3600000).toISOString();
  const days = (n) => new Date(now + n * 86400000).toISOString();

  const items = [
    {
      id: "epic-plateup",
      title: "PlateUp!",
      store: "Epic Games Store",
      kind: "keep",
      url: "https://store.epicgames.com/en-US/p/plateup-a99631",
      image: "https://cdn1.epicgames.com/spt-assets/c77b556bacac4a69b76989c30e1731a7/plateup-komv5.png",
      worth: 1299,
      worthText: "₹1299",
      endsAt: hours(19),
      source: "epic",
    },
    {
      id: "steam-vampire-party",
      title: "Vampire Party",
      store: "Steam",
      kind: "keep",
      url: "https://store.steampowered.com/app/3240220/",
      image: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3240220/header.jpg",
      worth: 199,
      worthText: "₹199",
      endsAt: days(2),
      source: "steam",
    },
    {
      id: "gog-circle-empires",
      title: "Circle Empires",
      store: "GOG",
      kind: "keep",
      url: "https://www.gog.com/en/game/circle_empires",
      image: "",
      worth: 9.99,
      worthText: "",
      endsAt: days(4),
      source: "gog",
    },
    {
      id: "gamerpower-wisp",
      title: "Will Glow the Wisp",
      store: "itch.io",
      kind: "keep",
      url: "https://itch.io/s/1/will-glow-the-wisp",
      image: "https://www.gamerpower.com/offers/1b/626ffdf25e02f.jpg",
      worth: 2.99,
      worthText: "$2.99",
      endsAt: days(11),
      source: "gamerpower",
    },
    {
      id: "gamerpower-breathedge",
      title: "Breathedge (Steam key)",
      store: "IndieGala",
      kind: "other",
      url: "https://www.indiegala.com/store/game/breathedge",
      image: "",
      worth: 0,
      worthText: "",
      endsAt: "",
      source: "gamerpower",
    },
  ];

  const state = {
    items,
    updatedAt: new Date(now - 4 * 60000).toISOString(),
    errors: [{ source: "gamerpower", message: "sample: one store timed out" }],
    counts: { epic: 1, steam: 1, gog: 1, gamerpower: 2 },
  };

  const listeners = [];
  const memory = {};

  window.chrome = {
    runtime: {
      lastError: null,
      getURL: (path) => path,
      sendMessage(message, callback) {
        const respond = (payload) => setTimeout(() => callback && callback(payload), 250);
        if (message.type === "state") {
          respond({ ok: true, state, seen: ["steam-vampire-party"], unseen: 4 });
          return;
        }
        if (message.type === "markSeen") {
          respond({ ok: true, state });
          return;
        }
        if (message.type === "refresh") {
          state.updatedAt = new Date().toISOString();
          respond({ ok: true, state });
          return;
        }
        respond({ ok: true });
      },
    },
    storage: {
      local: {
        get(_keys, callback) {
          callback({ ...memory });
        },
        set(values, callback) {
          Object.assign(memory, values);
          if (callback) callback();
        },
        remove(_keys, callback) {
          if (callback) callback();
        },
      },
      onChanged: {
        addListener(fn) {
          listeners.push(fn);
        },
      },
    },
    tabs: {
      create(options) {
        console.log("preview: would open", options);
      },
    },
  };
})();
