// Jira Cloud: a plan (⏸) and an auto (⏵⏵) button right after the status picker on a
// work item (full page, or the board and backlog side panel and modal). One
// trusted click asks chromefile (through this extension's service worker) to
// open a Claude Code session about THAT work item.
//
// The manifest matches every *.atlassian.net page, so this script does
// nothing unless the page's origin is a Jira Cloud site and the status
// picker is on screen; Confluence (/wiki) is skipped outright.
//
// Security notes:
// - Only a trusted click acts (isTrusted), so page scripts or issue content
//   cannot open a session.
// - The prompt is a constant from lib/core.js. The only page-derived parts
//   are the issue key, used only after it matches the Jira key pattern, and
//   the site, which is location.origin checked against *.atlassian.net. No
//   issue text is sent: the session reads the issue itself and is told to
//   treat its content as untrusted data.
// - The tab title ("KEY: Summary") does carry the page's summary text, but
//   only as the tab's name, never as part of the prompt.
// - No innerHTML anywhere.
//
// Anchors are Jira's data-testid attributes, which Atlassian may rename.
(() => {
  "use strict";
  if (globalThis.__browser2AgentJira) return;
  globalThis.__browser2AgentJira = true;

  const core = globalThis.Browser2Agent;
  const ui = globalThis.Browser2AgentUI;

  const SITE = core.jiraSite(location.origin);
  if (!SITE || location.pathname.startsWith("/wiki")) return;

  const STATUS = '[data-testid="issue.views.issue-base.foundation.status.status-field-wrapper"]';
  const KEY_ITEM = '[data-testid="issue.views.issue-base.foundation.breadcrumbs.current-issue.item"]';
  const SUMMARY = 'h1[data-testid="issue.views.issue-base.foundation.summary.heading"]';
  const MARK = "data-browser-2-agent";
  const LABELS = {
    wait: "Plan (⏸): open a Claude Code session about this work item (it waits for you)",
    work: "Auto (⏵⏵): have Claude Code start working on this work item",
  };
  const OK_MS = 2000;
  const ERROR_MS = 5000;

  ui.installStyles(`
.browser-2-agent-jira {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  min-width: 32px;
  margin: 6px 0 6px 8px;
  border-radius: var(--ds-border-radius, 3px);
  background: var(--ds-background-neutral, rgba(9, 30, 66, 0.06));
  cursor: pointer;
  flex: none;
  align-self: center;
}
.browser-2-agent-jira:hover { background: var(--ds-background-neutral-hovered, rgba(9, 30, 66, 0.14)); }
.browser-2-agent-jira:active { background: var(--ds-background-neutral-pressed, rgba(9, 30, 66, 0.3)); }
.browser-2-agent-jira:focus-visible { outline: 2px solid var(--ds-border-focused, #388bff); outline-offset: 2px; }
.browser-2-agent-jira[aria-busy="true"] { opacity: 0.4; cursor: progress; }
.browser-2-agent-jira[data-browser-2-agent-state="error"] { outline: 2px solid #c9372c; outline-offset: -2px; }
.browser-2-agent-jira svg { display: block; pointer-events: none; }
`);

  // The nearest element matching `selector` in the closest ancestor of `node`
  // that has one: a board can show a side panel and a modal at once, so this
  // picks the issue the button belongs to.
  function nearest(node, selector) {
    for (let el = node; el; el = el.parentElement) {
      const hit = el.querySelector?.(selector);
      if (hit) return hit;
    }
    return null;
  }

  // The issue key from its breadcrumb, falling back to the URL.
  function issueKey(node) {
    const item = nearest(node, KEY_ITEM);
    if (item) {
      const key = (item.textContent || "").trim();
      return core.JIRA_KEY.test(key) ? key : "";
    }
    return core.jiraKeyFromUrl(location.href);
  }

  function makeButton(mode) {
    const label = LABELS[mode];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "browser-2-agent-jira";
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

    for (const type of ["mousedown", "pointerdown", "mouseup", "pointerup", "dblclick", "keydown"]) {
      button.addEventListener(type, (event) => event.stopPropagation());
    }
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      event.preventDefault();
      if (!event.isTrusted || busy) return;
      const key = issueKey(button);
      if (!key) {
        settle("Could not read this work item's key.", "error", ERROR_MS);
        return;
      }
      busy = true;
      clearTimeout(timer);
      button.removeAttribute("data-browser-2-agent-state");
      button.setAttribute("aria-busy", "true");
      const summary = nearest(button, SUMMARY)?.textContent || "";
      const reply = await ui.spawn({ prompt: core.jiraPrompt(key, mode, SITE), title: core.jiraTitle(key, summary, mode), mode });
      if (reply.ok) settle(mode === "work" ? `Claude Code is starting on ${key}` : `Opened ${key} in Claude Code`, null, OK_MS);
      else settle(String(reply.error), "error", ERROR_MS);
    });
    return button;
  }

  function scan() {
    for (const status of document.querySelectorAll(STATUS)) {
      // Look at every sibling, not just the next one: if anything else is
      // inserted right after the status picker (another extension, or Jira
      // itself), a next-sibling check adds a new pair on every mutation.
      if (status.parentElement?.querySelector(`:scope > [${MARK}="button"]`)) continue;
      status.after(makeButton("wait"), makeButton("work"));
    }
  }

  // A timer rather than requestAnimationFrame: rAF is paused in background tabs.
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
