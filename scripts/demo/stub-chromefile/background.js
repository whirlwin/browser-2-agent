// Stand-in for chromefile, for the demo recording only. It carries
// chromefile's public key, so it gets chromefile's extension id and Browser 2
// Agent talks to it unchanged. Instead of asking a native host to open an
// iTerm2 tab, it opens its own terminal.html tab showing a staged session.
//
// Each claude.spawn is kept in chrome.storage.session with the sender's
// extension id, so scripts/demo/record.mjs can check who sent it.
let count = 0;

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== "claude.spawn") {
    sendResponse({ ok: false, error: "unsupported message" });
    return false;
  }
  const id = `${Date.now()}-${++count}`;
  console.log("[stub-chromefile] claude.spawn from", sender.id, msg.origin);
  sendResponse({ ok: true });
  chrome.storage.session.set({ [`spawn-${id}`]: { prompt: msg.prompt, email: msg.email || null, title: msg.title || "", origin: msg.origin || "", senderId: sender.id } }).then(() => {
    chrome.tabs.create({ url: chrome.runtime.getURL(`terminal.html#${id}`) });
  });
  return false;
});
