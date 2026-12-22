import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GoogleState } from '@shared/types'
import {
  GMAIL_SCOPE,
  GoogleAccount,
  GoogleSignInRequiredError,
  GoogleUnavailableError,
  type GoogleAccountDeps,
} from '../src/main/google/GoogleAccount'
import { SignInCancelledError, type RedirectListener } from '../src/main/google/loopback'

const CLIENT_ID = '123-abc.apps.googleusercontent.com'
const REDIRECT = 'http://127.0.0.1:50123'
const SCOPES = `openid https://www.googleapis.com/auth/userinfo.email ${GMAIL_SCOPE}`

const jwt = (claims: object) =>
  ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.')
const idToken = (claims: object = {}) =>
  jwt({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    email: 'ada@gmail.com',
    name: 'Ada Lovelace',
    ...claims,
  })
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A secret file in memory. */
function memoryStore(initial: string | null = null) {
  let value = initial
  return {
    load: vi.fn(async () => value),
    save: vi.fn(async (secret: string) => void (value = secret)),
    clear: vi.fn(async () => void (value = null)),
    get value() {
      return value
    },
  }
}

/** A loopback listener the test answers itself, as the browser would. */
function fakeListener() {
  let settle!: { resolve: (url: string) => void; reject: (error: Error) => void }
  const result = new Promise<string>((resolve, reject) => (settle = { resolve, reject }))
  result.catch(() => {})
  const listener: RedirectListener = {
    redirectUri: REDIRECT,
    result,
    close: vi.fn(() => settle.reject(new SignInCancelledError())),
  }
  return { listener, answer: (query: string) => settle.resolve(`${REDIRECT}/?${query}`) }
}

