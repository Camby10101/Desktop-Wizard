# Desktop Wizard: Plan & Tech Stack

> **History.** This is the plan the app was built from, for the Morse Micro edition (JumpCloud
> sign-in, the JumpCloud apps list, Jira, the IT service desk, the built-in chat). That edition is
> kept on the `morse-micro` branch. The edition on `main` is for anyone: Google sign-in, a
> read-only Gmail page and Google's apps take the place of the Morse Micro parts, and the
> character, spells and screen saver are as described here. See the
> [README](../README.md) for what's in it now.

Status: **Milestones 0 (Foundation), 1 (Chat with Claude), 2.1 (bubble fixes), 3 (JumpCloud
sign-in), 4 (logos, favourites, service desk, light/dark, the bubble-click fix) and 5 (the
app-opening spinner; Jira and the service desk), its fixes 5.1 and 5.2 (the bubble kept in front;
Check for updates), and features 3.1 (questions open in Claude Desktop) and 3.2 (Apps list,
Uninstall, fixes) complete**. Version 1.0.0 is the first release (§7h). Version 2.0.0 is on
`main` (the `character` branch, merged): the bubble as an animated character, in a choice of
sizes, with a Spells menu (Clones, Starfall, Teleport, Explosion) in place of Bounce, and the app's
new name, Desktop Wizard: it was Desktop Assist up to 1.0.0 (§7i). Version 2.1.0 adds six more
spells: Butterflies, Fireworks, Blizzard, Thunderstorm, Phoenix and Vortex (§7i). Version 2.2.0 is
on branch `2.2.0`, with a screen saver, Stand still and No idle animations in Settings, and Jira
notifications that stay new until opened (§7i). Last updated 2026-11-17.

A Windows desktop assistant that runs in the background, shows a small circular company logo
in the bottom-right corner of the screen, and opens a panel when clicked. It's built for Morse
Micro first, with branding kept in config so another business can use it later. Claude chat
(M1) and JumpCloud sign-in (M3) build on top of the foundation laid in M0. Since 3.1, Morse
Micro's questions open in the Claude Desktop app instead, so they use each person's own Claude
account and usage limit (§7e); the built-in chat stays available as a tenant setting.

---

## 1. What the user sees (Milestone 0)

```
                                       ┌─────┐
                                       │  ⏻  │  Close (quit)
                                       ├─────┤
                                       │  ↯  │  Bounce
            ┌──────────────────────┐   ├─────┤
            │ Start with Windows ✓ │ ← │  ⚙  │  Settings
            │ Open screenshots…    │   ├─────┤
            │ Clear text box       │   │  📷 │  Screenshot
            └──────────────────────┘   └─────┘
  ┌────────────────────────────────┐
  │ ┌──────┐                       │
  │ │ ▓▓▓▓ │ Screenshot 14:03   ×  │  ← attached screenshot chips
  │ └──────┘                       │
  │ ▲ text grows upward…           │
  │                                │
  │ [📎 Attach latest]     Saved ✓ │   ┌───────┐
  └────────────────────────────────┘   │  (M)  │  ← logo bubble, always on top
                                       └───────┘
══════════════════════════════════════════════════  Windows taskbar
```

- **Collapsed**: a 56px circular logo, always on top, 16px in from the bottom-right corner of the
  primary display's work area (above the taskbar). It has no taskbar button and doesn't appear in
  Alt+Tab. The tray icon has Open and Quit.
- **Click the bubble** to expand. (Shown here in its default bottom-right corner; since M1 it can
  be dragged to any corner, and everything mirrors to open toward the middle of the screen.)
  The text box opens to its **left**, aligned to its bottom edge,
  and **grows upward** as you type. Action icons stack **above** the bubble.
- **Collapse** by clicking the bubble again, pressing Esc, or clicking anywhere else.
- On trial since 6: the bubble is an animated character standing on the taskbar near a bottom
  corner instead of the logo in a corner, and the Bounce icon has given way to Spells; light or
  dark mode and her size are in Settings (§7i).
- Only one copy runs at a time. Launching it again just opens the panel.

## 2. Important: which "Claude" this connects to (from M1)

There are two separate Claude products, and a custom app can only use one of them:

**claude.ai (the chat app, Enterprise/Team seats)**

- SSO via JumpCloud: Yes, for the claude.ai website and desktop app
- Usable from a custom app: **No.** There is no public API to drive a user's claude.ai account, and Anthropic does not allow third-party apps to use claude.ai logins without approval.
- Billing: Per-seat subscription

**Claude API (Claude Console / Platform)**

- SSO via JumpCloud: Yes, through _our_ app's sign-in (see §5)
- Usable from a custom app: **Yes.** This is what it's for.
- Billing: Per token, usually separate from seats

**M1–M3: the built-in chat uses the Claude API.** The user's "own Claude" means their JumpCloud
identity is checked every time the app gets Claude access (see §5). Their claude.ai chat history
and projects are **not** available to the app, and all usage is billed to one Console account.

**3.1: questions open in Claude Desktop.** Morse Micro gives each person a usage limit in
claude.ai (through their group), and wanted Desktop Wizard to use that limit. Only Anthropic's
own apps draw on it, so Desktop Wizard now hands each question to the **Claude Desktop** app
with its documented `claude://` link (§7e). The conversation then happens in the person's own
claude.ai account, with their history, projects and organization instructions, and counts
against their own limit. The tenant setting `chatApp` picks `claude-desktop` or `built-in`.

## 3. Tech stack

