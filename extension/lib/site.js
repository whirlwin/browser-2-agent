// The runtime shared by the site scripts: it finds where the buttons go,
// builds them, guards their clicks and keeps the page scanned as it changes.
// A site script only says where (slots) and what to send (request):
//
//   Browser2AgentSite.register({
//     id: "gmail",           // once-only guard and default class browser-2-agent-<id>
//     className: "...",      // optional button class instead of browser-2-agent-<id>
//     css: `...`,            // optional stylesheet, installed once
//     iconSize: 20,          // optional, default 18
//     labels: { wait, work },
//     modes: ["wait"],       // optional, default core.MODES
//     debounceMs: 50,        // required: delay between a DOM change and the rescan
//     swallow: [...],        // optional events kept from the page, default SWALLOW
//     keyAttr: "...",        // optional attribute holding slot.key, default data-browser-2-agent-key
//     shadow: true,          // optional, see below
//     slots() -> [{
//       parent,              // element the buttons go in
//       before,              // node to insert before, or null to append
//       key,                 // optional: buttons with another key are rebuilt
//       className,           // optional, overrides the class ("" for none)
//       childrenOnly,        // optional: only direct children count as already decorated
//       anchor,              // shadow only: the element this slot's host belongs to (one host each)
//       hostStyle,           // optional (shadow only): extra CSS for the host, e.g. a fixed position
//     }],
//     request(button, mode, slot) -> { prompt, email?, title?, okText?, onceKey? } | { error },
//     oncePerKey: false,     // see below
//   });
//
// request() runs at click time (it may be async), so it reads the page as it
// is then. It returns what to send to chromefile, or { error } to show on the
// button. okText replaces the default "Opened in Claude Code".
//
// Two click styles:
// - Default: the button is busy (aria-busy) while the request is out, then
//   its title shows the result for a while; an error also sets
//   data-browser-2-agent-state="error" for the site's CSS.
// - oncePerKey (Teams): request() must return synchronously, with onceKey,
//   and each onceKey and mode fires at most once per page load. The button
//   is disabled and dimmed while pending, stays so on success and is
//   re-enabled after a failure so it can be retried. No error state.
//
// shadow (user-defined sites): each slot gets one host <span> carrying the
// marker attributes, and the buttons live in its closed shadow root with the
// adapter css adopted there, so the page's CSS cannot restyle or hide the
// buttons themselves. A slot counts as decorated while the host made for its
// anchor is still in parent, wherever the page has inserted nodes around it
// (with childrenOnly: while any host of this adapter is directly in parent).
// Keys are not supported in this mode. A click there also needs the host to
// be visible and under the pointer (see exposed()).
//
// Security notes:
// - Only a trusted click acts (event.isTrusted), so page scripts and page
//   content cannot open a session.
// - Buttons and icons are built with createElement; no innerHTML anywhere
//   (Outlook and Gmail enforce Trusted Types).
(function (root) {
  "use strict";
  if (root.Browser2AgentSite) return;
  const core = root.Browser2Agent;
  const ui = root.Browser2AgentUI;

  const MARK = "data-browser-2-agent";
  const MODE_ATTR = "data-browser-2-agent-mode";
  const STATE_ATTR = "data-browser-2-agent-state";
  // Which adapter made a button, so two adapters on one page never count,
  // or remove, each other's buttons.
  const SITE_ATTR = "data-browser-2-agent-site";
  const ID = /^[a-z][a-z0-9-]{0,31}$/;
  // Sites collapse the message, close the popover, open menus or run keyboard
  // shortcuts on these; keep them ours.
  const SWALLOW = ["mousedown", "pointerdown", "mouseup", "pointerup", "dblclick", "keydown"];
  const OK_TEXT = "Opened in Claude Code";
  const OK_MS = 2000;
  const ERROR_MS = 5000;

  function register(adapter) {
    if (!ID.test(adapter?.id || "")) throw new Error(`Browser2AgentSite: bad adapter id ${JSON.stringify(adapter?.id)}`);
    const guard = `__browser2Agent${adapter.id[0].toUpperCase()}${adapter.id.slice(1)}`;
    if (root[guard]) return;
    root[guard] = true;

    const modes = adapter.modes || core.MODES;
    const keyAttr = adapter.keyAttr || "data-browser-2-agent-key";
    const swallow = adapter.swallow || SWALLOW;
    // `${onceKey}|${mode}` already sent this page load (oncePerKey only).
    const fired = new Set();

    if (adapter.css && !adapter.shadow) ui.installStyles(adapter.css);

    // Default clicks: busy while the request is out, then the result in the title.
    // Shadow mode: a click counts only if the host is visible and is what
    // sits under the pointer (with a closed root, elementFromPoint in the
    // document returns the host), so a page cannot hide the button under
    // something else and pass the user's click on to it. A keyboard click
    // (detail 0) has no pointer position, so only visibility is checked.
    function exposed(host, event) {
      if (host.checkVisibility && !host.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      return event.detail === 0 || document.elementFromPoint(event.clientX, event.clientY) === host;
    }

    function guardClick(button, label, mode, slot, host) {
      let busy = false;
      let timer = 0;

      function settle(title, state, ms) {
        busy = false;
        button.removeAttribute("aria-busy");
        button.title = title;
        if (state) button.setAttribute(STATE_ATTR, state);
        clearTimeout(timer);
        timer = setTimeout(() => {
          button.title = label;
          button.removeAttribute(STATE_ATTR);
        }, ms);
      }

      button.addEventListener("click", async (event) => {
        event.stopPropagation();
        event.preventDefault();
        if (!event.isTrusted || busy) return;
        if (host && !exposed(host, event)) {
          console.warn("[browser-2-agent]", "click ignored: the button was hidden or covered");
          return;
        }
        // Busy before the request so a double click cannot send twice.
        busy = true;
        let request;
        try {
          request = await adapter.request(button, mode, slot);
        } catch (error) {
          request = { error: String(error?.message || error) };
        }
        if (!request || typeof request.prompt !== "string" || request.error) {
          settle(String(request?.error || "Could not read this item."), "error", ERROR_MS);
          return;
        }
        clearTimeout(timer);
        button.removeAttribute(STATE_ATTR);
        button.setAttribute("aria-busy", "true");
        const { prompt, email, title } = request;
        const reply = await ui.spawn({ prompt, email, title, mode });
        if (reply.ok) settle(request.okText || OK_TEXT, null, OK_MS);
        else settle(String(reply.error), "error", ERROR_MS);
      });
    }

    // oncePerKey clicks: one tab per key and mode, a failed one can be retried.
    // Untrusted clicks are left to the page, as Teams' own script always did.
    function onceClick(button, mode, slot) {
      button.addEventListener("click", async (event) => {
        if (!event.isTrusted) return;
        event.preventDefault();
        event.stopPropagation();
        // Synchronous, so a double click finds the key already taken.
        let request;
        try {
          request = adapter.request(button, mode, slot);
        } catch (error) {
          console.warn("[browser-2-agent]", error);
          return;
        }
        const { prompt, email, title, onceKey } = request || {};
        if (typeof prompt !== "string" || onceKey === undefined) {
          console.warn("[browser-2-agent]", request?.error || "oncePerKey request() must return { prompt, onceKey } synchronously");
          return;
        }
        const key = `${onceKey}|${mode}`;
        if (fired.has(key)) return;
        fired.add(key);
        button.disabled = true;
        button.style.opacity = "0.5";
        const reply = await ui.spawn({ prompt, email, title, mode });
        // Let a failed request be retried.
        if (reply.ok) return;
        fired.delete(key);
        button.disabled = false;
        button.style.opacity = "";
      });
    }

    function makeButton(mode, slot, host) {
      const label = adapter.labels[mode];
      const button = document.createElement("button");
      button.type = "button";
      const className = slot.className ?? adapter.className ?? `browser-2-agent-${adapter.id}`;
      if (className) button.className = className;
      button.setAttribute(MARK, "button");
      button.setAttribute(SITE_ATTR, adapter.id);
      button.setAttribute(MODE_ATTR, mode);
      if (slot.key !== undefined) button.setAttribute(keyAttr, slot.key);
      button.setAttribute("aria-label", label);
      button.title = label;
      button.append(ui.icon(mode, adapter.iconSize));
      for (const type of swallow) {
        button.addEventListener(type, (event) => event.stopPropagation());
      }
      if (adapter.oncePerKey) onceClick(button, mode, slot);
      else guardClick(button, label, mode, slot, host);
      return button;
    }

    // True when `slot` already holds a full, current set of buttons. A keyed
    // slot whose buttons are stale or incomplete is cleared for a rebuild (Teams
    // reuses the popover for the next message hovered).
    function decorated(slot) {
      const mine = `[${MARK}="button"][${SITE_ATTR}="${adapter.id}"]`;
      const selector = slot.childrenOnly ? `:scope > ${mine}` : mine;
      if (slot.key === undefined) return Boolean(slot.parent.querySelector(selector));
      const existing = [...slot.parent.querySelectorAll(selector)];
      if (existing.length === modes.length && existing.every((b) => b.getAttribute(keyAttr) === slot.key)) return true;
      existing.forEach((b) => b.remove());
      return false;
    }

    const isHost = (node) => node?.nodeType === 1 && node.getAttribute(MARK) === "host" && node.getAttribute(SITE_ATTR) === adapter.id;

    // anchor -> its host. Checking only the nodes next to the insertion point
    // would add a host each time the page inserts something beside it.
    const hosts = new WeakMap();

    function hostDecorated(slot) {
      if (slot.childrenOnly) return [...slot.parent.children].some(isHost);
      return hosts.get(slot.anchor)?.parentNode === slot.parent;
    }

    // !important in :host wins over the page's own (non-important) rules for
    // the host element.
    const HOST_CSS = `:host { all: initial !important; display: inline-flex !important; visibility: visible !important; opacity: 1 !important; }`;

    function makeHost(slot) {
      const host = document.createElement("span");
      host.setAttribute(MARK, "host");
      host.setAttribute(SITE_ATTR, adapter.id);
      const shadow = host.attachShadow({ mode: "closed" });
      const css = `${HOST_CSS}\n${slot.hostStyle ? `:host { ${slot.hostStyle} }` : ""}\n${adapter.css || ""}`;
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        shadow.adoptedStyleSheets = [sheet];
      } catch {
        const style = document.createElement("style");
        style.textContent = css;
        shadow.append(style);
      }
      for (const mode of modes) shadow.append(makeButton(mode, slot, host));
      return host;
    }

    function scan() {
      for (const slot of adapter.slots()) {
        if (adapter.shadow) {
          if (hostDecorated(slot)) continue;
          const host = makeHost(slot);
          if (slot.anchor) hosts.set(slot.anchor, host);
          slot.parent.insertBefore(host, slot.before || null);
          continue;
        }
        if (decorated(slot)) continue;
        for (const mode of modes) slot.parent.insertBefore(makeButton(mode, slot), slot.before || null);
      }
    }

    // A timer rather than requestAnimationFrame: rAF is paused in background
    // tabs, so items opened while the site is hidden would stay undecorated.
    let pending = false;
    function schedule() {
      if (pending) return;
      pending = true;
      setTimeout(() => {
        pending = false;
        scan();
      }, adapter.debounceMs);
    }

    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
    schedule();
  }

  root.Browser2AgentSite = { register };
})(globalThis);
