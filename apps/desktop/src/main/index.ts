import {
  app,
  clipboard,
  ClipboardItem,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  net,
  Notification,
  powerMonitor,
  safeStorage,
  screen,
  shell,
  type Tray,
} from 'electron'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { bubbleMetrics, isInside, panelWindowSize, type Rect } from '@shared/geometry'
import type { PassiveView } from '@shared/views'
import { IPC } from '@shared/ipc'
import { FAMILIAR } from '@shared/character'
import { CAST_POSE, type Spell } from '@shared/spells'
import type { GoogleState } from '@shared/types'
import tenantConfig from '@tenant/tenant.json'
import { createActionHandlers } from './actions'
import { GoogleAccount } from './google/GoogleAccount'
import { listenForRedirect } from './google/loopback'
import { Mail, MailMemorySchema } from './google/Mail'
import { BubbleController, type DisplayArea, type Displays } from './bubble/BubbleController'
import { Clones } from './bubble/clones'
import { SpellEffects } from './bubble/spellEffects'
import { Vision } from './bubble/vision'
import { runFrontCheck, watchBubbleFront } from './bubble/frontCheck'
import {
  bringToFront,
  bubbleSurface,
  createOverlayWindow,
  keepOnTop,
  panelSurface,
} from './bubble/windows'
import { ClaudeDesktop, NEW_CHAT_LINK } from './claudeDesktop'
import { debugSwitches } from './debugging'
import { registerIpc } from './ipc'
import { createLog } from './log'
import { sendInClaude } from './sendInClaude'
import { saveDownload, Updater } from './updates'
import { NotesStore } from './notes/NotesStore'
import { ScreenshotService } from './screenshots/ScreenshotService'
import { Performances, type Standing } from './performances/performances'
import { TRICKS, type TrickName } from '@shared/tricks'
import { Familiar } from './familiar'
import { TaskbarTricks } from './performances/taskbarTricks'
import { WindowTricks } from './performances/windowTricks'
import { ShellProbe, type PhysicalRect } from './shell/probe'
import { FullScreenWatch } from './fullScreen'
import { Battle } from './performances/battle'
import { familiarVisit } from './performances/familiarVisit'
import { ScreenSaver } from './screenSaver'
import { SettingsService } from './settings'
import { readJsonFile, writeJsonFile } from './storage/jsonFile'
import { SecretStore, type Encryptor } from './storage/SecretStore'
import {
  brandingOf,
  DevOverrideSchema,
  TenantSchema,
  type DevOverride,
  type Tenant,
} from './tenant'
import { createTray } from './tray'
import {
  FEATURES,
  installUpdate,
  OS,
  PRODUCT_NAME,
  setUpApp,
  uninstallApp,
  UPDATE_FILE,
  UPDATE_KIND,
} from './platform'

const SHUTDOWN_TIMEOUT_MS = 2000

// Its data folder, which must be settled before anything reads the userData path. An installed
// copy's is %APPDATA%\Desktop Wizard. Dev runs (`npm run dev`) have one of their own, so they don't
// share notes, the sign-in and the single-instance lock with an installed copy; automated tests
// give theirs a folder of its own with DESKTOP_ASSIST_DEV_USER_DATA.
app.setPath(
  'userData',
  app.isPackaged
    ? join(app.getPath('appData'), PRODUCT_NAME)
    : process.env['DESKTOP_ASSIST_DEV_USER_DATA'] ||
        join(app.getPath('appData'), `${PRODUCT_NAME} (Dev)`),
)

let controller: BubbleController | null = null
let tray: Tray | null = null // module-level so it isn't garbage-collected
// An installed copy won't start with debugging switched on: another program could use it to drive
// the app, and through it read the user's Gmail. Dev runs and the automated tests need it.
const refusedSwitches = app.isPackaged
  ? debugSwitches((name) => app.commandLine.hasSwitch(name))
  : []

if (refusedSwitches.length) {
  createLog(join(app.getPath('userData'), 'logs', 'desktop-wizard.log'))(
    `Refused to start with ${refusedSwitches.map((name) => `--${name}`).join(' ')}`,
  )
  app.exit(1)
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Launching it again just opens the panel of the copy that's already running.
  app.on('second-instance', () => controller?.expand())
  // .catch(fail) after .then(start): a failure inside start() must also show the error box.
  app.whenReady().then(start).catch(fail)
}

