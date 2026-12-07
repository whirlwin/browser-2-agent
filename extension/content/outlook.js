// Outlook web: a plan (⏸) and an auto (⏵⏵) button next to Reactions (or Reply) on each
// expanded email message. One trusted click asks chromefile (through this
// extension's service worker) to open a Claude Code session about THAT email.
//
// Security notes:
// - Only a trusted click acts (isTrusted), so page scripts or email content
//   cannot open a session.
// - The prompt is a constant from lib/core.js. The only page-derived part of
//   it is the Outlook link, and only after it parses as an https URL on an
//   allowlisted Outlook host. The email itself travels as the structured
//   `email` field, which chromefile wraps as untrusted data.
// - Email content is read with textContent/innerText and never inserted as
//   HTML. No innerHTML is used anywhere (Outlook enforces Trusted Types).
//
// Anchors are Outlook's English aria-labels ("Email message", "Reactions",
// "Reply"); a localized Outlook will not match them.
(() => {
  "use strict";
  if (globalThis.__browser2AgentOutlook) return;
  globalThis.__browser2AgentOutlook = true;

  const core = globalThis.Browser2Agent;
  const ui = globalThis.Browser2AgentUI;

  const MESSAGE = 'div[aria-label="Email message"]';
  const MARK = "data-browser-2-agent";
  const LABELS = {
    wait: "Plan (⏸): open a Claude Code session about this email (it waits for you)",
    work: "Auto (⏵⏵): have Claude Code start working on what this email asks",
  };
  const OK_MS = 2000;
  const ERROR_MS = 5000;

  ui.installStyles(`
.browser-2-agent-mail {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  min-width: 32px;
  margin: 0;
  padding: 0;
  border-radius: var(--borderRadiusMedium, 4px);
  background: transparent;
  cursor: pointer;
  flex: none;
}
.browser-2-agent-mail:hover { background: var(--colorSubtleBackgroundHover, rgba(0, 0, 0, 0.06)); }
.browser-2-agent-mail:active { background: var(--colorSubtleBackgroundPressed, rgba(0, 0, 0, 0.1)); }
.browser-2-agent-mail:focus-visible {
  outline: 2px solid var(--colorStrokeFocus2, #000);
  outline-offset: -2px;
}
.browser-2-agent-mail[aria-busy="true"] { opacity: 0.4; cursor: progress; }
.browser-2-agent-mail[data-browser-2-agent-state="error"] { outline: 2px solid #b10e1c; outline-offset: -2px; }
.browser-2-agent-mail svg { display: block; pointer-events: none; }
`);

  // Email data ----------------------------------------------------------------

  function labelAfter(root, prefix) {
    const node = root.querySelector(`[aria-label^="${prefix}"]`);
    return node ? node.getAttribute("aria-label").slice(prefix.length).trim() : "";
  }

  function subject() {
    for (const h of document.querySelectorAll("#ConversationReadingPaneContainer span[role=heading]")) {
      if (h.closest(MESSAGE)) continue;
      const text = (h.textContent || "").trim();
      if (text) return text;
    }
    return "";
  }

  function collectEmail(message) {
    const bodyNode = message.querySelector('div[role=document][aria-label="Message body"]');
    const dateNode = message.querySelector('[id$="_DATETIME"]');
    return core.outlookEmail({
      subject: subject(),
      from: labelAfter(message, "From: "),
      to: labelAfter(message, "To: "),
      cc: labelAfter(message, "Cc: "),
      date: dateNode ? (dateNode.textContent || "").trim() : "",
      body: bodyNode ? (bodyNode.innerText || bodyNode.textContent || "").trim() : "",
    });
  }

  // Button --------------------------------------------------------------------

  function makeButton(mode) {
    const label = LABELS[mode];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "browser-2-agent-mail";
    button.setAttribute(MARK, "button");
    button.setAttribute("data-browser-2-agent-mode", mode);
    button.setAttribute("aria-label", label);
    button.title = label;
    button.append(ui.icon(mode));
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

    // Outlook collapses the message or opens menus on these; keep them ours.
    for (const type of ["mousedown", "pointerdown", "mouseup", "pointerup", "dblclick", "keydown"]) {
      button.addEventListener(type, (event) => event.stopPropagation());
    }
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      event.preventDefault();
      if (!event.isTrusted || busy) return;
      // Read at click time: Outlook may have re-rendered the message.
      const message = button.closest(MESSAGE);
      if (!message) {
        settle("This email is no longer on screen; open it again.", "error", ERROR_MS);
        return;
      }
      busy = true;
      clearTimeout(timer);
      button.removeAttribute("data-browser-2-agent-state");
      button.setAttribute("aria-busy", "true");
      const reply = await ui.spawn({ prompt: core.outlookPrompt(mode, location.href), email: collectEmail(message), mode });
      if (reply.ok) settle("Opened in Claude Code", null, OK_MS);
      else settle(String(reply.error), "error", ERROR_MS);
    });
    return button;
  }

  // The direct child of `toolbar` that contains `node`.
  function toolbarChild(toolbar, node) {
    while (node && node.parentElement !== toolbar) node = node.parentElement;
    return node;
  }

  // Anchor: the toolbar that holds Reactions (else Reply) inside the message.
  // The buttons go right after Reactions, or right before Reply if there is
  // no Reactions button; a collapsed message has no toolbar and is skipped.
  function decorate(message) {
    const reactions = message.querySelector('button[aria-label="Reactions"]');
    const toolbar =
      reactions?.closest("div[role=toolbar]") ||
      message.querySelector('div[role=toolbar] [aria-label="Reply"]')?.closest("div[role=toolbar]");
    if (!toolbar || !message.contains(toolbar)) return;
    if (toolbar.querySelector(`[${MARK}="button"]`)) return;
    const after = reactions && toolbarChild(toolbar, reactions);
    const before = after ? after.nextSibling : toolbarChild(toolbar, toolbar.querySelector('[aria-label="Reply"]'));
    for (const mode of core.MODES) toolbar.insertBefore(makeButton(mode), before || null);
  }

  function scan() {
    for (const message of document.querySelectorAll(MESSAGE)) decorate(message);
  }

  // A timer rather than requestAnimationFrame: rAF is paused in background
  // tabs, so messages opened while Outlook is hidden would stay undecorated.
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
