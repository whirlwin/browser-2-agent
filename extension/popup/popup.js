// Shows whether chromefile answers, through the service worker's ping, links
// to the options page for user-defined sites, and offers Plan and Auto for
// the current tab: a fallback for pages where no in-page button shows.
const status = document.getElementById("status");

document.getElementById("add-site").addEventListener("click", () => chrome.runtime.openOptionsPage());

chrome.runtime.sendMessage({ type: "browser2agent.ping" }).then(
  (reply) => show(reply?.ok === true),
  () => show(false),
);

function show(ok) {
  status.className = `status ${ok ? "ok" : "missing"}`;
  status.textContent = ok
    ? "chromefile answers: the buttons can open Claude Code tabs."
    : "chromefile does not answer. Install it and start its bridge, or the buttons cannot open Claude Code tabs.";
}

// Plan and Auto for the current tab. Opening the popup grants activeTab, so
// the tab's url is visible here; the worker checks it again and builds the
// request itself, so this sends only the tab id and the mode.
const pageStatus = document.getElementById("page-status");
const pageButtons = { wait: document.getElementById("page-wait"), work: document.getElementById("page-work") };

function pageShow(kind, text) {
  pageStatus.className = `status ${kind}`;
  pageStatus.textContent = text;
}

function pageEnable(on) {
  for (const button of Object.values(pageButtons)) button.disabled = !on;
}

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

pageEnable(false);
currentTab().then((tab) => {
  if (tab?.id === undefined || !String(tab.url || "").startsWith("https://")) {
    pageShow("missing", "Works on https pages only.");
    return;
  }
  pageEnable(true);
  for (const [mode, button] of Object.entries(pageButtons)) {
    button.addEventListener("click", async () => {
      pageEnable(false);
      pageShow("", "Opening Claude Code…");
      let reply;
      try {
        reply = await chrome.runtime.sendMessage({ type: "browser2agent.pageSpawn", tabId: tab.id, mode });
      } catch (error) {
        reply = { ok: false, error: String(error?.message || error) };
      }
      if (reply?.ok) {
        pageShow("ok", "Opened a Claude Code tab.");
        setTimeout(() => window.close(), 800);
        return;
      }
      const error = reply?.error === "chromefile-missing" ? "chromefile does not answer." : reply?.error || "Something went wrong.";
      pageShow("missing", error);
      pageEnable(true);
    });
  }
}, () => pageShow("missing", "Works on https pages only."));
