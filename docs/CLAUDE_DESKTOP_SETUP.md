# Asking Claude: setting up Claude Desktop

Desktop Wizard doesn't chat with Claude itself. When you ask a question in the text box beside her,
it opens a new chat in the **Claude Desktop** app with the question typed in, and sends it there
(with any screenshots pasted in). The chat happens in your own Claude account, so it counts against
your own plan's usage, like everything else you do in Claude.

A PC needs two things:

1. **Claude Desktop** installed.
2. Someone **signed in to Claude Desktop** (any Claude account, free or paid).

Nothing has to be set up in Desktop Wizard for this.

## How it works

```
 Desktop Wizard ── claude://claude.ai/new?q=<question> ──▶ Claude Desktop: a new chat with
                ── screenshots → clipboard (one image)       the question filled in
                ── once Claude's box shows the question:
                   Ctrl+V (screenshot), then Enter ───────▶ sent; Claude answers
```

- The link is Claude Desktop's documented way for other apps to open it
  ([Open Claude Desktop with a link](https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link)).
  It fills in the question but doesn't send it, so the person can check it first. Claude Desktop
  shows its own caution notice above any question that arrives by link (links can also come from
  web pages); it's expected, and the question is still the person's own.
- A link can't carry pictures, so attached screenshots are copied to the clipboard (several are
  stacked into one image) and a Windows notification says to press **Ctrl+V** in Claude.
- The link only fills the question in, so Desktop Wizard then presses the keys itself: Ctrl+V for
  a screenshot, then Enter. A hidden Windows PowerShell helper uses Windows UI Automation (the
  accessibility interface) to check that the focused text box belongs to Claude Desktop and
  already shows the question; it presses nothing otherwise, so keys never land in another app.
  If it can't within 20 seconds, a notification says what's left (paste, or press Enter). Each
  person can turn this off in Settings (**Send in Claude automatically**) and send it themselves.
- Claude Desktop cuts a question in a link off at about 14,000 characters, so Desktop Wizard
  refuses anything over 12,000 and says so.
- Desktop Wizard stores no Claude sign-in and sends nothing to Anthropic itself.

## Install Claude Desktop

Download it from [claude.com/download](https://claude.com/download) (or the Microsoft Store) and
sign in.

When it isn't installed, Desktop Wizard says so as soon as its panel opens ("Claude Desktop isn't
installed on this PC…"), with a **Download** button, and won't try to open it.

## For organisations

If Desktop Wizard is used across a company's PCs:

- **Installing it everywhere:** deploy Claude Desktop's MSIX package machine-wide with
  `Add-AppxProvisionedPackage` through your device management. Anthropic's guide:
  [Deploy Claude Desktop for Windows](https://support.claude.com/en/articles/12622703-deploy-claude-desktop-for-windows).
- **Keeping questions in the company account:** set the `forceLoginOrgUUID` policy, so Claude
  Desktop can only be signed in to your claude.ai organization, and a question can never end up in
  someone's personal account. It's a `REG_SZ` value under `HKLM\SOFTWARE\Policies\Claude`, set to
  the claude.ai organization ID. See
  [Enterprise configuration for Claude Desktop](https://support.claude.com/en/articles/12622667-enterprise-configuration-for-claude-desktop).
- **Usage limits:** nothing to set in Desktop Wizard. Its questions are ordinary Claude chats, so
  the organization, group and individual limits in claude.ai apply, and usage shows under each
  person's name in claude.ai's usage analytics, as Chat.
- **Company context:** claude.ai's **Organization instructions** (Owners: Organization settings →
  Organization and access) reach every chat, these included: see
  [Set organization instructions](https://support.claude.com/en/articles/14546867-set-organization-instructions).

## Checking it works

1. Click her, type `Hello` and press Enter. Claude Desktop comes to the front with a new
   chat, `Hello` is sent within a few seconds, and Claude answers.
2. Take a screenshot with the camera icon, click **Attach screenshot**, type a question
   and press Enter. Claude opens, the screenshot is pasted under the question, and it's sent.
   (With **Send in Claude automatically** off: a notification says the screenshot was copied;
   press Ctrl+V in Claude, then Enter.)

## Troubleshooting

- **"Claude Desktop isn't installed on this PC":** install it (above). Installing it for one
  Windows user doesn't install it for the others on the same PC.
- **Claude opens but the question isn't filled in:** update Claude Desktop (versions before
  1.20186.0, July 2026, ignored a link that started the app), or check it's signed in; then ask
  again.
- **The question is filled in but not sent** (a notification says "Press Enter in Claude to send
  it"): Claude didn't come to the front, or the person clicked somewhere else in the meantime.
  The log says why ("Sending in Claude Desktop stopped: …"). If it never sends on any PC,
  check PowerShell isn't blocked for users (Constrained Language Mode or AppLocker rules stop
  the helper); everything else still works, you just press Enter yourself.
- **Nothing happens, or "Couldn't open Claude Desktop":** the reason is in
  `%APPDATA%\Desktop Wizard\logs\desktop-wizard.log` ("Opening Claude Desktop failed").
- **Ctrl+V adds nothing, or something else:** something was copied after the question was sent.
  Attach the screenshot again and ask again, or drag the file from `Pictures\Desktop Wizard` into
  Claude.
- **The chat went to a personal account (in a company):** set `forceLoginOrgUUID` (above).