- **Language:** **TypeScript 6**. TS 7 (the native compiler) isn't supported by typescript-eslint yet
- **Desktop shell:** **Electron 44**. Transparent, frameless, always-on-top windows; tray; login items; `desktopCapturer`
- **Build / dev:** **electron-vite 5** + **Vite 7**. Hot-reload dev loop. electron-vite 5 doesn't support Vite 8 yet
- **Packaging:** **electron-builder**. NSIS installer, not yet code-signed. Electron's fuses set in the `.exe`; updates from GitHub releases, signed with a release key kept off GitHub (5.2)
- **UI:** **React 19** + **Tailwind CSS 4** + **lucide-react** icons. Light or dark mode (its own setting since M4, dark by default; it followed Windows before)
- **Validation:** **zod 4**. Every IPC payload, saved file and tenant config is checked at runtime
- **Tests:** **Vitest**. Pure logic (layout, the character's wandering, clones and spells, autosave, screenshot files, tenant config)
- **Quality:** ESLint 10 + typescript-eslint + Prettier
- **Repo:** npm workspaces (`apps/*`). `apps/gateway` and `packages/shared` are added when the backend arrives
- **_M1:_ Claude:** `@anthropic-ai/sdk`, streaming Messages API, `claude-opus-5-5`. Effort set explicitly; server-side refusal fallbacks; prompt caching
- **_M1:_ rendering:** react-markdown + remark-gfm + Shiki
- **_M3:_ sign-in:** openid-client 6 (JumpCloud OIDC, PKCE) + Electron `safeStorage`. Refresh token encrypted with Windows DPAPI
- **_M3:_ Claude access:** Anthropic SDK `oidcFederationProvider` (Workload Identity Federation). Swaps the JumpCloud ID token for a short-lived Claude token; no API key
- **_3.2:_ Apps list:** JumpCloud's MCP Server for Users through the official MCP SDK (`@modelcontextprotocol/sdk`: Streamable HTTP client, OAuth with PKCE and dynamic client registration)
- **_3.1:_ Claude Desktop:** its documented `claude://claude.ai/new?q=` link (`shell.openExternal`), Electron 44's async clipboard (`clipboard.write` with a `ClipboardItem`; `writeImage` is gone) for screenshots, and a Windows notification
- **_Later:_ gateway:** Hono + jose, in a container. Optional, for per-user audit and quotas (§4)

Considered and rejected: **Tauri**, which has no official Anthropic SDK, needs a Rust toolchain,
and has rougher transparent-window behaviour on WebView2. **.NET WinUI** is Windows-only.

## 4. Architecture

### Desktop app (M0)

```
┌─────────────────────────── Main process (Node) ───────────────────────────┐
│ BubbleController: mode state machine                                       │
│   collapsed ⇄ expanded, dragging → returning → collapsed, capturing         │
│ Bubble window (her size; moves when she is dragged, walks or falls)         │
│ Panel window  (fixed size, shown/hidden; transparent areas click-through)   │
│ NotesStore (autosave) · ScreenshotService · Settings · Tray · IPC (zod)     │
└──────────────▲───────────────────────────────────────────▲────────────────┘
               │ typed contextBridge API                   │
     ┌─────────┴─────────┐                      ┌──────────┴───────────┐
     │ Renderer: bubble  │                      │ Renderer: panel      │
     │ (logo, click)     │                      │ (actions, settings,  │
     └───────────────────┘                      │  text box, chips)    │
                                                └──────────────────────┘
```

- **Two windows, one renderer bundle** (`?view=bubble` / `?view=panel`; on the `character` branch
  also `?view=clones`, `?view=vision` and `?view=spell`, click-through windows for her clones, one
  of the character's habits and her spells' effects, §7i). The bubble window is
  tiny, can't take focus and never resizes when the panel opens. That means no flicker on
  open/close and nothing large moving during a drag or a walk. The panel window has a fixed size and its empty areas pass clicks through
  to whatever is underneath (`setIgnoreMouseEvents` with forwarding, toggled whenever the pointer
  is over real UI, and reset each time the panel is shown). The bubble window is never
  click-through: relying on mouse forwarding there let clicks occasionally fall through it.
- The **main process owns all state** (mode, notes, settings). Renderers display it and send
  intents. Neither renderer can reach Node or the filesystem directly.
- **Hardening:** `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP, navigation and
  `window.open` blocked. Every file path from a renderer is checked to be inside the screenshots
  folder before it's opened.

### Claude access (M3): direct, no server

Two designs were considered:

- **Option A: Gateway.** The desktop sends a JumpCloud token to a small Morse-hosted service,
  which checks it and calls Claude. Allows per-user usage, quotas and an audit log, but needs
  hosting.
- **Option B: Direct (built in M3).** The desktop swaps the user's JumpCloud ID token for a
  short-lived Claude API token using Anthropic's **Workload Identity Federation** (WIF), then
  calls Claude itself. No server to run and no API key anywhere. Anthropic checks the ID token
  against a federation rule (issuer, audience, an email condition) on every swap. The trade-off:
  at Anthropic, all usage shows as one service account, so per-user reporting would need the
  gateway.

```
 Desktop Wizard ── 1. sign in (browser, PKCE) ──────────▶ JumpCloud
                ◀─ refresh token (saved, DPAPI) + ID token
                ── 2. POST /v1/oauth/token (ID token) ──▶ Anthropic: the federation
                ◀─ Claude access token (short-lived)        rule checks the ID token
                ── 3. /v1/messages, Bearer token ───────▶ Claude
```

The desktop talks to a `ChatBackend` interface, so a gateway can still be added later.

### Claude Desktop (3.1): no Claude access in the app at all

```
 Desktop Wizard ── claude://claude.ai/new?q=<question> ──▶ Claude Desktop, signed in to the
                ── screenshots → clipboard (one image)       person's own claude.ai account:
                ── notification: "press Ctrl+V"               their usage, their limit
```

`start()` builds one of two things from the tenant's `chatApp`: the built-in chat (sign-in,
backend, chat session) or a `ClaudeDesktop`. Only the IPC handlers for the one in use are
registered. With Claude Desktop, `AppState.auth` is null and the panel shows only the text box.

## 5. Sign-in design (M3): "log in once, stay logged in"

1. OIDC **Authorization Code + PKCE** as a JumpCloud _public client_ ("Public (None PKCE)"), so
   there's no client secret in the app. It uses the **system browser** and a **loopback redirect**
   (RFC 8252): the app listens on `http://127.0.0.1:47621/callback` only while a sign-in is in
   progress. The PC is usually already signed in to JumpCloud in the browser, so this is
   near-instant. State and nonce are checked, and openid-client validates the ID token.
2. The **refresh token** (`offline_access`) is saved encrypted with `safeStorage` (Windows DPAPI)
   in `%APPDATA%\Desktop Wizard\jumpcloud-session.bin`. Nothing else is saved. At every start the
   app renews it silently. JumpCloud may hand back a new refresh token each time; the newest is
   saved.
3. **Claude access.** Anthropic accepts each ID token only once (its `jti` is single-use), so
   every swap uses a new one: the unused ID token from signing in or starting up first, then one
   from a refresh. Refreshes run one at a time, so a refresh token is never used twice. The
   Anthropic SDK keeps the Claude token, gets a new one shortly before it expires, and retries once
   if Anthropic rejects it. No token ever reaches the UI.
4. If JumpCloud refuses the saved sign-in (expired, revoked, user removed), the panel shows
   _Sign in with JumpCloud_ with an explanation. The conversation is kept, so Retry works after
   signing back in. If JumpCloud can't be reached, the sign-in is kept and a banner offers Retry.
   **Log out** in Settings revokes the refresh token with JumpCloud, deletes the saved file and
   clears the chat.

## 6. Repo layout

```
Desktop-Assist/
├─ package.json                 npm workspaces root (scripts delegate to apps/desktop)
├─ apps/desktop/
│  ├─ electron.vite.config.ts   TENANT=<id> picks tenants/<id> at build time
│  ├─ electron-builder.yml
│  ├─ src/main/                 index (lifecycle), bubble/ (windows, layout, clones, vision,
│  │                            spell effects, controller),
│  │                            claudeDesktop + sendInClaude (3.1), apps/ (3.2), auth/
│  │                            (JumpCloud sign-in), claude/ (chat), storage/, actions, notes/,
│  │                            screenshots/, settings, tray, uninstall, ipc
│  ├─ src/preload/              typed contextBridge API (window.assist)
│  ├─ src/renderer/             React views: BubbleView, ClonesView, VisionView, SpellView,
│  │                            PanelView (+ components)
│  ├─ src/shared/               IPC contract, action registry, spells, UI geometry constants,
│  │                            types
│  └─ tests/                    Vitest unit tests
├─ tenants/morse-micro/         tenant.json (names, colours, actions, chatApp, portal, sign-in
│                                IDs) + logo.png
└─ docs/                        PLAN.md, CLAUDE_DESKTOP_SETUP.md, APPS_SETUP.md and
                                 JUMPCLOUD_SETUP.md (for IT),
                                 code-guide/ (CODE_GUIDE.md and the walkthrough pages),
                                 CODE_GUIDE.pdf
```

## 7. Milestone 0 spec

- **Bubble & shell**: As in §1. Re-anchors when the resolution, taskbar or monitors change. Tray icon with Open and Quit. Single instance.
- **Action icons**: Built from the action registry, stacking upward from the bubble: **Screenshot, Settings, Bounce, Close**. Order and visibility come from `tenant.json`.
- **Settings**: A menu next to the gear. **Start with Windows** is a toggle, turned on by default the first time an installed build runs. It's disabled in dev builds. **Open screenshots folder** opens Explorer. **Clear text box** asks you to click again to confirm, then clears the text and chips (the image files are kept). The app version is shown at the bottom.
- **Close**: Quits immediately with no confirmation. It's the icon furthest from the bubble so it's hard to hit by accident. Pending text is saved first. Auto-start brings the app back at next login.
- **Text box**: A multi-line box. **Autosaves** about 0.5 s after you stop typing, and also when it closes and when the app quits. It's restored after a restart and shows a "Saved" indicator. Saved to `%APPDATA%\Desktop Wizard\notes.json` with atomic writes. A corrupt file is backed up and replaced with an empty one. No Claude connection yet.
- **Screenshot**: An action icon. It hides Desktop Wizard's own windows, captures **the screen the bubble is on** at full resolution, saves `Pictures\Desktop Wizard\Screenshot YYYY-MM-DD HHMMSS.png`, reopens the panel and shows a "Screenshot saved" toast. Files are never deleted automatically.
- **Attach latest**: A 📎 button in the text box. It adds the most recent screenshot as a **thumbnail chip** (no duplicates). Click the chip to open it full size, × to remove it. Chips are saved with the text. A chip whose file was deleted shows as missing.
- **Bounce**: _Removed on the `character` branch, where her spells take its place (§7i)._ An action icon. The panel collapses and the bubble moves at a constant speed, bouncing off the edges of the work area. **Clicking the bubble stops it and it glides back to the corner.**

**Extension points built in M0 (so later features are small additions):**

1. **Action registry.** Each icon is one entry (`id, label, icon, kind: popover | command`) plus a
   main-process handler.
2. **The bubble's position is state, not a constant.** Pure layout and physics functions handle
   it, and a mode-aware click (`collapsed → expand`, `bouncing → stop + glide home`).
3. **Attachments are part of the saved text box.** In M1 the text box becomes the chat input and
   the chips are sent to Claude as image blocks.

## 7b. Milestone 1 spec: Chat with Claude

- **API key**: _Replaced by JumpCloud sign-in in M3, which also deletes the saved key file._ Used the user's own Claude API key. **Every time the app starts it tests the saved key** (a free call that fetches the model's details). If there's no key, or Anthropic rejects it, the chat box asks for one before anything else. A new key is checked with Anthropic first and saved only if it works, encrypted with Windows DPAPI (`%APPDATA%\Desktop Wizard\claude-api-key.bin`). It never reaches the UI. If Anthropic can't be reached at startup, the key is kept, chat stays available, and a banner offers Retry. A key revoked mid-conversation brings the key form back with an explanation. Settings → Change API key also offers Forget saved key.
- **Chat**: The text box becomes the chat input. Enter sends; Shift+Enter adds a line. Replies stream in as Markdown with highlighted code; links open in the browser. "Thinking…" shows until text arrives. Stop cancels a reply and keeps what arrived. Each reply has Copy. The card grows upward to 520px, then scrolls.
- **Screenshots**: Attached screenshots are sent with the next message, scaled to at most 1568px and JPEG-encoded, and shown as thumbnails on the sent message.
- **Errors**: Plain-English messages for offline, busy, rate limits, no credit, a declined request, and a reply cut off at the length limit. Temporary errors get Retry.
- **Settings**: Response style: Fast (default) / Balanced / Thorough (the API's `effort`). New conversation replaces Clear text box.
- **Request shape**: `claude-opus-5-5`, streaming, adaptive thinking (always on), effort as chosen, server-side refusal fallback (`fallbacks: "default"`), prompt caching, a fixed system prompt plus the tenant's `systemPrompt`. History is append-only, with every reply's content (including thinking) sent back unchanged. A tool-use loop is in place, with no tools registered yet.
- **History**: Kept for the current session; New conversation or quitting clears it. The unsent draft still survives restarts.
- **Drag & snap**: Drag the bubble anywhere, including onto another monitor. On release it glides to the nearest corner of the display it was dropped on. A short press is still a click. The panel mirrors itself so it always opens toward the middle of the screen: in a left corner the chat opens to the right, and in a top corner the icons drop below the bubble and the chat grows downward. The corner and display are remembered across restarts. If that display is unplugged, the bubble moves to the same corner of the main display. Bounce starts from, stays on, and returns to the bubble's current display and corner.

Tested with unit tests (128) and end-to-end runs of the real app: against a local mock of the
Claude API (38 checks), so no real key was needed, and dragging to each corner and onto a second
monitor at different scaling (21 checks).

## 7c. Milestone 2.1: Bubble fixes

- **Clicks no longer fall through the bubble**: Clicking the bubble could do nothing, because the click went to the window behind it (found after taking a screenshot and opening the screenshots folder, but it could happen at any time: about 1 hover in 6). The bubble window is no longer click-through at all. The panel keeps click-through for its empty areas, ignores the stale "mouse left" message that caused the problem, and resets click-through from the real pointer position each time it opens.
- **Bubble borders and purple accent**: A 2px white border is always around the bubble. While the panel is open, a 2px purple border sits outside the white one. The tenant accent colour is now purple (`#9333EA`), so every former blue highlight matches: your messages, Send, links, switches, the response-style selector, the key form, the active gear, the tray icon, text selection, and the code highlighting (purple in place of blue).

Checked with real mouse input (hovering 6/6, the screenshot → folder → bubble sequence), plus the
unit tests, the drag test and screen captures of the borders.

## 7d. Milestone 3 spec: JumpCloud sign-in

The API key is gone. Users sign in with JumpCloud, and Claude is reached through Workload Identity
Federation (§4, §5).

- **Sign in**: While nobody is signed in, the chat box shows **Sign in with JumpCloud**. It opens JumpCloud in the default browser. When the browser comes back, the chat box reopens, ready to chat. While waiting it says "Finish signing in in your browser", with **Cancel**. Sign-in gives up after 5 minutes.
- **Stay signed in**: The sign-in is saved encrypted and renewed silently at every start ("Checking your JumpCloud sign-in…"). There's nothing to do until JumpCloud ends it.
- **Offline**: If JumpCloud can't be reached at start, the sign-in is kept, the chat stays usable (sending tries again) and a banner offers **Retry**.
- **Expired / revoked**: The chat box shows the sign-in again with "Your JumpCloud sign-in has expired". The conversation is kept; after signing back in, **Retry** resends the message that failed.
- **Refused**: If JumpCloud refuses (e.g. the user isn't assigned to the app), its reason is shown. If Anthropic's federation rule refuses the user: "Your JumpCloud account isn't set up to use Claude yet. Contact IT."
- **Settings**: "Signed in as _name_" and **Log out**, which revokes the sign-in with JumpCloud, deletes it from this PC and clears the chat. Change API key is gone.
- **Not set up**: Until IT fills in `tenant.json`, the chat box says sign-in isn't set up and lists the missing settings. Nothing is contacted.
- **Config**: `tenant.json` gains `signIn` (issuer, client ID, redirect port) and `claudeAccess` (organization, federation rule, service account and optional workspace IDs). None of them are secret. Dev runs can override them from a file named by `DESKTOP_ASSIST_DEV_CONFIG`.
- **Focus ring**: Keyboard focus is now purple everywhere, instead of following the Windows accent colour.
- **Icons**: The tray icon and the `.exe` icon (also used for the Start menu shortcut and the installer) are the tenant's logo (also the bubble's, until the character in §7i).
- **Diagnostics**: Errors show Anthropic's request reference, and the full details go to `%APPDATA%\Desktop Wizard\logs\desktop-wizard.log` (and the terminal in dev runs). When Anthropic refuses the sign-in swap, the log also records a summary of the ID token that was sent (issuer, audience, email, lifetime, signing key; never the token), to compare with the federation rule.

Tested with unit tests (159, including the sign-in manager, the loopback listener and the fallback rule) and an
end-to-end run of the real app (47 checks) against a local mock JumpCloud and a mock Anthropic
token exchange. The mock JumpCloud does PKCE, rotating refresh tokens, and RS256 ID tokens with a
single-use `jti`. The mock exchange checks signatures, audience and replays. The run covers first
sign-in, chat, token renewal after a rejection, restart, starting offline and Retry, IT revoking
the sign-in, Log out, a refused sign-in and Cancel.

Working end to end with the real services: signed in with JumpCloud, and the installed app
answers through Claude (tested with the mouse and keyboard on the installed build). Getting there
needed two setup fixes, now in `JUMPCLOUD_SETUP.md`:

- `tenant.json` had the claude.ai organization ID; it must be the Console's (Settings →
  Organization). With the wrong one, Anthropic can't find the rule and records nothing.
