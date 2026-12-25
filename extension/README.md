# SGU Free Games Radar — browser extension

One popup that answers a single question: **what can I claim for free right now?**

It reads the same public store feeds the website uses and shows every live
free-to-keep drop, free weekend and key giveaway from:

| Source | What it adds | How |
| --- | --- | --- |
| Epic Games Store | weekly free games + holiday mystery drops | Epic's own promotions endpoint |
| Steam | 100%-off "free to keep" promotions | Steam store search filtered to free specials |
| GOG | permanent free titles and giveaways | GOG catalogue filtered to free |
| GamerPower | itch.io, IndieGala, Fanatical, DRM-free, Prime Gaming and everything else | GamerPower's public giveaway API |

No account, no API key, no backend. The only thing stored is the list of drops
it fetched (`chrome.storage.local`), and nothing is sent anywhere except to
those stores.

## Install (Chrome, Edge, Brave, Opera, Vivaldi)

1. Download this repository (or just the `extension/` folder).
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the `extension/` folder.
5. Pin “SGU Free Games Radar” to the toolbar.

The first scan starts immediately; after that it refreshes every 30 minutes.
Click the icon for the list, or press the ↻ button to check now.

### Firefox

Firefox supports MV3 but needs `browser_specific_settings` and a different
service-worker model. Open `about:debugging#/runtime/this-firefox` →
*Load Temporary Add-on* → pick `manifest.json`, then expect to adjust
`background.scripts` if you want it permanent. Chromium browsers are the
supported path today.

## What each badge means

- **FREE TO KEEP** — claim it inside the window and it is yours forever.
- **FREE WEEKEND / TRIAL** — no cost, but it stops working after the window.
- **GIVEAWAY** — a key, in-game item or soundtrack from a third-party store.
- **FREE TO PLAY** — always free, no claim needed.

Red “N days left” text means the drop closes within 48 hours.

## “Can it claim the games for me?”

No — and no extension can do that safely. Every store needs your **signed-in session** and an
explicit click on “Get” / “Add to account”; automating that means injecting scripts into
logged-in store pages, breaks whenever the store changes, and can get your account flagged
under their terms.

What the radar does is the slow part for you: it finds every live drop, watches the stores every
30 minutes, notifies you about new free-to-keep games, and gives you working claim links. The
**Open all claims** button in the footer opens every visible claim page in background tabs, so
claiming becomes one click per tab.

## Settings

Right-click the icon → **Options** (or ⚙ in the popup):

- turn individual stores on/off,
- choose the refresh interval (15 min – 3 h),
- desktop notifications for new free-to-keep games,
- unseen-count badge,
- clear saved data and re-scan.

## Permissions, and why each one exists

| Permission | Reason |
| --- | --- |
| `storage` | keep the last good list and your settings on your device |
| `alarms` | refresh in the background every 30 minutes |
| `notifications` | tell you when a new free-to-keep game appears |
| `host_permissions` | read the four store endpoints listed above — nothing else |

Links are only ever opened by you, and only after passing a check that the URL
is `https` **and** on a known store host, so a hijacked feed cannot point the
popup at an arbitrary site. All rendering uses `textContent`; no store HTML is
ever injected into the page.

## Development

```bash
node --test test/extension-sources.test.mjs   # normalisers, guards, dedupe
node extension/tools/make-icons.mjs           # regenerate the toolbar icons
```

`lib/sources.js` is deliberately free of `chrome.*` calls and takes a `fetch`
implementation, which is what makes it testable in Node.

## Troubleshooting

- **“Steam could not be read just now”** — Steam rate-limits bursts. The list
  keeps the previous Steam rows; the next refresh (or ↻) retries.
- **Empty list** — check that at least one store is enabled in Options, then
  press ↻. Epic only lists drops during a promotion window.
- **Images not loading** — some stores' CDNs block hotlinks; the card falls
  back to an “SGU” placeholder and the claim link still works.
