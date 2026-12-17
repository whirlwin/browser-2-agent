# Privacy policy

Browser 2 Agent is a Chrome extension that adds a plan (⏸) and an auto
(⏵⏵) button to messages in Microsoft Teams, Outlook on the web and Gmail, and
to Jira Cloud work items. This policy describes what it does with your data.

## What it reads

The extension reads page content only when you click one of its buttons, and
only for the item you clicked:

- **Teams:** the chat or channel name, and the author, time and text of the
  message you clicked plus up to ten earlier messages shown on screen, for
  context.
- **Outlook:** the subject, sender, recipients, date and body of the email you
  clicked, and the address of the Outlook page.
- **Gmail:** the subject, sender, recipients, date and body of the email you
  clicked, the thread's id and the account number in the Gmail page address.
- **Jira:** the work item's key and summary, and the address of the Jira site.
- **Toolbar popup:** when you press Plan or Auto in the extension's toolbar
  popup, the tab you are on: its title, address, and the text you selected
  (or the whole page's text when nothing is selected). On a Jira work item,
  only its key, summary and site address. Nothing is read when you only open
  the popup.

Before a click, the extension only looks at the page's structure to decide
where to place its buttons. It does not read or keep message content.

## Where it goes

On a click, the extension passes that content to the
[chromefile](https://github.com/whirlwin/chromefile) extension installed in the
same browser, which passes it to chromefile's native host on the same
computer. The host opens a Claude Code session in a terminal tab with it.

Browser 2 Agent itself sends nothing to any remote server. What happens inside
the Claude Code session you open is governed by Claude Code and your own
settings for it, not by this extension.

## What it stores

Nothing. Browser 2 Agent keeps no data, cookies or settings. chromefile's
native host may keep local session files on your computer for the sessions it
opens; see chromefile's documentation.

## What it does not do

- No analytics, telemetry, tracking or advertising.
- No selling, sharing or transfer of your data to anyone.
- No use of your data for any purpose other than opening the session you
  clicked for.

## Permissions

The extension runs content scripts on Teams, Outlook on the web, Gmail
(`mail.google.com`) and Jira Cloud (`*.atlassian.net`) pages without any host
permission. It asks for three Chrome permissions:

- `storage`, to keep the sites you add yourself in the options page (name,
  address pattern and selectors). They stay in Chrome's local extension storage
  on your computer.
- `scripting`, to run its button script on those sites, and to read the tab
  you are on when you press Plan or Auto in the toolbar popup.
- `activeTab`, which gives access to the tab you are on only after you open
  the toolbar popup on it, and only until that tab navigates away. The
  extension reads that tab only when you then press Plan or Auto.

Access to a site you add is an optional host permission (`https://*/*` is the
most it can ever ask for). Chrome asks you for each site when you add it, and
the extension gives the access back when you delete the site, unless another
site you added still needs it. On those sites,
as on the built-in ones, page text is read only when you click a button: the
selection is read as you press the button, and the part of the page the rule
names (or the whole page) once the click completes. The rules are kept
from the pages themselves: only the extension's own pages and service worker
can read them, and each page's button script gets only the rules that match
it.

## Contact

Questions or concerns: open an issue at
https://github.com/whirlwin/browser-2-agent/issues.