- The federation rule had no Expected audience. Anthropic then only accepts tokens whose audience
  is `https://api.anthropic.com`, which a JumpCloud ID token never has; it's now set to the
  JumpCloud client ID (deny reason `jwt_audience_mismatch`).

The installer now installs to `AppData\Local\Programs\desktop-assist` instead of
`@desktop-assistdesktop` (an upgrade stays in the folder of the version it replaces).

Fixed while writing the code walkthrough: replies are sent back the way the API requires after a
server-side fallback; the panel knew the saved corner only after start-up finished, so it could lay
itself out for the wrong corner; the pages could ask for their state before the main process was
ready to answer; a failure during start-up didn't show the error box; Cancel pressed in the first
moment of a sign-in still opened the browser; sign-in timeouts weren't reported as "Couldn't reach
JumpCloud"; two preference saves at once could finish in the wrong order. Also fixed: sending a
message while scrolled up now returns to the bottom, clicking a sent screenshot whose file was
deleted says so, and `mailto:` links in replies open the email app.

The Code Guide is also available as one PDF, `docs/CODE_GUIDE.pdf` (`npm run docs:pdf`).

## 7e. Feature 3.1 spec: questions open in Claude Desktop

Each person's questions should come out of their own usage limit, which Morse sets per group in
claude.ai. The API can't do that (§2), so Desktop Wizard hands the question to Claude Desktop.

