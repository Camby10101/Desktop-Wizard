import { z } from 'zod'
import type {
  GoogleState,
  MailFeed,
  MailOpenResult,
  MailSearchResult,
  MailSummary,
} from '@shared/types'
import {
  GoogleSignInRequiredError,
  GoogleUnavailableError,
  type Fetch,
  type GoogleAccount,
} from './GoogleAccount'
import {
  GmailListSchema,
  GmailMessageSchema,
  messageOf,
  partText,
  summaryOf,
  textParts,
  type GmailMessage,
} from './mailText'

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

/** What's remembered between runs: when the user last looked at the Mail page (ms). */
export const MailMemorySchema = z.object({ seenUntil: z.number().optional() })
export type MailMemory = z.infer<typeof MailMemorySchema>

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

/** Gmail turned the request down (not a problem reaching it). */
class GmailError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
  ) {
    super(`Gmail answered ${status} ${reason}`)
  }
}

/**
 * The user's Gmail inbox, read-only: the newest emails, checked every couple of minutes while
 * they're signed in (and allowed it); a search; and opening one, as text. Nothing is ever sent,
 * changed or deleted (the sign-in only allows reading), so opening an email here doesn't mark it
 * read. What's new is what came in, unread, since the Mail page was last looked at.
 */
export class Mail {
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

  /**
   * The email's conversation in Gmail on the web, in the signed-in account (`authuser`, so the
   * right one opens when the browser is signed in to several), or null if nobody's signed in.
   */
  gmailLink(threadId: string): string | null {
    const user = this.deps.account.user
    if (!user || !/^[0-9a-zA-Z_-]+$/.test(threadId)) return null
    return `https://mail.google.com/mail/?authuser=${encodeURIComponent(user.email)}#all/${threadId}`
  }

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

  private async loadSeenUntil(): Promise<number> {
    const memory = await this.deps.memory.load().catch(() => ({}) as MailMemory)
    if (memory.seenUntil !== undefined) return memory.seenUntil
    // The first time: what's already there isn't news.
    const now = this.now()
    await this.deps.memory.save({ seenUntil: now }).catch(() => {})
    return now
  }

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
}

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
