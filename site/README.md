# browser2agent.whirlwin.io

The one-page site for Browser 2 Agent at <https://browser2agent.whirlwin.io>:
what the extension does, the demo video, where the buttons appear, the
requirements and how to install it. It shares its look (colors, window cards,
scanlines, grain and JetBrains Mono) with [whirlwin.io](https://whirlwin.io)
and [themes.whirlwin.io](https://themes.whirlwin.io).

## Layout

| Path | What it is |
| --- | --- |
| `wrangler.jsonc` | The Worker: static assets, no build step. Only `/demo.mp4` runs code |
| `src/worker.js` | Answers byte-range requests for `/demo.mp4` with a 206, since static assets send the whole file and Safari then will not play it |
| `public/index.html` | The page |
| `public/styles.css` | All the styles |
| `public/video.js` | The only script: stops the demo from autoplaying for people who prefer reduced motion |
| `public/404.html` | Served for any path that has no file |
| `public/_headers` | Security headers for every response, plus cache headers for the demo |
| `public/demo.mp4`, `public/demo-poster.png` | The demo video and its first frame (see below) |
| `public/favicon.svg` | A copy of `../assets/icon.svg`, also shown in the title |
| `public/og.png` | The link preview picture, rendered from `og/card.html` |
| `public/fonts/` | JetBrains Mono and its license (OFL), served by the site |
| `public/images/` | The whirlwin.io wordmark and the grain overlay |
| `og/card.html` | The source of `og.png`, not deployed |

The CSP allows only `'self'`, so nothing loads from another origin. That is
why the font is self-hosted, the GitHub mark is an inline SVG, and the
reduced-motion check is a file, not an inline script.

## The demo video

`demo.mp4` and `demo-poster.png` are made by `scripts/demo/` in this repo.
Copy their output into `public/` under those names. Until that runs, the
poster is a copy of `../assets/screenshot-1280x800.png` and the video is
missing, so the player shows the poster only. Both are 1280x800.

The two files keep their names when they are replaced, so `_headers` caches
them for one hour rather than for good.

## Local preview

```sh
cd site
npx wrangler dev
```

Open <http://localhost:8787>. `wrangler dev` applies `_headers`, so the CSP
is the same as in production.

## Deploy

```sh
cd site
npx wrangler deploy
```

browser2agent.whirlwin.io is a custom domain on the whirlwin.io zone in the
same Cloudflare account, so the first deploy creates the DNS record and the
certificate. The `*.workers.dev` URL and preview URLs are off. Log in once
with `npx wrangler login`.

## Link preview

`og.png` is `og/card.html` screenshotted at exactly 1200x627. The card loads
its font and icon from `/public/`, so serve `site/`, not `site/public/`:

```sh
cd site
python3 -m http.server 8790
```

Open <http://localhost:8790/og/card.html> in a browser with a 1200x627
viewport at 1x, take a screenshot and save it as `public/og.png`.
