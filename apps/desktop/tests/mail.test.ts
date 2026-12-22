import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GoogleState, MailFeed } from '@shared/types'
import { GoogleSignInRequiredError, GoogleUnavailableError } from '../src/main/google/GoogleAccount'
import { Mail, POLL_MS, type MailDeps, type MailMemory } from '../src/main/google/Mail'

const API = 'https://gmail.googleapis.com/gmail/v1/users/me'
const SIGNED_IN: GoogleState = {
  status: 'signed-in',
  user: { email: 'ada@gmail.com', name: 'Ada' },
  canReadMail: true,
}
const START = Date.UTC(2026, 11, 22, 9)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

interface FakeEmail {
  id: string
  from: string
  subject: string
  at: number
  unread: boolean
  inbox?: boolean
  payload?: object
}

/** A Gmail that answers the requests Mail makes, from `emails` (newest first). */
function fakeGmail(emails: FakeEmail[]) {
  const requests: URL[] = []
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    requests.push(url)
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer token-1')
    const path = url.pathname.replace('/gmail/v1/users/me', '')
    if (path === '/messages') {
      const labels = url.searchParams.getAll('labelIds')
      const q = url.searchParams.get('q')
      const found = emails.filter(
        (e) =>
          (!labels.includes('INBOX') || e.inbox !== false) &&
          (!labels.includes('UNREAD') || e.unread) &&
          (!q || e.subject.toLowerCase().includes(q.toLowerCase())),
      )
      const max = Number(url.searchParams.get('maxResults') ?? 100)
      const page = found.slice(0, max).map((e) => ({ id: e.id, threadId: `t${e.id}` }))
      return json(page.length ? { messages: page, resultSizeEstimate: page.length } : {})
    }
    const attachment = /^\/messages\/(\w+)\/attachments\/(\w+)$/.exec(path)
    if (attachment) {
      return json({ data: Buffer.from('Big text kept apart').toString('base64url'), size: 19 })
    }
    const one = /^\/messages\/(\w+)$/.exec(path)
    const email = one && emails.find((e) => e.id === one[1])
    if (!email) return json({ error: { code: 404, errors: [{ reason: 'notFound' }] } }, 404)
    return json({
      id: email.id,
      threadId: `t${email.id}`,
      labelIds: ['INBOX', ...(email.unread ? ['UNREAD'] : [])],
      snippet: `About ${email.subject}`,
      internalDate: String(email.at),
      payload: {
        mimeType: 'text/plain',
        headers: [
          { name: 'From', value: email.from },
          { name: 'Subject', value: email.subject },
          { name: 'To', value: 'ada@gmail.com' },
        ],
        ...(url.searchParams.get('format') === 'full'
          ? (email.payload ?? { body: { data: Buffer.from('Hello Ada').toString('base64url') } })
          : {}),
      },
    })
  })
  return { fetch, requests }
}

/** The requests for one email each (metadata or full), by ID. */
const emailRequests = (requests: URL[]) =>
  requests
    .map((url) => /\/messages\/(\w+)$/.exec(url.pathname)?.[1])
    .filter((id): id is string => id !== undefined)

