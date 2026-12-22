# Google sign-in and Mail

[← Code Guide](CODE_GUIDE.md)

This part covers how Desktop Wizard signs in to the user's Google account and reads their Gmail.
The person signs in once, with Google, in their normal browser. The app keeps a long-lived _refresh
token_, encrypted on disk, and uses it to get short-lived _access tokens_ for the Gmail API. With
them, the Mail page lists the newest emails in the inbox, searches all their mail and opens an
email as text, and the Google apps page opens Google's apps in the same account. All of it runs in
the main process: the pages only ever learn who is signed in (`GoogleState` in
`src/shared/types.ts`) and the emails as text (`MailFeed`, `MailMessage`), never a token.

Google has to know the app first: a Google Cloud project with an OAuth client for a desktop app,
whose client ID goes in `tenant.json` (`google`; see [GOOGLE_SETUP.md](../GOOGLE_SETUP.md)). Until
there is one, the state is `not-set-up` and the Mail page says so; the Google apps page still works,
opening each app in whatever account the browser is using.

Four files do the work: `loopback.ts` catches the browser coming back from Google's sign-in page,
`GoogleAccount.ts` owns the sign-in and the tokens, `mailText.ts` turns Gmail's answers into text,
and `Mail.ts` keeps the inbox up to date. `storage/SecretStore.ts` keeps the refresh token
encrypted. `start()` in `src/main/index.ts` creates them and wires them together (see
[The Google account and Mail](2-main-startup.md#the-google-account-and-mail)).

**Signing in**

1. The user clicks **Sign in with Google** on the Mail page (or on the Google apps page, or in
   the settings menu).
   `window.assist.google.signIn()` → IPC `assist:google-sign-in` → `GoogleAccount.signIn()`, which
   sets the state to `signing-in`. The call returns at once; the page follows along through
   `assist:google-state`.
2. `signIn()` starts a tiny web server on `127.0.0.1`, on a port the system picks
   (`listenForRedirect()` in `loopback.ts`).
3. It builds the address of Google's sign-in page, with the app's client ID, the server's address
   to come back to, the _scopes_ it asks for (who the user is, and reading their mail), a fresh
   PKCE challenge and a fresh `state`, and opens it in the default browser.
4. The user signs in at Google and allows Desktop Wizard to read their mail. Google sends the
   browser back to `http://127.0.0.1:<port>/?code=…&state=…`. The little server answers "You can
   close this tab", stops, and hands the address to `signIn()`.
5. `signIn()` checks `state`, then swaps the code (plus the PKCE secret that only this app knows)
   for tokens at Google's token endpoint, and reads who signed in from the ID token.
6. The refresh token, who it's for and what they allowed are saved encrypted (`google.bin`,
   through `SecretStore`), and the state becomes `signed-in`. `index.ts` brings the panel back, and
   `Mail` starts checking the inbox.

**Starting up**

`GoogleAccount.init()` reads `google.bin`. If there's a sign-in, the state is `signed-in` straight
away, without asking Google anything; the first request to Gmail gets an access token then (see
`accessToken()`). If there isn't, or the file can't be read, it's `signed-out`.

**Reading mail**

1. Once someone is signed in and allowed it, `Mail.accountChanged()` starts checking the inbox,
   then and every 2 minutes.
2. `Mail.check()` asks the Gmail API for the 25 newest emails in the inbox and for the inbox's
   unread ones, fetches the headers of any email it hasn't seen before, and broadcasts the list
   (`assist:mail-feed`).
3. An email that's unread and newer than the newest one the Mail page has shown is _fresh_. The
   Mail icon gets a dot while there are any, and when a new one appears she hops up holding a
   scroll. Opening and closing the Mail page marks what it showed as seen (`markSeen()`,
   remembered in `mail.json`).
4. Every request carries an access token from `GoogleAccount.accessToken()`, which renews it with
   the refresh token when it runs out (about every hour).

**Opening an email**

`window.assist.mail.open(id)` → IPC `assist:mail-open` → `Mail.open()` fetches the whole email,
picks its text (`textParts()` in `mailText.ts`), turns HTML into plain text there and then, and
answers with a `MailMessage`. The page shows `body` as text. **Open in Gmail** opens the
conversation on the web, in the signed-in account, for replying, attachments and pictures.

**Signing out**

`GoogleAccount.signOut()` forgets the tokens, deletes `google.bin`, and asks Google to revoke the
refresh token, so it can't be used again. `Mail` stops checking and forgets the list.

**Why it's built this way**

- **No secret in the app.** An app installed on people's PCs can't keep a secret: anyone can read
  it out of the `.exe`. Google's answer, for desktop apps, is _PKCE_ (Proof Key for Code Exchange,
  RFC 7636): for each sign-in the app makes a random secret, the _verifier_, and sends Google only
  its SHA-256 hash, the _challenge_. To swap the code for tokens it must show the verifier, which
  never leaves the main process. So a program that sees the code on its way back (another app
  listening on the PC, say) can't use it.
