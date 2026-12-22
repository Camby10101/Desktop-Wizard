// Claude Desktop, which the Ask page's questions are handed to (main/claudeDesktop.ts opens it).

/** Where people get Claude Desktop when it isn't installed (IT may install it for them instead). */
export const CLAUDE_DOWNLOAD_PAGE = 'https://claude.com/download'

/** Claude Desktop cuts a `q` prompt off at about 14,000 characters, so stay under that. */
export const MAX_PROMPT_LENGTH = 12_000

/**
 * The text box's draft with `question` added after what's already there (an email, say, from
 * Mail's Ask about it), cut short at its end to fit in MAX_PROMPT_LENGTH. What they'd already
 * written is never cut: if there's hardly room left after it, the question goes in whole, and
 * asking says it's too long.
 */
export function addToDraft(draft: string, question: string): string {
  const before = draft.trim() ? `${draft.trimEnd()}\n\n` : ''
  const room = MAX_PROMPT_LENGTH - before.length
  const fits = question.length <= room || room < 500
  return before + (fits ? question : `${question.slice(0, room - 1)}…`)
}
