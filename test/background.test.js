// Runs background.js in a sandbox with a fake chrome.runtime to check the
// relay end to end: what reaches chromefile and what the content script gets.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const EXT = path.join(__dirname, "..", "extension");
const SELF = "ifijanjjndpinimkbobdpkejgdepfddf";

const event = () => {
  const listeners = [];
  return { addListener: (fn) => listeners.push(fn), fire: (...args) => listeners.forEach((fn) => fn(...args)) };
};

// `chromefile(id, message)` returns { lastError, reply } for each outbound
// send. `customSites` is what storage holds and `granted` the host patterns
// the user allowed. chrome.scripting keeps registered scripts in `scripts`
// and, like Chrome, throws on a duplicate id.
function load(chromefile, { customSites, granted = [] } = {}) {
  const sent = [];
  let listener;
  const runtime = {
    id: SELF,
    lastError: undefined,
    onMessage: { addListener: (fn) => (listener = fn) },
    onInstalled: event(),
    onStartup: event(),
    sendMessage(id, message, callback) {
      sent.push({ id, message });
      const { lastError, reply } = chromefile(id, message);
      runtime.lastError = lastError ? { message: lastError } : undefined;
      callback(reply);
      runtime.lastError = undefined;
    },
  };
  const store = { customSites };
  const accessLevels = [];
  const storage = {
    local: {
      get: async (key) => (store[key] === undefined ? {} : { [key]: structuredClone(store[key]) }),
      setAccessLevel: async (options) => accessLevels.push(options.accessLevel),
    },
    onChanged: event(),
  };
  const allowed = new Set(granted);
  const permissions = {
    contains: async ({ origins }) => origins.every((o) => allowed.has(o)),
    onAdded: event(),
    onRemoved: event(),
  };
  const scripts = new Map();
  const calls = [];
  const tick = () => new Promise((resolve) => setTimeout(resolve, 1));
  const scripting = {
    async getRegisteredContentScripts() {
      await tick();
      return [...scripts.values()].map((s) => structuredClone(s));
    },
    async registerContentScripts(list) {
      calls.push(["register", list.map((s) => s.id)]);
      await tick();
      for (const s of list) if (scripts.has(s.id)) throw new Error(`Duplicate script ID '${s.id}'`);
      for (const s of list) scripts.set(s.id, structuredClone(s));
    },
    async updateContentScripts(list) {
      calls.push(["update", list.map((s) => s.id)]);
      for (const s of list) scripts.set(s.id, { ...scripts.get(s.id), ...structuredClone(s) });
    },
    async unregisterContentScripts({ ids }) {
      calls.push(["unregister", ids]);
      for (const id of ids) scripts.delete(id);
    },
  };
  const warnings = [];
  const quiet = { ...console, warn: (...args) => warnings.push(args) };
  const sandbox = { chrome: { runtime, storage, permissions, scripting }, console: quiet, URL, URLSearchParams, crypto: globalThis.crypto, setTimeout };
  sandbox.globalThis = sandbox;
  sandbox.importScripts = (file) => vm.runInContext(fs.readFileSync(path.join(EXT, file), "utf8"), sandbox);
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(EXT, "background.js"), "utf8"), sandbox);
  const send = (msg, sender) =>
    new Promise((resolve) => {
      listener(msg, sender, resolve);
    });
  const sync = () => sandbox.syncCustomSites();
  const setSites = (sites) => {
    store.customSites = sites;
    storage.onChanged.fire({ customSites: { newValue: sites } }, "local");
  };
  return { sent, send, sync, scripts, calls, allowed, setSites, warnings, runtime, permissions, accessLevels };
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

const RULE = { id: "c-0123456789abcdef", name: "Status", match: "https://status.example.com/*", anchor: "h1" };
const customTab = (url) => ({ id: SELF, tab: { id: 4, url }, url });

test("relays a spawn from a user-defined site whose access is granted", async () => {
  const { sent, send } = load(() => ({ reply: { ok: true } }), { customSites: [RULE], granted: ["https://status.example.com/*"] });
  const reply = await send({ type: "claude.spawn", prompt: "p", mode: "wait" }, customTab("https://status.example.com/incidents/7"));
  assert.equal(reply.ok, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message.origin, "https://status.example.com");
});

test("refuses a user-defined site without granted access, over http, or with no rule", async () => {
  const ungranted = load(() => ({ reply: { ok: true } }), { customSites: [RULE] });
  assert.equal((await ungranted.send({ type: "claude.spawn", prompt: "p" }, customTab("https://status.example.com/"))).ok, false);
  assert.equal(ungranted.sent.length, 0);

  const granted = load(() => ({ reply: { ok: true } }), { customSites: [RULE], granted: ["https://status.example.com/*"] });
  for (const url of ["http://status.example.com/", "https://other.example.com/", "https://status.example.com.evil.io/"]) {
    assert.equal((await granted.send({ type: "claude.spawn", prompt: "p" }, customTab(url))).ok, false, url);
  }
  assert.equal(granted.sent.length, 0);

  const invalid = load(() => ({ reply: { ok: true } }), { customSites: [{ ...RULE, match: "http://status.example.com/*" }], granted: ["http://status.example.com/*"] });
  assert.equal((await invalid.send({ type: "claude.spawn", prompt: "p" }, customTab("http://status.example.com/"))).ok, false);
});

