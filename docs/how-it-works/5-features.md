## 20. Asking Claude

**Files:** `claudeDesktop.ts`, `sendInClaude.ts` · **Job:** get a question to Claude. **Used by:**
`ipc.ts`, when the text box is sent.

Questions go to **Claude Desktop**: the question opens in the Claude Desktop app, in the person's
own Claude account, so the app needs no Claude sign-in of its own, holds no API key, and never
calls Claude itself. Each time the panel opens it asks `isInstalled()`; if nothing on the PC opens
`claude://` links, a line above the text box says Claude Desktop isn't installed, with a
**Download** button for Claude's download page.

```figure
ask
```

#### `ClaudeDesktop.ask(text, attachments)` (in `claudeDesktop.ts`)

Checks there's something to ask, that it's at most 12,000 characters (Claude Desktop cuts longer
ones short) and that something on the PC opens `claude://` links (Claude Desktop registers them).
Then it copies any screenshots to the clipboard, stacked into one image, and opens a new chat with
the question typed in:

```ts
export const NEW_CHAT_LINK = 'claude://claude.ai/new'

export function newChatLink(text: string): string {
  // encodeURIComponent rather than URLSearchParams, which writes spaces as "+": a reader that
  // decodes with decodeURIComponent would show those as plus signs.
  return text.trim() ? `${NEW_CHAT_LINK}?q=${encodeURIComponent(text)}` : NEW_CHAT_LINK
}
```

It answers straight away (the panel closes and the draft is cleared), and finishes in the
background with `finish()`: with **Send in Claude automatically** on, it runs `sendInClaude()`;
otherwise, or if that couldn't send, a Windows notification says what's left to do (press Ctrl+V for
the screenshot, or Enter).

#### `sendInClaude()` (in `sendInClaude.ts`)

