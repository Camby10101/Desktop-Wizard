import {
  CalendarDays,
  ClipboardList,
  Contact,
  ExternalLink,
  FileText,
  HardDrive,
  Images,
  Languages,
  LayoutGrid,
  Mail,
  MapPin,
  MessagesSquare,
  Newspaper,
  Presentation,
  Search,
  Sheet,
  SquarePlay,
  Star,
  StickyNote,
  Video,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { GOOGLE_APPS, MORE_GOOGLE_APPS, orderApps, type GoogleAppId } from '@shared/googleApps'
import type { GoogleState } from '@shared/types'
import { cn } from '../lib/cn'
import { Note, PageHeader, TextButton } from './PageParts'

/** Above this many apps, a search box appears. */
const SEARCH_FROM = 8

/**
 * Each app's tile: a plain icon on a colour of its own (drawn here, not Google's logos), so they're
 * told apart at a glance.
 */
const TILES: Record<GoogleAppId, { icon: LucideIcon; colour: string }> = {
  gmail: { icon: Mail, colour: '#d93025' },
  calendar: { icon: CalendarDays, colour: '#1a73e8' },
  drive: { icon: HardDrive, colour: '#188038' },
  docs: { icon: FileText, colour: '#4285f4' },
  sheets: { icon: Sheet, colour: '#0f9d58' },
  slides: { icon: Presentation, colour: '#e37400' },
  forms: { icon: ClipboardList, colour: '#7248b9' },
  meet: { icon: Video, colour: '#00897b' },
  chat: { icon: MessagesSquare, colour: '#1e8e3e' },
  keep: { icon: StickyNote, colour: '#ea8600' },
  photos: { icon: Images, colour: '#c5221f' },
  contacts: { icon: Contact, colour: '#1967d2' },
  maps: { icon: MapPin, colour: '#137333' },
  youtube: { icon: SquarePlay, colour: '#e62117' },
  news: { icon: Newspaper, colour: '#3367d6' },
  translate: { icon: Languages, colour: '#5b6fd6' },
  search: { icon: Search, colour: '#5f6368' },
}

/**
 * Shown in the card instead of the text box while the Google apps icon is on: Google's apps.
 * Clicking one opens it in the default browser, in the Google account signed in for Mail if there
 * is one. The star in a tile's corner puts it first.
 */
export function GoogleAppsPage(props: {
  open: boolean
  google: GoogleState
  /** IDs of the starred apps, shown first. */
  favorites: string[]
  onToggleFavorite: (id: GoogleAppId, favorite: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const apps = useMemo(() => orderApps(GOOGLE_APPS, props.favorites), [props.favorites])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? apps.filter((app) => app.name.toLowerCase().includes(q)) : apps
  }, [apps, query])
  const { google } = props

  useEffect(() => {
    if (props.open && apps.length > SEARCH_FROM) search.current?.focus()
  }, [props.open, apps.length])

  return (
    <div className="flex min-h-0 flex-col">
      <PageHeader icon={LayoutGrid} title="Google apps">
        {google.status === 'signed-out' && (
          <span className="text-xs">
            <TextButton onClick={() => void window.assist.google.signIn()}>Sign in</TextButton>
          </span>
        )}
      </PageHeader>
      {google.status === 'signed-in' && (
        <p className="-mt-1.5 truncate px-3.5 pb-2 text-[11px] text-zinc-500">
          Opens in {google.user.email}
        </p>
      )}

      {apps.length > SEARCH_FROM && (
        <label className="mx-3 mb-2 flex shrink-0 items-center gap-2 rounded-lg bg-zinc-100 px-2.5 py-1.5 dark:bg-zinc-800">
          <Search size={13} className="text-zinc-400" aria-hidden />
          <input
            ref={search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search apps"
            aria-label="Search apps"
            className="w-full bg-transparent text-xs outline-none placeholder:text-zinc-400"
          />
        </label>
      )}
      {shown.length === 0 ? (
        <Note>No apps match “{query.trim()}”.</Note>
      ) : (
        <ul className="grid min-h-0 grid-cols-3 gap-1 overflow-y-auto px-2 pb-2">
          {shown.map((app) => {
            const favorite = props.favorites.includes(app.id)
            const { icon: Icon, colour } = TILES[app.id]
            return (
              <li key={app.id} className="group/tile relative">
                <button
                  type="button"
                  onClick={() => void window.assist.apps.open(app.id)}
                  title={`Open ${app.name}`}
                  className="flex w-full flex-col items-center gap-1.5 rounded-xl px-1 py-2 text-center hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <span
                    aria-hidden
                    className="grid size-10 place-items-center rounded-lg text-white shadow-sm"
                    style={{ background: colour }}
                  >
                    <Icon size={20} strokeWidth={2} />
                  </span>
                  <span className="line-clamp-2 text-[11px] leading-tight">{app.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => props.onToggleFavorite(app.id, !favorite)}
                  aria-pressed={favorite}
                  aria-label={
                    favorite
                      ? `Remove ${app.name} from favourites`
                      : `Add ${app.name} to favourites`
                  }
                  title={favorite ? 'Remove from favourites' : 'Add to favourites'}
                  // On the icon's top-right corner (the 40px icon is centred in the tile).
                  style={{ left: 'calc(50% + 9px)', top: 0 }}
                  className={cn(
                    'absolute grid size-6 place-items-center rounded-full',
                    'hover:bg-zinc-200/70 dark:hover:bg-zinc-700',
                    favorite
                      ? 'text-amber-400'
                      : 'text-zinc-300 opacity-60 group-hover/tile:opacity-100 hover:text-amber-400 focus-visible:opacity-100 dark:text-zinc-600',
                  )}
                >
                  <Star size={13} fill={favorite ? 'currentColor' : 'none'} aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <div className="shrink-0 border-t border-black/5 px-2 py-1.5 dark:border-white/10">
        <button
          type="button"
          onClick={() => void window.assist.openExternal(MORE_GOOGLE_APPS)}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
        >
          <ExternalLink size={13} aria-hidden /> More from Google
        </button>
      </div>
    </div>
  )
}