test("sync registers granted rules, updates changed ones and unregisters stale ones without duplicate ids", async () => {
  const other = { id: "c-00000000000000ff", name: "Other", match: "https://other.example.com/*" };
  const bg = load(() => ({ reply: { ok: true } }), { customSites: [RULE, other], granted: ["https://status.example.com/*"] });
  // Install, a permission grant and a storage change land together.
  bg.runtime.onInstalled.fire({ reason: "install" });
  bg.permissions.onAdded.fire({ origins: ["https://status.example.com/*"] });
  await Promise.all([bg.sync(), bg.sync()]);
  assert.deepEqual([...bg.scripts.keys()], ["custom-c-0123456789abcdef"]);
  const script = bg.scripts.get("custom-c-0123456789abcdef");
  assert.deepEqual(script.matches, ["https://status.example.com/*"]);
  assert.deepEqual(script.js, ["lib/core.js", "lib/ui.js", "lib/site.js", "sites/custom.js"]);
  assert.equal(script.runAt, "document_idle");
  assert.equal(script.persistAcrossSessions, true);

  // Granting the second site registers it; a changed match updates in place.
  bg.allowed.add("https://other.example.com/*");
  bg.setSites([{ ...RULE, match: "https://status.example.com/incidents/*" }, other]);
  await bg.sync();
  assert.deepEqual([...bg.scripts.keys()].sort(), ["custom-c-00000000000000ff", "custom-c-0123456789abcdef"]);
  assert.deepEqual(bg.scripts.get("custom-c-0123456789abcdef").matches, ["https://status.example.com/incidents/*"]);
  assert.ok(bg.calls.some(([kind, ids]) => kind === "update" && ids.includes("custom-c-0123456789abcdef")));

  // Deleting a rule or revoking access unregisters; other scripts stay.
  bg.scripts.set("unrelated", { id: "unrelated", matches: ["https://x.example/*"], js: [] });
  bg.allowed.delete("https://other.example.com/*");
  bg.setSites([]);
  await bg.sync();
  assert.deepEqual([...bg.scripts.keys()], ["unrelated"]);
  assert.deepEqual(bg.warnings, [], "no sync errors (such as a duplicate id)");
});

test("auto on a user-defined site follows the rule matching the page, enforced by the worker", async () => {
  const plan = { ...RULE, match: "https://status.example.com/plan/*" };
  const auto = { ...RULE, id: "c-00000000000000aa", match: "https://status.example.com/auto/*", allowAuto: true };
  const bg = load(() => ({ reply: { ok: true } }), { customSites: [plan, auto], granted: ["https://status.example.com/*"] });
  const work = { type: "claude.spawn", prompt: "p", mode: "work" };
  assert.deepEqual(JSON.parse(JSON.stringify(await bg.send(work, customTab("https://status.example.com/plan/1")))), { ok: false, error: "auto is off for this site" });
  assert.equal((await bg.send(work, customTab("https://status.example.com/auto/1"))).ok, true);
  // A path no rule matches (a single-page app moved on): plan still works, auto does not.
  assert.equal((await bg.send(work, customTab("https://status.example.com/other"))).ok, false);
  assert.equal((await bg.send({ ...work, mode: "wait" }, customTab("https://status.example.com/other"))).ok, true);
  assert.deepEqual(bg.sent.map((s) => s.message.permissionMode), ["auto", "plan"]);

  // Turning Auto off takes effect at once, with the old button still on the page.
  const single = load(() => ({ reply: { ok: true } }), { customSites: [{ ...RULE, allowAuto: true }], granted: ["https://status.example.com/*"] });
  assert.equal((await single.send(work, customTab("https://status.example.com/x"))).ok, true);
  single.setSites([{ ...RULE, allowAuto: false }]);
  assert.equal((await single.send(work, customTab("https://status.example.com/x"))).ok, false);
  // An ungranted auto rule allows nothing.
  const ungranted = load(() => ({ reply: { ok: true } }), { customSites: [{ ...RULE, allowAuto: true }] });
  assert.equal((await ungranted.send(work, customTab("https://status.example.com/x"))).ok, false);
});

test("hands content scripts only the granted rules matching their https page", async () => {
  const other = { id: "c-00000000000000ff", name: "Other", match: "https://status.example.com/other/*" };
  const ungranted = { id: "c-00000000000000ee", name: "Nope", match: "https://nope.example.com/*" };
  const bg = load(() => ({ reply: { ok: true } }), { customSites: [RULE, other, ungranted], granted: ["https://status.example.com/*"] });
  const ask = (sender) => bg.send({ type: "browser2agent.customRules" }, sender).then((r) => JSON.parse(JSON.stringify(r)));
  const reply = await ask(customTab("https://status.example.com/x"));
  assert.equal(reply.ok, true);
  assert.deepEqual(reply.rules.map((r) => r.id), [RULE.id]);
  assert.deepEqual((await ask(customTab("https://status.example.com/other/1"))).rules.map((r) => r.id), [RULE.id, other.id]);
  assert.deepEqual(await ask(customTab("https://nope.example.com/")), { ok: true, rules: [] });
  for (const sender of [
    customTab("http://status.example.com/x"),
    { ...customTab("https://status.example.com/x"), id: "someone-else" },
    { id: SELF, url: "https://status.example.com/x" },
  ]) assert.deepEqual(await ask(sender), { ok: false, rules: [] });
  assert.equal(bg.sent.length, 0, "never reaches chromefile");
});

test("locks local storage to the extension's own pages", () => {
  const bg = load(() => ({ reply: { ok: true } }));
  assert.deepEqual(bg.accessLevels, ["TRUSTED_CONTEXTS"]);
  bg.runtime.onInstalled.fire({ reason: "install" });
  assert.deepEqual(bg.accessLevels, ["TRUSTED_CONTEXTS", "TRUSTED_CONTEXTS"]);
});