A hidden PowerShell helper that uses UI Automation to send the question. It waits until the focused
text box belongs to Claude Desktop **and holds exactly the question** (compared by a fingerprint of
the whole text), then presses Ctrl+V (if there's a screenshot) and Enter, checking again before each
key. If the box holds anything else, such as an unsent draft of the user's, it presses nothing.

> **Security**
> Pressing keys in another app is the riskiest thing the app does, so the helper is as careful as it
> can be: it never presses a key anywhere but a Claude Desktop text box holding exactly this
> question, and the question reaches PowerShell only as base64, so a question full of PowerShell
> code is just text.

## 21. Google: signing in, and Mail

**Folder:** `src/main/google/` · **Job:** the user's Google account, and their Gmail inbox,
read-only. **Used by:** `index.ts`, which makes both, and `ipc.ts`.

To read anyone's mail the app needs Google's permission, so each edition has its own **OAuth
client** in Google Cloud: `google.clientId` in `tenant.json`, and `google.clientSecret`, which
Google hands out for desktop apps but doesn't treat as a secret (an app installed on people's PCs
can't keep one; PKCE is what protects the sign-in). The edition for anyone keeps both in a
`google.local.json` beside `tenant.json` instead, which git ignores and the build reads in place of
`google`, so its public repository doesn't hold them. [GOOGLE_SETUP.md](../GOOGLE_SETUP.md) says how
to make one. Until there's a client ID, the account's state is `not-set-up` and the Mail page says
so; the Google apps page still works, opening each app in whichever account the browser picks.

```figure
signIn
```

#### `listenForRedirect()` (in `loopback.ts`)

Where the browser comes back to after signing in. It starts a web server on `127.0.0.1`, which
nothing beyond this PC can reach, on a port the system picks (`port` 0), and answers one kind of
request: a `GET` of the root path carrying a `code` or an `error`. Anything else gets a 404. It
sends the browser a short page saying the tab can be closed, then shuts down; so do a cancel and
five minutes without an answer.

```ts
server.listen(port, '127.0.0.1', () => {
  redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  timer = setTimeout(() => finish(() => settle.reject(new SignInTimeoutError())), timeoutMs)
  resolveListener({
    redirectUri,
    result,
    close: () => finish(() => settle.reject(new SignInCancelledError())),
  })
})
```

> **Why it's built this way**
> A fixed port can be taken by another program, and then nobody could sign in. Google lets a
> desktop app come back to any port on `127.0.0.1` (the "loopback" method of RFC 8252), so each
> sign-in gets a free port of its own, and its address goes to Google with the sign-in.

#### `GoogleAccount.signIn()` (in `GoogleAccount.ts`)

Starts the listener, makes a fresh PKCE **verifier** (32 random bytes) and **state** (16), and
opens Google's sign-in page in the browser, with everything Google needs in its address:

```ts
url.search = new URLSearchParams({
  client_id: this.deps.clientId,
  redirect_uri: listener.redirectUri,
  response_type: 'code',
  scope: SCOPES.join(' '),
  code_challenge: base64url(createHash('sha256').update(verifier).digest()),
  code_challenge_method: 'S256',
  state: expected,
  // A refresh token, so the sign-in lasts; consent is asked each time, or Google gives none.
  access_type: 'offline',
  prompt: 'consent',
  include_granted_scopes: 'true',
  ...(before ? { login_hint: before.user.email } : {}),
}).toString()
```

`SCOPES` are `openid`, `email`, `profile` and `gmail.readonly`: who the user is, and reading their
mail. When the browser comes back, the `state` must be the one made here, or the sign-in is turned
down. The code is swapped for tokens at Google's token endpoint, sent with the verifier, which only
this copy of the app knows. The answer's ID token says who signed in: `userFrom()` takes their
address and name from it, having checked it was issued by Google (`iss`) for this app (`aud`). The
refresh token, who it's for and which scopes they allowed are then saved, encrypted, with
`SecretStore` in `google.bin`; the access token is kept in memory only.

What's broadcast to the pages, `GoogleState`, says only how the sign-in stands and who's signed
in, and whether they let the app read their mail (`canReadMail`: Google's consent screen lets them
untick it). `index.ts` passes each change on to the pages and to the inbox, and brings the panel
back once a sign-in that sent the user to their browser is over, still on the page they signed in
from (section 24 says how):

```ts
onState: (state) => {
  broadcast(IPC.googleState, state)
  mail.accountChanged(state)
  // Signing in took the user to their browser; bring the panel back once it's done (on the
  // page they signed in from, which PanelView keeps while signing in).
  if (googleStatus === 'signing-in' && state.status !== 'signing-in') bubble.expand()
  googleStatus = state.status
},
```

> **Security**
> No token ever leaves the main process. The pages are told who's signed in, and ask the main
> process for mail; it's the main process that sends the access token to Gmail. A page that went
> wrong couldn't hand the user's Google sign-in to anyone, because it never has it.

#### `accessToken()`

Every request to Gmail starts by asking for an access token. One that's good for at least another
minute (`EXPIRY_MARGIN_MS`) is used as it is; otherwise the refresh token gets a new one:

```ts
async accessToken(): Promise<string> {
  if (!this.saved) throw new GoogleSignInRequiredError()
  if (this.access && this.access.expires > this.now()) return this.access.token
  this.refreshing ??= this.refresh().finally(() => {
    this.refreshing = null
  })
  return this.refreshing
}
```

> **Why it's built this way**
> A check of the inbox sends several requests to Gmail at once, and each asks for a token. Without
> `refreshing`, a token that had just run out would send several refreshes to Google at the same
> moment. With it, the first caller starts the refresh and the rest wait for the same promise: one
> refresh however many ask, which is called **single flight**.

If Google refuses the refresh token (`invalid_grant`: it expired, or the user removed the app from
their Google account), the user is signed out, with a message saying why. If Google can't be
reached at all, they stay signed in, and the next check tries again. A `generation` number, raised
at every sign-in and sign-out, makes sure an answer that arrives after the user has signed out is
thrown away rather than signing them back in.

#### `signOut()`

Forgets the sign-in here first (the file, and the tokens in memory), then asks Google to
**revoke** the refresh token, so it can't be used again even if a copy survived somewhere. If
Google can't be reached, the sign-in is still forgotten here.

#### `Mail` (in `Mail.ts`)

The inbox. `accountChanged()` starts it once someone's signed in and has allowed reading their
mail: it checks at once, then every two minutes (`POLL_MS`). Signed out, it stops and forgets the
list.

```figure
mail
```

Each check asks Gmail for two lists at once: the newest 25 emails in the inbox (`INBOX_SIZE`), and
the inbox's unread ones. A list gives only IDs, so it then fetches each email's sender, subject and
date (`format=metadata`), five at a time, but only for the IDs it hasn't fetched before; the rest
come from the last check. Whether each is unread is taken from the second list every time, since
that changes as the user reads their mail elsewhere.

What's new is what's **fresh**: unread, and arrived since the Mail page was last looked at
(`seenUntil`, saved in `mail.json`). How many are fresh goes to the page, for a dot on the Mail
icon, and one that wasn't fresh at the last check makes her hop up holding a scroll:

```ts
const fresh = messages.filter((m) => m.unread && Date.parse(m.date) > seenUntil)
const freshIds = new Set(fresh.map((m) => m.id))
if (this.freshIds && fresh.some((m) => !this.freshIds!.has(m.id))) this.deps.onNews()
this.freshIds = freshIds

// in index.ts
onNews: () => bubble.react('scroll'),
```

> **Good to know**
> `freshIds` is `null` until the first check, so whatever is in the inbox when the app starts
> never makes her hop. The very first time, `seenUntil` is set to now, so mail from before the app
> was installed doesn't count as new either. Opening the Mail page, and closing it, calls
> `markSeen()`, which moves `seenUntil` up to now: the dot goes, and only mail after that counts.

`search(query)` hands the words to Gmail's own search, so anything that works in Gmail's search
box works here (`from:ada invoice`), and shows the top 20 (`SEARCH_SIZE`). `open(id)` fetches one
email whole (`format=full`) and turns it into text with `mailText.ts` (below). `gmailLink(threadId)`
is its conversation in Gmail on the web, in the signed-in account. A request Gmail turns down with
a 401 gets a new access token and is tried once more, and `problem()` turns each kind of failure
into words the user can act on ("Gmail is busy. Try again in a minute.").

> **Security**
> The sign-in only allows reading (`gmail.readonly`), so nothing here can send, change or delete
> an email, or even mark one read: an email opened in the panel is still unread in Gmail.

#### `mailText.ts`: an email as text

Emails come from anyone, so nothing in them is trusted. `textParts()` finds the parts that make up
an email's text, taking its plain-text version where it offers one and leaving attachments out
(only their names are kept, for the page to list); `partText()` decodes a part in the character set
it says it's in. An email that's only HTML goes through `htmlToText()`:

```ts
export function htmlToText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(head|style|script|title|template|noscript|svg)\b[\s\S]*?<\/\1\s*>/gi, '')
    // Line breaks in HTML source are just spaces; the tags say where lines end.
    .replace(/\s+/g, ' ')
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(new RegExp(`</?(?:${BLOCKS})\\b[^>]*>`, 'gi'), '\n')
    .replace(/<\/t[dh]\s*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
  return cleanText(decodeEntities(text))
}
```

Styles and scripts go first, with everything inside them; paragraphs, line breaks and list items
become new lines; every other tag is dropped; and `&amp;` and its kind become the characters they
stand for. `messageOf()` cuts an email longer than 50,000 characters (`MAX_BODY_CHARS`) short, and
says so.

> **Security**
> An email's HTML is never shown as HTML, so it can't run a script, load a picture (or a tracking
> pixel that tells the sender it was read), or dress up a fake button. The page gets plain text,
> and React shows it as text. It's plainer than Gmail, which is what Open in Gmail is for.

#### Opening Google's apps

The Google apps page sends an app's ID; `ipc.ts` makes its address with `googleAppUrl()` (in
section 12), and opens it in the browser, in the account signed in here:

