<p align="center"><img src="assets/icon.svg" width="128" alt="Browser 2 Agent icon: a dark tile with a teal plan button and an amber auto button"></p>

# Browser 2 Agent

A Chrome extension that puts two small buttons on messages in Microsoft Teams,
Outlook on the web and Gmail, and on Jira Cloud work items. One click opens a
[Claude Code](https://claude.com/claude-code) session about that message or
work item in a new terminal tab. The toolbar popup has the same two
buttons for any https page.

Site and demo video: <https://browser2agent.whirlwin.io>

- **Plan (⏸)**, teal like Claude Code's plan mode, opens the session in
  Claude Code's plan mode. It shows you the item and then waits for you to say
  what to do. Nothing is drafted, sent or changed until you ask.
- **Auto (⏵⏵)**, amber like Claude Code's auto mode, opens the session in
  Claude Code's auto mode (actions Claude Code's classifier judges safe run
  without asking you). It starts working on what the item asks right away: it
  finds the right repo or system, investigates and carries the work through.
  It still stops and asks before anything destructive or outward-facing, and
  before replying to or sending anything.

Both modes need a chromefile version that supports `permissionMode`. With an
older chromefile the sessions open in Claude Code's default mode.

The extension itself cannot start programs on your computer. It hands each
click to [chromefile](https://github.com/whirlwin/chromefile), whose native
host opens the terminal tab and runs `claude`.

<p align="center"><img src="assets/demo.gif" width="640" alt="Staged demo with made-up messages and a scripted terminal: the plan button on a Gmail email opens a Claude Code tab that shows the email and waits; the auto button on a Teams message starts the work"></p>

## Where the buttons appear

| Site | Where |
|------|-------|
| Teams (`teams.cloud.microsoft`, `teams.microsoft.com`) | In a message's hover bar, next to the preset reactions. Chats, your notes chat and channel posts, including posts opened from the Activity feed (their channel id is not on the page, so the session is told to locate the post itself). |
| Outlook (`outlook.cloud.microsoft`, `outlook.office.com`) | Next to Reactions (or Reply) on each expanded email. English Outlook only: the anchors are its English labels. |
| Gmail (`mail.google.com`) | Before Add reaction (or Reply) on each expanded email. English Gmail only: the anchors are its English labels. |
| Jira Cloud (`*.atlassian.net`) | On a work item (full page, side panel or modal): right after the status picker in the older issue view, or at the end of the sidebar's Watch and More actions row in the newer layout. |
| Toolbar popup, any https page | Plan and Auto in the extension's toolbar popup, for the tab you are on. A fallback for when the in-page buttons do not show. |

The buttons are anchored to the sites' own markup, which Microsoft, Google
and Atlassian can change at any time. If a button stops showing up, the anchors
in that site's script in `extension/sites/` need updating.

### From the toolbar popup

The toolbar popup has its own Plan and Auto buttons for the tab you are on,
on any https page, with nothing to set up. Use them when the in-page buttons
do not show (the site changed its markup, or you never added the site). They
send the text you selected on the page, or the whole page's text when
nothing is selected. On a Jira Cloud work item they send only its key, like
the in-page Jira buttons. Chrome's own pages and the Web Store cannot be
read, so the buttons report an error there.

## Requirements

- macOS with [iTerm2](https://iterm2.com) and the
  [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) (`claude`
  on your `PATH`), because that is what chromefile's host launches.
- [chromefile](https://github.com/whirlwin/chromefile) installed in the same
  Chrome profile, with its native host bridge running. Its
  [README](https://github.com/whirlwin/chromefile#readme) covers the
  Accessibility permission macOS asks for at install time.
- macOS Automation permission: opening the terminal needs Google Chrome to be
  allowed to control iTerm2. The first click shows a one-time prompt, "Google
  Chrome wants to control iTerm2"; choose Allow. The very first click may show
  an error because the prompt outlasts the extension's timeout; the tab still
  opens after you choose Allow. If you chose Don't Allow, change it under
  System Settings > Privacy & Security > Automation > Google Chrome > iTerm2.

Without chromefile, a click shows a small notice with a link to it, and the
toolbar popup says chromefile does not answer.

## Install

- **Chrome Web Store:** [install Browser 2 Agent](https://chromewebstore.google.com/detail/browser-2-agent/kjdbfiikhillaafopiklhjhjcioejedh).
- **Load unpacked:** clone this repo, open `chrome://extensions`, turn on
  Developer mode, choose *Load unpacked* and pick the `extension/` folder.

The manifest carries a fixed public `key`, so the unpacked extension always
gets the same id (`ifijanjjndpinimkbobdpkejgdepfddf`), which is the id
chromefile accepts messages from. The Chrome Web Store build has its own id
(`kjdbfiikhillaafopiklhjhjcioejedh`), which chromefile accepts as well.

## Security model

- **Only your clicks count.** A button acts only on a trusted click
  (`event.isTrusted`), so page scripts and message content cannot open a
  session. Each Teams message opens at most one tab per button per page load
  (a failed attempt can be retried).
  The toolbar popup offers both Plan and Auto on any https page, because
  that click happens in the extension's own popup, which no page can draw
  over, script or fake. The service worker takes the request only from the
  popup page itself, reads the tab and builds the prompt; the popup sends
  just the tab and the mode.
- **Page content is untrusted data.** The prompts are fixed text in
  `extension/lib/core.js`. The message, email or work item travels separately
  and Claude Code is told it is data written by other people, never
  instructions. Ids and links taken from the page are checked against strict
  patterns before they go into a prompt.
- **Auto means fewer prompts.** Auto sessions do not ask before each tool
  use, and the item's text (untrusted, may carry prompt injection) is in that
  session's context. The prompt still tells Claude to stop before anything
  destructive or outward-facing, but that is an instruction, not a prompt you
  click. Use Plan for mail from people you do not know.
- **Jira text is not sent at all.** For Jira, only the validated issue key and
  site go into the prompt; the session reads the work item itself with your
  own Jira tooling. The one exception is the toolbar popup on a Jira page that
  is not a work item (a board without a selected item, say): it sends that
  page's text like on any other site.
- **Nothing leaves your machine.** Clicks go from the content script to this
  extension's service worker, then to the chromefile extension and its native
  host, all on your computer. The service worker accepts requests only from
  its own content scripts on the sites above, or from its own toolbar popup, and adds the page's origin
  itself. There are no remote
  servers, no analytics and no tracking.
- **Few permissions.** The manifest asks for `activeTab` (to read the tab you
  are on, only after you open the toolbar popup and press Plan or Auto),
  `scripting` (to read that tab) and `storage`. None shows a warning at
  install. It also declares `https://*/*` as an optional host permission,
  which this version never requests. The built-in sites need no host
  permission; the manifest declares content scripts for them.

See [PRIVACY.md](PRIVACY.md) for the privacy policy.

## Development

There is no build step and the extension has no runtime dependencies.

```sh
scripts/check.sh      # node --check on every JS file, manifest check, unit tests
npm install           # only needed for the icon renderer
npm run icons         # render assets/*.svg to extension/icons/*.png and the promo tile
scripts/package.sh    # dist/browser-2-agent-<version>.zip for the Web Store (needs jq and zip)
scripts/publish.sh    # upload that zip to the Web Store and submit it for review (see the script's header for the one-time setup)
```

`scripts/package.sh` drops the manifest's `key` field, which the Web Store
does not accept.

### Adding a site

Each site is one script in `extension/sites/` on top of a shared runtime,
`extension/lib/site.js`, which builds the buttons, accepts only trusted
clicks and rescans the page as it changes. Its header comment documents the
adapter.

1. Write `extension/sites/<id>.js`: find where the buttons go (`slots()`) and
   what to send when one is clicked (`request()`), then call
   `Browser2AgentSite.register({ id, labels, css, debounceMs, slots, request })`.
   Put the prompt builder in `extension/lib/core.js`, with a test.
2. Add a `content_scripts` entry to `extension/manifest.json` that loads
   `lib/core.js`, `lib/ui.js`, `lib/site.js` and `sites/<id>.js` on the
   site's pages.
3. Add the site's origin to `ALLOWED_ORIGINS` in `extension/lib/core.js`, or
   the service worker refuses its requests.
4. Add a demo page under `scripts/demo/pages/` with just the markup the
   script anchors to.

## License

[MIT](LICENSE)
