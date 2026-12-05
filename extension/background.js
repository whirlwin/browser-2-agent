// Service worker: relays spawn requests from this extension's own content
// scripts to chromefile, whose native host opens the Claude Code tab.
//
// chromefile accepts messages only from this extension's id (pinned by the
// manifest's "key"), and it learns which site a request came from through
// `origin`, taken here from the sender, never from the message.
importScripts("lib/core.js");

const { CHROMEFILE_ID, relayPayload, relayResult } = globalThis.Browser2Agent;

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

  const built = relayPayload(msg, sender, chrome.runtime.id);
  if (!built.ok) {
    sendResponse({ ok: false, error: built.error });
    return false;
  }
  toChromefile(built.payload, (lastError, reply) => sendResponse(relayResult(lastError, reply)));
  return true; // sendResponse is called asynchronously
});