- **`state` ties the answer to the question.** A random value goes out with the sign-in and must
  come back unchanged. An answer with any other `state` (a crafted link that sends the browser to
  the listener with someone else's code, say) is turned down.
- **The listener is on this PC only.** It listens on `127.0.0.1`, which other computers can't
  reach, on a port picked at random for each sign-in, answers only one request with a code (or an
  error) at its root, and stops after that, a cancel or five minutes. Plain `http` is fine because
  the request never leaves the PC.
- **Tokens never reach the pages.** The refresh token is kept encrypted for the Windows user
  (`SecretStore`, through Electron's `safeStorage`: Windows DPAPI, or the Keychain on a Mac);
  access tokens are kept in memory. Nothing that answers a page returns a token: the pages see the
  state and the emails, and the main process builds every address the browser opens from IDs it
  has checked. A page with a bug, or a script slipped into one, can read only what the pages can
  already see.
- **Read-only.** The only Gmail scope asked for is `gmail.readonly`: Google refuses anything that
  would send, change or delete mail, whatever the code does. Opening an email here doesn't even
  mark it read.
- **An email's HTML is never shown as HTML.** Emails come from anyone. `htmlToText()` turns HTML
  into plain text in the main process, and the page shows it as text, so nothing in an email can
  run, load a picture (no tracking pixels) or dress itself up as part of the app.

---

## `src/main/google/loopback.ts`: catching the browser's return

After the user signs in, Google has to send the browser somewhere the app can see the `code`. A
desktop app has no website, so it uses a **loopback redirect** (RFC 8252, the standard for native
apps, which Google recommends for desktop apps): for each sign-in the app runs a tiny web server on
`127.0.0.1`, the PC's address for itself, which other computers can't reach. A Desktop app client
in Google Cloud takes `http://127.0.0.1` on any port, so the port can be whatever is free.
`index.ts` passes `listenForRedirect` to `GoogleAccount` as `listen`, and `signIn()` starts one
listener per sign-in. It uses Node's built-in `http` module, which works in Electron's main process.

### `RedirectListener`

<!-- code: apps/desktop/src/main/google/loopback.ts#RedirectListener -->

[`src/main/google/loopback.ts`, lines 4–12](../../apps/desktop/src/main/google/loopback.ts#L4-L12)

```ts
/** Waiting for the browser to come back from the sign-in page. */
export interface RedirectListener {
  /** What the sign-in page must send the browser back to: http://127.0.0.1:<port>. */
  redirectUri: string
  /** The full URL the browser came back to, including `code` and `state` (or `error`). */
  result: Promise<string>
  /** Stops waiting (cancel); `result` then rejects with SignInCancelledError. */
  close(): void
}
```

<!-- /code -->

What `listenForRedirect()` hands back once the server is listening.

- `redirectUri`: as its comment says, the address the sign-in page must send the browser back to,
  such as `http://127.0.0.1:53817`. `signIn()` puts it in the sign-in address and again in the
  request that swaps the code: Google only accepts the swap if the two match exactly.
- `result: Promise<string>`: settles once: with the address the browser came back to, or with an
  error for a cancel or the timeout.
- `close()`: cancels the wait. `GoogleAccount` calls it from `cancelSignIn()` and `signOut()`, and
  always when a sign-in ends.

### `SignInCancelledError` and `SignInTimeoutError`

<!-- code: apps/desktop/src/main/google/loopback.ts#SignInCancelledError,SignInTimeoutError -->

[`src/main/google/loopback.ts`, lines 14–24](../../apps/desktop/src/main/google/loopback.ts#L14-L24)

```ts
export class SignInCancelledError extends Error {
  constructor() {
    super('Sign-in was cancelled')
  }
}

export class SignInTimeoutError extends Error {
  constructor() {
    super('Sign-in took too long')
  }
}
```

<!-- /code -->

The two ways `result` can fail. `messageFor()` in `GoogleAccount.ts` says nothing for a cancel (the
user chose it) and "Signing in took too long. Try again." for a timeout.

- `extends Error`: a custom error class, so other code can tell the cases apart with `instanceof`.

### `listenForRedirect()`

<!-- code: apps/desktop/src/main/google/loopback.ts#listenForRedirect -->

[`src/main/google/loopback.ts`, lines 26–87](../../apps/desktop/src/main/google/loopback.ts#L26-L87)

```ts
/**
 * Starts a one-shot web server on 127.0.0.1 that catches the browser's redirect after sign-in
 * (the "loopback" method for desktop apps, RFC 8252, which Google recommends for them). It listens
 * only on this PC, on a port the system picks (`port` 0, the default) unless one is given, and
 * only for a request to the root path that carries `code` or `error`. It answers the browser with a
 * short page saying it can close the tab, and shuts down after that, a cancel, or the timeout.
 */
export function listenForRedirect(
  options: { port?: number; timeoutMs?: number } = {},
): Promise<RedirectListener> {
  const { port = 0, timeoutMs = 5 * 60_000 } = options
  return new Promise((resolveListener, rejectListener) => {
    let settle: { resolve: (url: string) => void; reject: (error: Error) => void }
    const result = new Promise<string>((resolve, reject) => (settle = { resolve, reject }))
    result.catch(() => {}) // a rejection nobody awaited yet (cancel before the caller waits)

    let redirectUri = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    const server: Server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', redirectUri)
      const answer = url.searchParams.has('code') || url.searchParams.has('error')
      if (req.method !== 'GET' || url.pathname !== '/' || !answer) {
        res.writeHead(404).end()
        return
      }
      const error = url.searchParams.get('error_description') ?? url.searchParams.get('error')
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      })
      // Shut down only once the page has been sent.
      res.end(callbackPage(error), () => finish(() => settle.resolve(url.href)))
    })

    let done = false
    const finish = (then: () => void) => {
      if (done) return
      done = true
      clearTimeout(timer)
      server.close()
      server.closeAllConnections()
      then()
    }

    server.once('error', (error: NodeJS.ErrnoException) => {
      rejectListener(
        error.code === 'EADDRINUSE'
          ? new Error(`Port ${port} is in use by another program, so sign-in can't finish.`)
          : error,
      )
    })
    server.listen(port, '127.0.0.1', () => {
      redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      timer = setTimeout(() => finish(() => settle.reject(new SignInTimeoutError())), timeoutMs)
      resolveListener({
        redirectUri,
        result,
        close: () => finish(() => settle.reject(new SignInCancelledError())),
      })
    })
  })
}
```

<!-- /code -->

Starts the one-shot server and returns once it's actually listening, which lets `signIn()` be sure
it's there before it opens the browser.

- `options: { port?: number; timeoutMs?: number } = {}`: both optional. `index.ts` gives neither,
  so the system picks the port and the wait is five minutes; the tests give a port of their own and
  a short timeout.
- `port = 0`: as the comment says, port 0 asks the system for any free port. Nothing has to be kept
  free on the PC for the sign-in, and nobody can guess the port in advance.
- `return new Promise((resolveListener, rejectListener) =>`: the outer promise resolves with the
  `RedirectListener` once the server is listening, or rejects if it can't start.
- `const result = new Promise<string>((resolve, reject) => (settle = { resolve, reject }))`: creates
  `result` and keeps its `resolve` and `reject` functions in `settle`, so the request handler, the
  timer and `close()` can settle it later. (The function given to `new Promise` runs at once, so
  `settle` is set straight away.)
- `result.catch(() => {})`: as the comment says, if `close()` is called before anyone waits on
  `result`, Node would report an unhandled rejection. This empty handler prevents that; anyone who
  awaits `result` later still gets the error.
- `new URL(req.url ?? '/', redirectUri)`: `req.url` is only the path and query (`/?code=…`), so the
  server's own address is added to get a full one.
- `const answer = url.searchParams.has('code') || url.searchParams.has('error')`: Google's answer
  carries a `code`, or an `error` if the user said no.
- `if (req.method !== 'GET' || url.pathname !== '/' || !answer)`: anything else, such as the
  browser asking for `/favicon.ico`, gets a 404 and doesn't end the wait.
- `url.searchParams.get('error_description') ?? url.searchParams.get('error')`: if Google sent back
  an error, the page says so. The address is still handed on, and `signIn()` turns it into the
  proper message.
- `'cache-control': 'no-store'`: the browser shouldn't keep a copy of a page whose address holds a
  one-time code.
- `res.end(callbackPage(error), () => finish(() => settle.resolve(url.href)))`: as the comment
  says, the server only shuts down once the page has been sent, so the browser isn't cut off
  halfway through the reply.
- `if (done) return`: only the first of the answer, the timeout and `close()` counts; later ones do
  nothing. That's why `GoogleAccount` can call `close()` after a sign-in has already finished.
- `server.close()`: stops accepting new connections. `server.closeAllConnections()` also drops
  connections the browser is keeping open for reuse, which would otherwise keep the server alive.
- `error.code === 'EADDRINUSE'`: a port that was asked for is already in use by another program, so
  starting fails with an explanation. With the system picking the port this can't happen.
- `server.listen(port, '127.0.0.1', () => {`: listening on `127.0.0.1` only (not on every network
  interface) keeps the server invisible to other computers. The callback runs once it's listening:
  `server.address()` says which port it got, which makes `redirectUri`, and the timeout starts.

### `callbackPage()` and `escapeHtml()`

<!-- code: apps/desktop/src/main/google/loopback.ts#callbackPage,escapeHtml -->

[`src/main/google/loopback.ts`, lines 89–100](../../apps/desktop/src/main/google/loopback.ts#L89-L100)

```ts
function callbackPage(error: string | null): string {
  const message = error
    ? `Sign-in didn’t finish (${escapeHtml(error)}). You can close this tab.`
    : 'You’re signed in to Desktop Wizard. You can close this tab.'
  return `<!doctype html><html><head><meta charset="utf-8"><title>Desktop Wizard</title>
<style>body{font-family:'Segoe UI',system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;color:#18181b}
p{font-size:16px}</style></head><body><p>${message}</p><script>setTimeout(()=>window.close(),1500)</script></body></html>`
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}
```

<!-- /code -->

The small page the browser shows after the redirect.

- `escapeHtml(error)`: the error text comes from the address, which anyone could make up, so it's
  escaped before it goes into the HTML. Otherwise a crafted link could run a script of its own on a
  page served from this PC.
- `setTimeout(()=>window.close(),1500)`: tries to close the tab after 1.5 seconds. Browsers usually
  only let a script close a tab that a script opened, so the tab may well stay open; the text says
  the user can close it.
- ``text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)``: replaces each character that means
  something in HTML with its numeric code, for example `<` with `&#60;`.

---

## `src/main/google/GoogleAccount.ts`: signing in with Google

`GoogleAccount` decides whether someone is signed in, keeps the refresh token, and hands out access
tokens for Gmail. `start()` in `src/main/index.ts` creates the one instance. The IPC handlers in
`src/main/ipc.ts` call `signIn()`, `cancelSignIn()` and `signOut()`, and read `current` and `user`;
`Mail` calls `accessToken()`. It never touches the browser, the disk or the network itself: those
arrive through `GoogleAccountDeps`, so `tests/googleAccount.test.ts` drives it with a fake Google.

The ideas it's built around:

- **OAuth 2.0** is how an app is allowed to use someone's account without ever seeing their
  password: the user signs in on Google's own page, and says what the app may do. The app gets an
  _authorization code_, which it swaps for tokens.
- **Scopes** are what the app asks to do. Google lists them on its consent page, and the user can
  untick some (reading their mail among them), so the app has to check what it was actually given.
- **Access token**: a short-lived pass (an hour) sent with each Gmail request, in an
  `Authorization: Bearer …` header.
- **Refresh token**: a long-lived, opaque string that gets new access tokens without the user
  signing in again. It's the only thing saved to disk. It lasts until the user signs out or removes
  the app from their Google account (or, while the Google Cloud project is in testing, a week).
- **ID token**: a JWT (a signed, base64-encoded JSON document) from Google saying who signed in
  (`email`, `name`), who issued it (`iss`) and which app it was made for (`aud`, the app's client
  ID). It comes with the first tokens, because the sign-in asks for `openid`.
- **PKCE** and **state**: see **Why it's built this way** at the top of this page.

### `GOOGLE_ENDPOINTS` and `GoogleEndpoints`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GOOGLE_ENDPOINTS,GoogleEndpoints -->

[`src/main/google/GoogleAccount.ts`, lines 6–18](../../apps/desktop/src/main/google/GoogleAccount.ts#L6-L18)

```ts
/** Where Google's sign-in and Gmail are. A dev run can point them at a test server. */
export const GOOGLE_ENDPOINTS = {
  /** The sign-in page, opened in the browser. */
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  /** Swaps the sign-in's code, or the refresh token, for an access token. */
  token: 'https://oauth2.googleapis.com/token',
  /** Ends a sign-in (Sign out). */
  revoke: 'https://oauth2.googleapis.com/revoke',
  /** The Gmail API, for the signed-in user. */
  gmail: 'https://gmail.googleapis.com/gmail/v1/users/me',
}

export type GoogleEndpoints = typeof GOOGLE_ENDPOINTS
```

<!-- /code -->

The four addresses of Google that the app uses, each explained by its comment. As the comment at
the top says, a dev run can point them at a test server: `googleEndpoints` in the dev override
file (see [`DevOverrideSchema`](2-main-startup.md#testserverurl-devoverrideschema-and-devoverride)),
which only allows `https` addresses or plain `http` on this PC. An installed copy never reads that
file, so it only ever talks to Google.

- `typeof GOOGLE_ENDPOINTS`: the object's type, worked out from the object, so the type of the
  overrides can't drift from it.

### `GMAIL_SCOPE` and `SCOPES`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GMAIL_SCOPE,SCOPES -->

[`src/main/google/GoogleAccount.ts`, lines 20–24](../../apps/desktop/src/main/google/GoogleAccount.ts#L20-L24)

```ts
/** Reading (never sending, changing or deleting) the user's email and its settings. */
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'

/** What the sign-in asks for: who the user is (their address and name), and reading their mail. */
export const SCOPES = ['openid', 'email', 'profile', GMAIL_SCOPE]
```

<!-- /code -->

What the sign-in asks for, as the comments say.

- `GMAIL_SCOPE`: reading the user's email and its settings, and nothing else. Google refuses any
  request to send, change or delete with a token that only has this scope.
- `'openid', 'email', 'profile'`: who the user is: an ID token, with their address and their name,
  to show who's signed in and to open Google's apps in the right account.

### `ISSUERS`, `EXPIRY_MARGIN_MS` and `REQUEST_TIMEOUT_MS`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#ISSUERS,EXPIRY_MARGIN_MS,REQUEST_TIMEOUT_MS -->

[`src/main/google/GoogleAccount.ts`, lines 26–33](../../apps/desktop/src/main/google/GoogleAccount.ts#L26-L33)

```ts
/** Google's own sign-ins are from one of these (the ID token's `iss`). */
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com']

/** An access token due to end within this long (ms) is renewed first. */
const EXPIRY_MARGIN_MS = 60_000

/** How long a request to Google may take (ms) before it's given up on. */
const REQUEST_TIMEOUT_MS = 20_000
```

<!-- /code -->

- `ISSUERS`: Google's ID tokens name their issuer either way, with or without `https://`.
- `EXPIRY_MARGIN_MS`: an access token is treated as ending a minute early, so it's never sent just
  as it runs out.
- `REQUEST_TIMEOUT_MS`: a request to Google that hasn't answered in 20 seconds is given up on,
  rather than leaving the Mail page waiting.

### `SavedSchema` and `Saved`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#SavedSchema,Saved -->

[`src/main/google/GoogleAccount.ts`, lines 35–43](../../apps/desktop/src/main/google/GoogleAccount.ts#L35-L43)

```ts
/** What's saved, encrypted: the refresh token, and who it's for. Never leaves the main process. */
const SavedSchema = z.object({
  refreshToken: z.string().min(1),
  user: z.object({ email: z.string().min(1), name: z.string().nullable() }),
  /** What the user allowed, from Google's answer. */
  scopes: z.array(z.string()),
})

type Saved = z.infer<typeof SavedSchema>
```

<!-- /code -->

What's kept between runs, encrypted, in `google.bin`: the refresh token, who it's for, and the
scopes the user allowed. As the comment says, it never leaves the main process. The file is checked
against this schema as it's read, so a damaged one counts as no sign-in (see `init()`).

- `scopes`: kept so the app knows at startup, without asking Google, whether it may read mail
  (`canReadMail` in `GoogleState`).
- `type Saved = z.infer<typeof SavedSchema>`: the TypeScript type, worked out from the schema.

### `TokenSchema` and `ClaimsSchema`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#TokenSchema,ClaimsSchema -->

[`src/main/google/GoogleAccount.ts`, lines 45–61](../../apps/desktop/src/main/google/GoogleAccount.ts#L45-L61)

```ts
/** Google's answer to a sign-in being finished, or a refresh. */
const TokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(),
  /** What the user allowed, space-separated (they can untick reading their mail). */
  scope: z.string().optional(),
  id_token: z.string().optional(),
})

/** The ID token's claims that are used: who signed in, and that the token is for this app. */
const ClaimsSchema = z.object({
  iss: z.string(),
  aud: z.string(),
  email: z.string().min(1),
  name: z.string().optional(),
})
```

<!-- /code -->

The two things read from Google's answers.

- `TokenSchema`: the token endpoint's answer, both when a sign-in is finished and when the refresh
  token is used. `expires_in` is in seconds. `refresh_token` and `id_token` only come with a
  sign-in. `scope` is what the user allowed, as the comment says: they may have unticked reading
  their mail.
- `ClaimsSchema`: the parts of the ID token that are used, as its comment says: who issued it,
  which app it's for, and who signed in. `name` is optional, as an account needn't have one.

### `GoogleSignInRequiredError` and `GoogleUnavailableError`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleSignInRequiredError,GoogleUnavailableError -->

[`src/main/google/GoogleAccount.ts`, lines 63–71](../../apps/desktop/src/main/google/GoogleAccount.ts#L63-L71)

```ts
/** Nobody's signed in (or the sign-in has ended): the user must sign in again. */
export class GoogleSignInRequiredError extends Error {
  constructor() {
    super('Not signed in to Google')
  }
}

/** Google couldn't be reached, or had a problem: trying again later may work. */
export class GoogleUnavailableError extends Error {}
```

<!-- /code -->

The two ways getting an access token (or reaching Google at all) can fail, which `Mail` tells
apart. `GoogleSignInRequiredError` means the user must sign in again: `Mail` doesn't show it as a
problem, because the account's own state already says so. `GoogleUnavailableError` means trying
again later may work: Google couldn't be reached, timed out, or answered with something unexpected.
`Mail` reuses it for Gmail ("Couldn't reach Gmail").

### `SecretFile`, `Fetch` and `GoogleAccountDeps`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#SecretFile,Fetch,GoogleAccountDeps -->

[`src/main/google/GoogleAccount.ts`, lines 73–95](../../apps/desktop/src/main/google/GoogleAccount.ts#L73-L95)

```ts
/** Where the sign-in is saved (a SecretStore: encrypted for this Windows user). */
export interface SecretFile {
  load(): Promise<string | null>
  save(secret: string): Promise<void>
  clear(): Promise<void>
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface GoogleAccountDeps {
  /** The app's OAuth client (tenant.json's `google`); an empty ID means it isn't set up. */
  clientId: string
  clientSecret?: string
  endpoints?: Partial<GoogleEndpoints>
  store: SecretFile
  fetch: Fetch
  /** Starts listening for the browser to come back (listenForRedirect). */
  listen(): Promise<RedirectListener>
  openBrowser(url: string): Promise<void>
  onState(state: GoogleState): void
  onError(message: string, error: unknown): void
  now?: () => number
}
```

<!-- /code -->

Everything `GoogleAccount` needs from outside, passed in by `start()`.

- `SecretFile`: the three methods of `SecretStore` (below) that it uses. Naming just these lets the
  tests give it a plain object instead.
- `Fetch`: the shape of the standard `fetch()`. `index.ts` gives it Electron's `net.fetch`, which
  uses the proxy set in Windows; `Mail` uses the same type.
- `clientId`: as the comment says, the app's OAuth client from `tenant.json`. An empty ID means it
  isn't set up, and then nothing here does anything.
- `clientSecret`: optional; see `GoogleSchema` in
  [`tenant.ts`](2-main-startup.md#googleschema-and-googleconfig) for why it isn't really a secret.
- `endpoints?: Partial<GoogleEndpoints>`: any of the four addresses to use instead of Google's, for
  a dev run's test server.
- `listen()`: as the comment says, starts listening for the browser to come back
  (`listenForRedirect()`).
- `openBrowser(url)`: opens Google's sign-in page in the default browser (`shell.openExternal`).
- `onState(state)`: told every change of state. `index.ts` broadcasts it to the pages and passes it
  to `Mail`.
- `onError(message, error)`: problems, for the log. Only errors and messages go there, never a
  token.
- `now`: the clock, which the tests replace to make tokens run out.

### `GoogleAccount`

The class, with the comment that describes it:

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.class -->

[`src/main/google/GoogleAccount.ts`, lines 97–103](../../apps/desktop/src/main/google/GoogleAccount.ts#L97-L103)

```ts
/**
 * The user's Google account: signing in, in the browser, with PKCE (RFC 7636) and a loopback
 * redirect, as Google recommends for desktop apps; keeping the sign-in (its refresh token,
 * encrypted); and access tokens for Gmail, renewed as they run out. No token ever reaches the
 * pages: they only see the state (who's signed in).
 */
export class GoogleAccount {
  // …
}
```

<!-- /code -->

The block shows only the class's description and first line; its members follow below, starting
with its fields:

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.state,saved,access,refreshing,listener,generation,endpoints,now -->

[`src/main/google/GoogleAccount.ts`, lines 104–112](../../apps/desktop/src/main/google/GoogleAccount.ts#L104-L112)

```ts
private state: GoogleState

private saved: Saved | null = null

private access: { token: string; expires: number } | null = null

private refreshing: Promise<string> | null = null

private listener: RedirectListener | null = null

/** Goes up at every sign-in and sign-out, so an answer that comes after one is thrown away. */
private generation = 0

private readonly endpoints: GoogleEndpoints

private readonly now: () => number
```

<!-- /code -->

- `state`: the current `GoogleState`, which the pages see.
- `saved`: the sign-in (the refresh token, the user and the scopes), or `null` when nobody's
  signed in.
- `access`: the current access token and when to stop using it (in ms), or `null` when there isn't
  one yet or it was turned down.
- `refreshing`: the renewal under way, if any, so callers who ask at the same time share it (see
  `accessToken()`).
- `listener`: the loopback listener of a sign-in under way, so it can be cancelled.
- `generation`: as its comment says, it goes up at every sign-in and sign-out. Each piece of work
  that waits on Google notes the number when it starts, and if it has changed by the time Google
  answers, the answer is thrown away. Without it, a renewal that finished after the user signed out
  could put a token back.
- `endpoints`, `now`: Google's addresses (with any overrides) and the clock, settled in the
  constructor.

### `GoogleAccount.constructor`, `current`, `user`, `gmailApi` and `configured`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.constructor,current,user,gmailApi,configured -->

[`src/main/google/GoogleAccount.ts`, lines 114–136](../../apps/desktop/src/main/google/GoogleAccount.ts#L114-L136)

```ts
constructor(private readonly deps: GoogleAccountDeps) {
  this.endpoints = { ...GOOGLE_ENDPOINTS, ...deps.endpoints }
  this.now = deps.now ?? Date.now
  this.state = this.configured ? { status: 'loading' } : { status: 'not-set-up' }
}

get current(): GoogleState {
  return this.state
}

/** Who's signed in, or null. */
get user(): GoogleUser | null {
  return this.saved?.user ?? null
}

/** Where the Gmail API is (GOOGLE_ENDPOINTS.gmail, unless a dev run moved it). */
get gmailApi(): string {
  return this.endpoints.gmail
}

private get configured(): boolean {
  return this.deps.clientId.trim() !== ''
}
```

<!-- /code -->

- `constructor(private readonly deps: GoogleAccountDeps)`: a TypeScript shorthand: a parameter
  marked `private` (or `readonly`) is also kept as a field of the same name.
- `{ ...GOOGLE_ENDPOINTS, ...deps.endpoints }`: Google's addresses, with any given replacing them;
  later properties win.
- `this.configured ? { status: 'loading' } : { status: 'not-set-up' }`: until `init()` has read the
  saved sign-in, the state is `loading`. Without a client ID it's `not-set-up` for good.
- `get current()`: the state, for `IPC.googleGet`. A _getter_ is read like a property but runs
  this code.
- `get user()`: who's signed in, or `null`. The IPC handler that opens a Google app reads it, to
  open the app in that account.
- `get gmailApi()`: where the Gmail API is, for `Mail`.
- `get configured()`: whether there's a client ID. `trim()` so an ID of only spaces counts as none.

### `GoogleAccount.init()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.init -->

[`src/main/google/GoogleAccount.ts`, lines 138–152](../../apps/desktop/src/main/google/GoogleAccount.ts#L138-L152)

```ts
/** Reads the saved sign-in, if there is one. Nothing is sent to Google until it's needed. */
async init(): Promise<void> {
  if (!this.configured) return
  let saved: Saved | null = null
  try {
    const text = await this.deps.store.load()
    saved = text ? SavedSchema.parse(JSON.parse(text)) : null
  } catch (error) {
    // Unreadable (damaged, or encrypted on another PC): as good as signed out.
    this.deps.onError('Reading the saved Google sign-in failed:', error)
    await this.deps.store.clear().catch(() => {})
  }
  this.saved = saved
  this.publish(saved ? this.signedIn(saved) : { status: 'signed-out' })
}
```

<!-- /code -->

Reads the saved sign-in at startup. `index.ts` calls it without waiting (`void google.init()`), so
the windows appear while the file is read.

- As its comment says, nothing is sent to Google here. The state is `signed-in` as soon as the file
  is read; whether the refresh token still works is found out when `Mail` first needs an access
  token. Starting up offline still shows who's signed in.
- `if (!this.configured) return`: without a client ID it stays `not-set-up`.
- `this.deps.store.load()`: the decrypted text, or `null` when there's no file, or one that can't
  be decrypted (encrypted by another Windows user, say; see `SecretStore.load()`).
- `SavedSchema.parse(JSON.parse(text))`: both throw for a damaged file.
- `catch (error)`: as the comment says, a file that can't be read, or isn't a sign-in, counts as
  signed out. It's logged and deleted, and the user signs in again. `.catch(() => {})`: a file
  that can't be deleted doesn't matter here.
- `this.publish(...)`: `signed-in` with the user and whether they allowed reading mail, or
  `signed-out`.

### `GoogleAccount.signIn()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.signIn -->

[`src/main/google/GoogleAccount.ts`, lines 154–235](../../apps/desktop/src/main/google/GoogleAccount.ts#L154-L235)

```ts
/**
 * Opens Google's sign-in page in the browser and waits (up to five minutes) for the user to come
 * back. Progress goes to onState; this resolves once it's over, however it ended.
 */
async signIn(): Promise<void> {
  if (!this.configured || this.listener) return
  const generation = ++this.generation
  const before = this.saved
  let listener: RedirectListener
  try {
    listener = await this.deps.listen()
  } catch (error) {
    this.deps.onError('Listening for the Google sign-in failed:', error)
    this.publish(this.fallback(before, "Couldn't start signing in. Try again."))
    return
  }
  this.listener = listener
  const verifier = base64url(randomBytes(32))
  const expected = base64url(randomBytes(16))
  const url = new URL(this.endpoints.auth)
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
  this.publish({ status: 'signing-in' })
  try {
    await this.deps.openBrowser(url.href)
    const back = new URL(await listener.result)
    const error = back.searchParams.get('error')
    if (error) {
      throw new SignInRefusedError(
        error === 'access_denied'
          ? 'You didn’t allow Desktop Wizard to sign in.'
          : `Google didn’t sign you in (${error}).`,
      )
    }
    if (back.searchParams.get('state') !== expected) {
      throw new SignInRefusedError('That sign-in didn’t match the one started here. Try again.')
    }
    const code = back.searchParams.get('code')
    if (!code) throw new SignInRefusedError('Google didn’t send the sign-in back. Try again.')
    const tokens = await this.requestTokens({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: listener.redirectUri,
    })
    if (!tokens.refresh_token) {
      throw new SignInRefusedError('Google didn’t give a lasting sign-in. Try again.')
    }
    const user = this.userFrom(tokens.id_token)
    const saved: Saved = {
      refreshToken: tokens.refresh_token,
      user,
      scopes: tokens.scope?.split(' ') ?? [],
    }
    if (generation !== this.generation) return
    await this.deps.store.save(JSON.stringify(saved))
    this.saved = saved
    this.access = { token: tokens.access_token, expires: this.expiry(tokens.expires_in) }
    this.publish(this.signedIn(saved))
  } catch (error) {
    if (generation !== this.generation) return
    if (!(error instanceof SignInCancelledError)) {
      this.deps.onError('Google sign-in failed:', error)
    }
    this.publish(this.fallback(before, messageFor(error)))
  } finally {
    listener.close()
    if (this.listener === listener) this.listener = null
  }
}
```

<!-- /code -->

The whole sign-in, from opening the browser to saving the refresh token. As its comment says,
progress goes to `onState`, and the promise settles once it's over, however it ended. The IPC
handler doesn't wait for it.

- `if (!this.configured || this.listener) return`: nothing to do without a client ID, and only one
  sign-in at a time.
- `const generation = ++this.generation`: this sign-in's number (see `generation` above).
- `const before = this.saved`: the sign-in from before, if any. Signing in again while signed in
  (to allow reading mail after unticking it, say) keeps the old one until the new one works.
- `listener = await this.deps.listen()`: starts the loopback server. If it can't start, the user is
  told to try again, and the state goes back to what it was (`fallback()`).
- `const verifier = base64url(randomBytes(32))`: PKCE's secret: 32 random bytes, 43 characters of
  base64url (RFC 7636 asks for 43 to 128). It stays in this function.
- `const expected = base64url(randomBytes(16))`: the `state`, 16 random bytes.
- `url.search = new URLSearchParams({ ... }).toString()`: the sign-in page's address, every value
  encoded properly:
  - `redirect_uri: listener.redirectUri`: where Google sends the browser back to.
  - `response_type: 'code'`: an authorization code, to be swapped for tokens here.
  - `scope: SCOPES.join(' ')`: what's asked for, separated by spaces.
  - `code_challenge`: the verifier's SHA-256, base64url-encoded, with `code_challenge_method:
'S256'`. Google keeps the challenge, and only swaps the code for whoever can show the verifier
    it came from.
  - `state: expected`: to be checked when the browser comes back.
  - `access_type: 'offline'`, `prompt: 'consent'`: as the comment says, a refresh token, so the
    sign-in lasts. Google only gives one the first time a user allows an app, unless it asks for
    consent again, so it asks every time.
  - `include_granted_scopes: 'true'`: anything the user allowed before is kept.
  - `login_hint: before.user.email`: signing in again, Google suggests the same account.
- `await this.deps.openBrowser(url.href)`, `new URL(await listener.result)`: opens the page, then
  waits (up to five minutes) for the address the browser came back to.
- `const error = back.searchParams.get('error')`: the user said no (`access_denied`), or something
  else went wrong at Google. `SignInRefusedError` carries the message to show.
- `if (back.searchParams.get('state') !== expected)`: an answer to a different sign-in, or one
  nobody started here, is turned down. So is an answer without a `code`.
- `this.requestTokens({ grant_type: 'authorization_code', code, code_verifier: verifier, ... })`:
  swaps the code and the verifier for tokens. `redirect_uri` goes again because Google checks it's
  the same.
- `if (!tokens.refresh_token)`: without a refresh token the sign-in would end within the hour, so
  it doesn't count.
- `const user = this.userFrom(tokens.id_token)`: who signed in (see `userFrom()`).
- `scopes: tokens.scope?.split(' ') ?? []`: what the user actually allowed.
- `if (generation !== this.generation) return`: the user signed out (or started another sign-in)
  while this one was finishing: its result is thrown away, unsaved.
- `await this.deps.store.save(...)`, then `this.saved`, `this.access`, `publish(...)`: saved first,
  so a sign-in that can't be saved (encryption unavailable) fails as a whole. The access token from
  the sign-in is kept, so the first check of the inbox doesn't need a renewal.
- `catch (error)`: any failure. If the user has signed out (or started again) meanwhile, there's
  nothing to say. A cancel isn't logged; everything else is. The state goes back to the sign-in
  from before, or `signed-out` with a message from `messageFor()`.
- `finally`: the listener is always closed (doing nothing if it already has), and forgotten unless
  another sign-in has replaced it.

### `GoogleAccount.cancelSignIn()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.cancelSignIn -->

[`src/main/google/GoogleAccount.ts`, lines 237–240](../../apps/desktop/src/main/google/GoogleAccount.ts#L237-L240)

```ts
/** Stops waiting for a sign-in started in the browser. */
cancelSignIn(): void {
  this.listener?.close()
}
```

<!-- /code -->

The Mail page's **Cancel** while waiting for the browser, and quitting (`before-quit` in
`index.ts`). Closing the listener rejects `result` with `SignInCancelledError`, so `signIn()` ends
quietly, back where it was. `?.` does nothing when no sign-in is under way.

### `GoogleAccount.signOut()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.signOut -->

[`src/main/google/GoogleAccount.ts`, lines 242–268](../../apps/desktop/src/main/google/GoogleAccount.ts#L242-L268)

```ts
/**
 * Forgets the sign-in here and ends it at Google (so the refresh token can't be used again). If
 * Google can't be reached it's still forgotten here.
 */
async signOut(): Promise<void> {
  this.generation++
  this.listener?.close()
  const saved = this.saved
  this.saved = null
  this.access = null
  this.refreshing = null
  await this.deps.store.clear().catch((error) => {
    this.deps.onError('Removing the saved Google sign-in failed:', error)
  })
  if (this.configured) this.publish({ status: 'signed-out' })
  if (!saved) return
  try {
    await this.deps.fetch(this.endpoints.revoke, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: saved.refreshToken }).toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    this.deps.onError('Ending the Google sign-in at Google failed:', error)
  }
}
```

<!-- /code -->

As its comment says, forgets the sign-in here and ends it at Google.

- `this.generation++`: anything still waiting on Google from before is thrown away when it answers.
- `this.listener?.close()`: a sign-in under way is cancelled too.
- `this.saved = null`, `this.access = null`, `this.refreshing = null`: forgotten in memory at once.
- `await this.deps.store.clear()`: `google.bin` is deleted. A failure is logged but doesn't stop
  signing out.
- `if (this.configured) this.publish({ status: 'signed-out' })`: the pages and `Mail` are told
  before Google is asked anything, so signing out is instant even offline.
- `this.deps.fetch(this.endpoints.revoke, ...)`: asks Google to revoke the refresh token (and with
  it its access tokens), so a copy of it, wherever it is, is no use. As the comment says, if Google
  can't be reached the sign-in is still forgotten here; the failure is only logged.

### `GoogleAccount.accessToken()` and `GoogleAccount.forgetAccessToken()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.accessToken,forgetAccessToken -->

[`src/main/google/GoogleAccount.ts`, lines 270–287](../../apps/desktop/src/main/google/GoogleAccount.ts#L270-L287)

```ts
/**
 * An access token for Gmail, renewed first if it's running out. Throws GoogleSignInRequiredError
 * if nobody's signed in (or the sign-in has ended, which signs the user out), and
 * GoogleUnavailableError if Google can't be reached.
 */
async accessToken(): Promise<string> {
  if (!this.saved) throw new GoogleSignInRequiredError()
  if (this.access && this.access.expires > this.now()) return this.access.token
  this.refreshing ??= this.refresh().finally(() => {
    this.refreshing = null
  })
  return this.refreshing
}

/** Gmail turned the access token down: the next accessToken() gets a new one. */
forgetAccessToken(): void {
  this.access = null
}
```

<!-- /code -->

How `Mail` gets a token for each request.

- `if (!this.saved) throw new GoogleSignInRequiredError()`: nobody's signed in.
- `if (this.access && this.access.expires > this.now()) return this.access.token`: the token in
  hand still has more than a minute left (see `expiry()`), so no request to Google is needed.
- `this.refreshing ??= this.refresh().finally(...)`: otherwise a renewal, but only one at a time:
  `??=` starts one only if none is under way, so callers who ask together (the inbox check fetches
  several emails at once) all wait on the same renewal. `finally` clears it once it's done, whether
  it worked or not, so the next caller after that starts afresh.
- `forgetAccessToken()`: as its comment says, Gmail turned the token down (it was revoked, or ran
  out early), so the next `accessToken()` renews it. `Mail.get()` calls it after a 401.

### `GoogleAccount.refresh()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.refresh -->

[`src/main/google/GoogleAccount.ts`, lines 289–325](../../apps/desktop/src/main/google/GoogleAccount.ts#L289-L325)

```ts
private async refresh(): Promise<string> {
  const saved = this.saved
  if (!saved) throw new GoogleSignInRequiredError()
  const generation = this.generation
  let tokens: z.infer<typeof TokenSchema>
  try {
    tokens = await this.requestTokens({
      grant_type: 'refresh_token',
      refresh_token: saved.refreshToken,
    })
  } catch (error) {
    if (generation !== this.generation) throw new GoogleSignInRequiredError()
    if (!(error instanceof GoogleRefusedError)) throw error
    // The sign-in has ended (expired, or removed from the Google account): sign in again.
    this.deps.onError('Renewing the Google sign-in was refused:', error)
    this.saved = null
    this.access = null
    await this.deps.store.clear().catch(() => {})
    this.publish({
      status: 'signed-out',
      message:
        'Your Google sign-in has ended (it expired, or was removed from your Google account). ' +
        'Sign in again.',
    })
    throw new GoogleSignInRequiredError()
  }
  if (generation !== this.generation) throw new GoogleSignInRequiredError()
  this.access = { token: tokens.access_token, expires: this.expiry(tokens.expires_in) }
  // What's allowed can change (the user took Gmail access away in their Google account).
  const scopes = tokens.scope?.split(' ')
  if (scopes && scopes.join(' ') !== saved.scopes.join(' ')) {
    this.saved = { ...saved, scopes }
    await this.deps.store.save(JSON.stringify(this.saved)).catch(() => {})
    this.publish(this.signedIn(this.saved))
  }
  return tokens.access_token
}
```

<!-- /code -->

Swaps the refresh token for a new access token.

- `const generation = this.generation`: noted at the start, so an answer that comes after a
  sign-out or another sign-in is thrown away. The caller is told to sign in instead.
- `grant_type: 'refresh_token'`: Google's name for this kind of swap.
- `if (!(error instanceof GoogleRefusedError)) throw error`: Google couldn't be reached or had a
  problem. The sign-in is kept, and `Mail` shows "Couldn't reach Gmail"; the next check tries again.
- Otherwise, as the comment says, the sign-in has ended: the refresh token was revoked, it expired,
  or the user removed the app from their Google account. It's logged, forgotten here and deleted,
  and the state becomes `signed-out` with a message saying why.
- `this.access = { token, expires }`: kept for the next hour, less the margin.
- `const scopes = tokens.scope?.split(' ')`: as the comment says, what's allowed can change: the
  user can take Gmail access away in their Google account and stay signed in. If the scopes differ
  from what was saved, they're saved again and the state is published, so `canReadMail` follows
  (and `Mail` stops checking). A failed save doesn't matter: it's only a note.

### `GoogleAccount.requestTokens()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.requestTokens -->

[`src/main/google/GoogleAccount.ts`, lines 327–363](../../apps/desktop/src/main/google/GoogleAccount.ts#L327-L363)

```ts
/**
 * Asks Google's token endpoint for tokens. A refused request (a code or refresh token Google
 * won't take) throws GoogleRefusedError; anything else that goes wrong throws
 * GoogleUnavailableError.
 */
private async requestTokens(params: Record<string, string>) {
  const body = new URLSearchParams({ ...params, client_id: this.deps.clientId })
  if (this.deps.clientSecret) body.set('client_secret', this.deps.clientSecret)
  let response: Response
  try {
    response = await this.deps.fetch(this.endpoints.token, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    throw new GoogleUnavailableError("Couldn't reach Google", { cause: error })
  }
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = z.object({ error: z.string() }).safeParse(json)
    const code = error.success ? error.data.error : `HTTP ${response.status}`
    // invalid_grant: the code or refresh token is no good. invalid_client and
    // unauthorized_client: the app's client was changed or deleted.
    if (['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(code)) {
      throw new GoogleRefusedError(code)
    }
    throw new GoogleUnavailableError(`Google answered ${code}`)
  }
  const tokens = TokenSchema.safeParse(json)
  if (!tokens.success) throw new GoogleUnavailableError('Google gave an answer it can’t use')
  return tokens.data
}
```

<!-- /code -->

The one request to Google's token endpoint, for both a sign-in's code and a refresh. As its comment
says, it sorts what goes wrong into the two errors the callers need.

- `new URLSearchParams({ ...params, client_id: this.deps.clientId })`: the token endpoint takes a
  form (`application/x-www-form-urlencoded`), not JSON.
- `if (this.deps.clientSecret) body.set('client_secret', ...)`: sent only when `tenant.json` has
  one (see `GoogleSchema`).
- `signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)`: gives up after 20 seconds.
- `catch (error) { throw new GoogleUnavailableError(..., { cause: error }) }`: Google couldn't be
  reached (offline, a proxy refusing). `cause` keeps the original error for the log.
- `await response.json().catch(() => null)`: an answer that isn't JSON counts as nothing.
- `if (!response.ok)`: Google answered with an error. Its `error` field says which, as OAuth
  defines them.
- `['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(code)`: as the comment says,
  the code or the refresh token is no good, or the app's client was changed or deleted in Google
  Cloud. Trying again won't help, so it's a `GoogleRefusedError`. Anything else (Google busy, say)
  is `GoogleUnavailableError`.
- `TokenSchema.safeParse(json)`: an answer that doesn't have the right shape is treated as Google
  having a problem rather than trusted.

### `GoogleAccount.userFrom()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.userFrom -->

[`src/main/google/GoogleAccount.ts`, lines 365–379](../../apps/desktop/src/main/google/GoogleAccount.ts#L365-L379)

```ts
/**
 * Who signed in, from the ID token. It came straight from Google's token endpoint over HTTPS, so
 * it's Google's (OpenID Connect Core 3.1.3.7); it must still be for this app.
 */
private userFrom(idToken: string | undefined): GoogleUser {
  const claims = ClaimsSchema.safeParse(idToken ? decodeJwtPayload(idToken) : null)
  if (
    !claims.success ||
    !ISSUERS.includes(claims.data.iss) ||
    claims.data.aud !== this.deps.clientId
  ) {
    throw new SignInRefusedError('Google’s answer didn’t say who signed in. Try again.')
  }
  return { email: claims.data.email, name: claims.data.name?.trim() || null }
}
```

<!-- /code -->

Who signed in, from the ID token.

- As its comment says, the signature isn't checked, and needn't be: the ID token came straight
  from Google's token endpoint over HTTPS, in answer to this app's own request, and OpenID Connect
  says a token got that way can be trusted on that basis (OpenID Connect Core, 3.1.3.7). What's
  still checked is that it's Google's (`iss`) and that it was made for this app (`aud` is the
  app's client ID).
- `decodeJwtPayload(idToken)`: the token's claims (below), or `null`.
- `claims.data.name?.trim() || null`: a name of only spaces counts as none.
- Nothing is decided on the strength of the address: it's shown in the settings menu and on the
  Mail page, given to Google as `login_hint`, and used to open Google's apps and Gmail in that
  account (`authuser`). Gmail itself decides whose mail the access token reads.

### `GoogleAccount.expiry()`, `signedIn()`, `fallback()` and `publish()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleAccount.expiry,signedIn,fallback,publish -->

[`src/main/google/GoogleAccount.ts`, lines 381–402](../../apps/desktop/src/main/google/GoogleAccount.ts#L381-L402)

```ts
private expiry(seconds: number): number {
  return this.now() + seconds * 1000 - EXPIRY_MARGIN_MS
}

private signedIn(saved: Saved): GoogleState {
  return {
    status: 'signed-in',
    user: saved.user,
    canReadMail: saved.scopes.includes(GMAIL_SCOPE),
  }
}

/** After a sign-in that didn't work: back to the one before, if any, or signed out. */
private fallback(before: Saved | null, message: string | undefined): GoogleState {
  const saved = this.saved ?? before
  return saved ? this.signedIn(saved) : { status: 'signed-out', message }
}

private publish(state: GoogleState): void {
  this.state = state
  this.deps.onState(state)
}
```

<!-- /code -->

Four small helpers.

- `expiry(seconds)`: when to stop using an access token that lasts `seconds`: now, plus that long,
  less the minute's margin.
- `signedIn(saved)`: the `signed-in` state for a sign-in. `canReadMail` is whether the user allowed
  `GMAIL_SCOPE`; the Mail page asks them to sign in again and allow it when it's false.
- `fallback(before, message)`: as its comment says, after a sign-in that didn't work: the sign-in
  in hand (or the one from before), or `signed-out` with the message.
- `publish(state)`: keeps the state and tells `onState`. Every change goes through here.

### `GoogleRefusedError`, `SignInRefusedError` and `messageFor()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#GoogleRefusedError,SignInRefusedError,messageFor -->

[`src/main/google/GoogleAccount.ts`, lines 405–419](../../apps/desktop/src/main/google/GoogleAccount.ts#L405-L419)

```ts
/** Google turned down a code or a refresh token: the sign-in isn't (or is no longer) good. */
class GoogleRefusedError extends Error {}

/** A sign-in that didn't work, with what to tell the user. */
class SignInRefusedError extends Error {}

/** What to tell the user about a sign-in that didn't work (nothing, if they cancelled it). */
function messageFor(error: unknown): string | undefined {
  if (error instanceof SignInCancelledError) return undefined
  if (error instanceof SignInTimeoutError) return 'Signing in took too long. Try again.'
  if (error instanceof SignInRefusedError) return error.message
  if (error instanceof GoogleRefusedError) return `Google refused the sign-in (${error.message}).`
  if (error instanceof GoogleUnavailableError) return 'Couldn’t reach Google. Try again.'
  return 'Signing in didn’t work. Try again.'
}
```

<!-- /code -->

Two errors used only in this file, as their comments say, and what to tell the user about a
sign-in that didn't work.

- `GoogleRefusedError`: Google turned down a code or a refresh token. For a refresh it means signing
  out; for a sign-in it's shown with Google's reason (`invalid_client`, say, when the client ID in
  `tenant.json` is wrong).
- `SignInRefusedError`: a sign-in that didn't work, whose message is already the one to show.
- `messageFor(error)`: `undefined` for a cancel, so nothing is shown; otherwise a short sentence
  for each kind of failure (a `SignInRefusedError` brings its own), and a general one for anything
  unexpected. The details are in the log.

### `base64url()` and `decodeJwtPayload()`

<!-- code: apps/desktop/src/main/google/GoogleAccount.ts#base64url,decodeJwtPayload -->

[`src/main/google/GoogleAccount.ts`, lines 421–434](../../apps/desktop/src/main/google/GoogleAccount.ts#L421-L434)

```ts
export function base64url(bytes: Buffer): string {
  return bytes.toString('base64url')
}

/** A JWT's claims, without checking its signature (see userFrom), or null if it isn't one. */
export function decodeJwtPayload(token: string): unknown {
  const payload = token.split('.')[1]
  if (!payload) return null
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  } catch {
    return null
  }
}
```

<!-- /code -->

- `base64url(bytes)`: base64 with `-` and `_` instead of `+` and `/`, and no `=` padding, so it can
  go in an address as it is (Node's `Buffer` knows it as `'base64url'`). PKCE asks for exactly
  this. Exported for the tests, which work out the challenge the same way.
- `decodeJwtPayload(token)`: as its comment says, a JWT's claims without checking its signature. A
  JWT is three base64url parts joined by dots (header, claims, signature); the claims are the
  second, `token.split('.')[1]`. Anything that isn't one gives `null`, never an error.

---

## `src/main/storage/SecretStore.ts`: keeping the sign-in safe

Keeps one secret in one file, encrypted so only the same Windows user on the same PC can read it.
The app has one such secret: the Google sign-in (`GoogleAccount` saves the refresh token, the user
and the scopes as JSON in `%APPDATA%\Desktop Wizard\google.bin`). The encryption itself is passed in
as an `Encryptor`: `index.ts` gives it Electron's `safeStorage` (see
[`safeStorageEncryptor`](2-main-startup.md#safestorageencryptor)), which on Windows uses **DPAPI**
(the Windows Data Protection API, which encrypts with a key tied to the user's Windows login).
Tests use a fake.

### `Encryptor`

<!-- code: apps/desktop/src/main/storage/SecretStore.ts#Encryptor -->

[`src/main/storage/SecretStore.ts`, lines 4–9](../../apps/desktop/src/main/storage/SecretStore.ts#L4-L9)

```ts
/** Encrypts secrets at rest. In the app this is Electron's safeStorage (Windows DPAPI). */
export interface Encryptor {
  isAvailable(): boolean
  encrypt(text: string): Buffer
  decrypt(data: Buffer): string
}
```

<!-- /code -->

What `SecretStore` needs to encrypt. `safeStorageEncryptor` in `index.ts` maps the three methods
onto `safeStorage.isEncryptionAvailable()`, `encryptString()` and `decryptString()`.

- `encrypt(text: string): Buffer`: the result is raw bytes (a Node `Buffer`), not text.
- `decrypt(data: Buffer): string`: throws if the bytes can't be decrypted, for example a file
  encrypted by another Windows user.

### `SecretStore`

The class, with the comment that describes it:

<!-- code: apps/desktop/src/main/storage/SecretStore.ts#SecretStore.class -->

[`src/main/storage/SecretStore.ts`, lines 11–15](../../apps/desktop/src/main/storage/SecretStore.ts#L11-L15)

```ts
/**
 * Keeps one secret in a file, encrypted so only the signed-in Windows user can read it. Used for
 * the Google sign-in (its refresh token), which never leaves the main process.
 */
export class SecretStore {
  // …
}
```

<!-- /code -->

Its members follow, starting with the constructor, which declares the class's fields:

<!-- code: apps/desktop/src/main/storage/SecretStore.ts#SecretStore.constructor -->

[`src/main/storage/SecretStore.ts`, lines 16–19](../../apps/desktop/src/main/storage/SecretStore.ts#L16-L19)

```ts
constructor(
  private readonly filePath: string,
  private readonly encryptor: Encryptor,
) {}
```

<!-- /code -->

The file to use (`google.bin` in the app's data folder) and the `Encryptor`, declared with the same
constructor shorthand as `GoogleAccount`'s.

### `SecretStore.load()`

<!-- code: apps/desktop/src/main/storage/SecretStore.ts#SecretStore.load -->

[`src/main/storage/SecretStore.ts`, lines 21–35](../../apps/desktop/src/main/storage/SecretStore.ts#L21-L35)

```ts
/** The saved secret, or null if there is none or it can't be decrypted (e.g. another user's). */
async load(): Promise<string | null> {
  let data: Buffer
  try {
    data = await fs.readFile(this.filePath)
  } catch (err) {
    if (isErrno(err, 'ENOENT')) return null
    throw err
  }
  try {
    return this.encryptor.decrypt(data) || null
  } catch {
    return null
  }
}
```

<!-- /code -->

Reads and decrypts the file. `GoogleAccount.init()` calls it at startup.

- `fs.readFile(this.filePath)`: with no text encoding given, it returns the raw bytes.
- `isErrno(err, 'ENOENT')`: "no such file", meaning nothing is saved. Any other read error (access
  denied, say) is thrown, and `init()` treats that as no sign-in too.
- `this.encryptor.decrypt(data) || null`: an empty secret counts as none.
- `catch {`: a file that can't be decrypted (copied from another user or PC, or damaged) counts as
  no sign-in. The user signs in again, and the file is overwritten.

### `SecretStore.save()` and `SecretStore.clear()`

<!-- code: apps/desktop/src/main/storage/SecretStore.ts#SecretStore.save,clear -->

[`src/main/storage/SecretStore.ts`, lines 37–46](../../apps/desktop/src/main/storage/SecretStore.ts#L37-L46)

```ts
async save(secret: string): Promise<void> {
  if (!this.encryptor.isAvailable()) {
    throw new Error("Windows can't encrypt data on this PC, so the sign-in wasn't saved.")
  }
  await writeFileAtomic(this.filePath, this.encryptor.encrypt(secret))
}

async clear(): Promise<void> {
  await fs.rm(this.filePath, { force: true })
}
```

<!-- /code -->

- `if (!this.encryptor.isAvailable())`: refuses to save rather than write the refresh token in plain
  text. `GoogleAccount.signIn()` then fails with a message, and the user isn't signed in.
- `writeFileAtomic(this.filePath, this.encryptor.encrypt(secret))`: from
  [`jsonFile.ts`](5-drafts-and-screenshots.md#srcmainstoragejsonfilets-safe-files). It writes a
  temporary file and then renames it over the real one (retrying briefly if antivirus is holding
  the file), so a crash halfway through can't leave a half-written file that won't decrypt. It
  also creates the folder if needed.
- `fs.rm(this.filePath, { force: true })`: deletes the file; `force` means a file that's already
  gone isn't an error. Called by `signOut()`, and when a renewal is refused.

---

## `src/main/google/mailText.ts`: Gmail's answers as text

Pure functions that turn the Gmail API's answers into what the Mail page shows: who sent an email,
its subject, and, opened, its text. They have no Electron in them and make no requests, so
`tests/mailText.test.ts` tries them on made-up emails. As the comment at the top of the file says,
nothing in an email is trusted: HTML is turned into plain text here, and the page only ever shows
text.

A few words about email, as Gmail gives it:

- An email is a tree of **MIME parts**. A simple one is a single `text/plain` part. Most have a
  `multipart/alternative` part holding the same text twice, as plain text and as HTML, for the
  reader to choose; `multipart/mixed` holds the text and attachments; `multipart/related` holds
  HTML and the pictures it shows.
- Each part has **headers** (`Content-Type`, `Content-Disposition`), and its **body**, which Gmail
  gives as base64url (`data`). A big part is kept apart, with only an `attachmentId` to fetch it by.
- With `format=metadata`, Gmail gives only the headers asked for; with `format=full`, the whole
  tree.

### `MAX_BODY_CHARS` and `HeaderSchema`

<!-- code: apps/desktop/src/main/google/mailText.ts#MAX_BODY_CHARS,HeaderSchema -->

[`src/main/google/mailText.ts`, lines 4–11](../../apps/desktop/src/main/google/mailText.ts#L4-L11)

```ts
// Turning Gmail's answers into what the Mail page shows: who sent an email, its subject and,
// opened, its text. Emails come from anyone, so nothing in them is trusted: HTML is turned into
// plain text here, and the page only ever shows text.

/** Opened emails longer than this (characters) are cut short; the rest is in Gmail. */
export const MAX_BODY_CHARS = 50_000

const HeaderSchema = z.object({ name: z.string(), value: z.string() })
```

<!-- /code -->

- `MAX_BODY_CHARS`: as its comment says, an opened email's text is cut short at 50,000 characters
  (far more than anyone reads in the card); the page says so and offers Gmail for the rest.
- `HeaderSchema`: one header, a name and a value.

### `GmailPart` and `PartSchema`

<!-- code: apps/desktop/src/main/google/mailText.ts#GmailPart,PartSchema -->

[`src/main/google/mailText.ts`, lines 13–36](../../apps/desktop/src/main/google/mailText.ts#L13-L36)

```ts
/** A MIME part as Gmail gives it (format=full), with its parts inside it. */
export interface GmailPart {
  mimeType?: string
  filename?: string
  headers?: { name: string; value: string }[]
  body?: { data?: string; attachmentId?: string; size?: number }
  parts?: GmailPart[]
}

const PartSchema: z.ZodType<GmailPart> = z.lazy(() =>
  z.object({
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    headers: z.array(HeaderSchema).optional(),
    body: z
      .object({
        data: z.string().optional(),
        attachmentId: z.string().optional(),
        size: z.number().optional(),
      })
      .optional(),
    parts: z.array(PartSchema).optional(),
  }),
)
```

<!-- /code -->

A MIME part as Gmail gives it, as the comment says, with its parts inside it.

- `GmailPart`: written out as an interface because a part holds parts of its own: a schema that
  refers to itself needs its type given.
- `z.lazy(() => ...)`: lets `PartSchema` use itself in `parts`. Without it, `PartSchema` would be
  used before it was defined.
- `z.ZodType<GmailPart>`: tells TypeScript what the lazy schema produces.
- Every field is optional: Gmail leaves out what a part doesn't have.

### `GmailMessageSchema`, `GmailMessage` and `GmailListSchema`

<!-- code: apps/desktop/src/main/google/mailText.ts#GmailMessageSchema,GmailMessage,GmailListSchema -->

[`src/main/google/mailText.ts`, lines 38–54](../../apps/desktop/src/main/google/mailText.ts#L38-L54)

```ts
/** A message from users.messages.get (format=metadata or full). */
export const GmailMessageSchema = z.object({
  id: z.string().regex(/^[0-9a-zA-Z_-]+$/),
  threadId: z.string().regex(/^[0-9a-zA-Z_-]+$/),
  labelIds: z.array(z.string()).optional(),
  snippet: z.string().optional(),
  /** When Gmail received it, in ms since 1970, as a string. */
  internalDate: z.string().optional(),
  payload: PartSchema.optional(),
})

export type GmailMessage = z.infer<typeof GmailMessageSchema>

/** A list from users.messages.list: the IDs only (`messages` is missing when there are none). */
export const GmailListSchema = z.object({
  messages: z.array(z.object({ id: z.string(), threadId: z.string() })).optional(),
})
```

<!-- /code -->

- `GmailMessageSchema`: an email from `users.messages.get`. `id` and `threadId` must be letters,
  digits, `_` and `-` only: they go into addresses (`Mail.message()`, `Mail.gmailLink()`), so an
  answer with anything else is refused rather than used.
- `labelIds`: Gmail's labels for it, such as `INBOX` and `UNREAD`.
- `snippet`: the start of its text, which Gmail makes itself.
- `internalDate`: as its comment says, when Gmail received it, in milliseconds since 1970, as a
  string.
- `GmailListSchema`: an answer from `users.messages.list`: only IDs, as its comment says, and no
  `messages` at all when there are none.

### `summaryOf()`

<!-- code: apps/desktop/src/main/google/mailText.ts#summaryOf -->

[`src/main/google/mailText.ts`, lines 56–73](../../apps/desktop/src/main/google/mailText.ts#L56-L73)

```ts
/** The email for a list: who it's from, its subject, the start of its text, when, and if read. */
export function summaryOf(message: GmailMessage): MailSummary {
  const headers = message.payload?.headers ?? []
  const from = parseAddress(header(headers, 'From'))
  const received = Number(message.internalDate)
  const date =
    Number.isFinite(received) && received > 0 ? received : Date.parse(header(headers, 'Date'))
  return {
    id: message.id,
    threadId: message.threadId,
    from: from.name || from.address || '(unknown sender)',
    fromAddress: from.address,
    subject: decodeWords(header(headers, 'Subject')).trim() || '(no subject)',
    snippet: cleanText(decodeEntities(message.snippet ?? '')),
    date: new Date(Number.isFinite(date) ? date : 0).toISOString(),
    unread: message.labelIds?.includes('UNREAD') ?? false,
  }
}
```

<!-- /code -->

An email as a list shows it (`MailSummary`).

- `parseAddress(header(headers, 'From'))`: the sender's name and address (below).
- `const received = Number(message.internalDate)`: when Gmail received it. That's more reliable than
  the `Date` header, which the sender's program writes, so the header is used only when Gmail's
  time is missing (or not a number above 0).
- `new Date(Number.isFinite(date) ? date : 0).toISOString()`: the time as an ISO string, which is
  how `MailSummary` carries it. No usable time at all gives 1970, so the email still shows.
- `from.name || from.address || '(unknown sender)'`: the name if the email gives one, otherwise the
  address.
- `decodeWords(header(headers, 'Subject')).trim() || '(no subject)'`: the subject, any encoded
  words decoded (below).
- `cleanText(decodeEntities(message.snippet ?? ''))`: Gmail's snippet comes with characters such as
  `'` written as HTML entities (`&#39;`), so they're decoded, and invisible padding dropped.
- `unread: message.labelIds?.includes('UNREAD') ?? false`: whether it's unread when fetched.
  `Mail.check()` sets it afresh at every check, as it can change.

### `messageOf()`

<!-- code: apps/desktop/src/main/google/mailText.ts#messageOf -->

[`src/main/google/mailText.ts`, lines 75–91](../../apps/desktop/src/main/google/mailText.ts#L75-L91)

```ts
/**
 * An opened email: its summary, who it went to, its text and its attachments' names. `text` is
 * the body as found by textParts (with a part Gmail keeps separately already fetched, by
 * attachment ID).
 */
export function messageOf(message: GmailMessage, text: string): MailMessage {
  const headers = message.payload?.headers ?? []
  const body = text.length > MAX_BODY_CHARS ? text.slice(0, MAX_BODY_CHARS) : text
  return {
    ...summaryOf(message),
    to: decodeWords(header(headers, 'To')),
    cc: decodeWords(header(headers, 'Cc')),
    body,
    truncated: body.length < text.length,
    attachments: attachmentsOf(message.payload),
  }
}
```

<!-- /code -->

An opened email (`MailMessage`), as its comment says: the summary, plus who it went to, its text
and its attachments' names. `Mail.open()` finds the text first (it may need fetching) and passes it
in.

- `text.length > MAX_BODY_CHARS ? text.slice(0, MAX_BODY_CHARS) : text`: cut short if it's very
  long.
- `truncated: body.length < text.length`: whether it was.
- `to`, `cc`: the headers as they are, encoded words decoded.

### `header()` and `parseAddress()`

<!-- code: apps/desktop/src/main/google/mailText.ts#header,parseAddress -->

[`src/main/google/mailText.ts`, lines 93–110](../../apps/desktop/src/main/google/mailText.ts#L93-L110)

```ts
/** A header's value (the first by that name, any case), or ''. */
export function header(headers: { name: string; value: string }[], name: string): string {
  const lower = name.toLowerCase()
  return headers.find((h) => h.name.toLowerCase() === lower)?.value ?? ''
}

/** `"Ada Lovelace" <ada@example.com>`, `Ada <ada@example.com>` or `ada@example.com`. */
export function parseAddress(value: string): { name: string; address: string } {
  const decoded = decodeWords(value).trim()
  const angled = /^(.*?)\s*<([^<>]+)>\s*$/.exec(decoded)
  if (!angled) return { name: '', address: decoded }
  const name = angled[1]!
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/\\(.)/g, '$1')
    .trim()
  return { name, address: angled[2]!.trim() }
}
```

<!-- /code -->

- `header(headers, name)`: as its comment says, the first header by that name, whatever its case
  (header names aren't case-sensitive), or `''`.
- `parseAddress(value)`: a `From` header in the three usual forms its comment shows.
- `/^(.*?)\s*<([^<>]+)>\s*$/`: a name, then an address in angle brackets at the end. `(.*?)` takes
  as little as it can, so the spaces before `<` aren't part of the name.
- `if (!angled) return { name: '', address: decoded }`: just an address.
- `.replace(/^"(.*)"$/, '$1')`: a name in quotes loses them; `.replace(/\\(.)/g, '$1')` undoes
  escapes inside them (`\"` for a quote).

### `textParts()`

<!-- code: apps/desktop/src/main/google/mailText.ts#textParts -->

[`src/main/google/mailText.ts`, lines 112–138](../../apps/desktop/src/main/google/mailText.ts#L112-L138)

```ts
/**
 * The parts that make up an email's text, in order: its plain-text parts, or, where a choice is
 * offered (multipart/alternative) and there's no plain text, the HTML part. Attachments are left
 * out.
 */
export function textParts(part: GmailPart | undefined): { part: GmailPart; html: boolean }[] {
  if (!part) return []
  const type = (part.mimeType ?? '').toLowerCase()
  if (type.startsWith('multipart/')) {
    const children = part.parts ?? []
    if (type === 'multipart/alternative') {
      // The richest version that can be shown as text: plain text if there is one.
      const plain = children.find((c) => (c.mimeType ?? '').toLowerCase() === 'text/plain')
      if (plain && !isAttachment(plain)) return [{ part: plain, html: false }]
      for (const child of [...children].reverse()) {
        const found = textParts(child)
        if (found.length) return found
      }
      return []
    }
    return children.flatMap((child) => textParts(child))
  }
  if (isAttachment(part)) return []
  if (type === 'text/plain') return [{ part, html: false }]
  if (type === 'text/html') return [{ part, html: true }]
  return []
}
```

<!-- /code -->

As its comment says, the parts that make up an email's text, in order, each marked as HTML or not.

- `type.startsWith('multipart/')`: a part made of parts.
- `if (type === 'multipart/alternative')`: the same text offered more than once. As the comment
  says, plain text if there is one: it's what the sender wrote for a reader like this.
- `for (const child of [...children].reverse())`: otherwise the richest version that has text in
  it. The versions are listed plainest first, so they're tried from the end; `[...children]` copies
  the list, as `reverse()` would change it. A version can be a `multipart/related` (HTML and its
  pictures), so each is searched in turn.
- `return children.flatMap((child) => textParts(child))`: any other multipart (`mixed`, `related`):
  the text of each part in turn, so an email with a forwarded message keeps both.
- `if (isAttachment(part)) return []`: attachments are left out, even a `.txt` one.
- `text/plain` and `text/html`: the two kinds of text it knows. Anything else (a picture, a
  calendar invitation) has no text to show.

### `partText()` and `decodeBytes()`

<!-- code: apps/desktop/src/main/google/mailText.ts#partText,decodeBytes -->

[`src/main/google/mailText.ts`, lines 140–154](../../apps/desktop/src/main/google/mailText.ts#L140-L154)

```ts
/** A part's text, from its data (base64url) in the charset it says. */
export function partText(part: GmailPart, data: string, html: boolean): string {
  const charset = /charset="?([\w.:-]+)"?/i.exec(header(part.headers ?? [], 'Content-Type'))?.[1]
  const text = decodeBytes(Buffer.from(data, 'base64url'), charset ?? 'utf-8')
  return html ? htmlToText(text) : cleanText(text)
}

/** Bytes as text in `charset`, or UTF-8 if it's one this doesn't know. */
export function decodeBytes(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset.toLowerCase()).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}
```

<!-- /code -->

- `partText(part, data, html)`: as its comment says, a part's text, from its base64url data, in the
  charset its `Content-Type` header names (`charset="iso-8859-1"`, say), UTF-8 if it names none.
  HTML goes through `htmlToText()`; plain text is only tidied.
- `decodeBytes(bytes, charset)`: `TextDecoder` knows the charsets the web uses. As the comment says,
  one it doesn't know throws, and then UTF-8 is used, which shows most of the text right.

### `attachmentsOf()` and `isAttachment()`

<!-- code: apps/desktop/src/main/google/mailText.ts#attachmentsOf,isAttachment -->

[`src/main/google/mailText.ts`, lines 156–166](../../apps/desktop/src/main/google/mailText.ts#L156-L166)

```ts
/** The attachments' file names. */
export function attachmentsOf(part: GmailPart | undefined): string[] {
  if (!part) return []
  const own = part.filename && isAttachment(part) ? [part.filename] : []
  return [...own, ...(part.parts ?? []).flatMap(attachmentsOf)]
}

function isAttachment(part: GmailPart): boolean {
  if (part.filename) return true
  return /^\s*attachment/i.test(header(part.headers ?? [], 'Content-Disposition'))
}
```

<!-- /code -->

- `attachmentsOf(part)`: the file names of every attachment in the tree, the part's own first, then
  its parts' (`flatMap` with itself, to any depth). The page lists them; they're opened in Gmail.
- `isAttachment(part)`: a part with a file name, or one whose `Content-Disposition` says
  `attachment`.

### `decodeWords()`

<!-- code: apps/desktop/src/main/google/mailText.ts#decodeWords -->

[`src/main/google/mailText.ts`, lines 168–196](../../apps/desktop/src/main/google/mailText.ts#L168-L196)

```ts
/**
 * Headers can be written in "encoded words" (RFC 2047: `=?UTF-8?B?…?=` or `=?…?Q?…?=`) for letters
 * outside ASCII. Gmail usually decodes them; any left are decoded here.
 */
export function decodeWords(value: string): string {
  return value
    .replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1') // spaces between encoded words go
    .replace(
      /=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,
      (whole, charset: string, kind: string, text: string) => {
        try {
          const bytes =
            kind.toLowerCase() === 'b'
              ? Buffer.from(text, 'base64')
              : Buffer.from(
                  text
                    .replace(/_/g, ' ')
                    .replace(/=([0-9a-f]{2})/gi, (_m, hex: string) =>
                      String.fromCharCode(parseInt(hex, 16)),
                    ),
                  'latin1',
                )
          return decodeBytes(bytes, charset.split('*')[0]!)
        } catch {
          return whole
        }
      },
    )
}
```

<!-- /code -->

As the comment says, headers can only hold ASCII, so other letters are written as _encoded words_
(RFC 2047): `=?charset?B?…?=` (base64) or `=?charset?Q?…?=` (like quoted-printable). Gmail usually
decodes them itself; this handles any it leaves.

- The first `replace`: the spaces between two encoded words in a row are dropped, as RFC 2047 says,
  so a subject split over several words reads as one.
- `kind.toLowerCase() === 'b'`: base64.
- Otherwise Q: `_` stands for a space, and `=` with two hex digits for a byte. `'latin1'` turns each
  character back into the one byte it stands for.
- `charset.split('*')[0]`: a charset can carry a language after `*` (`UTF-8*en`, RFC 2231).
- `catch { return whole }`: a word that can't be decoded is left as it was.

### `ENTITIES` and `decodeEntities()`

<!-- code: apps/desktop/src/main/google/mailText.ts#ENTITIES,decodeEntities -->

[`src/main/google/mailText.ts`, lines 198–241](../../apps/desktop/src/main/google/mailText.ts#L198-L241)

```ts
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  bull: '•',
  middot: '·',
  euro: '€',
  pound: '£',
  yen: '¥',
  cent: '¢',
  deg: '°',
  times: '×',
  divide: '÷',
  zwnj: '',
  zwj: '',
  shy: '',
}

/** `&amp;`, `&#39;`, `&#x2019;` and the common named ones, as the characters they stand for. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code =
        name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}
```

<!-- /code -->

- `ENTITIES`: the named HTML entities emails use most, and the characters they stand for. The three
  at the end (`zwnj`, `zwj`, `shy`) are invisible, so they become nothing.
- `decodeEntities(text)`: as its comment says, numbered entities (`&#39;`, `&#x2019;`) and named
  ones. `code > 0 && code <= 0x10ffff`: only a real character; any other number is left as it was,
  as is an unknown name.

### `BLOCKS` and `htmlToText()`

<!-- code: apps/desktop/src/main/google/mailText.ts#BLOCKS,htmlToText -->

[`src/main/google/mailText.ts`, lines 243–263](../../apps/desktop/src/main/google/mailText.ts#L243-L263)

```ts
/** Tags that start a new line (a list item starts its own, with a bullet). */
const BLOCKS =
  'address|article|aside|blockquote|dd|div|dl|dt|footer|form|h[1-6]|header|hr|main|nav|ol|p|pre|section|table|tbody|thead|tfoot|tr|ul'

/**
 * An HTML email as plain text, roughly as it reads: paragraphs, line breaks and list items kept;
 * styles, scripts, images and the rest dropped. Nothing in it is ever run or loaded.
 */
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

<!-- /code -->

An HTML email as plain text, roughly as it reads. As its comment says, nothing in it is ever run
or loaded: this is done with text replacements in the main process, and the result is only ever
shown as text, so even HTML it doesn't understand comes out as harmless characters.

- `BLOCKS`: as its comment says, the tags that start a new line (paragraphs, headings, divisions,
  table rows and so on).
- `.replace(/<!--[\s\S]*?-->/g, '')`: comments go.
- `<(head|style|script|title|template|noscript|svg)\b[\s\S]*?<\/\1\s*>`: these elements go with
  everything in them: styles, scripts and the page's title aren't text anyone reads. `\1` means the
  same tag name as the opening one.
- `.replace(/\s+/g, ' ')`: as the comment says, line breaks in HTML source are just spaces; the tags
  say where lines end.
- `<br>` becomes a line break, `<li>` a new line with a bullet, and an opening or closing block tag
  a new line.
- `.replace(/<\/t[dh]\s*>/gi, ' ')`: a space between table cells, so their text doesn't run
  together.
- `.replace(/<[^>]*>/g, '')`: every other tag goes, links and pictures included.
- `cleanText(decodeEntities(text))`: entities are decoded only now, after the tags are gone, so an
  `&lt;` in the email's text can't become a tag.

### `cleanText()`

<!-- code: apps/desktop/src/main/google/mailText.ts#cleanText -->

[`src/main/google/mailText.ts`, lines 265–280](../../apps/desktop/src/main/google/mailText.ts#L265-L280)

```ts
/**
 * Text tidied for showing: Windows line endings, invisible characters (marketing emails pad their
 * preview with them) and runs of spaces gone, each line trimmed, and no more than one blank line
 * in a row.
 */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]|\u034f/g, '')
    .replace(/[\t \u00a0]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
```

<!-- /code -->

As its comment says, text tidied for showing.

- `.replace(/\r\n?/g, '\n')`: Windows (and old Mac) line endings become plain ones.
- `[\u200b-\u200d\u2060\ufeff\u00ad]|\u034f`: invisible characters (zero-width spaces and joiners,
  the byte-order mark, soft hyphens, the combining grapheme joiner). As the comment says, marketing
  emails pad their preview with them, which would otherwise show as a long blank.
- `.replace(/[\t \u00a0]+/g, ' ')`: runs of tabs, spaces and non-breaking spaces become one space.
- `.map((line) => line.trim())`: each line trimmed.
- `.replace(/\n{3,}/g, '\n\n')`: no more than one blank line in a row; `trim()` drops blank lines
  at the start and end.

---

## `src/main/google/Mail.ts`: the inbox

`Mail` is the user's Gmail inbox, read-only, as the main process keeps it: the newest emails,
checked every couple of minutes while someone is signed in, a search of all their mail, and one
email opened as text. `start()` in `index.ts` creates it and tells it every change of the Google
account (`accountChanged()`); the IPC handlers call `refresh()`, `markSeen()`, `search()`, `open()`
and `gmailLink()`. Like `GoogleAccount`, everything outside comes in through `MailDeps`, so
`tests/mail.test.ts` runs it against a fake Gmail.

It talks to the **Gmail API** (`https://gmail.googleapis.com/gmail/v1/users/me`) with three
requests: `messages` (list IDs: the inbox, the unread ones, or a search), `messages/<id>` (one
email: its headers only, or all of it) and `messages/<id>/attachments/<id>` (a big part kept
apart). Each carries the access token.

### `INBOX_SIZE`, `SEARCH_SIZE`, `POLL_MS` and the other limits

<!-- code: apps/desktop/src/main/google/Mail.ts#INBOX_SIZE,SEARCH_SIZE,POLL_MS,FRESH_FOR_MS,PARALLEL,MAX_SEPARATE_PART,REQUEST_TIMEOUT_MS -->

[`src/main/google/Mail.ts`, lines 25–38](../../apps/desktop/src/main/google/Mail.ts#L25-L38)

```ts
/** How many emails the inbox list shows (the newest). */
export const INBOX_SIZE = 25

/** How many emails a search shows. */
export const SEARCH_SIZE = 20

/** How often the inbox is checked while signed in (ms). */
export const POLL_MS = 2 * 60_000

/** Asking for the inbox again this soon after the last check (ms) just gives that one. */
const FRESH_FOR_MS = 20_000

/** How many emails are fetched from Gmail at once. */
const PARALLEL = 5

/** A text part Gmail keeps separately is fetched only up to this size (bytes). */
const MAX_SEPARATE_PART = 2_000_000

/** How long a request to Gmail may take (ms). */
const REQUEST_TIMEOUT_MS = 20_000
```

<!-- /code -->

Each explained by its comment.

- `INBOX_SIZE = 25`: the inbox list is the 25 newest; the rest are in Gmail.
- `POLL_MS`: every 2 minutes. Often enough that new email shows up soon, rarely enough that it costs
  next to nothing of the project's Gmail API allowance.
- `FRESH_FOR_MS`: the Mail page asks for the inbox each time it shows. Asked again within 20 seconds
  of a check, it just gets that one.
- `PARALLEL = 5`: emails are fetched five at a time, so a first check of 25 is quick without
  flooding Gmail.
- `MAX_SEPARATE_PART`: a text part kept apart is fetched only up to 2 MB; anything bigger is left
  to Gmail.

### `MailMemorySchema` and `MailMemory`

<!-- code: apps/desktop/src/main/google/Mail.ts#MailMemorySchema,MailMemory -->

[`src/main/google/Mail.ts`, lines 40–42](../../apps/desktop/src/main/google/Mail.ts#L40-L42)

```ts
/** What's remembered between runs: when the user last looked at the Mail page (ms). */
export const MailMemorySchema = z.object({ seenUntil: z.number().optional() })

export type MailMemory = z.infer<typeof MailMemorySchema>
```

<!-- /code -->

What's remembered between runs, in `mail.json`: as its comment says, when the user last looked at
the Mail page, and nothing else (no email is ever saved to disk). `index.ts` reads and writes the
file with `readJsonFile()` and `writeJsonFile()`.

### `MailDeps`

<!-- code: apps/desktop/src/main/google/Mail.ts#MailDeps -->

[`src/main/google/Mail.ts`, lines 44–54](../../apps/desktop/src/main/google/Mail.ts#L44-L54)

```ts
export interface MailDeps {
  account: Pick<GoogleAccount, 'accessToken' | 'forgetAccessToken' | 'gmailApi' | 'user'>
  fetch: Fetch
  memory: { load(): Promise<MailMemory>; save(memory: MailMemory): Promise<void> }
  onFeed(feed: MailFeed): void
  /** A new unread email has come in since the last check (not on the first): she hops. */
  onNews(): void
  onError(message: string, error: unknown): void
  now?: () => number
  pollMs?: number
}
```

<!-- /code -->

- `account: Pick<GoogleAccount, ...>`: just the parts of `GoogleAccount` it uses: access tokens,
  where Gmail is, and who's signed in. `Pick` makes a type of only those members, so a test can
  pass a small fake.
- `memory`: loading and saving `MailMemory`.
- `onFeed(feed)`: every change of the list. `index.ts` broadcasts it on `IPC.mailFeed`.
- `onNews()`: as its comment says, a new unread email has come in since the last check (never on
  the first check). `index.ts` has her hop up holding a scroll (`bubble.react('scroll')`).
- `onError`, `now`, `pollMs`: the log, the clock, and how often to check (the tests make it short).

### `GmailError`

<!-- code: apps/desktop/src/main/google/Mail.ts#GmailError -->

[`src/main/google/Mail.ts`, lines 56–64](../../apps/desktop/src/main/google/Mail.ts#L56-L64)

```ts
/** Gmail turned the request down (not a problem reaching it). */
class GmailError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
  ) {
    super(`Gmail answered ${status} ${reason}`)
  }
}
```

<!-- /code -->

As its comment says, Gmail answered, but turned the request down: `status` is the HTTP status and
`reason` Gmail's own word for why (`notFound`, `insufficientPermissions`), which `problem()` turns
into a message. It's kept apart from `GoogleUnavailableError`, which means Gmail couldn't be
reached.

### `Mail`

The class, with the comment that describes it:

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.class -->

[`src/main/google/Mail.ts`, lines 66–72](../../apps/desktop/src/main/google/Mail.ts#L66-L72)

```ts
/**
 * The user's Gmail inbox, read-only: the newest emails, checked every couple of minutes while
 * they're signed in (and allowed it); a search; and opening one, as text. Nothing is ever sent,
 * changed or deleted (the sign-in only allows reading), so opening an email here doesn't mark it
 * read. What's new is what came in, unread, since the Mail page was last looked at.
 */
export class Mail {
  // …
}
```

<!-- /code -->

As it says, nothing is ever sent, changed or deleted: the sign-in only allows reading, so even
opening an email here doesn't mark it read in Gmail. Its fields:

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.feed,cache,timer,checking,checkedAt,seenUntil,freshIds,generation,now -->

[`src/main/google/Mail.ts`, lines 73–85](../../apps/desktop/src/main/google/Mail.ts#L73-L85)

```ts
private feed: MailFeed = { status: 'idle', messages: [], fresh: 0 }

/** The inbox's emails as last fetched, by ID, so each is fetched once. */
private cache = new Map<string, MailSummary>()

private timer: ReturnType<typeof setInterval> | null = null

private checking: Promise<MailFeed> | null = null

private checkedAt = 0

/** When the user last looked (ms); emails after it, unread, are fresh. */
private seenUntil: number | null = null

/** The fresh emails at the last check (null before the first), to tell what's just come. */
private freshIds: Set<string> | null = null

/** Goes up whenever checking starts or stops, so a check from before is thrown away. */
private generation = 0

private readonly now: () => number
```

<!-- /code -->

- `feed`: the list as the pages last heard it.
- `cache`: as its comment says, the inbox's emails as last fetched, by ID. An email's sender,
  subject and snippet don't change, so each is fetched once; only whether it's read is asked afresh.
- `timer`: the 2-minute check, while someone's signed in; `null` otherwise. Whether it's set is how
  the class knows it's on.
- `checking`: the check under way, if any, so asking during one gets the same answer.
- `checkedAt`: when the last check finished, for `FRESH_FOR_MS`.
- `seenUntil`: as its comment says, when the user last looked; unread emails that arrived after it
  are fresh. `null` until it's read from `mail.json`.
- `freshIds`: as its comment says, the fresh emails at the last check, to tell what's just come in.
  `null` before the first check, which never counts as news: emails that were there before the app
  started aren't new to the user.
- `generation`: as its comment says, it goes up whenever checking starts or stops, so a check that
  was under way when the user signed out is thrown away, not shown.

### `Mail.constructor`, `current` and `accountChanged()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.constructor,current,accountChanged -->

[`src/main/google/Mail.ts`, lines 87–107](../../apps/desktop/src/main/google/Mail.ts#L87-L107)

```ts
constructor(private readonly deps: MailDeps) {
  this.now = deps.now ?? Date.now
}

get current(): MailFeed {
  return this.feed
}

/** The account changed: checking starts once signed in and allowed to read mail, or stops. */
accountChanged(state: GoogleState): void {
  const on = state.status === 'signed-in' && state.canReadMail
  if (on && !this.timer) {
    this.generation++
    this.timer = setInterval(() => void this.refresh(true), this.deps.pollMs ?? POLL_MS)
    this.publish({ status: 'loading', messages: [], fresh: 0 })
    void this.refresh(true)
  } else if (!on && (this.timer || this.feed.status !== 'idle')) {
    this.stop()
    this.publish({ status: 'idle', messages: [], fresh: 0 })
  }
}
```

<!-- /code -->

- `get current()`: the list, as it stands.
- `accountChanged(state)`: as its comment says, called with every change of the Google account.
  `on` is true only when someone is signed in and allowed reading their mail.
- `if (on && !this.timer)`: checking starts: a new generation, the 2-minute timer, `loading` for
  the pages, and a first check straight away (`force`, as nothing has been checked yet). `void`
  because nothing waits for it; its result arrives through `onFeed`.
- `else if (!on && (this.timer || this.feed.status !== 'idle'))`: signed out (or Gmail access taken
  away): checking stops, the list is forgotten, and the pages are told `idle`. Signing in as
  someone else goes through `signing-in`, so one person's emails are never shown under another's
  name.

### `Mail.refresh()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.refresh -->

[`src/main/google/Mail.ts`, lines 109–122](../../apps/desktop/src/main/google/Mail.ts#L109-L122)

```ts
/**
 * Checks the inbox (unless it was just checked, without `force`) and returns the list. Fails
 * quietly: a problem is in the list's `error`, with the emails from before.
 */
refresh(force = false): Promise<MailFeed> {
  if (!this.timer) return Promise.resolve(this.feed)
  if (this.checking) return this.checking
  if (!force && this.now() - this.checkedAt < FRESH_FOR_MS) return Promise.resolve(this.feed)
  const generation = this.generation
  this.checking = this.check(generation).finally(() => {
    this.checking = null
  })
  return this.checking
}
```

<!-- /code -->

The inbox, checked first if it needs to be. `IPC.mailGet` calls it: the Mail page asks each time it
shows, and its refresh button asks with `force`.

- `if (!this.timer) return Promise.resolve(this.feed)`: not signed in: the list as it is (`idle`).
- `if (this.checking) return this.checking`: a check is under way: wait for that one rather than
  start another.
- `if (!force && this.now() - this.checkedAt < FRESH_FOR_MS)`: checked in the last 20 seconds:
  that's fresh enough.
- `this.check(generation).finally(...)`: otherwise a check, remembered in `checking` until it's
  done. As the comment says, it fails quietly: a problem goes in the list's `error`, with the
  emails from before still there.

### `Mail.markSeen()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.markSeen -->

[`src/main/google/Mail.ts`, lines 124–137](../../apps/desktop/src/main/google/Mail.ts#L124-L137)

```ts
/** The Mail page was looked at: everything in it has been seen. */
async markSeen(): Promise<MailFeed> {
  // Seen up to the newest email they were shown, not up to now: one that reached Gmail while the
  // page was open, after its last check, is still news. (Gmail's times, not this PC's clock.)
  const newest = Math.max(0, ...this.feed.messages.map((m) => Date.parse(m.date)))
  this.seenUntil = Math.max(this.seenUntil ?? (await this.loadSeenUntil()), newest)
  // None of them is fresh now (before the first check there's nothing to compare with yet).
  if (this.freshIds) this.freshIds = new Set()
  if (this.feed.fresh > 0) this.publish({ ...this.feed, fresh: 0 })
  await this.deps.memory.save({ seenUntil: this.seenUntil }).catch((error) => {
    this.deps.onError('Saving when Mail was last looked at failed:', error)
  })
  return this.feed
}
```

<!-- /code -->

As its comment says, the Mail page was looked at, so everything in it has been seen. `PanelView`
calls it when the Mail page opens and again when it closes, so the email that arrived in a check
while it was open is seen too.

- As the comment inside says, it's seen up to the newest email the page showed, not up to now. An
  email that reaches Gmail while the page is open, after its last check, was never on the page, so
  it's still news at the next check. Only Gmail's times are compared, never this PC's clock, so a
  clock that's wrong doesn't hide new mail.
- `const newest = Math.max(0, ...this.feed.messages.map((m) => Date.parse(m.date)))`: the newest
  email's time. `Math.max(0, ...)` gives 0 for an empty list.
- `this.seenUntil ?? (await this.loadSeenUntil())`: before the first check has read it, the mark
  is read from `mail.json` first (or set to now, the first time; see `loadSeenUntil()`). Without
  that, closing the page before the first check would leave the mark at the empty list's 0, and
  every unread email in the inbox would become news.
- `Math.max(..., newest)`: the mark only moves forward. If the page showed nothing newer than the
  saved mark, the mark stays where it was.
- `if (this.freshIds) this.freshIds = new Set()`: as the comment says, none is fresh now. Before
  the first check there's nothing to compare with, so it stays `null`.
- `if (this.feed.fresh > 0) this.publish({ ...this.feed, fresh: 0 })`: the dot on the Mail icon
  goes.
- `this.deps.memory.save({ seenUntil: this.seenUntil })`: remembered, so a restart doesn't make
  old email new again. A failure is logged and otherwise ignored.

### `Mail.search()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.search -->

[`src/main/google/Mail.ts`, lines 139–150](../../apps/desktop/src/main/google/Mail.ts#L139-L150)

```ts
/** Searches all the user's mail, as Gmail's own search box does ("from:ada invoice"). */
async search(query: string): Promise<MailSearchResult> {
  const q = query.trim()
  if (!q) return { ok: true, messages: [] }
  try {
    const list = await this.list({ q, maxResults: String(SEARCH_SIZE) })
    const messages = await this.summaries(list.map((m) => m.id))
    return { ok: true, messages }
  } catch (error) {
    return { ok: false, error: this.problem('Searching Gmail failed:', error) }
  }
}
```

<!-- /code -->

As its comment says, searches all the user's mail, as Gmail's own search box does: Gmail's `q`
parameter takes the same words and operators (`from:ada invoice`, `has:attachment`), so the app
needn't understand them. The query is sent as a value in the address, encoded, so it can't change
anything else in the request.

- `if (!q) return { ok: true, messages: [] }`: an empty search finds nothing, without asking Gmail.
- `this.list({ q, maxResults: String(SEARCH_SIZE) })`, then `this.summaries(...)`: the IDs of the
  best 20 matches, then their headers.
- `{ ok: false, error: this.problem(...) }`: a failure is a message for the page (see `problem()`).

### `Mail.open()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.open -->

[`src/main/google/Mail.ts`, lines 152–165](../../apps/desktop/src/main/google/Mail.ts#L152-L165)

```ts
/** An email, as text, to read on the Mail page. */
async open(id: string): Promise<MailOpenResult> {
  try {
    const message = await this.message(id, 'full')
    const texts: string[] = []
    for (const { part, html } of textParts(message.payload)) {
      const data = part.body?.data ?? (await this.separatePart(id, part.body))
      if (data) texts.push(partText(part, data, html))
    }
    return { ok: true, mail: messageOf(message, texts.filter(Boolean).join('\n\n')) }
  } catch (error) {
    return { ok: false, error: this.problem('Opening an email failed:', error) }
  }
}
```

<!-- /code -->

As its comment says, an email, as text, to read on the Mail page.

- `this.message(id, 'full')`: the whole email, its parts and all.
- `for (const { part, html } of textParts(message.payload))`: the parts with its text (see
  `textParts()`).
- `part.body?.data ?? (await this.separatePart(id, part.body))`: the part's data, or, for a big part
  Gmail keeps apart, fetched by its attachment ID.
- `texts.filter(Boolean).join('\n\n')`: the parts that had any text, a blank line between them.
- `messageOf(message, ...)`: the opened email (see `messageOf()`).

### `Mail.gmailLink()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.gmailLink -->

[`src/main/google/Mail.ts`, lines 167–175](../../apps/desktop/src/main/google/Mail.ts#L167-L175)

```ts
/**
 * The email's conversation in Gmail on the web, in the signed-in account (`authuser`, so the
 * right one opens when the browser is signed in to several), or null if nobody's signed in.
 */
gmailLink(threadId: string): string | null {
  const user = this.deps.account.user
  if (!user || !/^[0-9a-zA-Z_-]+$/.test(threadId)) return null
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(user.email)}#all/${threadId}`
}
```

<!-- /code -->

As its comment says, the email's conversation in Gmail on the web, for **Open in Gmail**.
`IPC.mailOpenInGmail` opens it in the browser.

- `authuser=${encodeURIComponent(user.email)}`: in the signed-in account. A browser signed in to
  several Google accounts would otherwise open whichever is its first.
- `#all/${threadId}`: the conversation, wherever it's filed. The thread ID is checked once more
  before it goes into the address.
- `null` when nobody's signed in: the page has nothing to open.

### `Mail.dispose()` and `Mail.stop()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.dispose,stop -->

[`src/main/google/Mail.ts`, lines 177–188](../../apps/desktop/src/main/google/Mail.ts#L177-L188)

```ts
dispose(): void {
  this.stop()
}

private stop(): void {
  this.generation++
  if (this.timer) clearInterval(this.timer)
  this.timer = null
  this.cache.clear()
  this.freshIds = null
  this.checkedAt = 0
}
```

<!-- /code -->

- `dispose()`: stops the timer when the app quits (`before-quit` in `index.ts`).
- `stop()`: a new generation (so a check under way is thrown away), no timer, and the cache, the
  fresh emails and the time of the last check forgotten.

### `Mail.check()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.check -->

[`src/main/google/Mail.ts`, lines 190–226](../../apps/desktop/src/main/google/Mail.ts#L190-L226)

```ts
private async check(generation: number): Promise<MailFeed> {
  try {
    const seenUntil = (this.seenUntil ??= await this.loadSeenUntil())
    // The newest emails in the inbox, and which of the inbox's are unread (two lists: a list
    // only gives IDs; whether each is read can change after it's fetched).
    const [inbox, unread] = await Promise.all([
      this.list({ labelIds: 'INBOX', maxResults: String(INBOX_SIZE) }),
      this.list({ labelIds: ['INBOX', 'UNREAD'], maxResults: '100' }),
    ])
    const unreadIds = new Set(unread.map((m) => m.id))
    const missing = inbox.map((m) => m.id).filter((id) => !this.cache.has(id))
    const fetched = await this.summaries(missing)
    if (generation !== this.generation) return this.feed
    const known = new Map(this.cache)
    for (const summary of fetched) known.set(summary.id, summary)
    const messages = inbox
      .map((m) => known.get(m.id))
      .filter((m): m is MailSummary => m !== undefined)
      .map((m) => ({ ...m, unread: unreadIds.has(m.id) }))
    this.cache = new Map(messages.map((m) => [m.id, m]))

    const fresh = messages.filter((m) => m.unread && Date.parse(m.date) > seenUntil)
    const freshIds = new Set(fresh.map((m) => m.id))
    if (this.freshIds && fresh.some((m) => !this.freshIds!.has(m.id))) this.deps.onNews()
    this.freshIds = freshIds
    this.checkedAt = this.now()
    return this.publish({ status: 'ready', messages, fresh: fresh.length })
  } catch (error) {
    if (generation !== this.generation) return this.feed
    if (error instanceof GoogleSignInRequiredError) {
      // The account's own state says so; accountChanged() stops the checking.
      return this.feed
    }
    const message = this.problem('Checking Gmail failed:', error)
    return this.publish({ ...this.feed, status: 'error', error: message })
  }
}
```

<!-- /code -->

One check of the inbox: the heart of the class.

- `(this.seenUntil ??= await this.loadSeenUntil())`: when the page was last looked at, read from
  `mail.json` the first time and kept after that.
- `Promise.all([ this.list(...), this.list(...) ])`: as the comment says, two lists at once: the 25
  newest in the inbox, and the inbox's unread ones. A list gives only IDs, and whether an email is
  read can change after it's fetched, so it's asked afresh each time. 100 unread is always enough:
  an unread email among the 25 newest has at most 24 unread ones newer than it.
- `labelIds: ['INBOX', 'UNREAD']`: an array, sent as two `labelIds` parameters; Gmail lists the
  emails that have both labels.
- `const missing = inbox.map((m) => m.id).filter((id) => !this.cache.has(id))`: only the emails not
  already known are fetched. After the first check that's usually none or one.
- `if (generation !== this.generation) return this.feed`: the user signed out while this check was
  waiting: its result is thrown away.
- `inbox.map((m) => known.get(m.id))`: the emails in the inbox's order, newest first, each with
  whether it's unread now. `.filter((m): m is MailSummary => m !== undefined)` leaves out one that
  couldn't be fetched (deleted since it was listed).
- `this.cache = new Map(messages.map((m) => [m.id, m]))`: the cache keeps only what's in the inbox
  now, so it never grows.
- `const fresh = messages.filter((m) => m.unread && Date.parse(m.date) > seenUntil)`: unread, and
  newer than the mark `markSeen()` left. Reading an email elsewhere (in Gmail, on a phone) takes it
  off the count at the next check.
- `if (this.freshIds && fresh.some((m) => !this.freshIds!.has(m.id))) this.deps.onNews()`: an email
  is fresh now that wasn't at the last check: something new has come, and she hops. Not on the
  first check, when `freshIds` is `null`.
- `this.publish({ status: 'ready', messages, fresh: fresh.length })`: the pages get the list, and
  the Mail icon its dot.
- `if (error instanceof GoogleSignInRequiredError)`: as the comment says, the sign-in has ended. The
  account has already said so, and `accountChanged()` stops the checking, so there's nothing to
  add here.
- Any other failure: the emails from before are kept, with `status: 'error'` and a message the
  user can act on.

### `Mail.loadSeenUntil()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.loadSeenUntil -->

[`src/main/google/Mail.ts`, lines 228–235](../../apps/desktop/src/main/google/Mail.ts#L228-L235)

```ts
private async loadSeenUntil(): Promise<number> {
  const memory = await this.deps.memory.load().catch(() => ({}) as MailMemory)
  if (memory.seenUntil !== undefined) return memory.seenUntil
  // The first time: what's already there isn't news.
  const now = this.now()
  await this.deps.memory.save({ seenUntil: now }).catch(() => {})
  return now
}
```

<!-- /code -->

When the Mail page was last looked at, from `mail.json`. As the comment says, the first time there
is none: then it's now, saved, so that what's already in the inbox isn't news. A file that can't be
read counts the same as none.

### `Mail.list()` and `Mail.summaries()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.list,summaries -->

[`src/main/google/Mail.ts`, lines 237–260](../../apps/desktop/src/main/google/Mail.ts#L237-L260)

```ts
/** Messages' IDs from users.messages.list. */
private async list(params: Record<string, string | string[]>) {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) {
    for (const one of [value].flat()) query.append(name, one)
  }
  const json = await this.get(`/messages?${query}`)
  return GmailListSchema.parse(json).messages ?? []
}

/** The emails' summaries, PARALLEL at a time, in the order given; any deleted since are left out. */
private async summaries(ids: string[]): Promise<MailSummary[]> {
  const found: MailSummary[] = []
  for (let i = 0; i < ids.length; i += PARALLEL) {
    const batch = ids.slice(i, i + PARALLEL)
    const settled = await Promise.allSettled(batch.map((id) => this.message(id, 'metadata')))
    for (const result of settled) {
      if (result.status === 'fulfilled') found.push(summaryOf(result.value))
      // One deleted since it was listed is left out; anything else is a real failure.
      else if (!isGone(result.reason)) throw result.reason
    }
  }
  return found
}
```

<!-- /code -->

- `list(params)`: as its comment says, emails' IDs from `users.messages.list`.
  `for (const one of [value].flat())`: a value can be one string or several; `[value].flat()` makes
  either a list, and each is added as a parameter of its own. `URLSearchParams` encodes them.
- `summaries(ids)`: as its comment says, the emails' summaries, five at a time, in the order given.
- `Promise.allSettled(...)`: waits for all five, whether each worked or not, unlike `Promise.all`,
  which gives up at the first failure.
- `else if (isGone(result.reason)) found.push(null)`: as the comment says, an email deleted since
  it was listed is left out.
- `else throw result.reason`: any other failure fails the whole check: the list would be wrong.

### `Mail.message()` and `Mail.separatePart()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.message,separatePart -->

[`src/main/google/Mail.ts`, lines 262–281](../../apps/desktop/src/main/google/Mail.ts#L262-L281)

```ts
private async message(id: string, format: 'metadata' | 'full'): Promise<GmailMessage> {
  if (!/^[0-9a-zA-Z_-]+$/.test(id)) throw new GmailError(404, 'notFound')
  const query = new URLSearchParams({ format })
  if (format === 'metadata') {
    for (const name of ['From', 'Subject', 'Date']) query.append('metadataHeaders', name)
  }
  return GmailMessageSchema.parse(await this.get(`/messages/${id}?${query}`))
}

/** A text part Gmail keeps apart from the email (a big one), by its attachment ID. */
private async separatePart(
  id: string,
  body: { attachmentId?: string; size?: number } | undefined,
): Promise<string | null> {
  if (!body?.attachmentId || (body.size ?? 0) > MAX_SEPARATE_PART) return null
  const json = await this.get(
    `/messages/${id}/attachments/${encodeURIComponent(body.attachmentId)}`,
  )
  return z.object({ data: z.string() }).parse(json).data
}
```

<!-- /code -->

- `message(id, format)`: one email from `users.messages.get`. `metadata` asks for just the three
  headers a list needs (`metadataHeaders`); `full` for all of it.
- `if (!/^[0-9a-zA-Z_-]+$/.test(id))`: the ID goes into the address, so anything but Gmail's own
  characters is treated as an email that isn't there. An ID from a page has already been checked
  the same way by the IPC handler (`GmailId`); the IDs in a list from Gmail are first checked here.
- `GmailMessageSchema.parse(...)`: Gmail's answer is checked before it's used.
- `separatePart(id, body)`: as its comment says, a text part Gmail keeps apart from the email (a
  big one), fetched by its attachment ID. Nothing is fetched for one over 2 MB, or without an ID.
  `encodeURIComponent` because the attachment ID comes from Gmail's answer and goes into the
  address.

### `Mail.get()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.get -->

[`src/main/google/Mail.ts`, lines 283–305](../../apps/desktop/src/main/google/Mail.ts#L283-L305)

```ts
/**
 * A GET from the Gmail API, with the access token. A token Gmail turns down (it ran out early)
 * is renewed once.
 */
private async get(path: string, retried = false): Promise<unknown> {
  const token = await this.deps.account.accessToken()
  let response: Response
  try {
    response = await this.deps.fetch(`${this.deps.account.gmailApi}${path}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    throw new GoogleUnavailableError("Couldn't reach Gmail", { cause: error })
  }
  if (response.status === 401 && !retried) {
    this.deps.account.forgetAccessToken()
    return this.get(path, true)
  }
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new GmailError(response.status, reasonOf(json))
  return json
}
```

<!-- /code -->

As its comment says, one GET from the Gmail API, with the access token.

- `await this.deps.account.accessToken()`: may renew the token first, or throw if nobody's signed
  in.
- `` authorization: `Bearer ${token}` ``: how the access token goes with a request. It goes only to
  the Gmail API's own address, never anywhere a page chose.
- `catch (error) { throw new GoogleUnavailableError(...) }`: Gmail couldn't be reached.
- `if (response.status === 401 && !retried)`: Gmail turned the token down (revoked, or it ran out
  early). As the comment says, it's renewed once and the request tried again; a second 401 is a
  real failure.
- `if (!response.ok) throw new GmailError(response.status, reasonOf(json))`: Gmail's answer was an
  error.

### `Mail.problem()` and `Mail.publish()`

<!-- code: apps/desktop/src/main/google/Mail.ts#Mail.problem,publish -->

[`src/main/google/Mail.ts`, lines 307–330](../../apps/desktop/src/main/google/Mail.ts#L307-L330)

```ts
/** Logs a problem, and says what went wrong in a way the user can act on. */
private problem(context: string, error: unknown): string {
  if (error instanceof GoogleSignInRequiredError) return 'Sign in with Google first.'
  this.deps.onError(context, error)
  if (error instanceof GoogleUnavailableError)
    return "Couldn't reach Gmail. Check your connection."
  if (error instanceof GmailError) {
    if (error.reason === 'accessNotConfigured' || error.reason === 'SERVICE_DISABLED') {
      return "Gmail isn't turned on for this app's Google Cloud project (see docs/GOOGLE_SETUP.md)."
    }
    if (error.status === 403) {
      return 'Desktop Wizard isn’t allowed to read your mail. Sign out and in again, and allow it.'
    }
    if (error.status === 404) return 'That email is gone (deleted, perhaps).'
    if (error.status === 429) return 'Gmail is busy. Try again in a minute.'
  }
  return 'Gmail had a problem. Try again in a moment.'
}

private publish(feed: MailFeed): MailFeed {
  this.feed = feed
  this.deps.onFeed(feed)
  return feed
}
```

<!-- /code -->

- `problem(context, error)`: as its comment says, logs a problem and says what went wrong in a way
  the user can act on.
- `if (error instanceof GoogleSignInRequiredError) return 'Sign in with Google first.'`: not logged:
  nothing went wrong.
- `'accessNotConfigured'`, `'SERVICE_DISABLED'`: the Gmail API isn't turned on in the app's Google
  Cloud project, the commonest mistake in setting up. The message points to
  [GOOGLE_SETUP.md](../GOOGLE_SETUP.md).
- `403`: the token isn't allowed to read mail; signing in again and allowing it fixes that.
- `404`: the email is gone. `429`: too many requests; Gmail asks to wait.
- `publish(feed)`: keeps the list, tells `onFeed`, and returns it, so `check()` can return what it
  published.

### `reasonOf()` and `isGone()`

<!-- code: apps/desktop/src/main/google/Mail.ts#reasonOf,isGone -->

[`src/main/google/Mail.ts`, lines 333–351](../../apps/desktop/src/main/google/Mail.ts#L333-L351)

```ts
/** Gmail's reason for an error ("insufficientPermissions", "notFound"), or ''. */
function reasonOf(json: unknown): string {
  const parsed = z
    .object({
      error: z.object({
        status: z.string().optional(),
        errors: z.array(z.object({ reason: z.string() })).optional(),
        details: z.array(z.object({ reason: z.string().optional() })).optional(),
      }),
    })
    .safeParse(json)
  if (!parsed.success) return ''
  const { error } = parsed.data
  return (
    error.errors?.[0]?.reason ?? error.details?.find((d) => d.reason)?.reason ?? error.status ?? ''
  )
}

const isGone = (error: unknown) => error instanceof GmailError && error.status === 404
```

<!-- /code -->

- `reasonOf(json)`: as its comment says, Gmail's reason for an error, or `''`. Google's APIs put it
  in one of three places, depending on the error: `error.errors[0].reason`, a `reason` in
  `error.details`, or `error.status`. It takes the first that's there.
- `isGone(error)`: a `GmailError` with status 404: the email isn't there.

---

## What's tested

- `tests/loopback.test.ts`: the listener: on a port the system picks, at the root path; catching the
  browser coming back, answering it and stopping; on a port it's given; ignoring other paths and
  requests without an answer; showing the error the sign-in page sent back, escaped; rejecting when
  cancelled and after the timeout; and explaining a port that's taken.
- `tests/googleAccount.test.ts`: `GoogleAccount` with a fake Google: not signing in without a
  client ID; starting signed out, or signed in from a saved sign-in without asking Google; an
  unreadable saved sign-in counting as signed out and removed; signing in with PKCE in the browser
  and keeping the refresh token encrypted; no client secret when there isn't one; turning down a
  sign-in that doesn't match the one it started, and an ID token that isn't for this app; saying so
  when the user doesn't allow it, and nothing when they cancel; knowing when the user didn't allow
  reading mail; renewing the access token once for any number of callers; signing out when Google
  won't renew the sign-in, and staying signed in when Google can't be reached; noticing when
  reading mail is no longer allowed; signing out here and at Google, and still here when Google
  can't be reached; throwing away a renewal that finishes after signing out; and using a test
  server's addresses.
- `tests/mailText.test.ts`: summaries (who from, subject, snippet, when, read or not, and what's
  missing filled in), the usual ways of writing a sender, encoded words, entities, HTML turned into
  text (paragraphs, breaks and list items kept, and nothing that could run), invisible padding
  dropped, picking the plain text over the HTML and leaving attachments out (and falling back to
  the HTML, even inside `multipart/related`), charsets, and cutting a very long email short.
- `tests/mail.test.ts`: `Mail` with a fake Gmail: nothing until someone is signed in and allowed
  it; the inbox newest first, with which are unread; checking every few minutes, fetching only the
  emails it hasn't seen; counting what came in, unread, since the page was last seen, and hopping
  for what's new; still counting mail that came in while the page was open, before the next check;
  not making everything news when the page is closed before the first check; remembering when the
  page was seen across restarts; keeping the list when a
  check fails, and saying why (Gmail not turned on for the app among the reasons); a new access
  token once when Gmail turns one down; stopping and forgetting the list when signed out; leaving it
  to the account to say the sign-in has ended; searching all mail, and why a search failed; opening
  an email as text, with a part Gmail keeps apart; an email that's gone; and the link to the
  conversation in Gmail, in the signed-in account.
- `tests/secretStore.test.ts`: encrypted save and load, unreadable files, refusing to save without
  encryption, and clearing.
