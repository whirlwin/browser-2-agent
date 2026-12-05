# Demo video

`npm run demo` records the staged demo and writes:

- `site/public/demo.mp4` (H.264, 1280x800, no audio) and its poster `site/public/demo-poster.png`
- `assets/demo.gif` (640 wide) for the README

It needs ffmpeg on `PATH` and Playwright's Chromium (`npx playwright install chromium`).
Set `KEEP=1` to keep the raw per-tab recordings; the script prints where they are.

## Everything in it is staged

- **The pages are made up.** Playwright answers every request to `mail.google.com`,
  `teams.cloud.microsoft`, `outlook.office.com` and `acme-demo.atlassian.net` with a
  hand-made page from `pages/`, and aborts every other web request, so nothing reaches
  Google, Microsoft or Atlassian. The pages copy only the markup the content scripts
  anchor to, with a generic look, made-up people (Pat Example, Sam Rivera) and
  made-up content. They show that the scripts work on that markup, not that it still
  matches the real sites.
- **The extension is real.** `extension/` is loaded unchanged; its content scripts add
  the buttons, and real trusted mouse clicks (the scripts ignore synthetic ones) send
  `claude.spawn` through its service worker.
- **chromefile is a stand-in.** `stub-chromefile/` carries chromefile's public key, so it
  gets chromefile's id (`cbapdndkoijjfggigdfalnjgjopdebid`) and receives the messages
  unchanged. Instead of opening iTerm2 it opens `terminal.html`, a generic terminal
  window that shows the prompt the extension really sent, followed by a scripted reply.
  No Claude runs. The recorder fails if the stub did not get both clicks from Browser 2
  Agent's id (`ifijanjjndpinimkbobdpkejgdepfddf`).
- **The cursor is drawn.** Playwright's video has no pointer, so each page gets an
  overlay cursor that follows the real mouse events, plus a ripple on click.

## How it is cut

Each tab is recorded on its own. `record.mjs` notes the wall clock time of every
scene, trims each tab's video to its scenes with ffmpeg, adds the title and end cards
(screenshots), and joins everything in scene order.