```ts
handle(IPC.appsOpen, z.enum(GOOGLE_APP_IDS), async (id) => {
  const app = GOOGLE_APPS.find((one) => one.id === id)!
  await ctx.openBrowser(googleAppUrl(app, ctx.google.user?.email ?? null))
  // The browser is coming to the front; get out of its way.
  ctx.controller.collapse()
})
```

## 22. Updates and housekeeping

**Files:** `updates.ts`, `actions.ts`, `tenant.ts`, `uninstall.ts`, `debugging.ts`, `tray.ts`,
`log.ts` · **Job:** the jobs round the edges.

#### `Updater.checkAndInstall()` (in `updates.ts`)

Settings → Check for updates. It's offered only when the tenant says where releases come from
(`updates` in `tenant.json`: a public GitHub repository and the release key's public half). The
general edition has no `updates` yet, so its Settings has no Check for updates until it's given
both. It asks GitHub's API for that repository's releases and takes the **highest version** with an
installer attached (`newestRelease()`, ignoring drafts and
pre-releases). If that's newer than this copy, it downloads the installer to
`%TEMP%\Desktop Wizard update`, checking three things as it goes: the size GitHub states, the SHA-256
GitHub states, and the release key's **signature**. Only then does it start the installer on its own
(`--updated /S --force-run`: an update, silently, then start the new version), show "Updating to …"
and quit.

```ts
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate) // '2.4.1' or 'v2.4.1' → [2, 4, 1]
  const b = parseVersion(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i]! > b[i]! // part by part, as numbers: 2.10.0 is after 2.9.0
  }
  return false
}

/** What a release's signature signs: the version and the installer's SHA-256. */
export function signedText(version: string, sha256: string): string {
  return `desktop-assist-update ${version} sha256:${sha256}`
}

export function isSigned(publicKey: string, version: string, sha256: string, signature: Uint8Array) {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' })
    if (key.asymmetricKeyType !== 'ed25519') return false
    return verify(null, Buffer.from(signedText(version, sha256)), key, signature)
  } catch {
    return false
  }
}
```

> **Security**
> The update installs with the user's rights and runs whatever it contains, so it must really be
> ours. The release key's private half never leaves the PC that builds releases; `tenant.json` holds
> only the public half. Someone who got into the GitHub account could upload an installer, but not
> sign it, and an unsigned or altered file is deleted, never run. Signing the version as well as the
> hash stops a genuine **older** installer being passed off as a newer release.

> **Good to know**
> Versions are compared as numbers, part by part, never as text: as text, "2.10.0" sorts before
> "2.9.0". The updater also takes the highest version, not the newest-dated release, so publishing a
> fix to an old version can't send everyone backwards.

#### The rest

| File           | Job                                                                                                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `actions.ts`   | The icons' commands: screenshot (through `whileHidden`), the screen saver, close.                                                                                                         |
| `tenant.ts`    | `TenantSchema`: checks `tenant.json` at start-up (known icons, a `#RRGGBB` colour, `google` for the Mail icon, and so on). `DevOverrideSchema`: a development run's own settings (below). |
| `uninstall.ts` | Settings → Uninstall: turns off Start with Windows, starts the installer's uninstaller, and quits.                                                                                        |
| `debugging.ts` | The switches an installed copy refuses to start with (section 14).                                                                                                                        |
| `tray.ts`      | The tray icon (the tenant's `logo.png`) and its menu (Open, Quit).                                                                                                                        |
| `log.ts`       | `%APPDATA%\Desktop Wizard\logs\desktop-wizard.log`, started afresh when it gets large.                                                                                                    |

```ts
export const DEBUG_SWITCHES = [
  'remote-debugging-port', 'remote-debugging-pipe', // Chromium's: drive the pages
  'inspect', 'inspect-brk', 'inspect-port', 'inspect-wait', // Node's: drive the main process
]
```

> **Security**
> With remote debugging switched on, another program on the PC could drive the app's pages, and
> through their bridge read the user's Gmail. An installed copy refuses to start with any of these
> switches, and Node's are also switched off inside the `.exe` itself (Part 7).

A development run can be given settings of its own without touching `tenant.json`: a JSON file
named by the `DESKTOP_ASSIST_DEV_CONFIG` environment variable can set its own Google client, its
start page, where updates come from, and where Google's sign-in and Gmail are (`googleEndpoints`),
so it can be tried against a test server instead of Google. An installed copy never reads the file,
and a test server's address must be `https`, or plain `http` only to `127.0.0.1`, so even a
development run never sends a sign-in unencrypted across a network.
