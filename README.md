# Sikandar Gaming Universe — website

A static HTML/CSS/JavaScript site hosted on Cloudflare Workers.

- `index.html` — homepage, quest, products, socials, and Cookie Golem game
- `free-games.html` — all free games, newest or oldest first
- `offers.html` — all game offers, newest or oldest first
- `games.js` — the one list used by all three pages
- `assets/` — the original profile PNG and seven product photos
- `wrangler.jsonc` — tells Cloudflare to deploy this repository as static assets

## Add a free game or offer

1. Open `games.js`.
2. Copy the example object inside `window.GAMES_DATA`.
3. Remove the leading `//` comment marks from the copied lines.
4. Fill in its title, type (`"free"` or `"offer"`), platform, date, link, and optional details.
5. Commit the change to `main`.

The lists sort themselves. The homepage's code-only alert appears to returning
visitors when the free-game list changes. It uses browser `localStorage`; it is
not a phone push notification and needs no backend, account, or paid service.

## Edit the site content

Open `index.html` and find `window.SITE_CONFIG`:

- `profile` controls the name, handle, tagline, and hero picture.
- `quest` controls the current quest box.
- `socials` shows only entries with a non-empty URL.
- `products` controls the seven product cards and affiliate links.

The header intentionally displays `SGU` as text. The hero uses the exact
original `assets/logo.png` file.

## Cookie Golem saves

Progress automatically stays in the visitor's browser under the stable
`sgu_boss_fight_v3` localStorage key. The **Export Save** button downloads a
JSON backup; **Import Save** restores it in another browser or device. No save
data is sent to a server.

## Deploying to Cloudflare

Cloudflare must deploy `main` if that is your production branch. Changes on an
`arena/...` branch do not appear on the live site until its pull request is
merged into `main`.

Set the Cloudflare **deploy command** to:

```sh
npx wrangler deploy
```

Do not use `npx wrangler versions upload` for the live build: that command
uploads a version without promoting it to live traffic. `wrangler.jsonc`
supplies the static assets directory, which prevents the "Missing entry-point
to Worker script or to assets directory" error.

If the private repository cannot be cloned, re-authorize Cloudflare's GitHub
integration for this repository. After a successful deployment, hard-refresh
the live page (`Ctrl+Shift+R`) if a cached version is still visible.
