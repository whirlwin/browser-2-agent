// Teams web: a plan (⏸) and an auto (⏵⏵) button in a message's hover bar, next to the
// preset reactions. A trusted click asks chromefile (through this extension's
// service worker) to open a Claude Code session about that message.
//
// How: hovering a message renders a popover
// [data-tid="message-actions-container"] whose id is "<message id>-popover-surface"
// (the same id as the message's data-mid), holding the preset reactions in
// [data-tid="message-reactions-toolbar"]. A channel post renders the toolbar
// inline, inside "message-body-<mid>". A MutationObserver adds the buttons to
// each such toolbar, before "More reactions", styled with the presets' classes.
//
// Security notes:
// - Only a trusted click on a button fires (event.isTrusted); page scripts
//   and message content cannot produce one. Each message and mode fires at
//   most once per page load, so a double click opens one tab.
// - The prompt is a constant from lib/core.js. Page-derived values: the chat
//   id (only after it matches the Teams id pattern), the ids in a channel
//   post link (validated), and the message's chat name, author, time and
//   text, which travel in the structured `email` field that chromefile wraps
//   as untrusted data, plus the tab title, which chromefile flattens to one
//   line and uses only as the tab's name.
// - No innerHTML anywhere.
//
// Anchors are Teams' data-tid attributes and ids, which Microsoft may rename.
(() => {
  "use strict";
  if (globalThis.__browser2AgentTeams) return;
  globalThis.__browser2AgentTeams = true;

  const core = globalThis.Browser2Agent;
  const ui = globalThis.Browser2AgentUI;

  const POPOVER_ID = /^(\d+)-popover-surface$/;
  const MESSAGE_BODY_ID = /^message-body-(\d+)$/;
  const BUTTON_ATTR = "data-browser-2-agent-mid";
  const LABELS = {
    wait: "Plan (⏸): open a Claude Code session about this message (it waits for you)",
    work: "Auto (⏵⏵): have Claude Code start working on what this message asks",
  };

  // Page data -------------------------------------------------------------------

  // Teams keeps the previous view's DOM around hidden, so only elements that
  // are rendered may name the current chat or channel.
  function isShown(el) {
    return typeof el.checkVisibility === "function" ? el.checkVisibility() : el.getClientRects().length > 0;
  }

  // A chat shows a chat-header-<id> element. A channel (list or post view)
  // has none; there the compose box's send button carries the channel id.
  // "" when no visible element carries an id (a channel post opened from the
  // Activity feed).
  function currentChatId() {
    const header = [...document.querySelectorAll('[id^="chat-header-"]')].find(isShown);
    if (header) {
      const id = header.id.slice("chat-header-".length);
      return core.TEAMS_CHAT_ID.test(id) ? id : "";
    }
    const send = [...document.querySelectorAll('[data-tid="sendMessageCommands-send"][data-track-thread-id]')].find(isShown);
    const id = send?.getAttribute("data-track-thread-id") || "";
    if (core.TEAMS_CHANNEL_ID.test(id)) return id;
    // A channel's post list has no compose box until "Start a post" is
    // clicked; other channel controls, such as the header's Meet button,
    // carry the id.
    for (const el of document.querySelectorAll("[data-track-thread-id]")) {
      if (!isShown(el)) continue;
      const other = el.getAttribute("data-track-thread-id") || "";
      if (core.TEAMS_CHANNEL_ID.test(other)) return other;
    }
    return "";
  }

  // A link to a channel post: team id from the channel header's team avatar,
  // thread root from the send button (set in a post's thread view), else the
  // message itself, and the tenant only if the page URL names one.
  // "" when the team id is not on screen.
  function channelLink(chatId, mid) {
    const img = document.querySelector('[data-tid="channel-title-avatar"] img[src*="/profilepicturev2/teams/"]');
    const team = (img?.getAttribute("src") || "").match(/\/profilepicturev2\/teams\/([0-9a-fA-F-]{36})/)?.[1] || "";
    const parent = document.querySelector('[data-tid="sendMessageCommands-send"]')?.getAttribute("data-track-child-thread-id") || "";
    let tenant = "";
    try {
      tenant = new URL(location.href).searchParams.get("tenantId") || "";
    } catch {
      tenant = "";
    }
    return core.teamsChannelLink({ chatId, mid, team, root: parent, tenant });
  }

  function chatName() {
    const topic = document.querySelector('[data-tid="chat-title"] #custom-chat-topic-renderer')
      || document.querySelector('[data-tid="chat-title"]')
      || document.querySelector('[data-tid="channelTitle-text"]');
    const name = topic && isShown(topic) ? (topic.textContent || "").replace(/\s+/g, " ").trim() : "";
    // A channel post opened from Activity has no title element; the page
    // title names the channel and team.
    return name || core.teamsTitleChannel(document.title);
  }

  // Author of `item`, walking back over grouped follow-ups that omit the name.
  function authorOf(item) {
    for (let el = item; el; el = el.previousElementSibling) {
      const name = el.querySelector?.('[data-tid="message-author-name"]');
      if (name) return (name.textContent || "").trim();
    }
    return "";
  }

  // One rendered message: author, time and text, read from the page.
  function readItem(item) {
    const msg = item.querySelector('[data-tid="chat-pane-message"][data-mid]');
    const mid = msg?.getAttribute("data-mid") || "";
    const body = mid ? document.getElementById(`content-${mid}`) : null;
    const time = item.querySelector("time");
    // Channel posts may have a subject line above the body.
    const subject = mid ? (document.getElementById(`subject-line-${mid}`)?.textContent || "").trim() : "";
    const text = body ? (body.innerText || body.textContent || "").trim() : "";
    return {
      mid,
      author: msg?.classList.contains("fui-ChatMyMessage__body") ? "me" : authorOf(item),
      date: time?.getAttribute("datetime") || (time?.textContent || "").trim(),
      text: subject && !text.startsWith(subject) ? `${subject}\n${text}` : text,
    };
  }

  // A message outside the chat list: a channel post opened from the Activity
  // feed renders in the replies pane with no chat-pane-item around it. It
  // still carries content-/author-/timestamp-/subject-line-<mid> ids.
  function readById(mid) {
    const body = document.getElementById(`content-${mid}`);
    const time = document.getElementById(`timestamp-${mid}`);
    const subject = (document.getElementById(`subject-line-${mid}`)?.textContent || "").trim();
    const text = body ? (body.innerText || body.textContent || "").trim() : "";
    return {
      mid,
      author: (document.getElementById(`author-${mid}`)?.textContent || "").trim(),
      date: time?.getAttribute("datetime") || time?.getAttribute("aria-label") || (time?.textContent || "").trim(),
      text: subject && !text.startsWith(subject) ? `${subject}\n${text}` : text,
    };
  }

  // The picked message plus up to TEAMS_CONTEXT messages before it that Teams
  // has rendered (the list is virtualized, so far-back history may be missing).
  function collectMessage(mid) {
    const items = [...document.querySelectorAll('[data-tid="chat-pane-item"]')]
      .filter((item) => item.querySelector('[data-tid="chat-pane-message"][data-mid]'));
    const index = items.findIndex((item) => item.querySelector(`[data-tid="chat-pane-message"][data-mid="${mid}"]`));
    const target = index >= 0 ? readItem(items[index]) : readById(mid);
    const earlier = index > 0 ? items.slice(Math.max(0, index - core.TEAMS_CONTEXT), index).map(readItem) : [];
    return { email: core.teamsEmail({ chatName: chatName(), earlier, target }), text: target.text };
  }

  // Button ----------------------------------------------------------------------

  // `${chatId}|${mid}|${mode}` already sent this page load.
  const fired = new Set();

  function fire(chatId, mid, mode) {
    const { email, text } = collectMessage(mid);
    const link = core.TEAMS_CHANNEL_ID.test(chatId) ? channelLink(chatId, mid) : "";
    const title = core.teamsTitle({ chatName: chatName(), chatId, text, mode });
    return ui.spawn({ prompt: core.teamsPrompt({ chatId, mid, link, mode }), email, title, mode });
  }

  function makeButton(mid, template, mode) {
    const label = LABELS[mode];
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute(BUTTON_ATTR, mid);
    button.setAttribute("data-browser-2-agent-mode", mode);
    button.setAttribute("aria-label", label);
    button.title = label;
    // The presets' own classes, so it sizes and hovers like them.
    if (template?.className) button.className = template.className;
    button.append(ui.icon(mode));
    // Keep Teams from treating a press on the button as a press outside the
    // toolbar (closing the popover before the click lands).
    for (const type of ["mousedown", "pointerdown", "mouseup", "pointerup"]) {
      button.addEventListener(type, (event) => event.stopPropagation());
    }
    button.addEventListener("click", (event) => {
      if (!event.isTrusted) return;
      event.preventDefault();
      event.stopPropagation();
      // "" is allowed: a post opened from Activity has no id on screen, and
      // the prompt tells the session to locate it.
      const chatId = currentChatId();
      const key = `${chatId}|${mid}|${mode}`;
      if (fired.has(key)) return;
      fired.add(key);
      button.disabled = true;
      button.style.opacity = "0.5";
      fire(chatId, mid, mode).then((reply) => {
        // Let a failed request be retried.
        if (reply.ok) return;
        fired.delete(key);
        button.disabled = false;
        button.style.opacity = "";
      });
    });
    return button;
  }

  // The message a reactions toolbar belongs to: a chat's popover id, or a
  // channel post's inline "message-body-<mid>" container.
  function toolbarMid(toolbar) {
    const popover = toolbar.closest('[data-tid="message-actions-container"]');
    const fromPopover = POPOVER_ID.exec(popover?.id || "")?.[1];
    if (fromPopover) return fromPopover;
    return MESSAGE_BODY_ID.exec(toolbar.closest('[id^="message-body-"]')?.id || "")?.[1] || "";
  }

  function scan() {
    for (const toolbar of document.querySelectorAll('[data-tid="message-reactions-toolbar"]')) {
      const mid = toolbarMid(toolbar);
      if (!mid) continue;
      const existing = [...toolbar.querySelectorAll(`[${BUTTON_ATTR}]`)];
      // Teams reuses the popover for the next message hovered: rebuild for the new id.
      if (existing.length === 2 && existing.every((b) => b.getAttribute(BUTTON_ATTR) === mid)) continue;
      existing.forEach((b) => b.remove());
      const template = toolbar.querySelector('[data-tid^="message-actions-"]');
      const more = toolbar.querySelector('[data-tid="expanded-reactions-picker-entry"]');
      for (const mode of core.MODES) {
        const button = makeButton(mid, template, mode);
        if (more && more.parentElement === toolbar) toolbar.insertBefore(button, more);
        else toolbar.append(button);
      }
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
    }, 100);
  }

  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  schedule();
})();
