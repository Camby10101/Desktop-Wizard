import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import type { GoogleState, GoogleUser } from '@shared/types'
import { SignInCancelledError, SignInTimeoutError, type RedirectListener } from './loopback'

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

/** Reading (never sending, changing or deleting) the user's email and its settings. */
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'

/** What the sign-in asks for: who the user is (their address and name), and reading their mail. */
export const SCOPES = ['openid', 'email', 'profile', GMAIL_SCOPE]

/** Google's own sign-ins are from one of these (the ID token's `iss`). */
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com']

/** An access token due to end within this long (ms) is renewed first. */
const EXPIRY_MARGIN_MS = 60_000

/** How long a request to Google may take (ms) before it's given up on. */
const REQUEST_TIMEOUT_MS = 20_000

/** What's saved, encrypted: the refresh token, and who it's for. Never leaves the main process. */
const SavedSchema = z.object({
  refreshToken: z.string().min(1),
  user: z.object({ email: z.string().min(1), name: z.string().nullable() }),
  /** What the user allowed, from Google's answer. */
  scopes: z.array(z.string()),
})

type Saved = z.infer<typeof SavedSchema>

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

/** Nobody's signed in (or the sign-in has ended): the user must sign in again. */
export class GoogleSignInRequiredError extends Error {
  constructor() {
    super('Not signed in to Google')
  }
}

/** Google couldn't be reached, or had a problem: trying again later may work. */
export class GoogleUnavailableError extends Error {}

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

/**
 * The user's Google account: signing in, in the browser, with PKCE (RFC 7636) and a loopback
 * redirect, as Google recommends for desktop apps; keeping the sign-in (its refresh token,
 * encrypted); and access tokens for Gmail, renewed as they run out. No token ever reaches the
 * pages: they only see the state (who's signed in).
 */
export class GoogleAccount {
  private state: GoogleState
  private saved: Saved | null = null
  private access: { token: string; expires: number } | null = null
  private refreshing: Promise<string> | null = null
  private listener: RedirectListener | null = null
  /** Goes up at every sign-in and sign-out, so an answer that comes after one is thrown away. */
  private generation = 0
  private readonly endpoints: GoogleEndpoints
  private readonly now: () => number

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

  /** Stops waiting for a sign-in started in the browser. */
  cancelSignIn(): void {
    this.listener?.close()
  }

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
}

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
