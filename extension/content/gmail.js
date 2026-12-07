// Gmail web: a plan (⏸) and an auto (⏵⏵) button next to Add reaction (or Reply) on
// each expanded email message. One trusted click asks chromefile (through
// this extension's service worker) to open a Claude Code session about THAT
// email.
//
// Security notes:
// - Only a trusted click acts (isTrusted), so page scripts or email content
//   cannot open a session.
// - The prompt is a constant from lib/core.js. The only page-derived part of
//   it is the Gmail link, built from the account index in the page's path
//   and the thread id, each checked against a strict pattern. The email
//   itself travels as the structured `email` field, which chromefile wraps
//   as untrusted data.
// - Email content is read with textContent/innerText and never inserted as
//   HTML. No innerHTML is used anywhere (Gmail enforces Trusted Types).
//
// Anchors are Gmail's class names (div.adn, td.gH.acX, h2.hP, span.gD,
// span.g2, span.g3, div.a3s) and its English aria-labels ("Add reaction",
// "Reply"); a localized Gmail will not match the labels.
(() => {
  "use strict";
  if (globalThis.__browser2AgentGmail) return;
  globalThis.__browser2AgentGmail = true;

  const core = globalThis.Browser2Agent;
  const ui = globalThis.Browser2AgentUI;

  // An expanded message; collapsed ones in a thread lack data-message-id.
  const MESSAGE = "div.adn[data-message-id]";
  const ACTIONS = "td.gH.acX";
  const SUBJECT = "h2.hP";
  const MARK = "data-browser-2-agent";
  const LABELS = {
    wait: "Plan (⏸): open a Claude Code session about this email (it waits for you)",
    work: "Auto (⏵⏵): have Claude Code start working on what this email asks",
  };
  const OK_MS = 2000;
  const ERROR_MS = 5000;

  ui.installStyles(`
.browser-2-agent-gmail {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  vertical-align: middle;
  width: 40px;
  height: 40px;
  min-width: 40px;
  margin: 0;
  padding: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
  flex: none;
}
.browser-2-agent-gmail:hover { background: rgba(32, 33, 36, 0.06); }
.browser-2-agent-gmail:active { background: rgba(32, 33, 36, 0.12); }
.browser-2-agent-gmail:focus-visible {
  outline: 2px solid #0b57d0;
  outline-offset: -2px;
}
.browser-2-agent-gmail[aria-busy="true"] { opacity: 0.4; cursor: progress; }
.browser-2-agent-gmail[data-browser-2-agent-state="error"] { outline: 2px solid #b10e1c; outline-offset: -2px; }
.browser-2-agent-gmail svg { display: block; pointer-events: none; }
`);

  // Email data ----------------------------------------------------------------

  // The subject heading of the thread holding `message`: the nearest one
  // walking up, since Gmail can keep other views in the page. A level that
  // holds more than one heading spans several threads, so nothing is
  // returned there rather than a subject and link from the wrong thread.
  function subjectNode(message) {
    for (let node = message.parentElement; node; node = node.parentElement) {
      const headings = node.querySelectorAll(SUBJECT);
      if (headings.length > 1) return null;
      if (headings.length === 1) return headings[0];
    }
    return null;
  }

  // "Name <address>", or whichever of the two is there.
  function person(node) {
    const name = (node.textContent || "").trim();
    const email = (node.getAttribute("email") || "").trim();
    if (!email || email === name) return name || email;
    return name ? `${name} <${email}>` : email;
  }

  // Gmail's header lists To and Cc recipients alike as span.g2, so they all
  // go in `to`. Each address once: Gmail can render a recipient twice.
  function recipients(message) {
    const seen = new Set();
    const list = [];
    for (const node of message.querySelectorAll("span.g2")) {
      const key = node.getAttribute("email") || node.textContent;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(person(node));
    }
    return list.join(", ");
  }

  function collectEmail(message) {
    const sender = message.querySelector("span.gD");
    const dateNode = message.querySelector("span.g3[title]");
    const bodyNode = message.querySelector("div.a3s");
    return core.emailPayload({
      subject: (subjectNode(message)?.textContent || "").trim(),
      from: sender ? person(sender) : "",
      to: recipients(message),
      cc: "",
      date: dateNode ? dateNode.getAttribute("title").trim() : "",
      body: bodyNode ? (bodyNode.innerText || bodyNode.textContent || "").trim() : "",
    });
  }

  function threadLink(message) {
    const threadId = subjectNode(message)?.getAttribute("data-legacy-thread-id") || "";
    return core.gmailLink(threadId, location.href);
  }

  // Button --------------------------------------------------------------------

  function makeButton(mode) {
    const label = LABELS[mode];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "browser-2-agent-gmail";
    button.setAttribute(MARK, "button");
    button.setAttribute("data-browser-2-agent-mode", mode);
    button.setAttribute("aria-label", label);
    button.title = label;
    button.append(ui.icon(mode, 20));
    let busy = false;
    let timer = 0;

    function settle(title, state, ms) {
      busy = false;
      button.removeAttribute("aria-busy");
      button.title = title;
      if (state) button.setAttribute("data-browser-2-agent-state", state);
      clearTimeout(timer);
      timer = setTimeout(() => {
        button.title = label;
        button.removeAttribute("data-browser-2-agent-state");
      }, ms);
    }

    // Gmail collapses the message or runs keyboard shortcuts on these; keep
    // them ours.
    for (const type of ["mousedown", "pointerdown", "mouseup", "pointerup", "dblclick", "keydown"]) {
      button.addEventListener(type, (event) => event.stopPropagation());
    }
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      event.preventDefault();
      if (!event.isTrusted || busy) return;
      // Read at click time: Gmail may have re-rendered the message.
      const message = button.closest(MESSAGE);
      if (!message) {
        settle("This email is no longer on screen; open it again.", "error", ERROR_MS);
        return;
      }
      busy = true;
      clearTimeout(timer);
      button.removeAttribute("data-browser-2-agent-state");
      button.setAttribute("aria-busy", "true");
      const reply = await ui.spawn({ prompt: core.gmailPrompt(mode, threadLink(message)), email: collectEmail(message), mode });
      if (reply.ok) settle("Opened in Claude Code", null, OK_MS);
      else settle(String(reply.error), "error", ERROR_MS);
    });
    return button;
  }

  // The direct child of `cell` that contains `node`.
  function cellChild(cell, node) {
    while (node && node.parentElement !== cell) node = node.parentElement;
    return node;
  }

  // Anchor: the message's action cell (td.gH.acX). The buttons go right
  // before the Add reaction button's wrapper, or right before Reply's if
  // there is no Add reaction; without either, the message is skipped. Both
  // are looked up inside the cell only, since the message holds other Reply
  // and reaction buttons further down.
  function decorate(message) {
    const cell = message.querySelector(ACTIONS);
    if (!cell || cell.closest(MESSAGE) !== message) return;
    // Any of our buttons anywhere in the cell counts, not just a neighbour of
    // the anchor, so nothing else inserted there can make them multiply.
    if (cell.querySelector(`[${MARK}="button"]`)) return;
    const before =
      cellChild(cell, cell.querySelector('button[aria-label="Add reaction"]')) ||
      cellChild(cell, cell.querySelector('button[aria-label="Reply"]'));
    if (!before) return;
    for (const mode of core.MODES) cell.insertBefore(makeButton(mode), before);
  }

  function scan() {
    for (const message of document.querySelectorAll(MESSAGE)) decorate(message);
  }

  // A timer rather than requestAnimationFrame: rAF is paused in background
  // tabs, so messages opened while Gmail is hidden would stay undecorated.
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      scan();
    }, 50);
  }

  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  schedule();
})();
