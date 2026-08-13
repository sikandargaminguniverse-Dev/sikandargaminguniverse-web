# Sikandar Gaming Universe — website

Three pages, kept deliberately simple:

- `index.html` — the homepage: profile, current spotlight quest/offer,
  a preview of free games & deals, gear, socials, and the boss-fight game
- `free-games.html` — every free game ever listed, newest first, with a Newest/Oldest toggle
- `offers.html` — every paid-game discount ever listed, newest first, with a Newest/Oldest toggle
- `games.js` — the shared list of free games & offers. Edit this ONE file
  and both the Free Games page and the Offers page update.
- `assets/` — your photos go here

## Editing the site

### Add a new free game or offer (do this often)
1. Open `games.js`
2. Copy one `{ ... }` block inside `window.GAMES_DATA` and fill in your
   own title, date, link, etc. — field-by-field notes are in the comments
   at the top of the file
3. Save (or "Commit changes" on GitHub)
4. Live everywhere within about a minute — no need to sort it yourself,
   newest date+time always shows first automatically everywhere

### Update the spotlight quest/offer (the box under the hero)
1. Open `index.html`
2. Scroll to the block near the top of the `<script>` section labeled
   `SIKANDAR GAMING UNIVERSE — SITE CONFIG`
3. Edit the `quest` part — title, description, link
4. Save

Same block also holds `products` (Amazon/Flipkart-style gear links) and
`socials`. Everything below "BOSS FIGHT" further down `index.html` is the
cookie-golem game logic — no need to touch that.

### Adding your photos
Put images in the `assets/` folder using the names in `assets/README.txt`,
then update the matching `avatar`, `image`, etc. paths in the config block
inside `index.html`.

## Keeping the files together
`index.html`, `free-games.html`, `offers.html`, `games.js`, and the `assets/` folder must all
stay in the same folder — they reference each other by relative path. If
you upload to GitHub, upload all of them into the same repository.

## Hosting (Cloudflare)
This repo is a **static site** (HTML/CSS/JS). Cloudflare must upload the
files as **assets**, not as a Worker script.

`wrangler.jsonc` already does that. In the Cloudflare dashboard, the
deploy command can stay:

```
npx wrangler versions upload
```

If the project name in Cloudflare is different from
`sikandargaminguniverse-web`, change the `"name"` field in `wrangler.jsonc`
to match it exactly, then redeploy.
