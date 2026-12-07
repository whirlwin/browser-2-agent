// Records the staged demo video: site/public/demo.mp4, its poster
// site/public/demo-poster.png and assets/demo.gif for the README.
//
// Chromium loads the real extension/ next to a stand-in for chromefile
// (scripts/demo/stub-chromefile, same id through chromefile's public key) that
// opens a staged terminal tab instead of iTerm2. Every request to a real site
// is answered by Playwright with a hand-made page from scripts/demo/pages, so
// nothing reaches Google, Microsoft or Atlassian, and the real content scripts
// run unchanged on made-up messages. Each page's video is then cut and joined
// with ffmpeg.
//
// Usage: npm run demo   (needs ffmpeg on PATH and `npx playwright install chromium`)
// Set KEEP=1 to keep the raw recordings in the temp folder it prints.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const DEMO = join(ROOT, "scripts/demo");
const EXTENSION = join(ROOT, "extension");
const STUB = join(DEMO, "stub-chromefile");
const OUT_MP4 = join(ROOT, "site/public/demo.mp4");
const OUT_POSTER = join(ROOT, "site/public/demo-poster.png");
const OUT_GIF = join(ROOT, "assets/demo.gif");

const SELF_ID = "ifijanjjndpinimkbobdpkejgdepfddf";
const CHROMEFILE_ID = "cbapdndkoijjfggigdfalnjgjopdebid";
const W = 1280;
const H = 800;
const FPS = 30;

const GMAIL_URL = "https://mail.google.com/mail/u/0/#inbox/19a3f2c4b7d8e901";
const TEAMS_URL = "https://teams.cloud.microsoft/";
const OUTLOOK_URL = "https://outlook.office.com/mail/";
const JIRA_URL = "https://acme-demo.atlassian.net/browse/DEMO-42";