async function start(): Promise<void> {
  const devOverride = await readDevOverride()
  // The edition's Google client, if it's kept out of git in google.local.json, in place of
  // tenant.json's (see electron.vite.config.ts).
  const bundled = __LOCAL_GOOGLE_CLIENT__
    ? { ...tenantConfig, google: __LOCAL_GOOGLE_CLIENT__ }
    : tenantConfig
  const loaded = withDevOverride(TenantSchema.parse(bundled), devOverride)
  // Updating from GitHub installs Windows' installer: not on a Mac yet (docs/MAC.md), where Check
  // for updates isn't offered.
  const tenant = FEATURES.updates ? loaded : { ...loaded, updates: undefined }
  Menu.setApplicationMenu(null)
  setUpApp()

  const userData = app.getPath('userData')
  const screenshotsDir = join(app.getPath('pictures'), tenant.appName)
  const actionCount = tenant.actions.length
  // Problems go to %APPDATA%\Desktop Wizard\logs, so an installed copy can be diagnosed too.
  const log = createLog(join(userData, 'logs', 'desktop-wizard.log'))

  const notes = new NotesStore(join(userData, 'notes.json'), {
    onError: (error) => log('Saving the text box failed:', error),
  })
  await notes.load()

  const settings = new SettingsService(join(userData, 'preferences.json'), screenshotsDir)
  await settings.init()

  // The windows are created after the last `await`: from here to registerIpc() below nothing
  // waits, so the pages can't ask for the app state before there's anything to answer them.
  const { box, headroom } = bubbleMetrics()
  const bubbleWindow = createOverlayWindow('bubble', { width: box, height: box + headroom })
  const panelWindow = createOverlayWindow('panel', panelWindowSize(actionCount))
  const windows = [bubbleWindow, panelWindow]
  // Both kept always on top; her own window, while she's standing about, also kept at the top of
  // the always-on-top windows (Windows can push her below others without taking the style away).
  const stopKeepingOnTop = [
    keepOnTop(bubbleWindow, () => controller?.resting ?? false),
    keepOnTop(panelWindow),
  ]
  // Listen straight away, so a page that finishes loading quickly isn't missed.
  const windowsReady = Promise.all(windows.map((win) => once(win, 'ready-to-show')))
  const broadcast = (channel: string, payload?: unknown) => {
    for (const win of windows) if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }

  /**
   * A window that only shows something over the screen (her clones, her vision's light and hero,
   * or a spell's effects): it shows once its page is drawn, behind her own window, which is put
   * back in front.
   */
  // `above`: over her too (her taskbar tricks' icons pass in front of her); otherwise she's put
  // back in front of it.
  const openOverlay =
    (view: PassiveView, above = false) =>
    (bounds: Rect, query: Record<string, string>) => {
      const win = createOverlayWindow(view, { width: bounds.width, height: bounds.height }, query)
      win.setBounds(bounds)
      win.once('ready-to-show', () => {
        win.showInactive()
        if (!above) bringToFront(bubbleWindow, false)
      })
      return {
        id: win.webContents.id,
        close: () => !win.isDestroyed() && win.destroy(),
        send: (channel: string, payload: unknown) => {
          if (!win.isDestroyed()) win.webContents.send(channel, payload)
        },
      }
    }
  // Her familiar, the black cat: summoned, or visiting; it's told where she is as she moves.
  const familiar = new Familiar({ open: openOverlay('familiar') })
  // Her vision's light and hero, over her for as long as she's having it.
  const vision = new Vision({ open: openOverlay('vision') })
  // Her spells' effects, drawn over the screen (all but her clones and her teleport).
  const effects = new SpellEffects({ accentColor: tenant.accentColor, open: openOverlay('spell') })

  // Her performances: watching the pointer (its gaze goes to her page), and more (see below).
  const herWindow = bubbleSurface(bubbleWindow)
  // Windows' own shell, looked at (never touched) through UI Automation: the taskbar's buttons and
  // the windows on the screen, for her tricks. Windows only (FEATURES.shellProbe).
  const shellProbe = FEATURES.shellProbe
    ? new ShellProbe({
        spawn: (encoded) =>
          spawn(
            'powershell.exe',
            [
              '-NoLogo',
              '-NoProfile',
              '-NonInteractive',
              '-ExecutionPolicy',
              'Bypass',
              '-EncodedCommand',
              encoded,
            ],
            { windowsHide: true },
          ),
      })
    : null
  const toDip = (r: PhysicalRect): Rect => {
    const d = screen.screenToDipRect(null, r)
    return { x: d.x, y: d.y, width: d.width, height: d.height }
  }
  const displayAt = (p: { x: number; y: number }) => {
    const d = screen.getDisplayNearestPoint({ x: Math.round(p.x), y: Math.round(p.y) })
    return { id: d.id, bounds: d.bounds, workArea: d.workArea, scaleFactor: d.scaleFactor }
  }
  // A trick's plan and icons, for its page when it asks (only its own page gets them).
  const tricksWaiting = new Map<number, string>()
  ipcMain.on(IPC.trickReady, (event) => {
    const trick = tricksWaiting.get(event.sender.id)
    if (trick) event.sender.send(IPC.trickPlan, trick)
  })
  // Her tricks with the taskbar's icons: copies cut out of a screenshot (it never leaves the PC).
  const taskbarTricks = shellProbe
    ? new TaskbarTricks({
        taskbar: () => shellProbe.taskbar(),
        toDip,
        displayAt,
        capture: async (display) => {
          const sources = await desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: {
              width: Math.round(display.bounds.width * display.scaleFactor),
              height: Math.round(display.bounds.height * display.scaleFactor),
            },
          })
          const source =
            sources.find((s) => s.display_id === String(display.id)) ??
            (sources.length === 1 ? sources[0] : undefined)
          if (!source || source.thumbnail.isEmpty()) return null
          const image = source.thumbnail
          return { crop: (r) => image.crop(r).toDataURL() }
        },
        open: (bounds, query, trick) => {
          const window = openOverlay('trick', true)(bounds, query)
          tricksWaiting.set(window.id, trick)
          return {
            close: () => {
              tricksWaiting.delete(window.id)
              window.close()
            },
          }
        },
        random: Math.random,
      })
    : null
  // Her tricks with the windows on the screen: peeking round one, and riding on one.
  const windowTricks = shellProbe
    ? new WindowTricks({
        windows: () => shellProbe.windows(),
        window: (handle) => shellProbe.window(handle),
        toDip,
        displayAt,
        occlude: (rect) => bubbleWindow.webContents.send(IPC.occlude, rect),
        ownPid: process.pid,
      })
    : null
  const trick = (name: TrickName) =>
    taskbarTricks ? (standing: Standing) => taskbarTricks.prepare(name, standing) : undefined
  // Her battle with monsters: drawn in a window along the bottom of her screen, behind her.
  const battle = new Battle({ open: openOverlay('battle'), random: Math.random })
  const performances = new Performances({
    displays: electronDisplays,
    onGaze: (gaze) => bubbleWindow.webContents.send(IPC.gaze, gaze),
    // How each performance is got ready (what each is, and whether it moves her:
    // PERFORMANCE_LIST in wander.ts).
    more: {
      // Peeking round a window, and waving through a portal on top of one (Windows only).
      ...(windowTricks
        ? {
            peek: (standing: Standing) => windowTricks.peek(standing),
            portal: (standing: Standing) => windowTricks.portal(standing),
          }
        : {}),
      // Her tricks with the taskbar's icons (Windows only).
      ...Object.fromEntries(TRICKS.flatMap((name) => (trick(name) ? [[name, trick(name)!]] : []))),
      // A battle with monsters.
      battle: async (standing) => battle.prepare(standing),
      // A visit from her familiar: it appears beside her, and she sits down with it a while.
      familiar: async (standing) => {
        familiar.start(standing, FAMILIAR.visitMs)
        return familiarVisit(standing)
      },
    },
  })

  const bubble = new BubbleController({
    performer: performances,
    // How long since anyone used the mouse or keyboard, anywhere: she snoozes when it's a while.
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    bubble: {
      ...herWindow,
      // Her familiar watches where she goes.
      setBounds: (bounds) => {
        herWindow.setBounds(bounds)
        familiar.see(bounds, null)
      },
    },
    panel: panelSurface(panelWindow),
    displays: electronDisplays,
    actionCount,
    initialAnchor: settings.bubbleAnchor,
    initialScale: settings.characterScale,
    initialHabits: settings.get(),
    onDiagnostic: (message) => log(message),
    onModeChange: (mode) => broadcast(IPC.modeChanged, mode),
    onPoseChange: (pose) => {
      broadcast(IPC.poseChanged, pose)
      familiar.see(bubbleWindow.getBounds(), pose)
      if (pose === 'vision') vision.start(bubble.standing)
      else vision.stop()
      // The explosion is called off if she stops chanting before it's done (someone clicked her,
      // or picked her up).
      if (pose !== 'chant' && effects.chanting) effects.stop()
    },
    onSizeChange: (size) => broadcast(IPC.sizeChanged, size),
    onAnchorChange: (anchor) => {
      broadcast(IPC.cornerChanged, anchor.corner)
      void settings.setBubbleAnchor(anchor) // remembered for next time
    },
  })
  controller = bubble

  // Out of the way of full-screen apps: a presentation, a video or a game in front on her screen
  // (Settings → Hide in full-screen apps; Windows only).
  const fullScreen = shellProbe
    ? new FullScreenWatch({
        foreground: () => shellProbe.foreground(),
        her: () => bubbleWindow.getBounds(),
        ownPid: process.pid,
        toDip,
        onCheck: (on) => bubble.fullScreen(on),
      })
    : null
  panelWindow.on('blur', () => bubble.panelBlurred())

  // Her clones: a window along the taskbar.
  const clones = new Clones({
    accentColor: tenant.accentColor,
    robeColor: () => settings.get().robeColor,
    noHat: () => settings.get().noHat,
    open: openOverlay('clones'),
  })

  // The screen saver: a window over the whole of every display, in front of the taskbar too (from
  // the "screen-saver" level up, Windows keeps it there), the one on her display taking the focus
  // so it hears the keyboard. Each is placed twice: Windows can size a window placed on a display
  // with another scale by the first's, until it's there.
  const screenSaver = new ScreenSaver({
    accentColor: tenant.accentColor,
    robeColor: () => settings.get().robeColor,
    noHat: () => settings.get().noHat,
    displays: () => screen.getAllDisplays().map(({ id, bounds }) => ({ id, bounds })),
    herDisplay: () => screen.getDisplayMatching(bubbleWindow.getBounds()).id,
    open: (bounds, query, focus) => {
      const win = createOverlayWindow('screensaver', bounds, query)
      win.setAlwaysOnTop(true, 'screen-saver')
      win.setBounds(bounds)
      win.once('ready-to-show', () => {
        win.setBounds(bounds)
        if (focus) win.show()
        else win.showInactive()
        win.moveTop()
      })
      return {
        id: win.webContents.id,
        end: () => !win.isDestroyed() && win.webContents.send(IPC.screensaverEnd),
        close: () => !win.isDestroyed() && win.destroy(),
      }
    },
    onStart: () => bubble.sleep(),
    onEnd: () => bubble.wake(),
  })

  /** The Spells menu: the panel closes, so the spell can be seen, and she casts it. */
  const castSpell = (spell: Spell) => {
    bubble.collapse()
    if (spell === 'clones') {
      clones.start(bubble.standing)
      bubble.act('spell')
    } else if (spell === 'teleport') {
      bubble.teleport()
    } else if (spell === 'familiar') {
      // Her black cat, for a minute, as she casts.
      familiar.start(bubble.standing, FAMILIAR.summonMs)
      bubble.act('spell')
    } else {
      // The rest are drawn over the screen while she acts them out (the explosion while she
      // chants).
      effects.start(spell, bubble.standing)
      bubble.act(CAST_POSE[spell])
    }
  }

  const screenshots = new ScreenshotService(screenshotsDir, () =>
    screen.getDisplayMatching(bubbleWindow.getBounds()),
  )

  /**
   * A Windows notification. Windows shows it in the bottom-right corner, over the bubble when it's
   * there: clicking it does what clicking the bubble would.
   */
  const notify = ({ title, body }: { title: string; body: string }) => {
    if (!Notification.isSupported()) return
    const notification = new Notification({ title, body })
    notification.on('click', () => bubble.expand())
    notification.show()
  }
  /** Screenshots go on the clipboard as one image, for pasting where a link can't carry them. */
  const copyScreenshots = async (paths: string[]) => {
    const image = screenshots.forClipboard(paths)
    if (!image) return false
    const png = new Blob([image.toPNG()], { type: 'image/png' })
    await clipboard.write([new ClipboardItem({ 'image/png': png })])
    return true
  }

  const claudeDesktop = new ClaudeDesktop({
    isInstalled: () => app.getApplicationNameForProtocol(NEW_CHAT_LINK) !== '',
    openLink: (url) => shell.openExternal(url),
    copyScreenshots,
    // Pressing send for the user is Windows only (UI Automation); on a Mac the question is filled
    // in, for the user to send.
    autoSend: () => FEATURES.sendInClaude && settings.get().autoSend,
    pasteKeys: FEATURES.pasteKeys,
    sendInClaude: async (question, paste) => {
      const outcome = await sendInClaude({ question, paste })
      // Not a failure as such (the user is told to finish in Claude), but worth knowing.
      if (outcome !== 'sent') log(`Sending in Claude Desktop stopped: ${outcome}`)
      return outcome
    },
    notify,
    onError: (error) => log('Handing a question to Claude Desktop failed:', error),
  })
  // Electron's fetch, so a proxy set in Windows is used.
  const netFetch = (url: string | URL, init?: RequestInit) => net.fetch(String(url), init)
  const { updates } = tenant
  const updater = updates
    ? new Updater({
        currentVersion: app.getVersion(),
        releasesUrl: `${updates.api}/repos/${updates.repo}/releases?per_page=30`,
        downloads: `${updates.downloads}/${updates.repo}/releases/download/`,
        publicKey: updates.publicKey,
        fetch: netFetch,
        // This OS's file from the release: Windows' installer, or the Mac app's zip.
        installer: UPDATE_FILE,
        save: (name, chunks) =>
          saveDownload(
            join(app.getPath('temp'), `${tenant.appName} update`),
            name,
            chunks,
            UPDATE_KIND,
          ),
        // It installs on its own: it waits for this app to quit, replaces it, and starts the new
        // version (platform.ts). A development run has no installed copy to replace.
        install: app.isPackaged ? installUpdate : null,
        notify,
        quit: () => app.quit(),
        onState: (state) => {
          broadcast(IPC.updateState, state)
          if (state.status === 'downloaded') {
            log(
              `Development run: downloaded ${state.version} to ${state.path}; an installed copy ` +
                `would now install it`,
            )
          }
        },
        onError: (message, error) => log(message, error),
      })
    : null
  const openBrowser = (url: string) => shell.openExternal(url)

  // The Google account, and its Gmail inbox, which is checked in the background while signed in.
  let googleStatus: GoogleState['status'] = 'loading'
  const google = new GoogleAccount({
    clientId: tenant.google?.clientId ?? '',
    clientSecret: tenant.google?.clientSecret,
    // Dev runs only: a test server on this PC instead of Google (see DevOverrideSchema).
    endpoints: devOverride?.googleEndpoints,
    // Encrypted for this Windows user (DPAPI): the refresh token never leaves the main process.
    store: new SecretStore(join(userData, 'google.bin'), safeStorageEncryptor),
    fetch: netFetch,
    listen: () => listenForRedirect(),
    openBrowser,
    onState: (state) => {
      broadcast(IPC.googleState, state)
      mail.accountChanged(state)
      // Signing in took the user to their browser; bring the panel back once it's done (on the
      // page they signed in from, which PanelView keeps while signing in).
      if (googleStatus === 'signing-in' && state.status !== 'signing-in') bubble.expand()
      googleStatus = state.status
    },
    onError: (message, error) => log(message, error),
  })
  const mailMemoryPath = join(userData, 'mail.json')
  const mail = new Mail({
    account: google,
    fetch: netFetch,
    // When the Mail page was last looked at (no email in it): what's new is what came after.
    memory: {
      load: async () => {
        const read = await readJsonFile(mailMemoryPath, MailMemorySchema)
        return read.status === 'ok' ? read.value : {}
      },
      save: async (memory) => void (await writeJsonFile(mailMemoryPath, memory)),
    },
    onFeed: (feed) => broadcast(IPC.mailFeed, feed),
    // A new email: she hops up holding a scroll.
    onNews: () => bubble.react('scroll'),
    onError: (message, error) => log(message, error),
  })
  // Reads the saved sign-in, if there is one; checking the inbox starts from there.
  void google.init()

  registerIpc({
    windows,
    controller: bubble,
    fullScreen,
    notes,
    screenshots,
    settings,
    claudeDesktop,
    openBrowser,
    google,
    mail,
    updater,
    actions: createActionHandlers({
      controller: bubble,
      screenshots,
      startScreenSaver: () => screenSaver.start(),
      quit: () => app.quit(),
    }),
    castSpell,
    screenSaver,
    pointerOverBubble: () =>
      bubbleWindow.isVisible() && isInside(screen.getCursorScreenPoint(), bubbleWindow.getBounds()),
    uninstall: () =>
      uninstallApp(
        PRODUCT_NAME,
        existsSync,
        () => app.quit(),
        (error) => log('Uninstalling failed:', error),
      ),
    getState: () => ({
      mode: bubble.currentMode,
      corner: bubble.corner,
      pose: bubble.currentPose,
      size: bubble.size,
      notes: notes.get(),
      settings: settings.get(),
      branding: brandingOf(tenant),
      version: app.getVersion(),
    }),
  })

  tray = createTray({
    appName: tenant.appName,
    accentColor: tenant.accentColor,
    onOpen: () => bubble.expand(),
    // As the Close icon does: she vanishes, then the app quits.
    onQuit: () => {
      screenSaver.dispose()
      bubble.farewell(() => app.quit())
    },
  })

  const onDisplayChange = () => {
    // The screen saver's windows no longer fit the screens: it ends, and she comes back.
    screenSaver.stop()
    bubble.displayChanged()
  }
  screen.on('display-added', onDisplayChange)
  screen.on('display-removed', onDisplayChange)
  screen.on('display-metrics-changed', onDisplayChange)

  // Save the text box before quitting. before-quit fires again after the second app.quit().
  let shuttingDown = false
  app.on('before-quit', (event) => {
    if (shuttingDown) return
    shuttingDown = true
    event.preventDefault()
    bubble.dispose()
    clones.stop()
    vision.stop()
    effects.stop()
    familiar.stop()
    fullScreen?.dispose()
    shellProbe?.dispose()
    screenSaver.dispose()
    for (const stop of stopKeepingOnTop) stop()
    google.cancelSignIn()
    mail.dispose()
    tray?.destroy() // otherwise the icon lingers in the tray until hovered
    const timeout = new Promise((resolve) => setTimeout(resolve, SHUTDOWN_TIMEOUT_MS))
    void Promise.race([notes.flush(), timeout]).finally(() => app.quit())
  })
  // Windows log-off / shutdown doesn't wait for async work.
  panelWindow.on('session-end', () => notes.flushSync())

  await windowsReady
  bubble.start()
  fullScreen?.set(settings.get().hideInFullScreen)
  // Her window is showing now: she forms out of white motes (BubbleView).
  bubbleWindow.webContents.send(IPC.bubbleArrive)
  // For its first ten minutes, make sure the bubble isn't stuck behind other apps' windows (a
  // check made with Windows' own shell, so Windows only).
  const stopWatchingFront =
    OS !== 'windows'
      ? () => {}
      : watchBubbleFront({
          isResting: () => bubble.currentMode === 'collapsed',
          check: () =>
            runFrontCheck(
              bubbleWindow.getNativeWindowHandle().readBigUInt64LE(0).toString(),
              process.pid,
            ),
          bringToFront: (reshow) => bringToFront(bubbleWindow, reshow),
          log,
        })
  app.once('before-quit', stopWatchingFront)
}

