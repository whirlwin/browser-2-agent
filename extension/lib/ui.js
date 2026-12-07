// DOM helpers shared by the content scripts: the button glyph, stylesheets,
// the error toast, and sending a spawn request to the service worker.
// No innerHTML anywhere (Outlook and Gmail enforce Trusted Types, and page
// text must never be parsed as markup).
(function (root) {
  "use strict";
  if (root.Browser2AgentUI) return;
  const { CHROMEFILE_URL, CHROMEFILE_MISSING } = root.Browser2Agent;

  const NS = "http://www.w3.org/2000/svg";
  const COLORS = { wait: "#48968C", work: "#FFC107" };

  // The extension's mark as a button glyph: a bare symbol in Claude Code's
  // permission-mode colour, no background. wait is plan mode (teal pause
  // bars); work is auto mode (amber double triangle). Drawn as shapes, not
  // font glyphs.
  function shape(tag, attrs) {
    const el = document.createElementNS(NS, tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    return el;
  }

  function icon(mode, size = 18) {
    const svg = shape("svg", { viewBox: "0 0 16 16", width: String(size), height: String(size), "aria-hidden": "true", focusable: "false" });
    const color = COLORS[mode];
    const glyph = mode === "wait"
      ? [
          shape("rect", { x: "3.5", y: "2.5", width: "3", height: "11", rx: "1", fill: color }),
          shape("rect", { x: "9.5", y: "2.5", width: "3", height: "11", rx: "1", fill: color }),
        ]
      : [shape("path", { d: "M1.5 2.75v10.5L8 8z M8 2.75v10.5L14.5 8z", fill: color, stroke: color, "stroke-width": "0.6", "stroke-linejoin": "round" })];
    svg.append(...glyph);
    return svg;
  }

  // Constructable stylesheets avoid inline <style> (page CSP style-src).
  function sheet(css) {
    const s = new CSSStyleSheet();
    s.replaceSync(css);
    return s;
  }

  function installStyles(css) {
    try {
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet(css)];
    } catch {
      const style = document.createElement("style");
      style.textContent = css;
      (document.head || document.documentElement).append(style);
    }
  }

  // Toast -----------------------------------------------------------------------

  const TOAST_CSS = `
:host { all: initial; }
.toast {
  position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
  max-width: 360px; box-sizing: border-box;
  display: flex; gap: 12px; align-items: flex-start;
  padding: 12px 14px; border-radius: 8px;
  background: #1f2128; color: #f2f3f5;
  font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.3);
}
.text { flex: 1; overflow-wrap: anywhere; }
a { color: #8ab4ff; }
button {
  all: unset; cursor: pointer; padding: 0 4px; border-radius: 4px;
  font-size: 16px; line-height: 1; color: #c3c6cf;
}
button:hover { background: rgba(255, 255, 255, 0.12); }
button:focus-visible { outline: 2px solid #8ab4ff; }
`;

  let toastHost = null;

  function dismissToast() {
    toastHost?.remove();
    toastHost = null;
  }

  // A small dismissible notice in the page's corner, in a shadow root so the
  // page's styles do not reach it. `text` is set with textContent only.
  function toast(text, link) {
    dismissToast();
    const host = document.createElement("div");
    host.setAttribute("data-browser-2-agent", "toast");
    const shadow = host.attachShadow({ mode: "closed" });
    try {
      shadow.adoptedStyleSheets = [sheet(TOAST_CSS)];
    } catch {
      const style = document.createElement("style");
      style.textContent = TOAST_CSS;
      shadow.append(style);
    }
    const box = document.createElement("div");
    box.className = "toast";
    box.setAttribute("role", "alert");
    const body = document.createElement("div");
    body.className = "text";
    body.textContent = text;
    if (link) {
      const a = document.createElement("a");
      a.href = link.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = link.text;
      body.append(document.createElement("br"), a);
    }
    const close = document.createElement("button");
    close.type = "button";
    close.setAttribute("aria-label", "Dismiss");
    close.textContent = "×";
    close.addEventListener("click", dismissToast);
    box.append(body, close);
    shadow.append(box);
    (document.body || document.documentElement).append(host);
    toastHost = host;
  }

  // Shows what went wrong with a spawn request, if anything.
  function reportReply(reply) {
    if (reply?.ok === true) return;
    if (reply?.error === CHROMEFILE_MISSING) {
      toast("Browser 2 Agent needs chromefile to open Claude Code tabs.", { href: CHROMEFILE_URL, text: "Get chromefile on GitHub" });
      return;
    }
    toast(`Browser 2 Agent: ${reply?.error || "no answer from the extension"}`);
  }

  // Sends { type: "claude.spawn", prompt, email, title, mode } to this
  // extension's service worker, which relays it to chromefile. `mode` is the
  // button's key ("wait" or "work"); the worker maps it to a permission mode.
  // Resolves to { ok, error }.
  async function spawn({ prompt, email, title, mode }) {
    let reply;
    try {
      reply = await chrome.runtime.sendMessage({ type: "claude.spawn", prompt, email, title, mode });
    } catch (error) {
      reply = { ok: false, error: String(error?.message || error) };
    }
    if (!reply || typeof reply !== "object") reply = { ok: false, error: "no answer from the extension" };
    if (reply.ok !== true) console.warn("[browser-2-agent]", reply.error);
    reportReply(reply);
    return reply;
  }

  root.Browser2AgentUI = { COLORS, icon, installStyles, toast, spawn };
})(globalThis);
