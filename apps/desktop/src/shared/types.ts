import type { OsName } from './platform'
import type { ActionId } from './actions'
import type { Pose } from './character'
import type { CharacterSize, Corner } from './geometry'

/**
 * What the bubble (the character) is doing. The main process owns this; renderers only display it.
 * - `dragging`: following the mouse while the user drags it.
 * - `returning`: falling onto the taskbar after a drag.
 * - `capturing`: windows are hidden while a screenshot is taken.
 */
export type Mode = 'collapsed' | 'expanded' | 'dragging' | 'returning' | 'capturing'

export interface Attachment {
  id: string
  /** Absolute path of the screenshot file. */
  path: string
  fileName: string
  /** ISO timestamp. */
  addedAt: string
}

/** The unsent draft in the text box. */
export interface Notes {
  text: string
  attachments: Attachment[]
  /** ISO timestamp of the last change, or null if nothing has been typed yet. */
  updatedAt: string | null
}

export interface Settings {
  /** The OS it's running on, which says what works and what things are called (shared/platform.ts). */
  os: OsName
  autoStart: boolean
  /** Starting with Windows only works for an installed build, not `npm run dev`. */
  autoStartAvailable: boolean
  screenshotsDir: string
  /** Send the question in Claude Desktop too, not just fill it in. */
  autoSend: boolean
  /** Uninstalling from Settings only works for an installed build, not `npm run dev`. */
  canUninstall: boolean
  /** IDs of the Google apps the user starred in the Apps page (shared/googleApps.ts). */
  favoriteApps: string[]
  /** Light or dark mode for Desktop Wizard (dark until the user switches). */
  theme: Theme
  /** She stays where she stands instead of wandering about (off until the user turns it on). */
  standStill: boolean
  /** She doesn't do her idle animations, her habits, on her own (off until turned on). */
  noIdles: boolean
  /**
   * She steps out of the way while a full-screen app (a presentation, a video, a game) is in front
   * on her screen (on until turned off).
   */
  hideInFullScreen: boolean
  /** Her hat's off, in everything she does (off until turned on: she wears it). */
  noHat: boolean
  /** Her robe's colour (`#rrggbb`; her hat is a darker shade of it), or null for the usual one. */
  robeColor: string | null
}

/**
 * How she is, from Settings: whether she wanders, whether she does her idle animations, and
 * whether she wears her hat.
 */
export type Habits = Pick<Settings, 'standStill' | 'noIdles' | 'noHat'>

export type Theme = 'dark' | 'light'

export interface Branding {
  appName: string
  /** The highlight colour, and her robe's colour unless one is picked in Settings. */
  accentColor: string
  actions: ActionId[]
  /** What the card shows when the panel opens: the text box, or the Google apps. */
  startPage: StartPage
  /** Signing in with Google is set up (tenant.json has a Google client ID): Mail can work. */
  google: boolean
  /** Settings offers Check for updates (the tenant names where releases come from). */
  updates: boolean
}

/** The two things the card beside the bubble can show. */
export type StartPage = 'ask' | 'apps'

/**
 * Handing the draft to Claude Desktop. `screenshots` is how many were copied to the clipboard
 * (as one image) for the user to paste.
 */
export type AskResult =
  | { ok: true; notes: Notes; screenshots: number }
  | { ok: false; reason: 'empty' | 'too-long' | 'not-installed' | 'missing-screenshot' | 'failed' }

export interface AppState {
  mode: Mode
  /** The bottom corner the character lives near; the panel lays itself out to open away from it. */
  corner: Corner
  /** What the character is doing, for the bubble's page to animate. */
  pose: Pose
  /** How big she is, and the biggest she can be on her screen. */
  size: CharacterSize
  notes: Notes
  settings: Settings
  branding: Branding
  version: string
}

/** Settings → Uninstall. On success the app is already quitting. */
export type UninstallResult =
  { ok: true } | { ok: false; reason: 'not-installed' | 'missing' | 'failed' }

/** The Google account Desktop Wizard is signed in to. */
export interface GoogleUser {
  email: string
  /** Their name on the account, if it has one. */
  name: string | null
}

/**
 * Signing in with Google, for Mail (and so Google apps open in that account).
 * - `not-set-up`: this copy has no Google client ID (tenant.json's `google`), so it can't sign in.
 * - `loading`: reading the saved sign-in as the app starts.
 * - `signed-out`: nobody's signed in; `message` says why, if something went wrong.
 * - `signing-in`: waiting for the user to finish in their browser.
 * - `signed-in`: `canReadMail` is false if the user didn't allow reading their email.
 */
export type GoogleState =
  | { status: 'not-set-up' }
  | { status: 'loading' }
  | { status: 'signed-out'; message?: string }
  | { status: 'signing-in' }
  | { status: 'signed-in'; user: GoogleUser; canReadMail: boolean }

/** One email in a list (the inbox, or search results). */
export interface MailSummary {
  id: string
  /** Its conversation, which Open in Gmail opens. */
  threadId: string
  /** Who sent it: their name, or their address if the email gives no name. */
  from: string
  fromAddress: string
  subject: string
  /** The start of its text, as Gmail gives it. */
  snippet: string
  /** When it arrived (ISO). */
  date: string
  unread: boolean
}

/** An email opened on the Mail page: its text only, never its HTML. */
export interface MailMessage extends MailSummary {
  to: string
  cc: string
  /** The text: its plain-text part, or its HTML part turned into text. */
  body: string
  /** The text was too long, and was cut short (the rest is in Gmail). */
  truncated: boolean
  /** Its attachments' file names (they're opened in Gmail). */
  attachments: string[]
}

/**
 * The inbox, kept up to date in the background while signed in.
 * - `idle`: not signed in (or not allowed to read mail): nothing to show.
 * - `error`: the last check failed; `messages` are from the one before, if any.
 */
export interface MailFeed {
  status: 'idle' | 'loading' | 'ready' | 'error'
  messages: MailSummary[]
  /** How many unread emails came in since the Mail page was last looked at. */
  fresh: number
  error?: string
}

/** Searching Gmail from the Mail page. */
export type MailSearchResult = { ok: true; messages: MailSummary[] } | { ok: false; error: string }

/** Opening an email on the Mail page. */
export type MailOpenResult = { ok: true; mail: MailMessage } | { ok: false; error: string }

/**
 * Settings → Check for updates.
 * - `downloaded`: a development run stops there: it has no installed copy to replace.
 * - `installing`: the installer is running; the app is about to close and start again.
 */
export type UpdateState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'up-to-date'; version: string }
  | { status: 'downloading'; version: string; percent: number }
  | { status: 'downloaded'; version: string; path: string }
  | { status: 'installing'; version: string }
  | { status: 'error'; message: string }

export type ActionResult = { ok: true; message?: string } | { ok: false; message: string }

/**
 * Attaching a screenshot: the newest one not attached yet. `no-more` when every screenshot is
 * already attached.
 */
export type AttachResult =
  { ok: true; notes: Notes } | { ok: false; reason: 'no-screenshots' | 'no-more' }
