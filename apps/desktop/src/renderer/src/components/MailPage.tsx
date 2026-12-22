import {
  ArrowLeft,
  ExternalLink,
  Mail,
  MessageCircle,
  Paperclip,
  RotateCw,
  Search,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { timeAgo } from '@shared/format'
import type {
  GoogleState,
  MailFeed,
  MailMessage,
  MailSearchResult,
  MailSummary,
} from '@shared/types'
import { cn } from '../lib/cn'
import { GoogleSignIn, IconButton, Note, PageHeader, TextButton } from './PageParts'

/** Typing pauses this long before searching. */
const SEARCH_DELAY_MS = 400
/** How much of an email goes into a question for Claude (the rest is left out). */
const ASK_BODY_CHARS = 9_000

/**
 * The Mail page, in the card while the Mail icon is on: the newest emails in the user's Gmail
 * inbox, a search of all their mail, and an email opened as text. It only ever reads: opening an
 * email here doesn't mark it read. Open in Gmail goes to the email on the web, for replying,
 * attachments and pictures.
 */
export function MailPage(props: {
  open: boolean
  google: GoogleState
  feed: MailFeed
  appName: string
  /** Puts a question about an email in the text box, and shows it. */
  onAsk: (question: string) => void
}) {
  /** The email being read (and whose it is), or null for the list. */
  const [opened, setOpened] = useState<{ account: string; mail: MailSummary } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const { google, feed } = props
  const ready = google.status === 'signed-in' && google.canReadMail
  const account = google.status === 'signed-in' ? google.user.email : null
  // Only while its account is signed in (signing out, or in as someone else, goes back to the list).
  const reading = ready && opened?.account === account ? opened.mail : null
  const read = (mail: MailSummary) => account && setOpened({ account, mail })

  // Ask for the latest whenever the page shows (the main process skips it if it's recent).
  useEffect(() => {
    if (props.open && ready) void window.assist.mail.get()
  }, [props.open, ready])
  async function refresh() {
    setRefreshing(true)
    await window.assist.mail.get(true).finally(() => setRefreshing(false))
  }

  return (
    <>
      {reading && (
        <MailReader
          key={reading.id}
          summary={reading}
          onBack={() => setOpened(null)}
          onAsk={props.onAsk}
        />
      )}
      {/* Kept (hidden) while an email is open, so Back finds the list or search as it was. */}
      <div hidden={reading !== null} className="contents">
        <div className="flex min-h-0 flex-col">
          <PageHeader icon={Mail} title="Mail">
            {ready && (
              <IconButton
                icon={RotateCw}
                label="Check for new mail"
                onClick={() => void refresh()}
                disabled={refreshing}
                spinning={refreshing}
              />
            )}
          </PageHeader>
          {google.status === 'signed-in' && (
            <p className="-mt-1.5 truncate px-3.5 pb-2 text-[11px] text-zinc-500">
              {google.user.email}
            </p>
          )}

          {ready ? (
            <Inbox open={props.open} feed={feed} onRead={read} onRetry={() => void refresh()} />
          ) : (
            <GoogleSignIn
              state={google}
              appName={props.appName}
              purpose="to see your Gmail inbox here"
            />
          )}

          <div className="shrink-0 border-t border-black/5 px-2 py-1.5 dark:border-white/10">
            <button
              type="button"
              onClick={() => void window.assist.apps.open('gmail')}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
            >
              <ExternalLink size={13} aria-hidden /> Open Gmail
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

/** The search box, and the inbox below it, or what the search found. */
function Inbox(props: {
  open: boolean
  feed: MailFeed
  onRead: (mail: MailSummary) => void
  onRetry: () => void
}) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<MailSearchResult | null>(null)
  const [searching, setSearching] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (props.open) input.current?.focus()
  }, [props.open])

  const q = query.trim()
  // Results only show for a query long enough to search.
  const searched = q.length >= 2 ? result : null
  useEffect(() => {
    if (q.length < 2) return
    let alive = true
    const timer = setTimeout(() => {
      setSearching(true)
      void window.assist.mail
        .search(q)
        .then((found) => alive && setResult(found))
        .finally(() => alive && setSearching(false))
    }, SEARCH_DELAY_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [q])

  const { feed } = props
  return (
    <div className="flex min-h-0 flex-col">
      <label className="mx-3 mb-2 flex shrink-0 items-center gap-2 rounded-lg bg-zinc-100 px-2.5 py-1.5 dark:bg-zinc-800">
        <Search
          size={13}
          className={cn('text-zinc-400', searching && 'animate-pulse')}
          aria-hidden
        />
        <input
          ref={input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search your mail"
          aria-label="Search your mail"
          className="w-full bg-transparent text-xs outline-none placeholder:text-zinc-400"
        />
      </label>

      {q.length >= 2 ? (
        !searched ? (
          <Note spinner>Searching…</Note>
        ) : !searched.ok ? (
          <Note>{searched.error}</Note>
        ) : searched.messages.length === 0 ? (
          searching ? (
            <Note spinner>Searching…</Note>
          ) : (
            <Note>Nothing matches “{q}”.</Note>
          )
        ) : (
          <MailList label="Search results" messages={searched.messages} onRead={props.onRead} />
        )
      ) : (
        <>
          {feed.status === 'error' && (
            <Note action={<TextButton onClick={props.onRetry}>Retry</TextButton>}>
              {feed.error}
            </Note>
          )}
          {feed.messages.length === 0 && feed.status !== 'error' ? (
            feed.status === 'ready' ? (
              <Note>Your inbox is empty.</Note>
            ) : (
              <Note spinner>Getting your inbox…</Note>
            )
          ) : (
            <MailList label="Inbox" messages={feed.messages} onRead={props.onRead} />
          )}
        </>
      )}
    </div>
  )
}

function MailList(props: {
  label: string
  messages: MailSummary[]
  onRead: (mail: MailSummary) => void
}) {
  return (
    <ul className="min-h-0 overflow-y-auto px-1.5 pb-1.5" aria-label={props.label}>
      {props.messages.map((mail) => (
        <li key={mail.id}>
          <button
            type="button"
            onClick={() => props.onRead(mail)}
            title={mail.fromAddress ? `From ${mail.fromAddress}` : undefined}
            className="flex w-full items-start gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <span
              aria-label={mail.unread ? 'Unread' : undefined}
              className={cn(
                'mt-1.5 size-2 shrink-0 rounded-full',
                mail.unread ? 'bg-accent' : 'bg-transparent',
              )}
            />
            <span className="min-w-0 flex-1 text-xs">
              <span className="flex items-baseline gap-2">
                <span className={cn('min-w-0 flex-1 truncate', mail.unread && 'font-semibold')}>
                  {mail.from}
                </span>
                <span className="shrink-0 text-[11px] text-zinc-500">{timeAgo(mail.date)}</span>
              </span>
              <span
                className={cn(
                  'block truncate',
                  mail.unread ? 'font-medium' : 'text-zinc-700 dark:text-zinc-300',
                )}
              >
                {mail.subject}
              </span>
              {mail.snippet && (
                <span className="block truncate text-[11px] text-zinc-500">{mail.snippet}</span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** An email, opened: who it's from and to, when, its text, and its attachments' names. */
function MailReader(props: {
  summary: MailSummary
  onBack: () => void
  onAsk: (question: string) => void
}) {
  const { summary } = props
  const [mail, setMail] = useState<MailMessage | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void window.assist.mail.open(summary.id).then((result) => {
      if (!alive) return
      if (result.ok) setMail(result.mail)
      else setError(result.error)
    })
    return () => {
      alive = false
    }
  }, [summary.id])

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 px-2 pt-2.5 pb-1">
        <IconButton icon={ArrowLeft} label="Back" onClick={props.onBack} />
        <span className="flex-1" />
        {mail && (
          <IconButton
            icon={MessageCircle}
            label="Ask Claude about it"
            onClick={() => props.onAsk(questionAbout(mail))}
          />
        )}
        <IconButton
          icon={ExternalLink}
          label="Open in Gmail"
          onClick={() => void window.assist.mail.openInGmail(summary.threadId)}
        />
      </div>
      <div className="min-h-0 overflow-y-auto px-3.5 pb-3">
        <h2 className="text-sm leading-snug font-semibold break-words">{summary.subject}</h2>
        <p className="mt-1 text-xs break-words">
          <span className="font-medium">{summary.from}</span>
          {summary.fromAddress && summary.fromAddress !== summary.from && (
            <span className="text-zinc-500"> &lt;{summary.fromAddress}&gt;</span>
          )}
        </p>
        <p className="text-[11px] text-zinc-500">
          {mail?.to && <span className="block truncate">To {mail.to}</span>}
          {mail?.cc && <span className="block truncate">Cc {mail.cc}</span>}
          {new Date(summary.date).toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
        </p>

        {error ? (
          <p className="mt-3 text-xs text-zinc-500">{error}</p>
        ) : !mail ? (
          <p className="mt-3 text-xs text-zinc-500">Opening…</p>
        ) : (
          <>
            {mail.attachments.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Attachments">
                {mail.attachments.map((name, index) => (
                  <li
                    key={`${index}-${name}`}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-black/10 px-2 py-0.5 text-[11px] text-zinc-600 dark:border-white/10 dark:text-zinc-300"
                    title="Open in Gmail to see it"
                  >
                    <Paperclip size={11} className="shrink-0" aria-hidden />
                    <span className="truncate">{name}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 text-xs leading-relaxed break-words whitespace-pre-wrap select-text">
              {mail.body || <span className="text-zinc-500">This email has no text.</span>}
            </div>
            {mail.truncated && (
              <p className="mt-2 text-[11px] text-zinc-500">
                It’s a long email: the rest is in Gmail.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** A question for Claude about an email: what it is, then the email itself (cut if it's long). */
function questionAbout(mail: MailMessage): string {
  const body =
    mail.body.length > ASK_BODY_CHARS ? `${mail.body.slice(0, ASK_BODY_CHARS)}…` : mail.body
  return [
    'Here’s an email I got. Summarise it, and tell me if it needs anything from me.',
    '',
    `From: ${mail.from}${mail.fromAddress && mail.fromAddress !== mail.from ? ` <${mail.fromAddress}>` : ''}`,
    `Subject: ${mail.subject}`,
    `Date: ${new Date(mail.date).toUTCString()}`,
    '',
    body,
  ].join('\n')
}
