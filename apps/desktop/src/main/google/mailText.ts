import { z } from 'zod'
import type { MailMessage, MailSummary } from '@shared/types'

// Turning Gmail's answers into what the Mail page shows: who sent an email, its subject and,
// opened, its text. Emails come from anyone, so nothing in them is trusted: HTML is turned into
// plain text here, and the page only ever shows text.

/** Opened emails longer than this (characters) are cut short; the rest is in Gmail. */
export const MAX_BODY_CHARS = 50_000

const HeaderSchema = z.object({ name: z.string(), value: z.string() })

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
