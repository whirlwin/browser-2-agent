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

Plan (⏸) opens a tab that shows you the item and then waits for you to say what to do.
Auto (⏵⏵) opens a tab that starts working on what the item asks right away, and still stops to ask before anything destructive or outward-facing.

Requirements: this extension does not start programs by itself. It hands each click to chromefile (https://github.com/whirlwin/chromefile), a separate open source Chrome extension with a native host that opens the terminal tab. Today that host supports macOS with iTerm2 and the Claude Code CLI. Without chromefile the buttons show a notice that points to it.

Privacy: the clicked item's text goes only to the chromefile extension on the same computer. Nothing is sent to any server by this extension, and it has no analytics.
```

## Privacy practices

- **Single purpose:** Add buttons to Teams, Outlook, Gmail and Jira pages that open a Claude Code terminal session about the clicked message or work item, through the locally installed chromefile extension.
- **Permissions:** none. The extension requests no permissions and no host permissions; it only declares content scripts for Teams, Outlook, Gmail and `*.atlassian.net` pages, which is where the buttons appear.
- **Remote code:** No, all code is in the package.
- **Data use:** "Personal communications" (the clicked message, email or work item key, only on click) and "Website content". Not sold, not used for anything unrelated to the single purpose, not used for creditworthiness. It is passed only to the chromefile extension on the same device.
- **Privacy policy URL:** https://github.com/whirlwin/browser-2-agent/blob/main/PRIVACY.md
