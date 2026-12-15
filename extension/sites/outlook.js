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
  const core = globalThis.Browser2Agent;

  const MESSAGE = 'div[aria-label="Email message"]';
  const LABELS = {
    wait: "Plan (⏸): open a Claude Code session about this email (it waits for you)",
    work: "Auto (⏵⏵): have Claude Code start working on what this email asks",
  };

  const CSS = `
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
`;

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

  // Buttons -------------------------------------------------------------------

  // The direct child of `toolbar` that contains `node`.
  function toolbarChild(toolbar, node) {
    while (node && node.parentElement !== toolbar) node = node.parentElement;
    return node;
  }

  // Anchor: the toolbar that holds Reactions (else Reply) inside the message.
  // The buttons go right after Reactions, or right before Reply if there is
  // no Reactions button; a collapsed message has no toolbar and is skipped.
  function slots() {
    const list = [];
    for (const message of document.querySelectorAll(MESSAGE)) {
      const reactions = message.querySelector('button[aria-label="Reactions"]');
      const toolbar =
        reactions?.closest("div[role=toolbar]") ||
        message.querySelector('div[role=toolbar] [aria-label="Reply"]')?.closest("div[role=toolbar]");
      if (!toolbar || !message.contains(toolbar)) continue;
      const after = reactions && toolbarChild(toolbar, reactions);
      const before = after ? after.nextSibling : toolbarChild(toolbar, toolbar.querySelector('[aria-label="Reply"]'));
      list.push({ parent: toolbar, before: before || null });
    }
    return list;
  }

  function request(button, mode) {
    // Read at click time: Outlook may have re-rendered the message.
    const message = button.closest(MESSAGE);
    if (!message) return { error: "This email is no longer on screen; open it again." };
    return { prompt: core.outlookPrompt(mode, location.href), email: collectEmail(message) };
  }

  globalThis.Browser2AgentSite.register({
    id: "outlook",
    className: "browser-2-agent-mail",
    css: CSS,
    labels: LABELS,
    debounceMs: 50,
    slots,
    request,
  });
})();
