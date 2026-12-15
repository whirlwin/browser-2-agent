// Lists, adds, edits and deletes user-defined sites. A rule is stored only
// after Chrome grants access to its site; the service worker then registers
// its content script. Everything is built with textContent, no innerHTML.
const { customRule, customRules, customOrigin, originCovers } = globalThis.Browser2Agent;

const $ = (id) => document.getElementById(id);
const form = $("form");
const FIELDS = ["name", "match", "anchor", "position", "item"];
let rules = [];
let editing = null; // the rule being edited, or null when adding

// Read fresh before every change, so another options tab's edits are kept.
async function stored() {
  const { customSites } = await chrome.storage.local.get("customSites");
  return customRules(customSites);
}

async function load() {
  rules = await stored();
  await render();
}

async function render() {
  const shown = rules;
  const access = await Promise.all(shown.map((rule) => chrome.permissions.contains({ origins: [customOrigin(rule.match)] }).catch(() => false)));
  // Built in one go after the awaits, so two renders in flight cannot interleave.
  const list = $("rules");
  list.replaceChildren();
  $("empty").hidden = shown.length > 0;
  for (const [i, rule] of shown.entries()) {
    const origin = customOrigin(rule.match);
    const granted = access[i];
    const li = document.createElement("li");
    const what = document.createElement("div");
    what.className = "what";
    const name = document.createElement("b");
    name.textContent = rule.name;
    const match = document.createElement("div");
    match.className = "match";
    match.textContent = `${rule.match}  ·  ${rule.anchor ? `${rule.position} ${rule.anchor}` : "page corner"}  ·  ${rule.allowAuto ? "Plan and Auto" : "Plan only"}`;
    const status = document.createElement("div");
    status.className = granted ? "status" : "status missing";
    status.textContent = granted ? "Access allowed" : "Access not allowed: no buttons until you allow it";
    what.append(name, match, status);
    const buttons = document.createElement("div");
    buttons.className = "buttons";
    if (!granted) buttons.append(button("Allow access", () => allow(origin)));
    buttons.append(button("Edit", () => edit(rule)), button("Delete", () => remove(rule)));
    li.append(what, buttons);
    list.append(li);
  }
}

function button(text, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}

function showError(text) {
  $("error").textContent = text;
}

// Must run straight from a click: Chrome shows the prompt only during a user gesture.
function allow(origin) {
  chrome.permissions.request({ origins: [origin] }).then(render, (error) => showError(String(error?.message || error)));
}

function edit(rule) {
  editing = rule;
  for (const field of FIELDS) $(field).value = rule[field];
  $("allowAuto").checked = rule.allowAuto;
  $("form-title").textContent = `Edit ${rule.name}`;
  $("save").textContent = "Save";
  $("cancel").hidden = false;
  showError("");
  $("name").focus();
}

function reset() {
  editing = null;
  form.reset();
  $("form-title").textContent = "Add a site";
  $("save").textContent = "Add site";
  $("cancel").hidden = true;
  showError("");
}

// Gives up access to `origin` unless a remaining rule's site is still
// covered by it (a wildcard grant covers its domain and every subdomain).
async function release(origin, remaining) {
  if (remaining.some((rule) => originCovers(origin, customOrigin(rule.match)))) return;
  await chrome.permissions.remove({ origins: [origin] }).catch(() => false);
}

async function remove(rule) {
  rules = (await stored()).filter((r) => r.id !== rule.id);
  await chrome.storage.local.set({ customSites: rules });
  await release(customOrigin(rule.match), rules);
  if (editing?.id === rule.id) reset();
  await render();
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const raw = { id: editing?.id };
  for (const field of FIELDS) raw[field] = $(field).value;
  raw.allowAuto = $("allowAuto").checked;
  const checked = customRule(raw);
  if (!checked.ok) {
    showError(checked.error);
    return;
  }
  const rule = checked.rule;
  const origin = customOrigin(rule.match);
  const previous = editing;
  // No await before this call, or the click no longer counts as a user gesture.
  chrome.permissions.request({ origins: [origin] }).then(async (granted) => {
    if (!granted) {
      showError(`Chrome did not allow access to ${origin}, so the site was not saved.`);
      return;
    }
    const current = await stored();
    rules = current.some((r) => r.id === rule.id) ? current.map((r) => (r.id === rule.id ? rule : r)) : [...current, rule];
    await chrome.storage.local.set({ customSites: rules });
    if (previous && customOrigin(previous.match) !== origin) await release(customOrigin(previous.match), rules);
    reset();
    await render();
  }, (error) => showError(String(error?.message || error)));
});

$("cancel").addEventListener("click", reset);
load();
