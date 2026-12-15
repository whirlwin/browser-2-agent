// Sites the user adds in the options page: a plan (⏸) button, and an auto
// (⏵⏵) button only when the rule opts in, at a CSS selector the user chose
// (or in the page corner). One trusted click sends the picked part of the
// page to Claude Code as untrusted data.
//
// The service worker registers this script only for rules whose site the
// user granted access to; several rules can share a page, so this asks the
// worker for the granted rules that match it (storage itself is closed to
// content scripts).
//
// Security notes:
// - Unlike the built-in sites, the page is not one this extension knows, and
//   it controls the CSS around the buttons. The buttons live in a closed
//   shadow root (site.js shadow mode) so page CSS cannot restyle them, but the
//   page can still hide, move or cover their host. Auto is opt-in per rule
//   for that reason, and the worker enforces it, whatever this script draws.
// - Only a trusted click acts (site.js). The prompt is a constant from
//   lib/core.js; the page text goes only in the email body, as data.
// - No innerHTML anywhere.
(() => {
  "use strict";
  const core = globalThis.Browser2Agent;

  const LABELS = {
    wait: "Plan (⏸): open a Claude Code session about this page (it waits for you)",
    work: "Auto (⏵⏵): have Claude Code start working on what this page asks",
  };

  // Inside the shadow root, so the page's styles do not reach it.
  const CSS = `
button {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin: 0 2px;
  border-radius: 6px;
  background: rgba(127, 127, 127, 0.16);
  cursor: pointer;
}
button:hover { background: rgba(127, 127, 127, 0.3); }
button:focus-visible { outline: 2px solid #388bff; outline-offset: 2px; }
button[aria-busy="true"] { opacity: 0.4; cursor: progress; }
button[data-browser-2-agent-state="error"] { outline: 2px solid #c9372c; outline-offset: -2px; }
button.floating { width: 36px; height: 36px; background: #1f2128; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3); }
button.floating:hover { background: #343844; }
svg { display: block; pointer-events: none; }
`;
  const FLOATING = "position: fixed !important; right: 16px !important; bottom: 16px !important; z-index: 2147483646 !important; gap: 6px !important;";

  // Pressing the button can clear a text selection before request() runs, so
  // note it on the way down (capture phase, before the default action), and
  // only when the press is on one of our hosts: nothing is read otherwise.
  let selection = "";
  document.addEventListener("pointerdown", (event) => {
    const target = event.target;
    const ours = target?.nodeType === 1 && target.getAttribute("data-browser-2-agent") === "host";
    selection = ours ? String(globalThis.getSelection?.() || "").trim() : "";
  }, true);

  // querySelectorAll that turns a bad selector into a warning and no matches.
  function all(selector, rule) {
    try {
      return [...document.querySelectorAll(selector)];
    } catch (error) {
      console.warn("[browser-2-agent]", `${rule.name}: bad selector ${JSON.stringify(selector)}`, error);
      return [];
    }
  }

  function validSelector(selector) {
    if (!selector) return true;
    try {
      document.createDocumentFragment().querySelector(selector);
      return true;
    } catch {
      return false;
    }
  }

  function slotsFor(rule) {
    if (!rule.anchor) return () => (document.body ? [{ parent: document.body, before: null, childrenOnly: true, className: "floating", hostStyle: FLOATING }] : []);
    return () => all(rule.anchor, rule).filter((anchor) => anchor.parentElement).map((anchor) => {
      const slot = { anchor };
      if (rule.position === "before") return { ...slot, parent: anchor.parentElement, before: anchor };
      if (rule.position === "prepend") return { ...slot, parent: anchor, before: anchor.firstChild };
      if (rule.position === "append") return { ...slot, parent: anchor, before: null };
      return { ...slot, parent: anchor.parentElement, before: anchor.nextSibling };
    });
  }

  // The rule's item around the anchor, else the selection, else the whole page.
  function pickText(rule, slot) {
    if (rule.item) {
      let item = null;
      try {
        item = slot.anchor ? slot.anchor.closest(rule.item) : document.querySelector(rule.item);
      } catch (error) {
        console.warn("[browser-2-agent]", error);
      }
      if (item) return item.innerText || item.textContent || "";
    }
    const picked = String(globalThis.getSelection?.() || "").trim() || selection;
    if (picked) return picked;
    return document.body?.innerText || "";
  }

  function register(rule) {
    if (!validSelector(rule.anchor) || !validSelector(rule.item)) {
      console.warn("[browser-2-agent]", `${rule.name}: skipped, its anchor or item is not a valid CSS selector`);
      return;
    }
    globalThis.Browser2AgentSite.register({
      id: rule.id,
      shadow: true,
      css: CSS,
      labels: LABELS,
      modes: rule.allowAuto ? core.MODES : ["wait"],
      debounceMs: 100,
      slots: slotsFor(rule),
      request(button, mode, slot) {
        const text = pickText(rule, slot);
        if (!text.trim()) return { error: "Found no text to send on this page." };
        return {
          prompt: core.pagePrompt(mode),
          email: core.pagePayload({ name: rule.name, title: document.title, href: location.href, text }),
          title: core.pageTitle(rule.name, document.title),
        };
      },
    });
  }

  chrome.runtime.sendMessage({ type: "browser2agent.customRules" }).then((reply) => {
    for (const rule of core.customRules(reply?.rules)) {
      if (core.matchPattern(rule.match, location.href)) register(rule);
    }
  }, (error) => console.warn("[browser-2-agent]", error));
})();