/** Windows DPAPI through Electron: only this Windows user can decrypt what it encrypts. */
const safeStorageEncryptor: Encryptor = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (text) => safeStorage.encryptString(text),
  decrypt: (data) => safeStorage.decryptString(data),
}

/**
 * Dev runs only: settings from a JSON file named by DESKTOP_ASSIST_DEV_CONFIG (see
 * DevOverrideSchema), e.g. a Google client of the developer's own, or a test server.
 */
async function readDevOverride(): Promise<DevOverride | null> {
  const path = !app.isPackaged ? process.env['DESKTOP_ASSIST_DEV_CONFIG'] : undefined
  if (!path) return null
  return DevOverrideSchema.parse(JSON.parse(await readFile(path, 'utf8')))
}

/** tenant.json with a dev run's overrides (see readDevOverride). */
function withDevOverride(tenant: Tenant, override: DevOverride | null): Tenant {
  if (!override) return tenant
  return TenantSchema.parse({
    ...tenant,
    startPage: override.startPage ?? tenant.startPage,
    google: override.google
      ? { clientId: '', ...tenant.google, ...override.google }
      : tenant.google,
    updates: override.updates ? { ...tenant.updates, ...override.updates } : tenant.updates,
  })
}

/** Electron's `screen`, in the shape the bubble controller uses. All coordinates are DIPs. */
const toArea = (display: Electron.Display): DisplayArea => ({
  id: display.id,
  bounds: display.bounds,
  workArea: display.workArea,
})
const electronDisplays: Displays = {
  primary: () => toArea(screen.getPrimaryDisplay()),
  byId: (id) => {
    const display = screen.getAllDisplays().find((d) => d.id === id)
    return display && toArea(display)
  },
  nearest: (point) =>
    toArea(screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) })),
  cursor: () => screen.getCursorScreenPoint(),
}

function fail(error: unknown): void {
  console.error(error)
  dialog.showErrorBox('Desktop Wizard could not start', String(error))
  app.exit(1)
}
