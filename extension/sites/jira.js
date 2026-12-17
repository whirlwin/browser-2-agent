// Jira Cloud: a plan (⏸) and an auto (⏵⏵) button on a work item (full page,
// or the board and backlog side panel and modal). The older issue view gets
// them right after the status picker; the newer work item layout, whose
// sidebar holds the status, gets them at the end of the sidebar's Watch and
// More actions row. One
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
  const core = globalThis.Browser2Agent;

  const SITE = core.jiraSite(location.origin);
  if (!SITE || location.pathname.startsWith("/wiki")) return;

  const STATUS = '[data-testid="issue.views.issue-base.foundation.status.status-field-wrapper"]';
  const KEY_ITEM = '[data-testid="issue.views.issue-base.foundation.breadcrumbs.current-issue.item"]';
  const SUMMARY = 'h1[data-testid="issue.views.issue-base.foundation.summary.heading"], h1[data-testid="work.item.summary.heading"]';
  // The newer layout: the sidebar box holding status, watchers and the More
  // actions (meatball) menu. Its status picker has no wrapper testid of its own.
  const SIDEBAR = '[data-testid="status-category-actions-container.status-category-actions-container"]';
  const WATCH = '[data-testid="issue.watchers.action-button.tooltip--container"]';
  const MORE = '[data-testid="issue-meatball-menu.ui.dropdown-trigger.button"]';
  const LABELS = {
    wait: "Plan (⏸): open a Claude Code session about this work item (it waits for you)",
    work: "Auto (⏵⏵): have Claude Code start working on this work item",
  };

  const CSS = `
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
/* The newer layout's actions row is a flex row with its own gap. */
.browser-2-agent-jira.browser-2-agent-jira-row { margin: 0; }
`;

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

  // Right after each status picker. Every sibling counts, not just the next
  // one (childrenOnly): if anything else is inserted right after the status
  // picker (another extension, or Jira itself), a next-sibling check adds a
  // new pair on every mutation.
  function slots() {
    const found = [...document.querySelectorAll(STATUS)].map((status) => (
      { parent: status.parentElement, before: status.nextSibling, childrenOnly: true }
    ));
    for (const sidebar of document.querySelectorAll(SIDEBAR)) {
      const row = actionsRow(sidebar);
      if (row) found.push({ parent: row, before: null, childrenOnly: true, className: "browser-2-agent-jira browser-2-agent-jira-row" });
    }
    return found;
  }

  // The innermost element holding both the Watch button and the More actions
  // menu: the sidebar's actions row. null when either is missing, so a
  // half-rendered sidebar is left alone until the next scan.
  function actionsRow(sidebar) {
    const watch = sidebar.querySelector(WATCH);
    const more = sidebar.querySelector(MORE);
    if (!watch || !more) return null;
    for (let el = watch.parentElement; el && sidebar.contains(el); el = el.parentElement) {
      if (el.contains(more)) return el;
    }
    return null;
  }

  function request(button, mode) {
    const key = issueKey(button);
    if (!key) return { error: "Could not read this work item's key." };
    const summary = nearest(button, SUMMARY)?.textContent || "";
    return {
      prompt: core.jiraPrompt(key, mode, SITE),
      title: core.jiraTitle(key, summary, mode),
      okText: mode === "work" ? `Claude Code is starting on ${key}` : `Opened ${key} in Claude Code`,
    };
  }

  globalThis.Browser2AgentSite.register({
    id: "jira",
    css: CSS,
    labels: LABELS,
    debounceMs: 50,
    slots,
    request,
  });
})();
