import { ArrowUpRight, LoaderCircle, Paperclip } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  UI,
  bubbleMetrics,
  isLeftCorner,
  isTopCorner,
  type Corner,
  type PanelLayout,
} from '@shared/geometry'
import type { Attachment } from '@shared/types'
import type { ToastMessage } from '../hooks/useToast'
import { anchored, originClass } from '../lib/anchor'
import { cn } from '../lib/cn'
import { SPRITE_SIZE } from '../character/sprite'
import { AttachmentChip } from './AttachmentChip'

/**
 * The card beside the bubble, on the side facing the middle of the screen: a speech bubble, its
 * tail pointing at her mouth (see SpeechTail). It's anchored at the bubble's edge (bottom in a
 * bottom corner, top in a top corner), so it grows away from that edge as what's in it gets
 * longer, then scrolls. It holds the text box, where questions are written and then opened in
 * Claude Desktop; while a page's icon is on (Google apps, Mail), the page shows instead.
 */
export function ChatBox(props: {
  corner: Corner
  /** Where things sit for her size: the card goes beside her. */
  layout: PanelLayout
  /** Her size (see CHARACTER_SIZES), for the tail to reach her mouth. */
  scale: number
  open: boolean
  toast: ToastMessage | null
  /** The question (and screenshot) is sent in Claude Desktop for the user, not just filled in. */
  autoSend: boolean
  /** Replaces the text box with a page while its icon is on (Google apps, Mail), or null. */
  page: ReactNode
  /** A line above the text box, e.g. "Claude Desktop isn't installed". */
  banner: ReactNode
  canSend: boolean
  draft: string
  attachments: Attachment[]
  onDraftChange: (text: string) => void
  onSend: () => void
  onAttachLatest: () => void
  onOpenAttachment: (attachment: Attachment) => void
  onRemoveAttachment: (attachment: Attachment) => void
}) {
  // The card's height, for the tail to stay on it however short it is.
  const card = useRef<HTMLDivElement>(null)
  const [cardHeight, setCardHeight] = useState(0)
  useEffect(() => {
    const element = card.current
    if (!element) return
    const observer = new ResizeObserver(() => setCardHeight(element.offsetHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={card}
      data-hit
      className={cn(
        'absolute flex flex-col rounded-2xl border shadow-xl',
        'border-black/10 bg-white text-zinc-900 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100',
        originClass(props.corner),
        'scale-95 opacity-0 transition duration-150 ease-out',
        'group-data-open:scale-100 group-data-open:opacity-100',
        'motion-reduce:transition-none',
      )}
      style={{
        ...anchored(props.corner, props.layout.chatX, props.layout.chatY),
        width: UI.panelWidth,
        maxHeight: UI.panelMaxHeight,
      }}
    >
      <SpeechTail
        corner={props.corner}
        layout={props.layout}
        scale={props.scale}
        cardHeight={cardHeight}
      />
      {props.toast && (
        <div
          key={props.toast.id}
          role="status"
          className={cn(
            'absolute rounded-full px-3 py-1.5 text-xs font-medium shadow-lg',
            // Just outside the card, on the side away from the screen edge.
            isTopCorner(props.corner) ? 'top-full mt-2' : 'bottom-full mb-2',
            isLeftCorner(props.corner) ? 'left-0' : 'right-0',
            props.toast.tone === 'error'
              ? 'bg-red-600 text-white'
              : 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900',
          )}
        >
          {props.toast.text}
        </div>
      )}

      {props.page ?? (
        <>
          {props.banner}
          <Composer {...props} />
        </>
      )}
    </div>
  )
}

/** Her mouth, in sprite pixels down from the top of her window (rig.ts draws it there). */
const MOUTH_ROW = 33.5
/** How far from her middle the tail would reach (sprite pixels): just short of her face and hair. */
const TAIL_REACH = 11
/** How much of the way from the card to her mouth it goes, so it's short, aimed at her mouth. */
const TAIL_SHARE = 0.55
/** The card's corner radius (`rounded-2xl`), which the tail's base keeps clear of. */
const CARD_RADIUS = 16

/**
 * The speech bubble's tail: from the card's side nearest her, pointing at her mouth, at her
 * height and size, so it points at her mouth however big she is (her mouth is at MOUTH_ROW of her
 * 96-pixel grid, scaled with her). Its sides curve out of the card's edge in rounded joins and
 * narrow to a sharp point at her mouth, like a drawn speech bubble's. Its base slides along the card's edge to stay level with her
 * mouth, but never into the card's rounded corners, so on a card shorter than her mouth is high
 * (just the text box, at a big size) it slants up to her instead. It's drawn in the card's own
 * colours and border, overlapping the card's edge by a pixel so the two read as one shape, and it
 * ignores the mouse, so it never gets between the pointer and her.
 */
function SpeechTail(props: {
  corner: Corner
  layout: PanelLayout
  scale: number
  cardHeight: number
}) {
  const { scale, layout } = props
  const { box } = bubbleMetrics(scale)
  // Where her mouth is: how far out from the card's edge (stopping just short of her face) and how
  // high above the card's near edge (its bottom, in a bottom corner).
  const reach = Math.max(8, layout.chatX - (box / 2 + TAIL_REACH * scale))
  const mouth = (SPRITE_SIZE - MOUTH_ROW) * scale - layout.chatY
  // Half the base's width, and how far along the card's edge, beyond it, each side curves in
  // from, so the tail grows out of the card in a rounded join; both grow with her.
  const half = 9 + 2 * scale
  const curve = half * 0.7
  const lowest = CARD_RADIUS + half + curve
  const highest = Math.max(lowest, props.cardHeight - CARD_RADIUS - half - curve)
  const base = Math.min(Math.max(mouth, lowest), highest)
  // The tip: TAIL_SHARE of the way from the middle of the base towards her mouth, so the tail is
  // short, but points at her mouth wherever on the card it starts.
  const out = reach * TAIL_SHARE
  const up = base + (mouth - base) * TAIL_SHARE
  const width = out + 2
  const height = Math.max(up, base + half + curve) + 2
  // A point `x` out from the card's edge and `u` up from its near edge, in the drawing's terms.
  const at = (x: number, u: number) => `${x.toFixed(1)} ${(height - u).toFixed(1)}`
  // Each side's direction from its end of the base to the tip, and how far that is.
  const toTip = (from: number) => {
    const length = Math.hypot(out, up - from)
    return { x: out / length, u: (up - from) / length, pull: length * 0.45 }
  }
  const upper = toTip(base + half)
  const lower = toTip(base - half)
  const sides = [
    `M${at(0, base + half + curve)}`,
    // Out of the card's edge, leaving it along the edge, to the tip, arriving straight at it.
    `C${at(0, base + half)} ${at(out - upper.x * upper.pull, up - upper.u * upper.pull)} ${at(out, up)}`,
    // From the tip back to the card's edge, the same way round: the two sides meet in a point.
    `C${at(out - lower.x * lower.pull, up - lower.u * lower.pull)} ${at(0, base - half)} ${at(0, base - half - curve)}`,
  ].join(' ')
  const left = isLeftCorner(props.corner)
  const top = isTopCorner(props.corner)
  return (
    <svg
      aria-hidden
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="pointer-events-none absolute overflow-visible"
      style={{
        // On the side towards her, over the card's border by a pixel.
        [left ? 'right' : 'left']: 'calc(100% - 1px)',
        [top ? 'top' : 'bottom']: 0,
        // Drawn going right from a bottom edge; mirrored for the other sides.
        transform: `scale(${left ? -1 : 1}, ${top ? -1 : 1})`,
      }}
    >
      {/* Filled up to a pixel inside the card, over its border, so the join doesn't show. */}
      <path
        d={`${sides} L${at(-1, base - half - curve)} L${at(-1, base + half + curve)} Z`}
        className="fill-white dark:fill-zinc-900"
      />
      <path d={sides} fill="none" className="stroke-black/10 dark:stroke-white/10" />
    </svg>
  )
}

/** The text box: attached screenshots, the text, and the attach and Ask in Claude buttons. */
function Composer(props: Parameters<typeof ChatBox>[0]) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const placedCaret = useRef(false)

  // Focus the text box whenever the panel opens; the first time, put the caret at the end.
  useEffect(() => {
    const el = textarea.current
    if (!props.open || !el) return
    el.focus()
    if (!placedCaret.current) {
      placedCaret.current = true
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }, [props.open])

  // Enter sends; Shift+Enter starts a new line.
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (props.canSend) props.onSend()
    }
  }

  return (
    <div className="shrink-0">
      {props.attachments.length > 0 && (
        <div className="flex gap-2 overflow-x-auto px-3 pt-3">
          {props.attachments.map((attachment) => (
            <AttachmentChip
              key={attachment.id}
              attachment={attachment}
              onOpen={() => props.onOpenAttachment(attachment)}
              onRemove={() => props.onRemoveAttachment(attachment)}
            />
          ))}
        </div>
      )}
      {props.attachments.length > 0 && (
        <p className="px-3.5 pt-2 text-[11px] text-zinc-500">
          {props.attachments.length === 1 ? 'The screenshot' : 'The screenshots'}
          {props.autoSend && props.draft.trim()
            ? ' will be pasted into Claude for you.'
            : ' will be copied for you to paste into Claude with Ctrl+V.'}
        </p>
      )}

      <textarea
        ref={textarea}
        value={props.draft}
        onChange={(event) => props.onDraftChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Ask anything…"
        aria-label="Message Claude"
        spellCheck
        className={cn(
          'block max-h-40 min-h-11 w-full resize-none overflow-y-auto bg-transparent field-sizing-content',
          'px-3.5 pt-3 pb-1 text-sm leading-relaxed outline-none placeholder:text-zinc-400',
        )}
      />

      <div className="flex items-center gap-1 px-2 pb-2">
        <button
          type="button"
          onClick={props.onAttachLatest}
          title="Attach the latest screenshot (click again for the one before)"
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
        >
          <Paperclip size={14} aria-hidden />
          Attach screenshot
        </button>
        <span className="flex-1" />
        <button
          type="button"
          onClick={props.onSend}
          disabled={!props.canSend}
          title={props.autoSend ? 'Send in Claude (Enter)' : 'Open in Claude (Enter)'}
          className="inline-flex h-8 items-center gap-1 rounded-full bg-accent pr-2.5 pl-3 text-xs font-medium text-white disabled:opacity-40"
        >
          Ask in Claude
          <ArrowUpRight size={14} aria-hidden />
        </button>
      </div>
    </div>
  )
}

/** A one-line status above the text box, with an optional action. */
export function Banner(props: { spinner?: boolean; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-black/5 px-3.5 py-2 text-xs text-zinc-500 dark:border-white/10">
      {props.spinner && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
      <span className="flex-1">{props.children}</span>
      {props.action}
    </div>
  )
}
