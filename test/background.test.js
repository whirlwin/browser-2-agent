// Runs background.js in a sandbox with a fake chrome.runtime to check the
// relay end to end: what reaches chromefile and what the content script gets.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const EXT = path.join(__dirname, "..", "extension");
const SELF = "ifijanjjndpinimkbobdpkejgdepfddf";

// `chromefile(id, message)` returns { lastError, reply } for each outbound send.
function load(chromefile) {
  const sent = [];
  let listener;
  const runtime = {
    id: SELF,
    lastError: undefined,
    onMessage: { addListener: (fn) => (listener = fn) },
    sendMessage(id, message, callback) {
      sent.push({ id, message });
      const { lastError, reply } = chromefile(id, message);
      runtime.lastError = lastError ? { message: lastError } : undefined;
      callback(reply);
      runtime.lastError = undefined;
    },
  };
  const sandbox = { chrome: { runtime }, console, URL, URLSearchParams };
  sandbox.globalThis = sandbox;
  sandbox.importScripts = (file) => vm.runInContext(fs.readFileSync(path.join(EXT, file), "utf8"), sandbox);
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(EXT, "background.js"), "utf8"), sandbox);
  const send = (msg, sender) =>
    new Promise((resolve) => {
      listener(msg, sender, resolve);
    });
  return { sent, send };
}

const contentScript = { id: SELF, tab: { id: 3, url: "https://teams.microsoft.com/v2/" }, url: "https://teams.microsoft.com/v2/" };

test("maps the button mode to chromefile's permissionMode and drops anything else", async () => {
  const { sent, send } = load(() => ({ reply: { ok: true } }));
  await send({ type: "claude.spawn", prompt: "p", mode: "wait" }, contentScript);
  await send({ type: "claude.spawn", prompt: "p", mode: "work" }, contentScript);
  await send({ type: "claude.spawn", prompt: "p", mode: "bypassPermissions", permissionMode: "bypassPermissions" }, contentScript);
  const modes = sent.map((s) => JSON.parse(JSON.stringify(s.message)).permissionMode);
  assert.deepEqual(modes, ["plan", "auto", undefined]);
});

test("relays a spawn to chromefile with the sender's origin", async () => {
  const { sent, send } = load(() => ({ reply: { ok: true } }));
  const reply = await send({ type: "claude.spawn", prompt: "p", title: "t", origin: "https://spoofed.example" }, contentScript);
  assert.deepEqual(JSON.parse(JSON.stringify(reply)), { ok: true, error: null });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, "cbapdndkoijjfggigdfalnjgjopdebid");
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0].message)), { type: "claude.spawn", prompt: "p", origin: "https://teams.microsoft.com", title: "t" });
});

test("reports chromefile-missing when nobody answers", async () => {
  const { send } = load(() => ({ lastError: "Could not establish connection. Receiving end does not exist." }));
  const reply = await send({ type: "claude.spawn", prompt: "p" }, contentScript);
  assert.deepEqual(JSON.parse(JSON.stringify(reply)), { ok: false, error: "chromefile-missing" });
});

test("rejects senders that are not its own content scripts, without relaying", async () => {
  const { sent, send } = load(() => ({ reply: { ok: true } }));
  const reply = await send({ type: "claude.spawn", prompt: "p" }, { ...contentScript, id: "someone-else" });
  assert.equal(reply.ok, false);
  assert.equal(sent.length, 0);
});

test("popup ping never sends a spawn", async () => {
  const { sent, send } = load(() => ({ reply: { ok: false, error: "unsupported message" } }));
  const reply = await send({ type: "browser2agent.ping" }, { id: SELF, url: "chrome-extension://x/popup/popup.html" });
  assert.equal(reply.ok, true);
  assert.equal(sent[0].message.type, "browser2agent.ping");
  const missing = load(() => ({ lastError: "Could not establish connection. Receiving end does not exist." }));
  assert.equal((await missing.send({ type: "browser2agent.ping" }, { id: SELF })).ok, false);
});
