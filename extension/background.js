// Service worker: relays spawn requests from this extension's own content
// scripts to chromefile, whose native host opens the Claude Code tab.
//
// chromefile accepts messages only from this extension's id (pinned by the
// manifest's "key"), and it learns which site a request came from through
// `origin`, taken here from the sender, never from the message.
//
// It also keeps the content scripts for user-defined sites (options page)
// registered: one per rule whose site the user granted access to.
importScripts("lib/core.js");

const { CHROMEFILE_ID, relayPayload, relayResult, customRules, customOrigin, matchPattern } = globalThis.Browser2Agent;

const CUSTOM_PREFIX = "custom-";
const CUSTOM_JS = ["lib/core.js", "lib/ui.js", "lib/site.js", "sites/custom.js"];

// The stored rules whose site access is currently granted.
async function grantedRules() {
  const { customSites } = await chrome.storage.local.get("customSites");
  const rules = customRules(customSites);
  const granted = await Promise.all(rules.map((rule) => chrome.permissions.contains({ origins: [customOrigin(rule.match)] }).catch(() => false)));
  return rules.filter((_, i) => granted[i]);
}

async function syncNow() {
  const wanted = new Map((await grantedRules()).map((rule) => [`${CUSTOM_PREFIX}${rule.id}`, {
    id: `${CUSTOM_PREFIX}${rule.id}`,
    matches: [rule.match],
    js: CUSTOM_JS,
    runAt: "document_idle",
    persistAcrossSessions: true,
  }]));
  const have = new Map((await chrome.scripting.getRegisteredContentScripts())
    .filter((script) => script.id.startsWith(CUSTOM_PREFIX))
    .map((script) => [script.id, script]));
  const stale = [...have.keys()].filter((id) => !wanted.has(id));
  const added = [...wanted.values()].filter((script) => !have.has(script.id));
  const changed = [...wanted.values()].filter((script) => {
    const old = have.get(script.id);
    return old && JSON.stringify([old.matches, old.js, old.runAt]) !== JSON.stringify([script.matches, script.js, script.runAt]);
  });
  if (stale.length) await chrome.scripting.unregisterContentScripts({ ids: stale });
  if (changed.length) await chrome.scripting.updateContentScripts(changed);
  if (added.length) await chrome.scripting.registerContentScripts(added);
}

// Saving a rule fires storage.onChanged and permissions.onAdded almost
// together, and registerContentScripts throws on an id that already exists,
// so syncs run one after another, never overlapping.
let syncing = Promise.resolve();
function syncCustomSites() {
  syncing = syncing.then(syncNow).catch((error) => console.warn("[browser-2-agent] sync", error));
  return syncing;
}

chrome.runtime.onInstalled.addListener(syncCustomSites);
chrome.runtime.onStartup.addListener(syncCustomSites);
chrome.permissions.onAdded.addListener(syncCustomSites);
chrome.permissions.onRemoved.addListener(syncCustomSites);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.customSites) syncCustomSites();
});

// Content scripts on arbitrary pages have no business reading the stored
// rules directly; custom.js asks the worker for its own (below).
function lockStorage() {
  try {
    chrome.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" })?.catch?.((error) => console.warn("[browser-2-agent] storage access", error));
  } catch (error) {
    console.warn("[browser-2-agent] storage access", error);
  }
}
lockStorage();
chrome.runtime.onInstalled.addListener(lockStorage);

// The page URL of one of this extension's own content scripts on an https
// tab, or "".
function customSenderUrl(sender) {
  if (!sender || sender.id !== chrome.runtime.id || !sender.tab) return "";
  const url = sender.tab.url || sender.url;
  return typeof url === "string" && url.startsWith("https://") ? url : "";
}

// What the relay needs for a user-defined site: the sender's origin when a
// granted rule covers its host (by host only: a single-page app can move to
// another path after the script was injected), and whether a granted rule
// matching the full current URL allows Auto.
async function customAccess(sender) {
  const url = customSenderUrl(sender);
  if (!url) return { origins: [], allowAuto: false };
  try {
    const rules = await grantedRules();
    const origins = rules.some((rule) => matchPattern(rule.match, url, { hostOnly: true })) ? [new URL(url).origin] : [];
    const allowAuto = rules.some((rule) => rule.allowAuto && matchPattern(rule.match, url));
    return { origins, allowAuto };
  } catch {
    return { origins: [], allowAuto: false };
  }
}

// Asks chromefile with `message`; calls back with chrome.runtime.lastError's
// message (or "") and the reply.
function toChromefile(message, done) {
  try {
    chrome.runtime.sendMessage(CHROMEFILE_ID, message, (reply) => {
      done(chrome.runtime.lastError?.message || "", reply);
    });
  } catch (error) {
    done(String(error?.message || error), undefined);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // The popup's reachability check: a message type chromefile does not
  // support, so it can never open a tab. Any answer means chromefile is there.
  if (msg?.type === "browser2agent.ping" && sender.id === chrome.runtime.id && !sender.tab) {
    toChromefile({ type: "browser2agent.ping" }, (lastError, reply) => {
      const missing = relayResult(lastError, reply ?? {}).error === "chromefile-missing";
      sendResponse({ ok: !missing });
    });
    return true;
  }

  // custom.js asks for the granted rules that match its page.
  if (msg?.type === "browser2agent.customRules") {
    const url = customSenderUrl(sender);
    if (!url) {
      sendResponse({ ok: false, rules: [] });
      return false;
    }
    grantedRules().then(
      (rules) => sendResponse({ ok: true, rules: rules.filter((rule) => matchPattern(rule.match, url)) }),
      () => sendResponse({ ok: false, rules: [] }),
    );
    return true;
  }

  customAccess(sender).then(({ origins, allowAuto }) => {
    const built = relayPayload(msg, sender, chrome.runtime.id, origins, allowAuto);
    if (!built.ok) {
      sendResponse({ ok: false, error: built.error });
      return;
    }
    toChromefile(built.payload, (lastError, reply) => sendResponse(relayResult(lastError, reply)));
  });
  return true; // sendResponse is called asynchronously
});