const work = mkdtempSync(join(tmpdir(), "b2a-demo-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("[demo]", ...a);

// Browser -----------------------------------------------------------------------

const context = await chromium.launchPersistentContext(join(work, "profile"), {
  channel: "chromium", // the full build: the headless shell cannot load extensions
  headless: true,
  viewport: { width: W, height: H },
  deviceScaleFactor: 1,
  recordVideo: { dir: join(work, "video"), size: { width: W, height: H } },
  args: [
    `--disable-extensions-except=${EXTENSION},${STUB}`,
    `--load-extension=${EXTENSION},${STUB}`,
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
  ],
});

// When each page (and so its video) started, to turn wall time into video time.
const started = new Map();
context.on("page", (page) => started.set(page, Date.now()));

// Nothing leaves the machine: every web request is aborted except the staged
// pages. Extension resources (chrome-extension://) are left alone.
await context.route((url) => url.protocol === "http:" || url.protocol === "https:", (route) => route.abort());
function serve(pattern, file) {
  const body = readFileSync(join(DEMO, "pages", file));
  return context.route(pattern, (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body })
      : route.abort());
}
await serve("https://mail.google.com/**", "gmail.html");
await serve("https://teams.cloud.microsoft/**", "teams.html");
await serve("https://outlook.office.com/**", "outlook.html");
await serve("https://acme-demo.atlassian.net/**", "jira.html");

// Both extensions must be loaded under their real ids.
async function workerIds() {
  for (let i = 0; i < 50; i++) {
    const ids = context.serviceWorkers().map((w) => new URL(w.url()).host);
    if (ids.includes(SELF_ID) && ids.includes(CHROMEFILE_ID)) return ids;
    await sleep(100);
  }
  throw new Error(`extensions did not load: ${context.serviceWorkers().map((w) => w.url()).join(", ")}`);
}
log("extension ids:", (await workerIds()).join(", "));

// Fake cursor -----------------------------------------------------------------
// Playwright's video has no pointer, so each page gets a drawn one that
// follows the real mouse events. Listeners are on window in the capture
// phase: the content scripts stop propagation of mousedown/pointerdown.

async function installCursor(page, x = 900, y = 640) {
  await page.evaluate(() => {
    if (document.getElementById("demo-cursor")) return;
    const css = new CSSStyleSheet();
    css.replaceSync(`
#demo-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none; width: 26px; height: 34px; filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); will-change: transform; }
.demo-ripple { position: fixed; z-index: 2147483646; pointer-events: none; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; border: 3px solid rgba(255, 196, 0, .95); background: rgba(255, 196, 0, .25); animation: demo-ripple 600ms ease-out forwards; }
@keyframes demo-ripple { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.5); opacity: 0; } }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, css];
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.id = "demo-cursor";
    svg.setAttribute("viewBox", "0 0 26 34");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", "M2 2 L2 27 L8.5 21 L13 31 L17.5 29 L13 19.5 L22 19.5 Z");
    path.setAttribute("fill", "#fff");
    path.setAttribute("stroke", "#111");
    path.setAttribute("stroke-width", "1.8");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    document.documentElement.append(svg);
    const move = (e) => { svg.style.transform = `translate(${e.clientX - 2}px, ${e.clientY - 2}px)`; };
    window.addEventListener("mousemove", move, true);
    window.addEventListener("mousedown", (e) => {
      move(e);
      const ring = document.createElement("div");
      ring.className = "demo-ripple";
      ring.style.left = `${e.clientX}px`;
      ring.style.top = `${e.clientY}px`;
      document.documentElement.append(ring);
      setTimeout(() => ring.remove(), 700);
    }, true);
  });
  await page.mouse.move(x, y);
  page.__pos = { x, y };
}

// Moves the real mouse in small eased steps so the video shows a glide and the
// page sees hover.
async function glide(page, to, ms = 900) {
  const from = page.__pos;
  const steps = Math.max(1, Math.round(ms / 16));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    await page.mouse.move(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
    await sleep(16);
  }
  page.__pos = to;
}

async function centerOf(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`not on screen: ${selector}`);
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

// A real, trusted click: the content scripts ignore synthetic ones.
async function click(page) {
  await page.mouse.down();
  await sleep(90);
  await page.mouse.up();
}

// A caption bar at the bottom of the frame.
async function caption(page, text) {
  await page.evaluate((text) => {
    let bar = document.getElementById("demo-caption");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "demo-caption";
      Object.assign(bar.style, {
        position: "fixed", left: "50%", bottom: "22px", transform: "translateX(-50%)", zIndex: "2147483645",
        background: "rgba(17, 20, 24, 0.92)", color: "#fff", borderRadius: "10px", padding: "10px 18px",
        font: "600 17px/1.3 system-ui, -apple-system, sans-serif", whiteSpace: "nowrap", pointerEvents: "none",
        boxShadow: "0 6px 24px rgba(0,0,0,.3)",
      });
      document.documentElement.append(bar);
    }
    bar.textContent = text;
  }, text);
}

// Scenes ----------------------------------------------------------------------

const segments = []; // { page, from, to } in wall time, or { still, seconds }
const mark = () => Date.now();

function cardHtml(body) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; height: 100%; }
body { background: radial-gradient(circle at 30% 20%, #2b3550 0%, #151925 60%, #0e1018 100%); color: #f2f3f5;
  font-family: system-ui, -apple-system, sans-serif; display: grid; place-items: center; text-align: center; }
h1 { font-size: 64px; margin: 18px 0 10px; letter-spacing: -0.5px; }
p { font-size: 26px; margin: 0; color: #c3c8d4; }
.url { margin-top: 26px; font: 600 24px/1 ui-monospace, Menlo, monospace; color: #8ab4ff; }
.dots { display: flex; gap: 22px; justify-content: center; }
.dots svg { width: 72px; height: 72px; }
</style></head><body><div>${body}</div></body></html>`;
}
const DOTS = `<div class="dots"><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="7.5" fill="#48968C"/><rect x="5.1" y="4.6" width="2" height="6.8" rx="0.6" fill="#fff"/><rect x="8.9" y="4.6" width="2" height="6.8" rx="0.6" fill="#fff"/></svg><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="7.5" fill="#FFC107"/><path d="M3.9 4.9v6.2L7.9 8z M8.1 4.9v6.2L12.1 8z" fill="#1F2128"/></svg></div>`;

async function still(page, html, seconds, name) {
  await page.setContent(html);
  const file = join(work, `${name}.png`);
  await page.screenshot({ path: file });
  segments.push({ still: file, seconds });
}

// The terminal tab the stub opens after a click: waits for it to load and
// keeps it on screen for `seconds`.
async function terminalScene(opened, seconds, text) {
  const term = await opened;
  await term.waitForLoadState("domcontentloaded");
  await term.bringToFront();
  const from = mark();
  await caption(term, text);
  await sleep(seconds * 1000);
  segments.push({ page: term, from, to: mark() });
  return term;
}

const blank = context.pages()[0];
const page = await context.newPage();
if (blank) await blank.close();
await page.bringToFront();

// 1. Title card.
await still(page, cardHtml(`${DOTS}<h1>Browser 2 Agent</h1><p>One click on a message opens a Claude Code session about it.</p>`), 2.8, "title");

// 2. Gmail: the plan button.
await page.goto(GMAIL_URL);
await page.waitForSelector('[data-browser-2-agent-mode="wait"]');
await installCursor(page, 760, 620);
await caption(page, "Gmail: two buttons appear on each email");
let from = mark();
await page.screenshot({ path: OUT_POSTER });
await sleep(1500);
const planBtn = await centerOf(page, '[data-browser-2-agent-mode="wait"]');
await glide(page, planBtn, 1100);
await caption(page, "Plan (⏸): show me the email, then wait for me");
await sleep(900);
let opened = context.waitForEvent("page");
await click(page);
await sleep(500);
segments.push({ page, from, to: mark() });
const term1 = await terminalScene(opened, 6.2, "A new terminal tab: the email in a box, then Claude Code waits");

// 3. Teams: hover a message, the auto button.
await page.bringToFront();
await page.goto(TEAMS_URL);
await installCursor(page, 900, 700);
await caption(page, "Teams: the buttons sit in the message's hover bar");
from = mark();
await sleep(700);
await glide(page, await centerOf(page, '[data-mid="1764926100000"] [id="content-1764926100000"]'), 1000);
await page.waitForSelector('[data-browser-2-agent-mid="1764926100000"][data-browser-2-agent-mode="work"]');
await sleep(700);
const autoBtn = await centerOf(page, '[data-browser-2-agent-mid="1764926100000"][data-browser-2-agent-mode="work"]');
await glide(page, autoBtn, 800);
await caption(page, "Auto (⏵⏵): start working on what it asks");
await sleep(800);
opened = context.waitForEvent("page");
await click(page);
await sleep(500);
segments.push({ page, from, to: mark() });
const term2 = await terminalScene(opened, 8.2, "Claude Code finds the repo and gets to work");

// 4. Outlook and Jira: the same buttons.
for (const [url, anchor, text] of [
  [OUTLOOK_URL, '[data-browser-2-agent-mode="wait"]', "Outlook on the web: next to Reactions"],
  [JIRA_URL, '[data-browser-2-agent-mode="wait"]', "Jira Cloud: next to the status"],
]) {
  await page.bringToFront();
  await page.goto(url);
  await page.waitForSelector(anchor);
  await installCursor(page, 700, 600);
  await caption(page, text);
  from = mark();
  await sleep(400);
  await glide(page, await centerOf(page, anchor), 900);
  await sleep(300);
  await glide(page, await centerOf(page, '[data-browser-2-agent-mode="work"]'), 350);
  await sleep(900);
  segments.push({ page, from, to: mark() });
}

// 5. End card.
await still(page, cardHtml(`${DOTS}<h1>Browser 2 Agent</h1><p>Works with Teams, Outlook, Gmail, Jira</p><div class="url">browser2agent.whirlwin.io</div>`), 3.2, "end");

// The stub saw both clicks, from this extension's id.
const spawns = Object.values(await term2.evaluate(() => chrome.storage.session.get(null)));
for (const s of spawns) log(`stub received claude.spawn from ${s.senderId} (${s.origin}), prompt ${s.prompt.length} chars, email ${s.email ? "yes" : "no"}`);
if (spawns.length !== 2 || spawns.some((s) => s.senderId !== SELF_ID)) {
  console.error("[demo] expected two claude.spawn messages from", SELF_ID);
  process.exitCode = 1;
}
void term1;

// Videos are written when the context closes.
const videoPaths = new Map();
for (const p of new Set(segments.filter((s) => s.page).map((s) => s.page))) videoPaths.set(p, await p.video().path());
await context.close();

// Cut and join ------------------------------------------------------------------

const inputs = [];
const filters = [];
segments.forEach((s, i) => {
  const norm = `fps=${FPS},scale=${W}:${H},setsar=1,format=yuv420p`;
  if (s.still) {
    inputs.push("-loop", "1", "-framerate", String(FPS), "-t", s.seconds.toFixed(2), "-i", s.still);
    filters.push(`[${i}:v]${norm},fade=t=in:st=0:d=0.3,fade=t=out:st=${(s.seconds - 0.3).toFixed(2)}:d=0.3[v${i}]`);
  } else {
    const start = (s.from - started.get(s.page)) / 1000;
    const end = (s.to - started.get(s.page)) / 1000;
    inputs.push("-i", videoPaths.get(s.page));
    filters.push(`[${i}:v]trim=start=${start.toFixed(3)}:end=${end.toFixed(3)},setpts=PTS-STARTPTS,${norm}[v${i}]`);
  }
});
filters.push(`${segments.map((_, i) => `[v${i}]`).join("")}concat=n=${segments.length}:v=1:a=0[out]`);

const ffmpeg = (args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: "inherit" });
ffmpeg([...inputs, "-filter_complex", filters.join(";"), "-map", "[out]", "-an",
  "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", OUT_MP4]);
ffmpeg(["-i", OUT_MP4, "-vf",
  "fps=10,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
  OUT_GIF]);

const seconds = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", OUT_MP4]).toString().trim();
const mb = (f) => (statSync(f).size / 1e6).toFixed(2);
log(`demo.mp4 ${Number(seconds).toFixed(1)} s, ${mb(OUT_MP4)} MB; demo.gif ${mb(OUT_GIF)} MB; poster written`);
if (process.env.KEEP) log("raw recordings kept in", work);
else rmSync(work, { recursive: true, force: true });