describe('GoogleAccount', () => {
  let states: GoogleState[]
  let store: ReturnType<typeof memoryStore>
  let fetch: ReturnType<typeof vi.fn>
  let opened: string[]
  let loopback: ReturnType<typeof fakeListener>
  let now: number

  const make = (deps: Partial<GoogleAccountDeps> = {}) =>
    new GoogleAccount({
      clientId: CLIENT_ID,
      store,
      fetch: fetch as unknown as GoogleAccountDeps['fetch'],
      listen: async () => loopback.listener,
      openBrowser: async (url) => void opened.push(url),
      onState: (state) => states.push(state),
      onError: () => {},
      now: () => now,
      ...deps,
    })

  /** What the token endpoint was sent, each time. */
  const tokenRequests = () =>
    fetch.mock.calls
      .filter(([url]) => String(url).endsWith('/token'))
      .map(([, init]) => new URLSearchParams(String((init as RequestInit).body)))

  /** Starts signing in and comes back from the browser with `query` (built from the sign-in URL). */
  async function signInWith(account: GoogleAccount, query: (auth: URL) => string) {
    const done = account.signIn()
    await vi.waitFor(() => expect(opened).toHaveLength(1))
    loopback.answer(query(new URL(opened[0]!)))
    await done
  }

  const signedIn = {
    refreshToken: 'refresh-1',
    user: { email: 'ada@gmail.com', name: 'Ada Lovelace' },
    scopes: SCOPES.split(' '),
  }

  beforeEach(() => {
    states = []
    store = memoryStore()
    opened = []
    loopback = fakeListener()
    now = 1_000_000
    fetch = vi.fn(async (url: string) => {
      if (url.endsWith('/token')) {
        return json({
          access_token: 'access-1',
          expires_in: 3599,
          refresh_token: 'refresh-1',
          scope: SCOPES,
          id_token: idToken(),
        })
      }
      return json({})
    })
  })

  it('can’t sign in without a client ID', async () => {
    const account = make({ clientId: '' })
    expect(account.current).toEqual({ status: 'not-set-up' })
    await account.init()
    await account.signIn()
    expect(opened).toEqual([])
    expect(states).toEqual([])
  })

  it('starts signed out, or signed in with a saved sign-in, without asking Google', async () => {
    const out = make()
    expect(out.current).toEqual({ status: 'loading' })
    await out.init()
    expect(out.current).toEqual({ status: 'signed-out' })

    store = memoryStore(JSON.stringify(signedIn))
    const account = make()
    await account.init()
    expect(account.current).toEqual({
      status: 'signed-in',
      user: signedIn.user,
      canReadMail: true,
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('treats an unreadable saved sign-in as signed out, and removes it', async () => {
    store = memoryStore('{not json')
    const account = make()
    await account.init()
    expect(account.current).toEqual({ status: 'signed-out' })
    expect(store.clear).toHaveBeenCalled()
  })

  it('signs in with PKCE in the browser, and keeps the refresh token encrypted', async () => {
    const account = make({ clientSecret: 'GOCSPX-desktop' })
    await account.init()
    await signInWith(account, (auth) => `code=the-code&state=${auth.searchParams.get('state')}`)

    const auth = new URL(opened[0]!)
    expect(auth.origin + auth.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(auth.searchParams.get('client_id')).toBe(CLIENT_ID)
    expect(auth.searchParams.get('redirect_uri')).toBe(REDIRECT)
    expect(auth.searchParams.get('response_type')).toBe('code')
    expect(auth.searchParams.get('scope')!.split(' ')).toContain(GMAIL_SCOPE)
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256')
    expect(auth.searchParams.get('access_type')).toBe('offline')
    expect(auth.searchParams.get('state')).toMatch(/^[\w-]{20,}$/)

    const [request] = tokenRequests()
    expect(request!.get('grant_type')).toBe('authorization_code')
    expect(request!.get('code')).toBe('the-code')
    expect(request!.get('redirect_uri')).toBe(REDIRECT)
    expect(request!.get('client_secret')).toBe('GOCSPX-desktop')
    // The verifier sent now is the one the challenge was made from.
    const verifier = request!.get('code_verifier')!
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(
      auth.searchParams.get('code_challenge'),
    )

    expect(states.map((s) => s.status)).toEqual(['signed-out', 'signing-in', 'signed-in'])
    expect(account.user).toEqual({ email: 'ada@gmail.com', name: 'Ada Lovelace' })
    expect(JSON.parse(store.value!)).toEqual(signedIn)
    // The access token from signing in is used until it runs out.
    expect(await account.accessToken()).toBe('access-1')
    expect(tokenRequests()).toHaveLength(1)
    expect(loopback.listener.close).toHaveBeenCalled()
  })

  it('sends no client secret when there isn’t one', async () => {
    const account = make()
    await account.init()
    await signInWith(account, (auth) => `code=c&state=${auth.searchParams.get('state')}`)
    expect(tokenRequests()[0]!.has('client_secret')).toBe(false)
  })

  it('turns down a sign-in that doesn’t match the one it started', async () => {
    const account = make()
    await account.init()
    await signInWith(account, () => 'code=c&state=someone-elses')
    expect(tokenRequests()).toHaveLength(0)
    expect(account.current).toMatchObject({ status: 'signed-out', message: /didn’t match/ })
    expect(store.value).toBeNull()
  })

  it('says so when the user doesn’t allow it, and says nothing when they cancel', async () => {
    const account = make()
    await account.init()
    await signInWith(account, () => 'error=access_denied')
    expect(account.current).toMatchObject({ status: 'signed-out', message: /didn’t allow/ })

    opened = []
    loopback = fakeListener()
    const done = account.signIn()
    await vi.waitFor(() => expect(opened).toHaveLength(1))
    account.cancelSignIn()
    await done
    expect(account.current).toEqual({ status: 'signed-out', message: undefined })
  })

  it('turns down an ID token that isn’t for this app', async () => {
    fetch.mockImplementation(async () =>
      json({
        access_token: 'a',
        expires_in: 3599,
        refresh_token: 'r',
        scope: SCOPES,
        id_token: idToken({ aud: 'another-app' }),
      }),
    )
    const account = make()
    await account.init()
    await signInWith(account, (auth) => `code=c&state=${auth.searchParams.get('state')}`)
    expect(account.current).toMatchObject({ status: 'signed-out' })
    expect(store.value).toBeNull()
  })

  it('knows when the user didn’t allow reading their mail', async () => {
    fetch.mockImplementation(async () =>
      json({
        access_token: 'a',
        expires_in: 3599,
        refresh_token: 'r',
        scope: 'openid email',
        id_token: idToken(),
      }),
    )
    const account = make()
    await account.init()
    await signInWith(account, (auth) => `code=c&state=${auth.searchParams.get('state')}`)
    expect(account.current).toMatchObject({ status: 'signed-in', canReadMail: false })
  })

  it('renews the access token as it runs out, once for any number of callers', async () => {
    store = memoryStore(JSON.stringify(signedIn))
    const account = make()
    await account.init()
    const [first, second] = await Promise.all([account.accessToken(), account.accessToken()])
    expect([first, second]).toEqual(['access-1', 'access-1'])
    expect(tokenRequests()).toHaveLength(1)
    expect(tokenRequests()[0]!.get('grant_type')).toBe('refresh_token')
    expect(tokenRequests()[0]!.get('refresh_token')).toBe('refresh-1')

    now += 3_000_000 // under an hour, but within a minute of the end
    await account.accessToken()
    expect(tokenRequests()).toHaveLength(1)
    now += 600_000
    await account.accessToken()
    expect(tokenRequests()).toHaveLength(2)

    account.forgetAccessToken()
    await account.accessToken()
    expect(tokenRequests()).toHaveLength(3)
  })

  it('signs out when Google won’t renew the sign-in any more', async () => {
    store = memoryStore(JSON.stringify(signedIn))
    fetch.mockImplementation(async () => json({ error: 'invalid_grant' }, 400))
    const account = make()
    await account.init()
    await expect(account.accessToken()).rejects.toBeInstanceOf(GoogleSignInRequiredError)
    expect(account.current).toMatchObject({ status: 'signed-out', message: /Sign in again/ })
    expect(store.value).toBeNull()
    await expect(account.accessToken()).rejects.toBeInstanceOf(GoogleSignInRequiredError)
  })

  it('stays signed in when Google can’t be reached', async () => {
    store = memoryStore(JSON.stringify(signedIn))
    fetch.mockImplementation(async () => {
      throw new TypeError('fetch failed')
    })
    const account = make()
    await account.init()
    await expect(account.accessToken()).rejects.toBeInstanceOf(GoogleUnavailableError)
    expect(account.current.status).toBe('signed-in')
    expect(store.value).not.toBeNull()
  })

  it('notices when reading mail is no longer allowed', async () => {
    store = memoryStore(JSON.stringify(signedIn))
    fetch.mockImplementation(async () =>
      json({ access_token: 'a', expires_in: 3599, scope: 'openid email' }),
    )
    const account = make()
    await account.init()
    await account.accessToken()
    expect(account.current).toMatchObject({ status: 'signed-in', canReadMail: false })
    expect(JSON.parse(store.value!).scopes).toEqual(['openid', 'email'])
  })

  it('signs out here and at Google', async () => {
    store = memoryStore(JSON.stringify(signedIn))
    const account = make()
    await account.init()
    await account.signOut()
    expect(account.current).toEqual({ status: 'signed-out' })
    expect(store.value).toBeNull()
    const [url, init] = fetch.mock.calls.at(-1)!
    expect(url).toBe('https://oauth2.googleapis.com/revoke')
    expect(new URLSearchParams(String((init as RequestInit).body)).get('token')).toBe('refresh-1')
    await expect(account.accessToken()).rejects.toBeInstanceOf(GoogleSignInRequiredError)
  })

  it('still signs out here when Google can’t be reached', async () => {
    store = memoryStore(JSON.stringify(signedIn))
    fetch.mockImplementation(async () => {
      throw new TypeError('fetch failed')
    })
    const account = make()
    await account.init()
    await account.signOut()
    expect(account.current).toEqual({ status: 'signed-out' })
    expect(store.value).toBeNull()
  })

  it('throws away a renewal that finishes after signing out', async () => {
    store = memoryStore(JSON.stringify(signedIn))
    let finish!: (response: Response) => void
    fetch.mockImplementation(
      (url: string) =>
        new Promise<Response>((resolve) => {
          if (url.endsWith('/token')) finish = resolve
          else resolve(json({}))
        }),
    )
    const account = make()
    await account.init()
    const token = account.accessToken()
    await vi.waitFor(() => expect(finish).toBeDefined())
    await account.signOut()
    finish(json({ access_token: 'late', expires_in: 3599 }))
    await expect(token).rejects.toBeInstanceOf(GoogleSignInRequiredError)
    expect(account.current).toEqual({ status: 'signed-out' })
  })

  it('uses a test server’s addresses when given them', async () => {
    const account = make({
      endpoints: { auth: 'http://127.0.0.1:9000/auth', token: 'http://127.0.0.1:9000/token' },
    })
    await account.init()
    await signInWith(account, (auth) => `code=c&state=${auth.searchParams.get('state')}`)
    expect(opened[0]).toMatch(/^http:\/\/127\.0\.0\.1:9000\/auth\?/)
    expect(fetch.mock.calls[0]![0]).toBe('http://127.0.0.1:9000/token')
    expect(account.gmailApi).toBe('https://gmail.googleapis.com/gmail/v1/users/me')
  })
})