describe('Mail', () => {
  let emails: FakeEmail[]
  let gmail: ReturnType<typeof fakeGmail>
  let feeds: MailFeed[]
  let news: number
  let memory: MailMemory
  let accessToken: ReturnType<typeof vi.fn>
  let forget: ReturnType<typeof vi.fn>
  let mail: Mail

  const make = (deps: Partial<MailDeps> = {}) =>
    new Mail({
      account: {
        accessToken: accessToken as unknown as () => Promise<string>,
        forgetAccessToken: forget as unknown as () => void,
        gmailApi: API,
        user: SIGNED_IN.status === 'signed-in' ? SIGNED_IN.user : null,
      },
      fetch: gmail.fetch as unknown as MailDeps['fetch'],
      memory: {
        load: async () => memory,
        save: async (next) => void (memory = next),
      },
      onFeed: (feed) => feeds.push(feed),
      onNews: () => news++,
      onError: () => {},
      now: () => Date.now(),
      ...deps,
    })

  /** Signs in and waits for the first check. */
  async function start(): Promise<MailFeed> {
    mail.accountChanged(SIGNED_IN)
    await vi.waitFor(() => expect(mail.current.status).not.toBe('loading'))
    return mail.current
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(START)
    emails = [
      {
        id: 'c3',
        from: 'Grace <grace@example.com>',
        subject: 'Compilers',
        at: START - 1000,
        unread: true,
      },
      { id: 'b2', from: 'bob@example.com', subject: 'Lunch', at: START - 5000, unread: false },
      {
        id: 'a1',
        from: 'Old <old@example.com>',
        subject: 'Archived',
        at: START - 9000,
        unread: true,
        inbox: false,
      },
    ]
    gmail = fakeGmail(emails)
    feeds = []
    news = 0
    memory = {}
    accessToken = vi.fn(async () => 'token-1')
    forget = vi.fn()
    mail = make()
  })

  afterEach(() => {
    mail.dispose()
    vi.useRealTimers()
  })

  it('does nothing until someone is signed in and allowed it', async () => {
    mail.accountChanged({ status: 'signed-out' })
    mail.accountChanged({ ...SIGNED_IN, canReadMail: false })
    expect(await mail.refresh(true)).toEqual({ status: 'idle', messages: [], fresh: 0 })
    expect(gmail.fetch).not.toHaveBeenCalled()
  })

  it('lists the inbox, newest first, and which are unread', async () => {
    const feed = await start()
    expect(feeds[0]!.status).toBe('loading')
    expect(feed.status).toBe('ready')
    expect(feed.messages.map((m) => [m.id, m.from, m.subject, m.unread])).toEqual([
      ['c3', 'Grace', 'Compilers', true],
      ['b2', 'bob@example.com', 'Lunch', false],
    ])
    expect(feed.messages[0]!.threadId).toBe('tc3')
    const unreadList = gmail.requests.find(
      (url) => url.searchParams.getAll('labelIds').length === 2,
    )
    expect(unreadList!.searchParams.getAll('labelIds')).toEqual(['INBOX', 'UNREAD'])
    // Only what's needed of each email: who, what and when.
    const metadata = gmail.requests.find((url) => url.pathname.endsWith('/c3'))!
    expect(metadata.searchParams.get('format')).toBe('metadata')
    expect(metadata.searchParams.getAll('metadataHeaders')).toEqual(['From', 'Subject', 'Date'])
  })

  it('checks again every few minutes, fetching only the emails it hasn’t seen', async () => {
    await start()
    expect(emailRequests(gmail.requests).sort()).toEqual(['b2', 'c3'])
    emails.unshift({
      id: 'd4',
      from: 'Dee <d@example.com>',
      subject: 'New',
      at: START + 1000,
      unread: true,
    })
    emails[2]!.unread = true // b2 marked unread in Gmail
    gmail.requests.length = 0
    await vi.advanceTimersByTimeAsync(POLL_MS)
    await vi.waitFor(() => expect(mail.current.messages).toHaveLength(3))
    expect(emailRequests(gmail.requests)).toEqual(['d4'])
    expect(mail.current.messages.map((m) => [m.id, m.unread])).toEqual([
      ['d4', true],
      ['c3', true],
      ['b2', true],
    ])
  })

  it('counts what came in, unread, since the page was last seen, and hops for what’s new', async () => {
    // The first time ever, nothing already there is new.
    let feed = await start()
    expect(feed.fresh).toBe(0)
    // (vi.waitFor moves fake time on a little as it polls.)
    expect(memory.seenUntil).toBeGreaterThanOrEqual(START)
    expect(memory.seenUntil).toBeLessThan(START + 1000)
    expect(news).toBe(0)

    vi.setSystemTime(START + POLL_MS)
    emails.unshift({
      id: 'd4',
      from: 'Dee <d@example.com>',
      subject: 'New',
      at: START + 2000,
      unread: true,
    })
    await vi.advanceTimersByTimeAsync(POLL_MS)
    await vi.waitFor(() => expect(mail.current.fresh).toBe(1))
    expect(news).toBe(1)

    // The same one again isn't news.
    await vi.advanceTimersByTimeAsync(POLL_MS)
    await vi.waitFor(() => expect(gmail.requests.length).toBeGreaterThan(6))
    expect(news).toBe(1)

    feed = await mail.markSeen()
    expect(feed.fresh).toBe(0)
    expect(memory.seenUntil).toBeGreaterThanOrEqual(START + 2000)
  })

  it('still counts mail that came in while the page was open, before it was checked again', async () => {
    await start()
    // It reaches Gmail while the page is open; the page is closed before the next check.
    emails.unshift({
      id: 'd4',
      from: 'Dee <d@example.com>',
      subject: 'New',
      at: START + 10_000,
      unread: true,
    })
    vi.setSystemTime(START + 60_000)
    await mail.markSeen()
    await vi.advanceTimersByTimeAsync(POLL_MS)
    await vi.waitFor(() => expect(mail.current.fresh).toBe(1))
    expect(news).toBe(1)
  })

  it('doesn’t make everything news when the page is closed before the first check', async () => {
    memory = {}
    await mail.markSeen()
    const feed = await start()
    expect(feed.fresh).toBe(0)
  })

  it('remembers when the page was last seen across restarts', async () => {
    memory = { seenUntil: START - 3000 }
    const feed = await start()
    // c3 came after; b2 is read; a1 isn't in the inbox.
    expect(feed.fresh).toBe(1)
    expect(news).toBe(0) // still not on the first check
  })

  it('keeps the list when a check fails, and says why', async () => {
    await start()
    gmail.fetch.mockImplementation(async () => {
      throw new TypeError('fetch failed')
    })
    const feed = await mail.refresh(true)
    expect(feed.status).toBe('error')
    expect(feed.error).toMatch(/Couldn't reach Gmail/)
    expect(feed.messages).toHaveLength(2)
  })

  it('says when Gmail isn’t turned on for the app', async () => {
    gmail.fetch.mockImplementation(async () =>
      json(
        {
          error: {
            code: 403,
            status: 'PERMISSION_DENIED',
            errors: [{ reason: 'accessNotConfigured' }],
          },
        },
        403,
      ),
    )
    const feed = await start()
    expect(feed.error).toMatch(/GOOGLE_SETUP/)
  })

  it('gets a new access token once when Gmail turns one down', async () => {
    let first = true
    const real = gmail.fetch.getMockImplementation()!
    gmail.fetch.mockImplementation(async (input: string, init?: RequestInit) => {
      if (first) {
        first = false
        return json({ error: { code: 401 } }, 401)
      }
      return real(input, init)
    })
    const feed = await start()
    expect(forget).toHaveBeenCalledTimes(1)
    expect(feed.status).toBe('ready')
  })

  it('stops, and forgets the list, when signed out', async () => {
    await start()
    mail.accountChanged({ status: 'signed-out' })
    expect(mail.current).toEqual({ status: 'idle', messages: [], fresh: 0 })
    gmail.requests.length = 0
    await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    expect(gmail.requests).toHaveLength(0)
  })

  it('leaves it to the account to say the sign-in has ended', async () => {
    accessToken.mockRejectedValue(new GoogleSignInRequiredError())
    mail.accountChanged(SIGNED_IN)
    const feed = await mail.refresh(true)
    expect(feed.status).toBe('loading')
    expect(gmail.fetch).not.toHaveBeenCalled()
  })

  it('searches all mail, as Gmail’s search box does', async () => {
    await start()
    const result = await mail.search('  archived ')
    expect(result).toMatchObject({ ok: true, messages: [{ id: 'a1', subject: 'Archived' }] })
    const search = gmail.requests.find((url) => url.searchParams.has('q'))!
    expect(search.searchParams.get('q')).toBe('archived')
    expect(search.searchParams.has('labelIds')).toBe(false)
    expect(await mail.search('   ')).toEqual({ ok: true, messages: [] })
  })

  it('says why a search failed', async () => {
    accessToken.mockRejectedValue(new GoogleUnavailableError('down'))
    expect(await mail.search('anything')).toEqual({
      ok: false,
      error: "Couldn't reach Gmail. Check your connection.",
    })
  })

  it('opens an email as text, its HTML turned into text', async () => {
    emails[0]!.payload = {
      mimeType: 'multipart/mixed',
      parts: [
        {
          mimeType: 'text/html',
          headers: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
          body: {
            data: Buffer.from('<p>Hi&nbsp;Ada</p><script>bad()</script>').toString('base64url'),
          },
        },
        { mimeType: 'application/pdf', filename: 'plan.pdf', body: { attachmentId: 'x1' } },
      ],
    }
    await start()
    const opened = await mail.open('c3')
    expect(opened).toMatchObject({
      ok: true,
      mail: {
        id: 'c3',
        subject: 'Compilers',
        to: 'ada@gmail.com',
        body: 'Hi Ada',
        attachments: ['plan.pdf'],
      },
    })
    expect(gmail.requests.at(-1)!.searchParams.get('format')).toBe('full')
  })

  it('fetches a text part Gmail keeps apart from the email', async () => {
    emails[0]!.payload = { mimeType: 'text/plain', body: { attachmentId: 'big1', size: 19 } }
    await start()
    expect(await mail.open('c3')).toMatchObject({ ok: true, mail: { body: 'Big text kept apart' } })
  })

  it('says when an email is gone', async () => {
    await start()
    expect(await mail.open('zz9')).toEqual({
      ok: false,
      error: 'That email is gone (deleted, perhaps).',
    })
  })

  it('links to the conversation in Gmail, in the signed-in account', () => {
    expect(mail.gmailLink('18c1a')).toBe(
      'https://mail.google.com/mail/?authuser=ada%40gmail.com#all/18c1a',
    )
    expect(mail.gmailLink('../evil')).toBeNull()
    const signedOut = make({
      account: {
        accessToken: async () => '',
        forgetAccessToken: () => {},
        gmailApi: API,
        user: null,
      },
    })
    expect(signedOut.gmailLink('18c1a')).toBeNull()
  })
})
