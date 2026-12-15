// Shows whether chromefile answers, through the service worker's ping, and
// links to the options page for user-defined sites.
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
