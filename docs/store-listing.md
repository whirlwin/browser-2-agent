# Chrome Web Store listing

Text and answers for the Chrome Web Store developer dashboard, kept here so
the listing can be updated from the repo.

## Store listing

- **Name:** Browser 2 Agent
- **Summary (132 characters max):** Plan (⏸) and auto (⏵⏵) buttons on Teams, Outlook, Gmail and Jira that open a Claude Code tab about the item. Needs chromefile.
- **Category:** Developer Tools
- **Language:** English
- **Icon:** `extension/icons/icon-128.png`
- **Screenshot:** `assets/screenshot-1280x800.png`
- **Small promo tile:** `assets/promo-440x280.png`
- **Homepage URL:** https://github.com/whirlwin/browser-2-agent
- **Support URL:** https://github.com/whirlwin/browser-2-agent/issues

**Description:**

```
Browser 2 Agent puts two small buttons on messages in Microsoft Teams, Outlook on the web and Gmail, and on Jira Cloud work items. One click opens a Claude Code session about that message or work item in a new terminal tab.

You can add the buttons to other https sites in the options page. Chrome asks you for access to each one, and such sites get only the plan button unless you turn on auto for that site.

The toolbar popup has plan and auto buttons too, for the tab you are on: a fallback on any https page when the in-page buttons do not show. They send the selected text, or the whole page.

Plan (⏸) opens the session in Claude Code's plan mode: it shows you the item and then waits for you to say what to do.
Auto (⏵⏵) opens the session in Claude Code's auto mode: it starts working on what the item asks right away, without asking before each action Claude Code judges safe, and is told to stop and ask before anything destructive or outward-facing. Use plan for mail from people you do not know.

Requirements: this extension does not start programs by itself. It hands each click to chromefile (https://github.com/whirlwin/chromefile), a separate open source Chrome extension with a native host that opens the terminal tab. Today that host supports macOS with iTerm2 and the Claude Code CLI; macOS asks once to let Google Chrome control iTerm2. The plan and auto modes need a chromefile version that supports them; an older one opens the default mode. Without chromefile the buttons show a notice that points to it.

Privacy: the clicked item's text goes only to the chromefile extension on the same computer. Nothing is sent to any server by this extension, and it has no analytics.
```

## Privacy practices

- **Single purpose:** Add buttons to Teams, Outlook, Gmail and Jira pages, to other https sites the user adds, and to the toolbar popup for the current tab, that open a Claude Code terminal session about the clicked message, work item or page, through the locally installed chromefile extension.
- **Permissions:** `storage`, `scripting` and `activeTab`, plus `https://*/*` as an optional host permission requested one site at a time. The built-in sites (Teams, Outlook, Gmail and `*.atlassian.net`) are declared content scripts and need no host permission.
  - **storage justification:** keeps the list of sites the user added in the options page (name, address pattern, CSS selectors), in local extension storage only.
  - **scripting justification:** registers the button script on the sites the user added, with `chrome.scripting.registerContentScripts`, only for sites the user granted access to; and, after the user presses plan or auto in the toolbar popup, reads the current tab's title, address and selected text (or page text) with `chrome.scripting.executeScript`.
  - **activeTab justification:** the toolbar popup's plan and auto buttons act on the tab the user is looking at. activeTab grants access to that one tab only after the user opens the popup on it, so the extension needs no standing access to all sites. The tab is read only when the user then presses a button.
  - **Host permission justification (optional `https://*/*`):** nothing is granted at install. When the user adds a site in the options page, the extension asks Chrome for access to that one site (`https://<that host>/*`), so the buttons can appear there. Deleting the site gives the access back, unless another added site still needs it.
- **Remote code:** No, all code is in the package.
- **Data use:** "Personal communications" (the clicked message, email or work item key, only on click) and "Website content". Not sold, not used for anything unrelated to the single purpose, not used for creditworthiness. It is passed only to the chromefile extension on the same device.
- **Privacy policy URL:** https://github.com/whirlwin/browser-2-agent/blob/main/PRIVACY.md
