import { describe, expect, it } from 'vitest'
import {
  attachmentsOf,
  cleanText,
  decodeEntities,
  decodeWords,
  htmlToText,
  MAX_BODY_CHARS,
  messageOf,
  parseAddress,
  partText,
  summaryOf,
  textParts,
  type GmailPart,
} from '../src/main/google/mailText'

const b64 = (text: string, encoding: BufferEncoding = 'utf8') =>
  Buffer.from(text, encoding).toString('base64url')
const part = (mimeType: string, text: string, extra: Partial<GmailPart> = {}): GmailPart => ({
  mimeType,
  headers: [{ name: 'Content-Type', value: `${mimeType}; charset="UTF-8"` }],
  body: { data: b64(text) },
  ...extra,
})

describe('summaryOf', () => {
  it('gives who it’s from, the subject, the snippet, when, and whether it’s read', () => {
    const summary = summaryOf({
      id: '18c2',
      threadId: '18c1',
      labelIds: ['INBOX', 'UNREAD'],
      snippet: 'It&#39;s ready &amp; waiting',
      internalDate: '1766400000000',
      payload: {
        headers: [
          { name: 'From', value: '"Lovelace, Ada" <ada@example.com>' },
          { name: 'subject', value: 'The engine' },
        ],
      },
    })
    expect(summary).toEqual({
      id: '18c2',
      threadId: '18c1',
      from: 'Lovelace, Ada',
      fromAddress: 'ada@example.com',
      subject: 'The engine',
      snippet: 'It’s ready & waiting'.replace('’', "'"),
      date: new Date(1766400000000).toISOString(),
      unread: true,
    })
  })

  it('fills in what’s missing', () => {
    const summary = summaryOf({ id: 'a', threadId: 'a', payload: { headers: [] } })
    expect(summary.from).toBe('(unknown sender)')
    expect(summary.subject).toBe('(no subject)')
    expect(summary.unread).toBe(false)
  })
})

describe('parseAddress', () => {
  it('reads the usual ways of writing a sender', () => {
    expect(parseAddress('Ada <ada@example.com>')).toEqual({
      name: 'Ada',
      address: 'ada@example.com',
    })
    expect(parseAddress('"Ada \\"Countess\\" L" <ada@example.com>')).toEqual({
      name: 'Ada "Countess" L',
      address: 'ada@example.com',
    })
    expect(parseAddress('ada@example.com')).toEqual({ name: '', address: 'ada@example.com' })
    expect(parseAddress('<ada@example.com>')).toEqual({ name: '', address: 'ada@example.com' })
  })
})

describe('decodeWords', () => {
  it('decodes encoded words in headers, and leaves plain text alone', () => {
    expect(decodeWords('=?UTF-8?B?w4lsaXNl?=')).toBe('Élise')
    expect(decodeWords('=?iso-8859-1?Q?Caf=E9_au_lait?=')).toBe('Café au lait')
    expect(decodeWords('=?UTF-8?Q?a?= =?UTF-8?Q?b?=')).toBe('ab')
    expect(decodeWords('Plain subject')).toBe('Plain subject')
  })
})

describe('decodeEntities', () => {
  it('decodes numeric and common named entities, and leaves unknown ones', () => {
    expect(decodeEntities('&lt;b&gt; &amp; &#8217; &#x2019; &nbsp;&hellip; &bogus;')).toBe(
      '<b> & ’ ’  … &bogus;',
    )
  })
})

describe('htmlToText', () => {
  it('keeps paragraphs, breaks and list items, and drops everything else', () => {
    const html = `<html><head><title>T</title><style>p{color:red}</style></head>
      <body><script>alert(1)</script><!-- hidden -->
      <p>Hello   <b>Ada</b>,</p>
      <p>Line one<br>Line two</p>
      <ul><li>First</li><li>Second</li></ul>
      <table><tr><td>A</td><td>B</td></tr></table>
      <a href="https://example.com">a link</a> &amp; <img src="https://tracker.example/x.gif">
      </body></html>`
    expect(htmlToText(html)).toBe(
      'Hello Ada,\n\nLine one\nLine two\n\n• First\n• Second\n\nA B\n\na link &',
    )
  })

  it('never keeps anything that could run', () => {
    const text = htmlToText('<img src=x onerror="alert(1)"><svg><script>x()</script></svg>Hi')
    expect(text).toBe('Hi')
  })
})

describe('cleanText', () => {
  it('drops invisible padding and extra blank lines', () => {
    expect(cleanText('Hi\u200b\u034f there\r\n\r\n\r\n\r\n  Bye  ')).toBe('Hi there\n\nBye')
  })
})

describe('textParts', () => {
  it('takes the plain text when there’s a choice, and leaves attachments out', () => {
    const email: GmailPart = {
      mimeType: 'multipart/mixed',
      parts: [
        {
          mimeType: 'multipart/alternative',
          parts: [part('text/plain', 'Plain'), part('text/html', '<p>Rich</p>')],
        },
        part('text/plain', 'not this', { filename: 'notes.txt' }),
        { mimeType: 'application/pdf', filename: 'report.pdf', body: { attachmentId: 'att1' } },
      ],
    }
    const found = textParts(email)
    expect(found).toHaveLength(1)
    expect(found[0]!.html).toBe(false)
    expect(attachmentsOf(email)).toEqual(['notes.txt', 'report.pdf'])
  })

  it('falls back to the HTML, even inside multipart/related', () => {
    const email: GmailPart = {
      mimeType: 'multipart/alternative',
      parts: [
        {
          mimeType: 'multipart/related',
          parts: [part('text/html', '<p>Only HTML</p>'), { mimeType: 'image/png' }],
        },
      ],
    }
    const [found] = textParts(email)
    expect(found!.html).toBe(true)
    expect(partText(found!.part, found!.part.body!.data!, true)).toBe('Only HTML')
  })
})

describe('partText', () => {
  it('reads the part in the charset it says', () => {
    const latin = {
      mimeType: 'text/plain',
      headers: [{ name: 'Content-Type', value: 'text/plain; charset=ISO-8859-1' }],
    }
    expect(partText(latin, b64('Caf\u00e9', 'latin1'), false)).toBe('Café')
    // An unknown charset is read as UTF-8.
    const odd = {
      mimeType: 'text/plain',
      headers: [{ name: 'Content-Type', value: 'text/plain; charset=x-made-up' }],
    }
    expect(partText(odd, b64('Café'), false)).toBe('Café')
  })
})

describe('messageOf', () => {
  it('cuts a very long email short, saying so', () => {
    const message = {
      id: 'a',
      threadId: 'a',
      payload: { headers: [{ name: 'To', value: 'me@example.com' }] },
    }
    const long = messageOf(message, 'x'.repeat(MAX_BODY_CHARS + 10))
    expect(long.body).toHaveLength(MAX_BODY_CHARS)
    expect(long.truncated).toBe(true)
    expect(long.to).toBe('me@example.com')
    expect(messageOf(message, 'short').truncated).toBe(false)
  })
})