- **Ask**: Enter (or the **Ask in Claude** button) opens a new Claude Desktop chat with the question filled in, using `claude://claude.ai/new?q=…`. The panel closes and the text box is cleared. It works with the app closed (Windows starts it). Claude Desktop shows its own caution notice above a question that arrives by link; that can't be turned off from Desktop Wizard.
- **Sent for you**: The link only fills the question in (Anthropic documents no way to send it), so with **Send in Claude automatically** on (the default) Desktop Wizard then presses the keys: Ctrl+V for a screenshot, then Enter. A hidden Windows PowerShell helper uses Windows UI Automation and presses a key only while the focused text box belongs to Claude Desktop **and** already shows the question, so nothing lands in another app or another Claude box (this same window can hold a Claude Code session). It waits up to 20 s for that, gives a pasted screenshot 2.5 s, and presses Enter again (up to 3 times) only while the question is still in the box. If it can't (Claude didn't come forward, the focus moved, PowerShell is blocked), a notification says what's left: "Press Enter in Claude to send it", or to paste the screenshot first; the reason goes to the log. A screenshot with no question is never sent for the user: there'd be no question to find in Claude's box. With the setting off, the person presses Enter in Claude themselves.
- **Screenshots**: A link can't carry images, so the attached screenshots are copied to the clipboard as one image: several are scaled to the narrowest one's width (at most 2560px) and stacked top to bottom with a grey band between (the clipboard holds one). They're pasted for the user when the question is sent for them; otherwise a Windows notification says "Screenshot copied. In Claude, press Ctrl+V to add it to your message, then send." The panel says which under the attached screenshots before sending.
- **Not installed**: Each time the panel opens, Desktop Wizard checks that something on the PC opens `claude://` links. If not, a line above the text box says "Claude Desktop isn't installed on this PC, and Desktop Wizard opens your questions in it. Ask IT to install it, or download it." with a **Download** button (`https://claude.com/download`). Asking anyway says the same and opens nothing.
- **Limits and errors**: Questions over 12,000 characters are refused with an explanation (Claude Desktop cuts a link's question off at about 14,000). A deleted screenshot, or Windows failing to open the link, says so and keeps the draft; the reason goes to the log.
- **No sign-in**: Desktop Wizard doesn't sign in or contact Anthropic. At start it deletes the JumpCloud sign-in the built-in chat saved. Settings has Start with Windows, **Send in Claude automatically** (on by default), Open screenshots folder and **Clear text box** (click twice); Response style, New conversation and Log out belong to the built-in chat.
- **Config**: `tenant.json` gains `chatApp`: `claude-desktop` (Morse Micro) or `built-in` (the default, M1–M3). `signIn` and `claudeAccess` are only needed for `built-in`. Dev runs can switch it with `DESKTOP_ASSIST_DEV_CONFIG`.
- **For IT**: [CLAUDE_DESKTOP_SETUP.md](CLAUDE_DESKTOP_SETUP.md): install Claude Desktop, have people sign in to the Morse Micro organization (`forceLoginOrgUUID` recommended), limits stay in claude.ai, and company context goes in claude.ai's Organization instructions.

Options considered (from Anthropic's documentation, October 2026):

- **Use the claude.ai limit from the app directly**: not possible. Anthropic doesn't let other apps sign in to claude.ai or use its limits without its approval, and offers no way to.
- **A Console workspace per person** with its own spend limit (WIF can map each person to their workspace): a real per-person limit, but a separate one from claude.ai's, and 100 workspaces at most by default.
- **A nightly job** lowering each person's claude.ai limit by what they spent through the API: needs a server with two admin keys, turns group limits into per-person ones, and lags a day.
- **Claude Desktop** (chosen): uses the real limit with no server. The `claude://` link and Claude Desktop's Windows support are documented; sending the question (and pasting screenshots) for the user is Desktop Wizard pressing the keys, guarded as above. Quick Entry's screenshot tools are Mac-only.

Tested with unit tests (194, including the link encoding, the hand-over order and its errors,
sending in Claude and what's said when it can't, the PowerShell helper's script, and stacking
screenshots) and an end-to-end run of the real app (39 checks) with opening links,
notifications and the clipboard recorded: the link for a question, the panel closing, two
screenshots of different sizes arriving on the clipboard as one stacked image, the Send in
Claude switch and the hints it changes, the not-installed warning and its Download button, the
long-question, deleted-screenshot and failed-link errors, Clear text box, and one pass through
the real Windows clipboard. The built-in chat's end-to-end runs (47 and 9 checks) still pass with
`chatApp` set to `built-in`.

Also tried for real (with permission) on this PC's Claude Desktop, signed in to Morse Micro:
with the setting off, a test question opened a new chat with the question filled in, the
"Screenshot copied" notification arrived, and Ctrl+V in Claude added the screenshot. With it on,
a test question and screenshot were pasted and sent by themselves and Claude answered, about 10
seconds after clicking Ask, with no notification needed.

## 7f. Feature 3.2 spec: Apps list, Uninstall, and fixes

**Apps list**

- **Opens on the apps**: For Morse Micro the panel opens on the Apps list (`startPage: "apps"` in `tenant.json`), and the text box for asking Claude is behind a new **Ask Claude** icon (a speech bubble, nearest the bubble). Clicking it swaps the card to the text box; clicking it again, or Esc, swaps back; Esc on the apps closes the panel. The panel always reopens on the apps. Taking a screenshot leaves the card on the page it was showing (Milestone 4: it used to switch to the text box). While an unsent question or screenshot waits behind the icon, a dot on it says so. The list loads in the background when Desktop Wizard starts, so it's there as soon as the panel opens (this never opens the browser). Tenants that start on the text box (`startPage: "ask"`, the default) can show the list behind an **Apps** icon (a grid, "Your apps") instead.
- **The list**: The same apps the user sees in their JumpCloud User Portal, by name, with their logos (or the first letter on the accent colour), in a grid; a search box appears above 8 apps. **Refresh** reloads it; **Open the JumpCloud portal** opens the User Portal. Clicking an app opens its sign-in link in the default browser and closes the panel.
- **Where it comes from**: JumpCloud's **MCP Server for Users** (`usermcp.jumpcloud.com`), documented by JumpCloud for apps on the user's own PC: `list_applications` gives the apps the user can access, `launch_application` each one's sign-in link. Each user connects once: **Sign in with JumpCloud** opens the browser (OAuth with PKCE, Desktop Wizard registers itself as a public client, loopback redirect `http://127.0.0.1:47622/callback`, a refresh token). There's no secret in the app. The connection is saved with Windows DPAPI (`jumpcloud-apps.bin`) and renewed by itself. The browser is only opened by that button, never just by looking at the list. JumpCloud documents the tools but not their exact fields, so the reader is tolerant: it looks for the usual names, skips apps hidden from the portal, takes only `https` links, and logs the field names if it can't find a list.
- **Errors**: Not turned on by IT ("The apps list isn't turned on for your company yet"), offline, a cancelled or refused sign-in (with JumpCloud's reason), an unreadable answer; each with Retry or the sign-in button. Logos are fetched in the main process (https, images only, at most 300 KB) and handed to the page as `data:` URLs, so the page's content policy stays strict.
- **Config**: `tenant.json` gains `portal` (`name`, `url`, `appsServer`, `redirectPort`), required for the `apps` action or `startPage: "apps"`, and `startPage` (`ask` or `apps`; starting on the apps needs the `ask` action). Morse Micro: JumpCloud, US region, opening on the apps. IT turns on the MCP Server for users once: [APPS_SETUP.md](APPS_SETUP.md).

Options considered: the User Portal's own API is internal and wants the user's password; JumpCloud's admin API needs an admin key or service-account secret (not on PCs); an IT-exported list filtered by the user's groups would go stale and miss direct assignments. The MCP Server for Users is the one documented, user-scoped way.

**Uninstall**: Settings → **Uninstall Desktop Wizard** (click twice). It turns "Start with Windows" off, starts the installer's own uninstaller (`Uninstall Desktop Wizard.exe`, next to the app) and quits. Like uninstalling from Windows Settings, it keeps `%APPDATA%\Desktop Wizard` (preferences, the text box, logs) and the screenshots. Only in the installed app; in `npm run dev` it's greyed out.

**Fixes**

- **Clicking the bubble sometimes did nothing** after handing a question to Claude Desktop and clicking into Claude. (Milestone 4 found the real cause, see §7g; what follows was the first attempt.) It couldn't be reproduced on demand (about six runs with real mouse input, including the installed build under a click logger, all opened normally), but once it was caught stuck: the bubble took the hover but clicks didn't open the panel. The likeliest cause is another app taking the focus back as the panel opens, which closed it again at once. Now a blur within 0.4 s of opening doesn't close the panel, and a click on the bubble that doesn't open it is written to the log with the reason, so a next occurrence can be pinned down.
- **The notification covered the bubble**: Windows shows notifications in the bottom-right corner, over the bubble there, for about 5 s, so clicks hit the notification. Clicking a Desktop Wizard notification now opens the panel.
- **Auto-send could send an old draft too**: Claude adds a linked question to whatever is already in its new-chat box, and the send step only checked that the box contained the question. It now presses keys only when the box holds exactly the question (compared through a SHA-256 of the whitespace-evened text, so the whole question never goes on a command line). Otherwise it presses nothing, and a notification says Claude's box already had text in it, to check it.

Tested with unit tests (219, including reading JumpCloud's answers, connecting, opening an app, a forged sign-in being refused, Uninstall, the open-blur rule and the exact-match rule) and an end-to-end run of the real app (25 checks) against a local stand-in for JumpCloud's MCP server doing a real OAuth sign-in (client registration, PKCE, code for tokens): the Apps icon and list, nothing opened just by looking, signing in through the browser, the apps by name with hidden ones left out, the saved connection encrypted, opening an app through `launch_application`, the list remembered and refreshed, Esc, the portal link, Uninstall greyed out in dev, and the saved connection used after a restart. The send step was checked against a stand-in text box: exactly the question gets the paste and Enter; an old draft plus the question, or other text, gets nothing. The 3.1 (39 checks) and built-in chat (47 and 9) runs still pass.

Tried for real: with the MCP Server for users turned on, the user connected Desktop Wizard to Morse Micro's JumpCloud and the list of their portal apps worked. The start page and Ask Claude icon were then added at their request (end-to-end: 33 checks for 3.2, with the 3.1 (39) and built-in chat (47, 9) runs still passing; 221 unit tests). Still to try: one more auto-send in Claude Desktop with the exact-match rule.

## 7g. Milestone 4

Improvements asked for after trying 3.2 day to day (merged in pull request #6):

- **App logos**: Some apps showed a letter instead of their logo. Watching the installed app's requests showed why: JumpCloud serves the logos a company uploads itself (`assets.jumpcloud.com/images/applications/…`) labelled `application/octet-stream`, while its catalogue logos (`static.jumpcloud.com`) are labelled `image/png`, and only image labels were accepted. The files are ordinary PNGs and JPEGs, so Desktop Wizard now recognises the image from its first bytes (PNG, JPEG, GIF, WebP, ICO, BMP, SVG) and still refuses anything that isn't one, whatever its label says. Checked against Morse Micro's real logos. Logos are also kept between refreshes.
- **Favourites**: A small star on each app logo's top-right corner, faint until hovered. Clicking it stars the app (filled, gold) and moves it to the top of the list; clicking again takes the star away. Starred apps keep their name order among themselves. Saved in the preferences (`favoriteApps`), so they survive restarts.
- **Service desk**: A new icon (a headset, "IT service desk") opens the company's service desk in the default browser and closes the panel. For Morse Micro: `https://morsemicro.atlassian.net/servicedesk/customer/portals` (`serviceDesk.url` in `tenant.json`, with the `servicedesk` action).
- **Screenshots don't change the page**: Taking a screenshot used to switch the card to the text box. Now it comes back to whatever it was showing (the Apps list, say); **Ask Claude** shows the text box when wanted.
- **The bubble stopped responding to clicks (found and fixed)**: After clicking somewhere else, clicking the bubble sometimes did nothing at all, neither opening nor closing the panel, until the app was restarted (3.2's guess about it was wrong). Caught live on the user's PC by attaching to the running app: the bubble window was made so it could never take the focus, and in that state Windows/Chromium dropped each mouse **press** on it and only delivered the release, so the page never saw a click and nothing reached the main process. With the window allowed to take the focus, the press arrived and the panel opened. Now both windows can take the focus. Because clicking the bubble then takes the focus from an open panel (closing it as the button goes down), each click carries the time it was pressed, and a panel that closed at that press stays closed; that also means a quick click on the bubble right after clicking elsewhere now reopens it (the old 0.3 s rule ignored it). Checked with real mouse input across the user's two monitors: open/close, a slow click, and five rounds of clicking another app then the bubble (24 steps, every press delivered).
- **No tooltip on the bubble**: The "Click to open, drag to move" note that appeared after hovering is gone.
- **Light or dark mode button**: A new icon (a sun in dark mode, a moon in light mode) switches all of Desktop Wizard between dark and light, whatever Windows uses. It starts dark, and the choice is saved (`theme` in the preferences) and applied before the windows appear, so there's no flash of the other mode. Until now the colours followed Windows' app mode (dark on Morse Micro's PCs); the white buttons seen during testing came from the test tools, which force light mode while they drive the app. (On the `character` branch it has since moved into Settings, as a Light mode switch; §7i.)

Tested with unit tests (226, including recognising images from their bytes, the octet-stream logos, a page of HTML labelled as an image, the favourites order and the logo cache) and end-to-end (44 checks for the Apps list, now including starring an app, the order surviving a restart, unstarring, and the service desk link; the 3.1 (39) and built-in chat (47, 9) runs still pass).

## 7h. Milestone 5, 5.1 and 5.2 (version 1.0.0)

Done so far: the spinner, then the Jira and Atlassian ideas 1 to 9 below (5 as a Notifications
tab, as asked). IT's setup guide: [ATLASSIAN_SETUP.md](ATLASSIAN_SETUP.md).

- **A spinner while an app opens**: Clicking an app in the Apps list could seem to do nothing for a few seconds while JumpCloud gives its sign-in link. Now a loading circle spins over that app's logo from the click until the browser is opening (then the panel closes as before). Opening is also quicker: the launch tool's details are remembered, so each open is one request to JumpCloud instead of two. If JumpCloud takes more than 15 s, the sign-in link the list itself gave is used, so the spinner can't go on for ever. Tested with unit tests (the single request, the slow-JumpCloud fallback) and end-to-end against a stand-in that takes 1.5 s to answer (53 checks: the tile spins, only that tile, gone once the panel closes).

- **Connecting to Atlassian**: Each person connects Desktop Wizard to Jira and Confluence once,
  in the browser (**Connect to Atlassian**), through Atlassian's Remote MCP server
  (`mcp.atlassian.com`); the sign-in goes through JumpCloud, so it's usually one Accept click. It's
  the same kind of connection as the Apps list's (client registration, PKCE, no secret, refresh
  tokens saved with DPAPI in `atlassian.bin`), and the code is now shared
  (`src/main/mcp/McpAccount.ts`). Atlassian's default domain settings allow apps on the person's
  PC, so no admin step was needed. **Settings → Disconnect Atlassian** forgets it.
- **Jira page** (a bell icon):
  - **Notifications (5)**: when someone else assigned you an issue (from each issue's change
    history: not when you assigned it yourself) or mentioned you in a comment or description, in
    the last two weeks. New ones have a dot, a count on the tab and a dot on the bell, and count as
    seen a moment after the tab is looked at (remembered in `atlassian.json`; since 2.2.0, when
    each is opened, and the rest when the page closes). Checked every five minutes in the
    background and whenever the page opens.
  - **Search (4, 9)**: Jira issues (an issue key finds that issue) and Confluence pages, ranked
    like Confluence's own search.
  - **An issue**: its status, description and latest comments, opened from a notification, a
    search result, My requests or an issue key. **Ask Claude (3)**: Summarise, Draft a reply or
    Next steps, handed to Claude Desktop with the issue's details in the question (kept under
    Claude Desktop's 12,000-character limit by leaving out the oldest comments first). **Quick
    actions (8)**: Move (the issue's own transitions), Comment and Log time ("1h 30m"). Back
    returns to the page as it was (same tab, same search).
- **Issue keys (2)**: A key like `ISD-1234` in the text box gets an **Open ISD-1234** button
  (only keys of real Jira projects once connected); it opens the issue in the panel, or in Jira in
  the browser if not connected.
- **Service desk page (1, 6, 7)**: The service desk icon now opens a page (when `tenant.json` lists
  request types):
  - **New request**: request type (Morse Micro's portal types), summary and details filled in from
    the text box, Attach screenshot, and **Include PC details** (PC name, Windows version, Desktop
    Assist version). Matching how-to pages from IT's Confluence space (`INFRA`) show while typing
    ("These might help"). **Continue on the portal** opens the portal's own form for that type
    with the summary and description filled in (Jira Service Management reads them from the
    link), and the screenshot copied for Ctrl+V; the person sends it there, as themselves, so the
    request type's own fields and approvals still apply. **Report to IT** under the text box starts
    one.
  - **My requests**: the person's IT requests (open, and closed in the last 30 days) with their
    status, marked "Grace Hopper replied" or "Now Resolved" when IT has done something since they
    last looked, with a Windows notification at the time (automatic replies don't count, and the
    first check only learns where things are). Opening a request marks it seen.

  Creating the ticket directly from the panel (7) wasn't done: Atlassian's MCP server creates Jira
  issues, not service desk requests, so a ticket made that way would have no request type, wouldn't
  show on the portal for the person, and couldn't carry the screenshot.

- **Attach screenshot goes back through the screenshots**: Each click attaches the newest screenshot
  that isn't attached yet, so clicking again adds the one before, and so on. When every screenshot
  is attached, it says "No more screenshots to attach" (in red); before the first screenshot,
  that there are none yet. (Before, a second click just said the newest was already attached.)
- **"Ask anything…"**: The text box's placeholder no longer says "Ask Claude anything…".
- **Bounce across monitors**: The bubble now bounces across every monitor, passing from one to the
  next where they meet and bouncing off any edge with no monitor beyond it (such as the part of a
  taller monitor's side a shorter one doesn't reach). A click still glides it back to its own
  corner on its own display, wherever it has got to. If a monitor goes mid-bounce, it carries on
  from the nearest place on the others. The first version never left the laptop on the user's
  desk: the ultrawide monitor sits above the laptop with its taskbar along the shared edge, and
  only the work areas (screens minus taskbars) counted, so that taskbar was a wall. Now a taskbar
  between two monitors can be crossed (only along the stretch where the other monitor lies
  beyond it). Checked live on that desk: the bubble went up onto the ultrawide, stayed on screen
  throughout, and a click brought it back to its corner on the laptop. (On the `character` branch
  Bounce has since been removed, replaced by her spells; §7i.)

  These three are tested with unit tests (271 in all now: going back through the screenshots one
  click at a time, crossing between monitors, over a taskbar between stacked monitors, the walls
  where only one monitor reaches, roaming two monitors without leaving them, a monitor going
  mid-bounce) and end-to-end (attaching twice, the placeholder, and Bounce onto the other monitor
  and home again on the real screens: 10 checks).

- **The bubble could start behind other windows**: If Desktop Wizard started while a full-screen
  window was open (at sign-in, Windows can start it after other apps), the bubble sat behind the
  user's windows until they were minimised and restored. Electron's default always-on-top level
  tucks a window just behind the taskbar, and while a full-screen app is in front the taskbar isn't
  always on top, so the bubble and panel lost it too. Reproduced by starting the app behind a
  full-screen window (neither window on top), then fixed: they use a level Electron keeps simply on
  top (`pop-up-menu`), are put on top again each time they're shown, and check every five seconds
  that they still are. Checked the same way: both on top, and back on top within five seconds when
  something took it away. The bubble now also shows over full-screen apps.

Found along the way: Atlassian's Rovo search (`search`) uses Rovo credits, so Desktop Wizard only
uses the Jira (JQL) and Confluence (CQL) searches; Jira can find mentions of the user with
`comment ~ currentUser()`, and the comments themselves (in Jira's own format) say whose account was
mentioned and by whom; the IT portal is portal 1 of project ISD. Tested with unit tests (259, the
readers against answers shaped like the real server's, the notifications, request news and its
Windows notifications, the prompt limit, the form link) and end-to-end against a stand-in for
Atlassian's MCP server with a real OAuth sign-in (58 checks, from connecting through every tab,
the issue actions, the form link and a restart, to disconnecting); the earlier runs (54, 39, 47, 9)
still pass, without contacting the real Atlassian.

### Jira and Atlassian: ideas

Staff sign in to Atlassian (morsemicro.atlassian.net) through JumpCloud. Atlassian's remote MCP server (`mcp.atlassian.com`) offers the same kind of per-person connection as JumpCloud's apps server: dynamic client registration, PKCE, a public client with no secret, and refresh tokens. So Desktop Wizard could connect each person to Jira and Confluence once, in the browser, where JumpCloud's single sign-on usually makes it an approve click, reusing the Apps list's connection code. An Atlassian admin may need to allow it for the site.

Quick wins, no connection needed:

1. **Report a problem to IT**: the service desk button (or a new one) opens the request form with the problem typed in the bubble, the screenshot copied for Ctrl+V, and the PC's details (Windows version, Desktop Wizard version, PC name) added. Whether Jira Service Management can fill the form's fields from a link needs checking; if not, the details go on the clipboard.
2. **Open a ticket by its key**: typing a key such as `HW-1234` in the text box offers **Open in Jira**.
3. **Ask Claude about a ticket**: quick prompts such as "Summarise HW-1234" or "Draft a reply to HW-1234", handed to Claude Desktop, whose own Atlassian connector (if the organisation turns it on) reads the ticket.
4. **Search Jira and Confluence** from the bubble, opening Atlassian's search page with the words.

With a per-person Atlassian connection:

5. **My work**: the Jira issues assigned to the person, by priority and recent change, opened with a click; a dot on the bubble when something new is assigned or they're mentioned.
6. **My IT requests**: the status of their service desk tickets, with a notification when IT replies or resolves one.
7. **Raise a ticket from the panel**: choose the request type, describe it, attach the screenshot, without opening the browser.
8. **Quick actions on an issue**: move it to In Progress or Done, comment, or log time from the panel.
9. **Company knowledge**: search Confluence from the bubble, and show matching IT how-to articles before a ticket is raised ("These might fix it").
10. **Stand-up helper**: what the person updated yesterday, handed to Claude to draft their stand-up.

Suggested order: 1 and 2 first (small, useful every day, no new sign-in), then the Atlassian connection with 5 and 6.

### 5.2: the bubble behind other apps after signing in, again

5.1's fix wasn't enough: started by Windows at sign-in after other apps, the bubble could still
sit behind them, though its window was always on top (checked on the user's PC that morning), and
the five-second always-on-top check didn't help since nothing had taken always-on-top away. Starting
the app behind a maximised or full-screen window by hand couldn't reproduce it: the bubble was in
front, and drawn, every time. So rather than guess, the app now checks: 5 s, 20 s, 1, 3 and 10
minutes after starting, it asks Windows (a small PowerShell check, only reading) which window is
at the bubble's centre, and whether the bubble is always on top or hidden by Windows ("cloaked").
If anything is wrong it brings the bubble back in front (on top again, and hidden and shown again
if it was covered or cloaked), checks again, and logs what it found and whether that worked; all
is well, it logs nothing. Checked for real by covering the screen with another always-on-top window
just after starting: the 5 s check found the bubble "behind electron", brought it back in front, and
the screen showed the bubble. The next sign-in where it happens will say in the log
(`%APPDATA%\Desktop Wizard\logs\desktop-wizard.log`, "Bubble check …") what had covered it.
Unit tests: 280 (296 with the updater below).

### 5.2 also: Check for updates, and version 1.0.0

**Settings → Check for updates** asks GitHub for the repository's releases (its public API; the
repository is public, so no token is in the app) and takes the highest version (from 2.3.0;
before, GitHub's "latest" release). If it's a higher version than the copy running, it downloads the `…Setup….exe` attached to the release (showing the progress), checks the
download's size and SHA-256 against what GitHub reports for that file (a mismatch is refused and
deleted), then runs it as electron-builder's own updater does, `--updated /S --force-run`: silently,
replacing the app, which quits for it, and starting the new version. A Windows notification says
it's closing to update. Only files from the repository's own releases are downloaded. A development
run stops after the download and logs what it would have run. `updates.repo` in `tenant.json`
names the repository. The version is now **1.0.0**, the first release; publishing one is in
[RELEASING.md](RELEASING.md). Tested with unit tests (versions, choosing the installer, the
download checks, saving and deleting, the whole check, messages), end-to-end against a stand-in
GitHub (11 checks: the progress, the downloaded file byte for byte, the command an installed copy
runs, up to date, a tampered file refused), and for real on the user's PC: the 1.0.0 installer,
started with the update's arguments while 0.1.0 was running, closed it, installed silently and
started 1.0.0 again by itself.

### 5.2 also: locking down 1.0.0 before its release

A check of what the 1.0.0 installer contains found no keys, tokens or passwords (nor in the git
history); the company settings in it are identifiers that need a Morse Micro sign-in to use. It
led to four changes:

- **Electron's fuses** (`electronFuses` in `electron-builder.cjs`), switches built into the `.exe`:
  it can't be run as plain Node (`ELECTRON_RUN_AS_NODE`), ignores `NODE_OPTIONS` and Node's
  `--inspect`, loads only `app.asar` and checks it against a checksum in the `.exe`, and encrypts
  cookies on disk. Pages from `file://` keep Electron's usual privileges, since the panel is one.
- **No debugging in an installed copy**: started with `--remote-debugging-port`,
  `--remote-debugging-pipe` or Node's inspector switches, it logs why and exits before any window
  or connection exists (`src/main/debugging.ts`). Together with the fuses, another program on the
  PC can't use Desktop Wizard to run its own code or drive its pages (and through them Jira).
- **Signed updates**: Check for updates only installs an installer signed with the release key
  (Ed25519). The key's private half is a file on the PC that builds releases, never on GitHub;
  `tenant.json` has the public half (`updates.publicKey`, required). The signature covers the
  version and the installer's SHA-256, so an old genuine installer can't be passed off as newer.
  `npm run release:key` made the key; `npm run dist` now signs the installer
  (`scripts/release-signing.mjs`), and the `.sig` is attached to the release with it. So someone
  who gets into the GitHub account can't push an update. [RELEASING.md](RELEASING.md) covers the
  key (keep a copy off GitHub), and the GitHub side for the account owner: two-factor
  authentication, few people with write access, perhaps a Morse Micro organisation.
- **Made-up names** (Grace Hopper, Alan Turing) in the tests and docs, instead of two colleagues'
  names taken from real Jira tickets. Earlier commits in the repository still have them.

Tested with unit tests (302: signatures checked and refused, the script and the app agreeing, the
key required in `tenant.json`, the debugging switches), end-to-end against the stand-in GitHub (16
checks, adding: a release without a signature refused before downloading, one signed with another
key refused and deleted), and on the built `.exe`: the fuses read back as set; it exits at once
with `--remote-debugging-port` (also written `/remote-debugging-port`), `--remote-debugging-pipe`
and `--inspect`, with nothing ever listening on the port; `ELECTRON_RUN_AS_NODE` and `NODE_OPTIONS`
code doesn't run; and a copy with one letter of its code changed in `app.asar` stops with "ASAR
Integrity Violation".

## 7i. On trial: the bubble as an animated character (branch `character`)

The logo bubble becomes a small character standing on the taskbar: **anime-style pixel art**, an
original design drawn in code (no image files): an elf mage about five heads tall, with long
pointed ears, long silver-white hair down her back (a fringe in clumps, side locks and a shine
band), amber eyes, a wide-brimmed crooked hat with a silver band, and a long flared
robe in the tenant's accent colour with bell sleeves, silver trim, a sash and a teal gem brooch,
over dark stockings and boots. She's about 88 pixels tall with her hat on a 96 × 96 grid, with 8
rows more above it so her hat isn't cut off when she rises off the taskbar, one pixel a DIP at her
usual size, in a window 96 DIP wide and 104 tall (the bubble's box is now 80 DIP, so the panel's
layout moved out a little to match).

She's drawn by a small **pixel rig** (`src/renderer/src/character/`): her body parts are shapes
(polygons, ellipses and tapered lines) posed by joint angles, drawn straight onto the pixel grid
with no smoothing, then cel-shaded (the side away from the light in shade, the edge toward it lit)
and outlined, each part in a dark shade of its own colour. So she doesn't look flat, her hair,
face, robe, hat, stockings and boots also have a broad two-tone shadow across the side away from
the light, things cast a pixel of shadow on what's just below them (her hat's brim on her hair, her
fringe on her forehead, the sash and sleeves on her robe, the hem on her stockings and boots), her
skirt falls in folds, and from the front her nose casts a pixel of shade. Her face (eyes, blush,
mouth) is hand-placed pixels. Seen diagonally she's one hand-drawn picture, and side on her face is
a hand-drawn anime profile: a small nose a pixel out, a soft round chin, and her jaw curving back
to her ear, with her fringe clear of her eye and the rest of her hair behind (both in
`pictures.ts`), so nothing overlaps wrongly. Side on her eye is a round iris with a glint, as from
the front, a pixel higher, level with the bridge of her nose. Her clothes are
patterned, the same from every side: a gold buckle, moon and stars and silver stitching on her
hat; gold diamonds above the robe's hem, silver stars, gold buttons, a gold sash buckle and gold
lines above the cuffs; cuffs, laces and buckled straps on her boots. Her long hair hangs down to
the small of her back, its ends in clumps of different lengths: side on, it falls from the back of
her head as one mass, a couple of darker strands running up from the gaps between its ends; from
the front, below her locks it's behind her, and no hair covers her face or the front of her robe or
peeks out beside her sleeves. Animations are key poses with eased in-between frames, one about
every 40 ms (25 a second), so movement is smooth.
The style follows research into anime pixel art and anime-style game sprites: big eyes with a
thick upper lid and a glint in the same corner of both; hair as clumps with a shine; colour ramps
of three or four shades per material, cooler in shadow and warmer in the light; selective
outlining; taller proportions, a three-quarter view, and hair and robe that trail and settle.
Other artwork can replace the rig, keyed by the same poses. (Earlier versions, a blank SVG stick
figure animated in CSS, a hand-typed 36-pixel sprite and a girl in a hoodie, were replaced before
this was merged.)

- **Poses** (decided by the main process, played frame by frame by the bubble's page):
  - **Idle**, from the front: 32 frames of breathing (a pixel lower on the out-breath), her hair
    stirring, a blink every couple of seconds.
  - **Walk left / walk right**, side on: twelve frames, two steps; each leg swings forward with its
    knee bent and pushes back, the arms swing against the legs, her body rises as her legs pass and
    her hair trails behind, while the window moves along the taskbar (80 DIP a second).
  - **Twenty habits** (fidgets), only once she's been left alone for 30 s, chosen at random, never
    the same twice in a row: **hop** (crouch, spring, float with her legs tucked, land with a
    bounce; 1.2 s), **wave** (diagonal, forearm upright swinging to and fro, smiling; 2 s),
    **stretch** (arms up, a yawn, a lean each way; 2.4 s), **sip** (diagonal, her teacup up to
    her mouth and a contented smile; 3.2 s), **vision** (from the front, a soft light shines down
    from the top of the screen and the company's logo comes down it to hover, glowing, over her
    head; she looks up in wonder, smiles and opens her arms as it arrives, and watches it rise away
    as the light fades; it hovers for about five seconds, 8.6 s in all; rare, about a fifth as
    likely as any other habit; the light and the logo are drawn in a click-through window of their
    own above her, in time with her from a shared timetable), **curtsy** (from the front, her robe
    held out at the sides, a dip with her head tilted, smiling; 2.2 s), **orb** (from the front,
    she gazes down into a crystal ball held in both hands as a wisp of light turns inside and
    sparkles circle it, then smiles at what she sees; 4.4 s), **read** (diagonal, her spellbook open, head down,
    turning pages, a smile at something; 4 s), **spell** (diagonal, her hand raised, sparkles
    circling it; 2.4 s), **levitate** (eyes shut, she floats up over a glowing magic circle,
    hovers, bobbing and smiling, as its runes turn and sparks rise, then settles; 3.6 s), **sit**
    (down on the taskbar, her robe spread round her, swaying, looking
    about, then up; 6 s), **twirl** (three spins on the spot through every view and its mirror,
    arms out, her robe flaring wider, then she lands smiling as it settles; 2.2 s), **butterfly**
    (from the front, she holds up a finger and a little magic butterfly flutters down to it, rests
    there opening and shutting its wings while she smiles at it, and flies off; 4.8 s), **doze**
    (from the front, she nods off where she stands with z's floating up from above her hat, wakes
    with a start, hair flying, looks one way and the other, and blinks; 5.6 s), **look** (her
    eyes, then her head, turning one way, then the other; 2.4 s), **juggle** (from the front,
    three little glowing orbs, teal, gold and pink, thrown up in a high arc from one hand to the
    other and passed quickly back underneath, each hand dipping as it throws, then caught, and a
    smile; 4.4 s), **bubbles** (diagonal, she blows magic bubbles through a little wand ring held
    up in front of her mouth, puffing before each; they drift up, wobble and pop in a twinkle;
    4.4 s), **wisp** (from the front, a will-o'-wisp appears beside her, goes round her twice,
    behind her and in front, her eyes following it, then flies off and she waves it goodbye;
    4.8 s), **sneeze** ("ah... ah... choo!", her head going back, then forward with her hair
    flying, and the sneeze bursts into a fan of sparkles that twinkle and fade; a sheepish smile;
    3 s) and **dance** (a little jig: a step to one side with that arm up and the other hand on her
    hip, then a hop kicking the other foot out, seven beats from side to side; 3.2 s). Desktop
    mascots and games' idle animations were the model: breathing as the base, varied fidgets at
    random intervals. Each habit's frames add up to exactly the time the main process waits.
  - **Dragged**, from the front: held up by her collar, off the ground, mouth open, arms up, legs
    kicking, swaying, hair lifted, with no shadow under her (she's in the air). Also while she falls
    after a drop.
  - **Her spells' poses**, only when a spell is cast (or the app starts or closes): **chant**
    (arms raised, eyes shut, lips moving, a magic circle turning under her, sparkles round her hand,
    her hair and robe lifting; round and round for the explosion's 15 s), **vanish** (a smile, then
    her eyes close and she dissolves into white motes, the top of her first: each pixel turns white,
    goes, and some leave a mote that rises, sways and fades to silver; 0.9 s) and **appear** (the
    same backwards: the motes come down and she forms out of them; 0.9 s).
- **Which way she faces**: the middle of the screen (left from the right-hand corner); walking,
  the way she walks. Facing left is the mirror image of facing right.
- **Where it lives**: no longer stuck in a corner, but near one of the bottom corners. It stands on
  the taskbar (its window's bottom edge on the work area's) and strolls within 240 DIP of its
  corner (at her usual size; further, and faster, when she's bigger): every 8 to 20 s (5 to 12 s after settling) it walks somewhere else in that stretch, or,
  once it's been alone 30 s, more often than not does one of her habits instead.
- **Dragging**: dropped, it falls onto the taskbar of that display with gravity, and from then on
  lives near that display's nearer bottom corner (the half of the screen it's in). Dropped further
  than 240 DIP from that corner, it walks back. The corner is remembered as before; a top corner
  saved by 1.0.0 means the bottom corner below it.
- **Anything the user does stops it where it is**: clicking it opens the panel from where it
  stands (the panel still opens toward the middle of the screen); dragging interrupts a walk or a
  fidget. Nothing happens on its own while the panel is open.
- **Size**, in Settings (first a menu of its own, behind a size icon): Smaller and Bigger, in steps
  from half her usual size to six times it (½, ¾, 1, 1.5, 2, 3, 4, 5, 6). She grows or shrinks where
  she stands, her feet on the taskbar, with the panel's chat card and icons moving out to suit. The
  size is remembered (`characterScale` in `preferences.json`), but she's never bigger than lets her
  panel, with all its icons, fit her screen, so Settings can always be reached; on a smaller screen
  she shrinks to fit, and grows back once there's room. The bigger she is, the further she strolls
  and the faster she walks. **Light mode** is in Settings too, above Size, in place of its own icon.
- **Spells** (a wand icon, in place of Bounce, which has been removed): a menu of ten spells (four
  in 2.0.0, six more in 2.1.0); the panel closes and she casts the one picked (`castSpell` in
  `src/main/index.ts`).
  - **Clones**: ten of her walk about the taskbar for thirty seconds, now and then waving.
  - **Teleport**: she vanishes into white motes and forms out of them elsewhere along the taskbar.
  - **Butterflies** (2.1.0): a swarm of magic butterflies bursts out of her and flutters away.
  - **Starfall**: shooting stars streak down her screen for ten seconds, under twinkling stars.
  - **Fireworks** (2.1.0): rockets burst over the screen in four kinds, then a finale.
  - **Blizzard** (2.1.0): snow blows across in gusts, frost creeps in, and a drift piles up.
  - **Thunderstorm** (2.1.0): clouds roll in, rain pours and lightning strikes, once beside her.
  - **Phoenix** (2.1.0): a bird of fire flies out of her, loops the loop and flies off.
  - **Vortex** (2.1.0): a portal swirls open mid-screen, pulls everything in and implodes.
  - **Explosion**: a fifteen-second chant under a rising pillar of magic circles, then a big bang.
  - The clones are in one window along the bottom of the screen that never takes the mouse or the
    focus (casting again starts a new lot), each wandering on its own timetable while she does her
    little spell. The other eight are pixel art too (their pixels twice the size of hers), drawn on
    a canvas in a click-through window over her display (`SpellEffects`, `SpellView`) while she
    acts them out; with Windows' reduced-motion setting they show still. The explosion's fireball
    cools from white through yellow, orange and red to smoke, and clicking her or picking her up
    during the chant calls it off.
- **Coming and going**: as the app starts she forms out of white motes, and when it's closed (the
  Close icon, or Quit in the tray) she dissolves into them, and only then does the app quit.
- With Windows' reduced-motion setting it still walks, but holds still otherwise (the first frame
  of each pose).
- Her shadow on the taskbar turns the accent colour while the panel is open, and she glows softly
  when the pointer is over her.
- **The chat card is her speech bubble**: a tail on its side nearest her points at her mouth, at
  any size, its base kept clear of the card's rounded corners (on a short card at a big size it
  slants up to her).

Tested with unit tests (where it stands and which corner it belongs to; choosing walks and
fidgets, walking, falling; the controller with fake timers: standing, strolling both ways,
fidgeting only after a quiet spell, stopping when clicked with the panel where it stands, nothing
while open, dangling while dragged, falling where dropped, walking back from far away, another
display, display changes, habits never repeated back to back; her size: saved and snapped, growing
where she stands, kept to what fits the screen, walking faster when bigger; the clones' window and
how they wander and wave; the vision's window and timetable; casting spells and the teleport;
closing, ignoring clicks while she vanishes; the spells' window, and the explosion called off only
during its chant; where the shooting stars, magic circles and blast are; the size steps in
Settings; the animations: every pose's frames, feet on the ground except at the top of the
hop and while carried (with no shadow while carried), the dozer's z's the right way round facing
left, each habit's and spell pose's length matching the main process, vanishing to nothing and
appearing whole, mirroring, the rig's three
views and face, looking up for the vision, the newer habits' crystal ball, butterfly, z's and
flared robe, the newest habits' orbs, bubbles, wisp (hidden behind her) and sneeze sparkles only
when asked, her long hair side on as one mass ending in clumps, the rasteriser's shading, form
shadows and outlines,
the shadows things cast) and
the real app: she stood on the taskbar, walked, sat down and later glanced
about on her own, with no errors; contact sheets of every frame drawn with the real CSS.

### Spells, and Light mode and Size in Settings

Later on the `character` branch: the Clones icon became the **Spells** menu (a wand), with Clones
joined by Starfall, Teleport and Explosion (above). To keep the stack short, the light or dark
mode icon and the Size icon went into **Settings**, as its first two rows (a Light mode switch,
and Size with − and +), leaving Morse Micro seven icons: Ask Claude, Jira, IT service desk,
Screenshot, Settings, Spells and Close. And she now **forms out of white motes** as the app
starts and **dissolves into them** when it's closed (Close, or Quit in the tray), the same
`appear` and `vanish` her teleport uses.

### The new name: Desktop Wizard

Also on the `character` branch, for version 2.0.0, the app is renamed from Desktop Assist to
Desktop Wizard: the installer's product name, and so the `.exe`, the uninstaller, the shortcuts, the
installer file (`Desktop Wizard-Setup-2.0.0.exe`), the data folder (`%APPDATA%\Desktop Wizard`),
the log (`desktop-wizard.log`), the screenshots folder (`Pictures\Desktop Wizard`, from the
tenant's `appName`) and every mention in the app and the docs.

- **Updating from 1.0.0 keeps everything** (`src/main/formerName.ts`): the first start renames
  `%APPDATA%\Desktop Assist` to the new name (or, if it can't, keeps using the old folder), so the
  preferences, the text box and the sign-ins carry on; and if Windows still starts
  `Desktop Assist.exe` at sign-in, "Start with Windows" moves to the new `.exe`. Screenshots taken
  before stay in `Pictures\Desktop Assist`.
- **Kept as they were**, because copies of 1.0.0 depend on them: the app ID
  (`com.morsemicro.desktopassist`), so the new version installs over the old one and the installer
  renames its shortcuts; the install folder (`desktop-assist`); and the text an update's signature
  signs (`desktop-assist-update …`), which 1.0.0 checks updates against. The release key's place
  (`~/.desktop-assist`) and the `DESKTOP_ASSIST_*` environment variables and the package names
  (`@desktop-assist/…`) keep the old name too, since nobody using the app sees them. The GitHub
  repository kept it until 2.1.1, when it was renamed `Camby10101/Desktop-Wizard`; releases are
  published there, and copies that still ask for the old name follow the rename (`ownDownloads()`
  in `src/main/updates.ts`).

Tested with unit tests: the data folder moved the first time and left alone after, the new name on
a PC that never had the old one, the old folder kept in use when it can't be moved, and "Start with
Windows" moved only when Windows still starts the old `.exe`.

### Six more spells (2.1.0)

On branch `2.1.0`, version 2.1.0 adds six spells, for ten in all: Butterflies, Fireworks, Blizzard,
Thunderstorm, Phoenix and Vortex (above). The menu lists her own tricks first, then the sky, then
the biggest. Each is drawn over the screen like starfall, in the same window, while she plays one
of her habits (`CAST_POSE` in `src/shared/spells.ts`): her little spell, a twirl, levitating, or a
butterfly coming to her finger.

- Each new spell has a file of its own in `src/renderer/src/lib/spells/`, and draws on a `Painter`
  (`lib/pixels.ts`), the one thing a spell needs from a canvas, so it can be drawn and tested away
  from a page. `SPELL_ART` in `spellArt.ts` says which spell draws what.
- `castSpell` is simpler: every spell but the clones and the teleport opens its window and plays
  its pose. The explosion's window now opens with her chant rather than following her pose, and is
  still called off if the chant is cut short.

Tested with unit tests (`moreSpells.test.ts`): each new spell draws plenty half way through,
moving or still, and nothing at its end; the fireworks' rockets, the storm's bolts and clouds, the
blizzard's build-up and frost, the vortex's size, the butterflies' flight and the phoenix's path.

### The screen saver, Stand still and No idle animations (2.2.0)

On branch `2.2.0`, version 2.2.0 adds:

- **A screen saver** (a sunset icon, after Spells): every screen fades to white as she vanishes,
  then a pixel-art scene fades in. On her screen, a banded evening sky with a striped sun setting
  behind four lines of rolling hills, clouds drifting, birds and fireflies, and her on the crest of
  the nearest, seen from behind (a new `back` pose in the rig: her hair over her back, nothing of
  her front showing), backlit with a rim of warm light, swaying in the breeze, her long shadow
  toward us; on her other screens, a night sky with shooting stars falling without end. Moving the
  mouse, a click or a key ends it: the scenes fade away and she forms again on the taskbar.
  `ScreenSaver` (`src/main/screenSaver.ts`) opens a window over the whole of each display, at the
  `'screen-saver'` always-on-top level so it covers the taskbar; `ScreenSaverView` draws the
  scenes (`lib/screensaver/`); `BubbleController.sleep()` and `wake()` take her away and bring her
  back.
- **Stand still** and **No idle animations** in Settings, both off to start with: she stays where
  she is (not even walking back after a drop), or stops doing her habits on her own, or both. They
  apply at once and are remembered (`standStill` and `noIdles` in `preferences.json`).
- **Jira notifications stay new until they're seen**: no longer marked seen two seconds after the
  tab opens, but each when it's opened (`notificationsRead` in `atlassian.json`), and the rest when
  the Jira page closes. Requests' news likewise, when the service desk page closes.

Tested with unit tests: the screen saver's windows (one per display, the sunset on hers, only its
own pages heard, fading before closing, closing at once on quitting) and scenes (dithering, her on
the crest, the sun and clouds moving slowly, stars falling without end, her from behind, backlit);
her sleeping and waking; the settings (standing still, no idle animations, both, changed mid-walk,
no walk back after a drop); and notifications marked seen one at a time.

## 8. Milestones

- **0** ✅ **Foundation**: Everything in §7 works in `npm run dev` and in the unsigned installer. Unit tests and lint pass.
- **1** ✅ **Chat with Claude**: See §7b.
- **2.1** ✅ **Bubble fixes**: See §7c.
- **3** ✅ **JumpCloud sign-in**: See §7d. Combines the earlier plan's M2 (sign-in) and M3 (backend), using the direct option (B).
- **3.1** ✅ **Each person's own Claude**: Questions open in Claude Desktop, against each person's own usage limit. See §7e.
- **3.2** ✅ **Apps list, Uninstall, fixes**: The user's JumpCloud portal apps in the panel; Uninstall in Settings; the bubble, notification and auto-send fixes. See §7f.
- **4** ✅ **Day-to-day improvements**: App logos, favourites, the service desk icon, screenshots keeping the page, the unresponsive bubble fixed, no tooltip, light/dark mode. See §7g.
- **5** ✅ **Jira and the service desk**: The app-opening spinner, and Atlassian ideas 1 to 9. See §7h.
- **5.1** ✅ **The bubble on top after starting**: always-on-top that survives a full-screen app. See §7h.
- **5.2** ✅ **The bubble kept in front, and Check for updates**: the startup front check; updating from GitHub releases, signed with a release key; the `.exe` locked down; version 1.0.0, the first release. See §7h.
- **6** 🧪 **The character** (on trial, branch `character`): the bubble as an animated character on the taskbar near a bottom corner, in a choice of sizes, with a Spells menu (Clones, Starfall, Teleport, Explosion) in place of Bounce; light or dark mode and her size in Settings; forming out of white motes at start-up and dissolving into them on Close. Six more spells in 2.1.0; the screen saver, Stand still and No idle animations in 2.2.0 (branch `2.2.0`). See §7i.
- 7 (next): To be chosen. Candidates:
  - Shipping: code signing (no "unrecognised app" warning), silent deployment through JumpCloud (with Claude Desktop), CI on GitHub Actions (tests and the installer on every pull request, and building the release), a "What's new" note after an update
  - Bubble and screenshots: a keyboard shortcut to open the panel and to take a screenshot, snipping a region or a window, pasting an image into the text box, hiding during full-screen apps and presentations, a first-run tour
  - Apps and JumpCloud: recently opened apps near the top, arrow keys in the grid, company quick links that aren't JumpCloud apps, a password-expiry reminder
  - Help and Claude: quick prompts ("Explain this error", "Summarise this"), "Send my logs to IT", a stand-up helper (idea 10 in §7h)
- later : Hiding during full-screen apps, company integrations (as claude.ai organization skills or plugins, now that questions go to Claude Desktop), macOS. For the built-in chat: Claude-requested screenshots (as a tool), saved history, a gateway for per-user audit

## 9. What we need from admins

Step-by-step instructions are in [CLAUDE_DESKTOP_SETUP.md](CLAUDE_DESKTOP_SETUP.md) (3.1),
[APPS_SETUP.md](APPS_SETUP.md) (3.2), [ATLASSIAN_SETUP.md](ATLASSIAN_SETUP.md) (M5) and
[JUMPCLOUD_SETUP.md](JUMPCLOUD_SETUP.md) (built-in chat).

- **JumpCloud admin, Apps list (3.2):** turn on **MCP Server for users** (Settings → JumpCloud AI).
- **Atlassian admin, Jira and the service desk (M5):** usually nothing: Atlassian's Rovo MCP
  server must stay on, and its domain settings must keep allowing local apps (`localhost` /
  `127.0.0.1`, which they do by default).

- **Claude Desktop (3.1):** installed on each PC (MSIX, deployable machine-wide), and people
  signed in to the Morse Micro claude.ai organization. Recommended: the `forceLoginOrgUUID`
  policy, so it can't be signed in to a personal account. Usage limits stay in claude.ai.
- **JumpCloud admin (built-in chat only):** a Custom OIDC app. Client authentication
  **Public (None PKCE)**; grant types Authorization Code + Refresh Token; redirect URI
  `http://127.0.0.1:47621/callback`; scopes `openid email profile offline_access`; assigned to the
  user groups who should have Desktop Wizard. It gives the **client ID**.
- **Claude Console admin (built-in chat only):** a workspace for Desktop Wizard, a
  service account with access to it, the JumpCloud issuer, and a federation rule for it. They
  give the **organization, federation rule and service account IDs**.
- **Code-signing certificate (M4)** (e.g. Azure Trusted Signing). Unsigned installers trigger
  SmartScreen.

## 10. Decisions

**Made**

- Attach latest → thumbnail chip
- Screenshots → `Pictures\Desktop Wizard`, kept forever
- Capture → the screen the bubble is on
- Settings (M0) → Start with Windows, Open screenshots folder, Clear text box
- Bounce → glides back to the corner when stopped (removed on the `character` branch, replaced by
  Clones, now one of her spells)
- Close → quits immediately
- M1 credentials → the user's own API key (replaced in M3)
- M3 credentials → JumpCloud sign-in, with Claude reached through Workload Identity Federation
  directly from the app (option B, no server)
- Expired sign-in → keep the conversation; Log out → clear it
- Default response style → Fast (`low` effort)
- Chat history → current session only (for now)
- 3.1 usage limits → questions open in Claude Desktop, using each person's own claude.ai account
  and limit (§7e). The built-in chat stays as a tenant option (`chatApp`)
- 3.1 screenshots → copied to the clipboard; several stacked into one image
- 3.1 sending → Desktop Wizard sends the question (and pastes screenshots) in Claude for the user,
  on by default, guarded by checking Claude's focused text box holds exactly the question (3.2)
- 3.2 apps → the user's JumpCloud User Portal apps, from JumpCloud's MCP Server for Users, each
  user connecting once in the browser; no secret in the app
- 3.2 uninstall → from Settings, through the installer's own uninstaller; user data kept
- M5 Atlassian → each person connects once through Atlassian's Remote MCP server (no secret in the
  app), sharing the Apps list's connection code; Rovo search left out (it costs Rovo credits)
- M5 notifications → worked out in Desktop Wizard from Jira (assignee changes by someone else,
  mentions of the user), checked every five minutes; Windows notifications only for IT requests
- M5 new requests → filled in on the panel, finished and sent on the portal (the request type's
  own form), not created through Jira
- 5.2 updates → releases of the public GitHub repository, each installer signed with a release key
  whose private half stays off GitHub, so the GitHub account alone can't push an update
- 2.0.0 name → Desktop Wizard (Desktop Assist up to 1.0.0); the app ID, the install folder and the
  update signature text keep the old name, so the update installs over 1.0.0 and keeps its data

**Open**

1. Keep or archive the Console workspace, service account and federation rule now that Morse
   Micro uses Claude Desktop? (Archiving the rule stops the Console credit being spent through
   it; keeping it allows switching back.)
2. Built-in chat only: should chat history be saved across restarts later?

## 11. Notes

- Keep the repo **outside OneDrive**. `node_modules` plus OneDrive sync locks break Electron builds.
- The logo is `tenants/morse-micro/logo.png`: the Morse Micro "Mμ" mark cut to a circle. It's
  the bubble, the tray icon, and the icon of the `.exe`, its Start menu shortcut and the
  installer. Replacing the file is all it takes to change them.
