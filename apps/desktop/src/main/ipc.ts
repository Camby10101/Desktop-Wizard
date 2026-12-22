import {
  BrowserWindow,
  clipboard,
  ipcMain,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron'
import { z } from 'zod'
import { COMMAND_ACTION_IDS } from '@shared/actions'
import { CHARACTER_SIZES } from '@shared/geometry'
import { GOOGLE_APP_IDS, GOOGLE_APPS, googleAppUrl } from '@shared/googleApps'
import { IPC } from '@shared/ipc'
import { SPELLS, type Spell } from '@shared/spells'
import type { AppState, AskResult, AttachResult, UninstallResult } from '@shared/types'
import type { ActionHandlers } from './actions'
import type { BubbleController } from './bubble/BubbleController'
import type { ClaudeDesktop } from './claudeDesktop'
import type { GoogleAccount } from './google/GoogleAccount'
import type { Mail } from './google/Mail'
import { MAX_NOTE_LENGTH, type NotesStore } from './notes/NotesStore'
import type { ScreenshotService } from './screenshots/ScreenshotService'
import type { SettingsService } from './settings'
import type { Updater } from './updates'

export interface IpcContext {
  /** Only these windows' renderers may call in. */
  windows: BrowserWindow[]
  controller: BubbleController
  notes: NotesStore
  screenshots: ScreenshotService
  settings: SettingsService
  /** Hands questions to Claude Desktop. */
  claudeDesktop: ClaudeDesktop
  /** Opens a link in the default browser (shell.openExternal). */
  openBrowser(url: string): Promise<void>
  /** The Google account (for Mail, and so Google apps open in it). */
  google: GoogleAccount
  /** The Gmail inbox. */
  mail: Mail
  /** Settings → Check for updates, or null when the tenant has no `updates`. */
  updater: Updater | null
  actions: ActionHandlers
  /** The Spells menu: casts one of her spells. */
  castSpell(spell: Spell): void
  /** The screen saver, which its own windows' pages wake (they aren't among `windows`). */
  screenSaver: { wakeFrom(senderId: number): void }
  /** Settings → Uninstall. */
  uninstall(): UninstallResult | Promise<UninstallResult>
  /** Stepping out of the way of full-screen apps, or null where it can't (not Windows). */
  fullScreen: { set(on: boolean): void } | null
  /** Whether the mouse pointer is over her window (showing) now. */
  pointerOverBubble(): boolean
  getState(): AppState
}

const NoArgs = z.undefined()
const FilePath = z.string().min(1).max(1024)
/** Gmail's IDs for an email or a conversation. */
const GmailId = z.string().regex(/^[0-9a-zA-Z_-]{1,64}$/)

/** Only web and email links may be opened from the pages (no file:, javascript: and so on). */
const ExternalUrl = z
  .string()
  .max(4096)
  .refine((value) => {
    try {
      return ['http:', 'https:', 'mailto:'].includes(new URL(value).protocol)
    } catch {
      return false
    }
  })

/** Wires every renderer request to the main process. All arguments are validated with zod. */
export function registerIpc(ctx: IpcContext): void {
  const trusted = (sender: WebContents) => ctx.windows.some((w) => w.webContents.id === sender.id)

  function handle<S extends z.ZodType, R>(
    channel: string,
    schema: S,
    run: (arg: z.output<S>) => R | Promise<R>,
  ): void {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, raw: unknown) => {
      if (!trusted(event.sender)) throw new Error(`Untrusted sender for ${channel}`)
      return run(schema.parse(raw))
    })
  }

  function on<S extends z.ZodType>(
    channel: string,
    schema: S,
    run: (arg: z.output<S>, event: IpcMainEvent) => void,
  ): void {
    ipcMain.on(channel, (event: IpcMainEvent, raw: unknown) => {
      if (!trusted(event.sender)) return
      const parsed = schema.safeParse(raw)
      if (parsed.success) run(parsed.data, event)
    })
  }

  handle(IPC.getState, NoArgs, () => ctx.getState())

  // From the screen saver's pages, which aren't among `windows`: it listens only to its own.
  ipcMain.on(IPC.screensaverWake, (event: IpcMainEvent) =>
    ctx.screenSaver.wakeFrom(event.sender.id),
  )

  on(IPC.bubbleClick, z.number().finite().optional(), (pressedAt) =>
    ctx.controller.clickBubble(pressedAt),
  )
  on(IPC.bubbleDragStart, NoArgs, () => ctx.controller.startDrag())
  on(IPC.bubbleDragEnd, NoArgs, () => ctx.controller.endDrag())
  on(IPC.bubbleDragHold, NoArgs, () => ctx.controller.dragHeld())
  on(IPC.bubblePet, NoArgs, () => ctx.controller.pet())
  handle(IPC.bubblePointerInside, NoArgs, () => ctx.pointerOverBubble())
  on(IPC.collapse, NoArgs, () => ctx.controller.collapse())
  on(IPC.setInteractive, z.boolean(), (interactive, event) => {
    BrowserWindow.fromWebContents(event.sender)?.setIgnoreMouseEvents(!interactive, {
      forward: true,
    })
  })

  handle(IPC.invokeAction, z.enum(COMMAND_ACTION_IDS), (id) => ctx.actions[id]())
  handle(IPC.appUninstall, NoArgs, () => ctx.uninstall())
  handle(IPC.openExternal, ExternalUrl, (url) => shell.openExternal(url))
  handle(IPC.copyText, z.string().max(1_000_000), (text) => clipboard.writeText(text))

  on(IPC.notesSetText, z.string().max(MAX_NOTE_LENGTH), (text) => ctx.notes.setText(text))
  // Each click attaches the newest screenshot that isn't attached yet, so clicking again goes one
  // further back.
  handle(IPC.notesAttachLatest, NoArgs, async (): Promise<AttachResult> => {
    const next = await ctx.screenshots.latest((path) => ctx.notes.isAttached(path))
    if (!next) {
      const anyAttached = ctx.notes.get().attachments.length > 0
      return { ok: false, reason: anyAttached ? 'no-more' : 'no-screenshots' }
    }
    const notes = ctx.notes.addAttachment(next)
    return notes ? { ok: true, notes } : { ok: false, reason: 'no-more' }
  })
  handle(IPC.notesRemoveAttachment, z.string().min(1).max(64), (id) =>
    ctx.notes.removeAttachment(id),
  )
  handle(IPC.notesClear, NoArgs, () => ctx.notes.clear())

  handle(IPC.screenshotThumbnail, FilePath, (path) => ctx.screenshots.thumbnail(path))
  handle(IPC.screenshotOpen, FilePath, (path) => ctx.screenshots.open(path))
  handle(IPC.screenshotsOpenFolder, NoArgs, () => ctx.screenshots.openFolder())

  handle(IPC.settingsGet, NoArgs, () => ctx.settings.get())
  handle(IPC.settingsSetAutoStart, z.boolean(), (enabled) => ctx.settings.setAutoStart(enabled))
  handle(IPC.settingsSetAutoSend, z.boolean(), (autoSend) => ctx.settings.setAutoSend(autoSend))
  handle(IPC.settingsSetHideInFullScreen, z.boolean(), async (hide) => {
    const settings = await ctx.settings.setHideInFullScreen(hide)
    ctx.fullScreen?.set(hide)
    return settings
  })
  handle(IPC.settingsSetTheme, z.enum(['dark', 'light']), (theme) => ctx.settings.setTheme(theme))
  handle(
    IPC.settingsSetHabits,
    z
      .object({
        standStill: z.boolean().optional(),
        noIdles: z.boolean().optional(),
        noHat: z.boolean().optional(),
      })
      .strict(),
    async (habits) => {
      const settings = await ctx.settings.setHabits(habits)
      ctx.controller.setHabits(settings)
      // Her hat on or off: her windows redraw her.
      if (habits.noHat !== undefined) {
        for (const window of ctx.windows) {
          if (!window.isDestroyed()) window.webContents.send(IPC.hatChanged, settings.noHat)
        }
      }
      return settings
    },
  )
  // Her robe's colour: saved, and her windows told, so she changes as it's picked.
  handle(
    IPC.settingsSetRobeColor,
    z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .nullable(),
    async (color) => {
      const settings = await ctx.settings.setRobeColor(color)
      for (const window of ctx.windows) {
        if (!window.isDestroyed()) window.webContents.send(IPC.robeColorChanged, settings.robeColor)
      }
      return settings
    },
  )
  handle(
    IPC.characterSetSize,
    z.number().refine((scale) => (CHARACTER_SIZES as readonly number[]).includes(scale)),
    async (scale) => {
      const size = ctx.controller.setScale(scale)
      await ctx.settings.setCharacterScale(scale)
      return size
    },
  )
  handle(IPC.characterCastSpell, z.enum(SPELLS), (spell) => ctx.castSpell(spell))
  handle(
    IPC.settingsSetFavoriteApp,
    z.object({ id: z.string().min(1).max(200), favorite: z.boolean() }),
    ({ id, favorite }) => ctx.settings.setFavoriteApp(id, favorite),
  )

  // Opening one of Google's apps, in the signed-in account if there is one. The address is made
  // here, from the app's ID: the page can't open anything else this way.
  handle(IPC.appsOpen, z.enum(GOOGLE_APP_IDS), async (id) => {
    const app = GOOGLE_APPS.find((one) => one.id === id)!
    await ctx.openBrowser(googleAppUrl(app, ctx.google.user?.email ?? null))
    // The browser is coming to the front; get out of its way.
    ctx.controller.collapse()
  })

  // Signing in happens in the browser and can take minutes, so this returns straight away;
  // progress is broadcast on IPC.googleState. No tokens ever reach the pages.
  handle(IPC.googleGet, NoArgs, () => ctx.google.current)
  handle(IPC.googleSignIn, NoArgs, () => void ctx.google.signIn())
  handle(IPC.googleCancelSignIn, NoArgs, () => ctx.google.cancelSignIn())
  handle(IPC.googleSignOut, NoArgs, () => ctx.google.signOut())

  handle(IPC.mailGet, z.boolean(), (refresh) => ctx.mail.refresh(refresh))
  handle(IPC.mailMarkSeen, NoArgs, () => ctx.mail.markSeen())
  handle(IPC.mailSearch, z.string().max(500), (query) => ctx.mail.search(query))
  handle(IPC.mailOpen, GmailId, (id) => ctx.mail.open(id))
  handle(IPC.mailOpenInGmail, GmailId, async (threadId) => {
    const link = ctx.mail.gmailLink(threadId)
    if (!link) return false
    await ctx.openBrowser(link)
    ctx.controller.collapse()
    return true
  })

  registerClaudeDesktop(ctx.claudeDesktop)
  if (ctx.updater) registerUpdates(ctx.updater)

  function registerUpdates(updater: Updater): void {
    handle(IPC.updatesGet, NoArgs, () => updater.current)
    // Checking, downloading and installing take a while, so this returns straight away (already
    // "checking"); progress is broadcast on IPC.updateState.
    handle(IPC.updatesCheck, NoArgs, () => {
      void updater.checkAndInstall()
      return updater.current
    })
  }

  function registerClaudeDesktop(claudeDesktop: ClaudeDesktop): void {
    handle(IPC.claudeDesktopInstalled, NoArgs, () => claudeDesktop.isInstalled())
    // Hands the draft over: the text from the box, plus the screenshots attached to it.
    handle(
      IPC.claudeDesktopAsk,
      z.string().max(MAX_NOTE_LENGTH),
      async (text): Promise<AskResult> => {
        const result = await claudeDesktop.ask(text, ctx.notes.get().attachments)
        if (!result.ok) return result
        // Claude Desktop is coming to the front; get out of its way.
        ctx.controller.collapse()
        return { ...result, notes: ctx.notes.clear() }
      },
    )
  }
}
