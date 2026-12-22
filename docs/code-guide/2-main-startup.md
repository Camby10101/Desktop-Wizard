# Main process: startup, IPC and app plumbing

[← Code Guide](CODE_GUIDE.md)

The _main process_ is the Node.js side of an Electron app: the single process that owns the
windows, the files, the tray icon and the network. This page covers how it starts and how the
pages talk to it. `index.ts` creates every service and wires them together, `ipc.ts` answers the
pages' requests, and the smaller files hold the problem log, the commands behind the action icons,
uninstalling, checking for updates (and signing releases for it), what differs between Windows and
macOS, the tenant config, refusing to start with debugging on, the user's preferences and the tray
icon. The services themselves (the bubble, the draft and screenshots, the Google sign-in and Mail,
Claude Desktop) each have their own page.

## `src/main/index.ts`: startup and shutdown

The main process's entry point. electron-vite builds it into `out/main/index.js`, and the
`main` field of `apps/desktop/package.json` tells Electron to run that file. It works in three
stages:

1. **As soon as the file loads**, module-level code picks the data folder and makes sure only one
   copy of the app is running.
2. **Once Electron is ready**, `start()` creates the windows and every service, connects them with
   callbacks, registers the IPC handlers and the tray icon, and finally shows the bubble.
   Questions are handed to the Claude Desktop app (`ClaudeDesktop`, see
   [Claude Desktop](8-claude-desktop.md)). The Google account and its Gmail inbox are set up too
   (`GoogleAccount` and `Mail`, see [Google sign-in and Mail](3-google.md)); without a Google
   client ID in the tenant, they simply say so. With `updates`, Settings offers Check for updates
   (`Updater`, see [`updates.ts`](#srcmainupdatests-checking-for-updates)).
3. **When the app quits**, a `before-quit` handler saves the draft before letting it close.

The key idea is that the services don't know about each other or about Electron's globals. Each
one is handed what it needs (callbacks, small adapter objects) when it's created, which is why the
tests can drive them with fakes. `index.ts` is the only file that knows about all of them.

### Module-level code

<!-- code: apps/desktop/src/main/index.ts#SHUTDOWN_TIMEOUT_MS,controller,tray,refusedSwitches -->

[`src/main/index.ts`, lines 85–105](../../apps/desktop/src/main/index.ts#L85-L105)

```ts
const SHUTDOWN_TIMEOUT_MS = 2000

let controller: BubbleController | null = null

let tray: Tray | null = null

// An installed copy won't start with debugging switched on: another program could use it to drive
// the app, and through it read the user's Gmail. Dev runs and the automated tests need it.
const refusedSwitches = app.isPackaged
  ? debugSwitches((name) => app.commandLine.hasSwitch(name))
  : []
```

<!-- /code -->

This runs the moment Electron loads the file, before the app is ready. The block shows only the
four declarations. Two statements sit among them (they can't be shown on their own), so they're
quoted in the bullets below, in the order they run.

- `SHUTDOWN_TIMEOUT_MS = 2000`: the longest quitting will wait for the draft to be saved (see
  [Quitting](#quitting) below).
- `app.setPath('userData', ...)`: as the comment above it says, this settles the data folder. The
  _userData_ folder is Electron's per-app data folder, where the draft, the preferences, the saved
  Google sign-in and the log are kept. `app.setPath()` has to run before anything reads that path,
  which is why this is at the very top of the file.
- `app.isPackaged ? join(app.getPath('appData'), PRODUCT_NAME)`: `app.isPackaged` is true for an
  installed build and false for `npm run dev`. An installed copy's folder is
  `%APPDATA%\Desktop Wizard` (`PRODUCT_NAME`, from
  [`platform.ts`](#srcmainplatformts-windows-and-macos)).
- `` `${PRODUCT_NAME} (Dev)` ``: dev runs use a folder of their own, `Desktop Wizard (Dev)`, so they
  don't share the draft, the saved sign-in or the single-instance lock with an installed copy.
- `process.env['DESKTOP_ASSIST_DEV_USER_DATA'] ||`: the automated tests name a folder of their
  own in this environment variable, so they never touch your dev data. Like the other
  `DESKTOP_ASSIST_*` variables, it shares its name with the npm packages (`desktop-assist`,
  `@desktop-assist/desktop`) rather than the app.
- `let controller`: the bubble controller, kept at module level so the `second-instance` handler
  below can reach it. It stays `null` until `start()` has created it.
- `let tray`: if JavaScript frees the `Tray` object (garbage collection, which happens once
  nothing refers to it), its icon can vanish from the notification area. A module-level variable
  keeps it alive for the whole run.
- `const refusedSwitches`: as the comment says, an installed copy won't start with debugging
  switched on: another program could use it to drive the app, and through it read the user's
  Gmail. `debugSwitches()` (see
  [`src/main/debugging.ts`](#srcmaindebuggingts-no-debugging-in-an-installed-copy)) lists the
  debugging switches the app was started with, asking `app.commandLine.hasSwitch()`, which reads
  Chromium's own view of the command line. A dev run, and the automated tests (which drive the app
  through remote debugging), skip the check.
- `if (refusedSwitches.length)`: then the app writes a line to the problem log ("Refused to start
  with --remote-debugging-port") and exits at once with `app.exit(1)`, before any window, sign-in
  or connection exists. It comes before the single-instance lock, so a copy started that way
  can't pass anything on to the copy that's already running either.
- `else if (!app.requestSingleInstanceLock())`: the _single-instance lock_ lets only one copy of
  the app run per data folder. A second copy fails to get the lock and quits at once
  (`app.quit()`).
- `app.on('second-instance', () => controller?.expand())`: Electron fires `second-instance` in
  the copy that's already running when another copy tries to start. So launching the app again
  (from the Start menu, say) just opens the panel. The `?.` skips the call if `start()` hasn't
  created the controller yet.
- `app.whenReady().then(start).catch(fail)`: windows, the screen and the tray can only be used
  once Electron has finished starting up, and `whenReady()` returns a promise for that moment.
  Then `start()` runs. If anything fails along the way, [`fail()`](#fail) shows the error.
- `.catch(fail) after .then(start)`: as the comment says, the order matters. Written as
  `.then(start, fail)`, `fail` would only run if `whenReady()` itself failed; an error thrown
  inside `start()` would go unhandled and no error box would appear. A `.catch()` at the end
  catches a failure from either step.

### `start()`

Builds the whole app once Electron is ready. It's long, so it's shown below in pieces, in source
order. Only declarations (`const`, `let`) can be picked out as pieces; the plain statements in
between, such as `registerIpc({...})` and the `before-quit` handler, are quoted in the bullets.
The link above each piece opens the full source.

#### The tenant config

<!-- code: apps/desktop/src/main/index.ts#start.devOverride,loaded,tenant -->

[`src/main/index.ts`, lines 122–131](../../apps/desktop/src/main/index.ts#L122-L131)

```ts
const devOverride = await readDevOverride()

const loaded = withDevOverride(TenantSchema.parse(bundled), devOverride)

// Updating from GitHub installs Windows' installer: not on a Mac yet (docs/MAC.md), where Check
// for updates isn't offered.
const tenant = FEATURES.updates ? loaded : { ...loaded, updates: undefined }
```

<!-- /code -->

- `await readDevOverride()`: in a dev run, a JSON file can change the start page, the Google
  client and where updates come from (see [`readDevOverride()`](#readdevoverride)). In an installed
  build, or without the file, it's `null`.
- `bundled`: `tenantConfig` is the bundled `tenant.json` (the `@tenant` import shortcut points at
  `tenants/<TENANT>/`). If the build found the edition's `google.local.json`, its Google client
  takes the place of `tenant.json`'s `google`. `__LOCAL_GOOGLE_CLIENT__` is put in by
  `electron.vite.config.ts` at build time: the file's contents, or `null` without one. Git ignores
  the file, so a public repository needn't hold the client secret
  ([GOOGLE_SETUP.md](../GOOGLE_SETUP.md)).
- `TenantSchema.parse(bundled)`: TypeScript only checks `tenant.json` at build time (and not the
  local file at all), so it's checked again here against the schema in `tenant.ts`. A bad config
  throws and the app doesn't start.
- `withDevOverride(...)`: the tenant with the dev run's overrides, checked again as a whole (see
  [`withDevOverride()`](#withdevoverride)); without overrides, the tenant unchanged.
- `FEATURES.updates ? loaded : { ...loaded, updates: undefined }`: Check for updates only where
  this OS can install an update (`FEATURES` in
  [`platform.ts`](#srcmainplatformts-windows-and-macos)). Otherwise `updates` is taken away, so
  the rest of `start()` never sets up an `Updater`. The comment above it says a Mac can't install
  updates yet, but `FEATURES.updates` is now `true` on both, so as things stand this changes
  nothing. The rest of `start()` simply reads `tenant`.
- `Menu.setApplicationMenu(null)`: removes Electron's default menu (File, Edit, View and so on)
  and the keyboard shortcuts that come with it, such as reload and developer tools.
- `setUpApp()`: sets the app up for its OS before any window opens (see
  [`platform.ts`](#srcmainplatformts-windows-and-macos)): on Windows the app's ID, which labels its
  notifications; on a Mac, no Dock icon.

#### Folders, the draft and preferences

<!-- code: apps/desktop/src/main/index.ts#start.userData,screenshotsDir,actionCount,log,notes,settings -->

[`src/main/index.ts`, lines 135–146](../../apps/desktop/src/main/index.ts#L135-L146)

```ts
const userData = app.getPath('userData')

const screenshotsDir = join(app.getPath('pictures'), tenant.appName)

const actionCount = tenant.actions.length

// Problems go to %APPDATA%\Desktop Wizard\logs, so an installed copy can be diagnosed too.
const log = createLog(join(userData, 'logs', 'desktop-wizard.log'))

const notes = new NotesStore(join(userData, 'notes.json'), {
  onError: (error) => log('Saving the text box failed:', error),
})

const settings = new SettingsService(join(userData, 'preferences.json'), screenshotsDir)
```

<!-- /code -->

- `app.getPath('pictures')`: the user's Pictures folder. Screenshots go in a subfolder named
  after the app (`appName` in `tenant.json`).
- `createLog(join(userData, 'logs', 'desktop-wizard.log'))`: the problem log (see
  [`src/main/log.ts`](#srcmainlogts-the-problem-log)). `log` is a function: `log(message, detail)`
  appends a line to `%APPDATA%\Desktop Wizard\logs\desktop-wizard.log` and prints it to the
  terminal. An installed copy has no terminal, so this file is the only record of what went wrong.
- `new NotesStore(join(userData, 'notes.json'), ...)`: the unsent draft in the text box. It's
  followed by `await notes.load()`, which reads the saved draft before anything can ask for it.
  `onError` only logs: a failed save shouldn't interrupt the user (see
  [The draft, screenshots and safe files](5-drafts-and-screenshots.md)).
- `new SettingsService(join(userData, 'preferences.json'), screenshotsDir)`: the user's
  preferences, followed by `await settings.init()`, which loads them and, on an installed build's
  first run, turns on "Start with Windows" (see [`SettingsService.init()`](#settingsserviceinit)).

#### The two windows

<!-- code: apps/desktop/src/main/index.ts#start.bubbleWindow,panelWindow,windows,stopKeepingOnTop,windowsReady,broadcast -->

[`src/main/index.ts`, lines 152–165](../../apps/desktop/src/main/index.ts#L152-L165)

```ts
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
```

<!-- /code -->

The windows are created only now, after the last `await`, and a comment just above them in the
source says why. A page starts loading as soon as its window exists, and its first request is for
the app state (`getState`). From here down to `registerIpc()`, `start()` never waits, so
JavaScript runs it all in one go and can't handle anything else in between, a page's request
included. By the time a page's request is handled, its handler has been registered.

- `createOverlayWindow('bubble', ...)`: creates a hidden, frameless, transparent, always-on-top
  window and starts loading the page into it (`bubble/windows.ts`, see
  [The bubble](4-bubble.md)). The bubble window is just big enough for the bubble; the panel
  window's size depends on how many action icons the tenant has (`panelWindowSize()`). Both are
  created at the character's usual size: before it shows them, the controller below sizes and
  places them for the size she really is (which may have been saved bigger or smaller).
- `{ width: box, height: box + headroom }`: `box` and `headroom` come from the line just before,
  `const { box, headroom } = bubbleMetrics()` (no scale, so her usual size; see `bubbleMetrics()`
  in [Shared code and the preload bridge](1-shared-and-preload.md)). The window is 96 DIPs wide
  and 104 tall: her box and its padding, and 8 DIPs above them for her hat when she rises off the
  taskbar.
- `const windows = [bubbleWindow, panelWindow]`: these two are the app's lasting windows. The
  windows that only show something for a while (see
  [Overlays that come and go](#overlays-that-come-and-go) below), and the screen saver's (see
  [The screen saver](#the-screen-saver)), come and go, and aren't among them.
- `keepOnTop(bubbleWindow, () => controller?.resting ?? false)` and `keepOnTop(panelWindow)`: each
  window checks every few seconds that it's still on top of other apps' windows, and puts itself
  back if not (`bubble/windows.ts`). Her own window, while she's standing about
  (`BubbleController.resting`), is also put back at the top of the always-on-top windows each
  time: Windows can push her below other windows without taking her always-on-top style away. The
  functions that stop the checks are kept for quitting.
- `once(win, 'ready-to-show')`: Node's `once()` turns the next firing of an event into a promise.
  `ready-to-show` fires when a hidden window's page has painted for the first time. The listeners
  are attached as soon as the windows exist, because an event that fires before anyone is
  listening is lost and the promise would never resolve. `start()` waits for it at the very end.
- `broadcast`: sends a message to both pages. `webContents.send(channel, payload)` is how the
  main process pushes a message to a page (the page listens through the preload's `on...`
  functions, see [Shared code and the preload bridge](1-shared-and-preload.md)). `isDestroyed()`
  skips a window that has already been closed, which happens while quitting.

#### Overlays that come and go

<!-- code: apps/desktop/src/main/index.ts#start.openOverlay,familiar,vision,effects -->

[`src/main/index.ts`, lines 167–196](../../apps/desktop/src/main/index.ts#L167-L196)

```ts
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
```

<!-- /code -->

Besides the bubble and the panel, several kinds of window appear for a while and close again: her
clones' (her Clones spell), her vision's (the light and the little hero of her `vision`
habit), her spells' effects (all her spells but the clones and the teleport), her familiar's (the
black cat), her tricks' (with the taskbar's icons) and her battle's. All of them only show
something: they never take the mouse or the focus. `Clones`, `Vision`, `SpellEffects`, `Familiar`
and the rest (see [The bubble](4-bubble.md)) decide when they open, where, and what their pages
are told; like the controller, they never touch Electron, and ask for a window through an `open`
function. `openOverlay` makes that function, the same for all of them. As its comment says, the
window shows once its page is drawn, behind her own window, which is put back in front.

- `(view: PassiveView, above = false) => (bounds: Rect, query: Record<string, string>) => {`: a
  function that returns a function. `openOverlay('clones')` is the `open` that `Clones` is given:
  called with where the window goes and what its page needs to know (in its query string), it makes
  the window and returns something that can close it. `PassiveView` (in `src/shared/views.ts`) is
  the name of any of these pages. `above`: as the comment says, her taskbar tricks' icons pass in
  front of her, so their window stays over her own.
- `createOverlayWindow(view, { width: bounds.width, height: bounds.height }, query)`: a hidden,
  frameless, transparent, always-on-top window like the other two, loading the same page with
  `?view=clones`, `?view=vision` and so on, and `query` added to the address
  (`bubble/windows.ts`). These can't take the keyboard focus, and the mouse goes straight through
  them to whatever is underneath, so they never get in the way.
- `win.setBounds(bounds)`: puts the window exactly where it was asked for, in DIPs, as the
  controller does for the other two.
- `win.once('ready-to-show', () => {`: once its page has painted for the first time, so it never
  shows empty.
- `win.showInactive()`: shows it without taking the focus from whatever the user is doing.
- `if (!above) bringToFront(bubbleWindow, false)`: the new window was shown last, so it would be in
  front of her; this puts her own window back on top of it (`bubble/windows.ts`). `false` means
  without hiding and showing it again. For the vision that matters: the light falls behind her,
  and the hero hovers over her head. So it does for the explosion's column of light, which rises
  from behind her.
- `id: win.webContents.id`: the page's id, which a trick's page is known by when it asks for its
  plan.
- `close: () => !win.isDestroyed() && win.destroy()`: closes the window when its time is up (or
  sooner). `destroy()` closes it straight away; `isDestroyed()` skips one that has already gone
  (while quitting, say).
- `send: (channel, payload) => {`: a message to that page alone, such as where she is for her cat.
- `const familiar = new Familiar({ open: openOverlay('familiar') })`: as the comment says, her
  familiar, the black cat: summoned by its spell, or visiting. It's told where she is as she moves
  (`familiar.see()`, in the controller's options below).
- `const vision = new Vision({ open: openOverlay('vision') })`: as the comment says, her vision's
  light and hero, over her for as long as she's having it. It's made before the controller,
  because the controller's `onPoseChange` (below) starts and stops it.
- `const effects = new SpellEffects({ accentColor: tenant.accentColor, open: openOverlay('spell') })`:
  as the comment says, her spells' effects. The accent colour goes on to the page for the magic
  circles and the vortex. It's made before the controller too, as `onPoseChange` stops the
  explosion's effects if her chant is cut short; `castSpell` (below) starts them all.

None of these windows is in `windows`, so they get no `keepOnTop()` check and no broadcasts: they
only last a while, and everything their pages need comes in their addresses (or, for the cat and
the tricks, in a message of their own). The screen saver's windows are made differently, since
they must take the mouse and the keyboard and cover the taskbar (see
[The screen saver](#the-screen-saver) below).

The pieces between this one and the controller set up her _performances_, the bigger things she
does now and then: watching the pointer, peeking round a window, tricks with the taskbar's icons, a
battle with monsters and a visit from her cat. Several of them look at Windows' own shell through
UI Automation (`ShellProbe`, only on Windows, as `FEATURES.shellProbe` says), and `Performances`
gathers them for the controller. They're covered with the rest of her in [The bubble](4-bubble.md).

#### The bubble controller

<!-- code: apps/desktop/src/main/index.ts#start.bubble -->

[`src/main/index.ts`, lines 308–342](../../apps/desktop/src/main/index.ts#L308-L342)

```ts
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
```

<!-- /code -->

`BubbleController` is the bubble's state machine: it decides when the panel opens, where the
character stands and what it's doing, and moves and shows the windows to match (see
[The bubble](4-bubble.md)). It never touches Electron directly; everything it needs is passed in
here.

- `performer: performances`: her performances (above), which the controller asks for now and
  then.
- `idleSeconds: () => powerMonitor.getSystemIdleTime()`: as the comment says, how long since
  anyone used the mouse or keyboard anywhere; she snoozes when it's a while.
- `bubble: { ...herWindow, setBounds: (bounds) => {`: the adapter for her window
  (`bubbleSurface()` in `bubble/windows.ts`, made a few pieces up as `herWindow`), with one change:
  as the comment says, every move is also passed to her familiar, so the cat watches where she
  goes. `panelSurface(panelWindow)` is the panel's adapter. Each gives the controller just "set
  bounds, show, hide, focus" for its window.
- `displays: electronDisplays`: the adapter for Electron's `screen` module, defined further down
  this file ([`electronDisplays`](#toarea-and-electrondisplays)).
- `initialAnchor: settings.bubbleAnchor`: the corner and display the character was dragged to last
  time, or `null` the first time.
- `initialScale: settings.characterScale`: the size the user last chose for her under Size in the
  settings menu, or `null` if it's never been changed (her usual size then). The controller snaps
  it to one of `CHARACTER_SIZES` and keeps it to what fits her display.
- `initialHabits: settings.get()`: whether she's to stand still, whether she does her idle
  animations and whether she wears her hat (Stand still, No idle animations and No hat in the
  settings menu). The whole of the settings is passed; the controller only reads `standStill`,
  `noIdles` and `noHat` (`Habits`).
- `onModeChange`: every mode change (collapsed, expanded, dragging and so on) is broadcast, so the
  pages can animate to match.
- `onPoseChange: (pose) => {`: every change of the character's pose (standing, walking, a fidget,
  dangling) is broadcast too (`IPC.poseChanged`), and the bubble's page animates the character to
  match. Her cat is told too (`familiar.see()`). When the pose becomes `vision`,
  `vision.start(bubble.standing)` opens the light and the hero over where she stands, at her size;
  any other pose closes them (`vision.stop()`, which does nothing if they aren't there). So the
  vision ends when the habit does, or as soon as anything interrupts it, such as a click or a
  drag. `bubble` can be used inside its own options because the callback only runs later, once
  the controller exists.
- `if (pose !== 'chant' && effects.chanting) effects.stop()`: as the comment says, the explosion is
  called off if she stops chanting before it's done, because someone clicked her or picked her up.
  (`castSpell`, below, opens its window as she starts the chant.) `effects.chanting` is true only
  while the explosion's window is open and its chant isn't over, so when the chant ends as it
  should (her pose goes back to `idle`), the bang still goes off. Any other spell's effects are left
  alone: they run their time whatever she does.
- `onSizeChange: (size) => broadcast(IPC.sizeChanged, size)`: her size (a `CharacterSize`: how big
  she is, and the biggest she can be on her display) is broadcast whenever either changes, so the
  bubble's page draws her at that size and the panel lays itself out for it. Saving the size is
  left to the IPC handler for the size buttons (see [`registerIpc()`](#registeripc)), so a size
  she's shrunk to only because a screen is small is never saved.
- `onDiagnostic: (message) => log(message)`: the controller notes bubble clicks it ignored, and a
  blur it ignored just after opening, in the problem log (see [The bubble](4-bubble.md)).
- `onAnchorChange`: when the character settles near the other bottom corner or on another display,
  both pages are told (the panel lays itself out to open away from that corner, and the character
  turns to face the middle of the screen) and the new anchor is saved. `void` in front of a promise
  means "start this and don't wait for it"; it also tells the linter the missing `await` is
  deliberate.
- `controller = bubble` (the next line): makes the controller reachable from the module-level
  `second-instance` handler.
- `const fullScreen = shellProbe ? new FullScreenWatch({ ... }) : null` (the next piece): as its
  comment says, she steps out of the way while a full-screen app is in front on her screen
  (Settings → Hide in full-screen apps), on Windows only. `registerIpc()` switches it on and off
  as the setting changes.
- `panelWindow.on('blur', () => bubble.panelBlurred())`: `blur` fires when the panel loses
  keyboard focus, for example when the user clicks another app. The controller then closes the
  panel (unless it has only just opened).

#### Her clones, and casting spells

<!-- code: apps/desktop/src/main/index.ts#start.clones,castSpell -->

[`src/main/index.ts`, lines 358–414](../../apps/desktop/src/main/index.ts#L358-L414)

```ts
// Her clones: a window along the taskbar.
const clones = new Clones({
  accentColor: tenant.accentColor,
  robeColor: () => settings.get().robeColor,
  noHat: () => settings.get().noHat,
  open: openOverlay('clones'),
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
```

<!-- /code -->

`Clones` (in `bubble/clones.ts`, see [The bubble](4-bubble.md)) runs her Clones spell: ten copies
of the character walking about the taskbar for thirty seconds, all drawn by one page in one window
of their own, a strip along the taskbar. Then `castSpell` casts whichever spell the user picks in
the Spells menu.

- `accentColor: tenant.accentColor`, `robeColor`, `noHat`: the colours and hat for the clones'
  robes, as she wears them: the robe colour picked in Settings (or the tenant's colour), and no
  hats if hers is off. The last two are functions, so each cast uses the settings as they are then.
- `open: openOverlay('clones')`: how it gets its window (see
  [Overlays that come and go](#overlays-that-come-and-go) above). `Clones` calls it with the strip
  along the bottom of her display's work area, as tall as her window, and what its page needs to
  know (where she stands, her size, the colours and when the clones' time ends).
- `const castSpell = (spell: Spell) => {`: as its comment says, the Spells menu. The page asks for
  a spell (`window.assist.character.castSpell()`), and `registerIpc()` checks it's one of `SPELLS`
  before calling this.
- `bubble.collapse()`: first the panel closes, so the spell can be seen. The mode is `collapsed`
  straight away (the panel only fades out), which matters because the controller plays her poses
  on purpose only while collapsed (`BubbleController.act()`).
- `if (spell === 'clones')`: the clones set off from where she stands, at her size
  (`bubble.standing` is her display's work area, her window and her size), and she does her little
  `spell` fidget as she casts them (`bubble.act('spell')`). Afterwards she stands idle and gets on
  with her day.
- `else if (spell === 'teleport')`: `bubble.teleport()` does it all in her own window: she vanishes
  into white motes, moves a little way along the taskbar near her corner, and forms out of them
  again.
- `else if (spell === 'familiar')`: as the comment says, her black cat appears beside her for a
  minute (`FAMILIAR.summonMs`), as she casts.
- `else`: as the comment says, the rest are drawn over the screen while she acts them out (the
  explosion while she chants). By here TypeScript knows `spell` is one of the spells in
  `SPELL_EFFECT_MS` (a `SpellEffect`), which is what the next two lines need.
  - `effects.start(spell, bubble.standing)`: opens the spell's window over her display, its page
    told which spell and where she stands.
  - `bubble.act(CAST_POSE[spell])`: and she plays the pose that goes with it (`CAST_POSE` in
    `src/shared/spells.ts`), such as her little `spell`, a twirl, or her chant for the explosion.
    The chant is what ties the explosion to her: if someone clicks her or picks her up before it's
    done, the chant stops, and `onPoseChange` (above) calls the explosion off.

#### The screen saver

<!-- code: apps/desktop/src/main/index.ts#start.screenSaver -->

[`src/main/index.ts`, lines 366–394](../../apps/desktop/src/main/index.ts#L366-L394)

```ts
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
```

<!-- /code -->

In the source this sits between `clones` and `castSpell`, above. `ScreenSaver`
(`src/main/screenSaver.ts`, see [The bubble](4-bubble.md)) runs the screen saver icon: every screen
whitens, then shows a scene, her sunset on her display and falling stars on the others, until the
user moves the mouse, clicks or presses a key. Like `Clones`, it never touches Electron; this is
where its windows are made. As the comment says, each covers the whole of a display, in front of
the taskbar too, and the one on her display takes the focus so it hears the keyboard.

- `accentColor`, `robeColor`, `noHat`: how she's drawn in her sunset, as for her clones.
- `displays: () => screen.getAllDisplays().map(({ id, bounds }) => ({ id, bounds }))`: every
  display, by its whole `bounds` (not its work area), so the taskbar is covered too. It's asked
  each time the screen saver starts, so a monitor plugged in since is included.
- `herDisplay: () => screen.getDisplayMatching(bubbleWindow.getBounds()).id`: the display her
  window is on, which gets the sunset. `getDisplayMatching()` picks the display a rectangle overlaps
  most.
- `open: (bounds, query, focus) => {`: makes one window. `createOverlayWindow('screensaver', ...)`
  makes it like the other overlays, hidden, loading the page with `?view=screensaver` and `query`;
  unlike the others, it isn't passive, so it takes the mouse and can take the focus
  (`bubble/windows.ts`).
- `win.setAlwaysOnTop(true, 'screen-saver')`: as the comment says, from the `'screen-saver'` level
  up Windows keeps a window in front of the taskbar too, as well as in front of her own window and
  the panel, which use the lower `ON_TOP_LEVEL`.
- `win.setBounds(bounds)` twice, once now and once when its page has painted: as the comment says,
  Windows can size a window placed on a display with another scale (say, a 150% laptop screen
  beside a 100% monitor) by the first display's scale until it's really there, leaving it too big
  or too small. Placing it again once it exists on that display puts that right.
- `if (focus) win.show()`, `else win.showInactive()`: the window on her display takes the keyboard
  focus, so a key press wakes it; the others are shown without taking it, so they don't fight over
  it. `win.moveTop()` makes sure each is in front of everything at its level.
- `id: win.webContents.id`: its page's id, which `ScreenSaver.wakeFrom()` compares with the sender
  of `IPC.screensaverWake`.
- `end: () => !win.isDestroyed() && win.webContents.send(IPC.screensaverEnd)`: tells the page to
  fade away. `close` destroys the window, as `openOverlay`'s does. Both skip a window that has
  already gone.
- `onStart: () => bubble.sleep()`, `onEnd: () => bubble.wake()`: she vanishes as the screens
  whiten, and forms again once they've cleared (`BubbleController.sleep()` and `wake()`).

None of these windows is in `windows` either, so they get no broadcasts and no `keepOnTop()`
check; their pages call in only to say the user is back, which `registerIpc()` allows for (see
[`registerIpc()`](#registeripc)). The screen saver icon starts it through `actions.ts`
(`startScreenSaver`, below).

#### Screenshots, notifications and the clipboard

<!-- code: apps/desktop/src/main/index.ts#start.screenshots,notify,copyScreenshots -->

[`src/main/index.ts`, lines 416–437](../../apps/desktop/src/main/index.ts#L416-L437)

```ts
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
```

<!-- /code -->

- `screen.getDisplayMatching(bubbleWindow.getBounds())`: the screenshot service is given a
  function rather than a fixed display, so each capture takes the display the bubble is on at
  that moment.
- `notify`: a Windows notification, shared by Claude Desktop (to say what's left to do in Claude:
  paste the screenshot, or press Enter) and Check for updates ("Updating to …"). The panel can't
  say these things, because it has closed by then. `if (!Notification.isSupported()) return`:
  where Windows can't show notifications, nothing is shown.
- `notification.on('click', () => bubble.expand())`: as the comment says, Windows shows
  notifications in the bottom-right corner of the screen, which is where the bubble usually is.
  Someone reaching for the bubble can easily click the notification instead, so clicking it opens
  the panel, as the bubble would.
- `copyScreenshots`: as the comment says, puts the attached screenshots on the clipboard as one
  image, for pasting where a link can't carry them (into Claude Desktop).
  `screenshots.forClipboard(paths)` makes the image (several are stacked; see
  [The draft, screenshots and safe files](5-drafts-and-screenshots.md)). `null` means a file is
  missing, and `return false` lets the caller report `missing-screenshot`.
- `new Blob([image.toPNG()], { type: 'image/png' })`: the image encoded as PNG and wrapped in a
  `Blob` (a block of bytes labelled with its media type), which is what a clipboard item holds.
- `clipboard.write([new ClipboardItem({ 'image/png': png })])`: puts the image on the Windows
  clipboard, replacing whatever was there. This is Electron 44's clipboard API, modelled on the
  browser's; Electron 44 removed the older `clipboard.writeImage()`. `write()` returns a promise,
  hence the `await`.

#### Claude Desktop

<!-- code: apps/desktop/src/main/index.ts#start.claudeDesktop -->

[`src/main/index.ts`, lines 439–455](../../apps/desktop/src/main/index.ts#L439-L455)

```ts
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
```

<!-- /code -->

Questions are always answered in the Claude Desktop app, where the person is signed in with their
own Claude account. `ClaudeDesktop` hands them over (see [Claude Desktop](8-claude-desktop.md)). It
knows nothing about Electron: the functions given to it here do the Electron and Windows work,
which is what lets `tests/claudeDesktop.test.ts` replace them with fakes.

- `app.getApplicationNameForProtocol(NEW_CHAT_LINK) !== ''`: asks the OS which app opens
  `claude://` links. Claude Desktop registers itself for them when it's installed; with no app
  registered, Electron returns an empty string, and the panel offers to download it.
- `openLink: (url) => shell.openExternal(url)`: hands the `claude://` link to the OS, which opens
  it in Claude Desktop, the same way it opens a web link in the browser.
- `copyScreenshots`: the helper above; `ClaudeDesktop` reports `missing-screenshot` when it
  returns `false`.
- `autoSend: () => FEATURES.sendInClaude && settings.get().autoSend`: as the comment says,
  pressing send for the user is Windows only (it uses UI Automation); on a Mac the question is
  filled in for the user to send. On Windows it's the user's "Send in Claude automatically"
  setting. A function rather than a value, so each question uses the setting as it is at that
  moment.
- `pasteKeys: FEATURES.pasteKeys`: the paste shortcut as this OS writes it (Ctrl+V, or ⌘V), for
  what's left to do.
- `sendInClaude: async (question, paste) => {`: presses Ctrl+V and Enter in Claude Desktop once it
  shows the question (`sendInClaude()` in `sendInClaude.ts`, see
  [Claude Desktop](8-claude-desktop.md)). The wrapper logs any outcome but `sent` ("Sending in
  Claude Desktop stopped: not-ready", say). As the comment says, that isn't a failure as such:
  the user gets a notification saying what's left to do. But it's worth having in the log if
  someone reports that questions aren't being sent.
- `notify`: the helper above, to say what's left to do in Claude.
- `onError: (error) => log('Handing a question to Claude Desktop failed:', error)`: if copying or
  opening fails, the panel shows a short message; if the sending helper can't run, the user gets
  a notification. Either way the log gets the details.

#### The network, checking for updates and the browser

<!-- code: apps/desktop/src/main/index.ts#start.netFetch,updater,openBrowser -->

[`src/main/index.ts`, lines 456–492](../../apps/desktop/src/main/index.ts#L456-L492)

```ts
// Electron's fetch, so a proxy set in Windows is used.
const netFetch = (url: string | URL, init?: RequestInit) => net.fetch(String(url), init)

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
```

<!-- /code -->

- `netFetch`: Electron's `net.fetch()`, in the shape of the standard `fetch()`. As the comment
  says, Electron's version goes through Chromium's network stack, so a proxy set up in Windows
  (common on company networks) is used, as it is in the browser. Node's own `fetch` would ignore
  it. `String(url)` because `net.fetch()` takes the address as text. Checking for updates, the
  Google sign-in and Gmail all use it.
- `const { updates } = tenant` (the line before `updater`): the tenant's `updates` settings (which
  GitHub repository releases come from), or `undefined`. Without them there's no `updater`, and
  Settings doesn't offer Check for updates. The `desktop-wizard` tenant has none at the moment.
- `new Updater({`: Settings → Check for updates (see
  [`updates.ts`](#srcmainupdatests-checking-for-updates)).
- `currentVersion: app.getVersion()`: this copy's version, from `apps/desktop/package.json`
  (`2.7.0` at the moment; `1.0.0` was the first release).
- `` releasesUrl: `${updates.api}/repos/${updates.repo}/releases?per_page=30` ``: GitHub's API
  address for the repository's releases (the newest 30), such as
  `https://api.github.com/repos/Camby10101/Desktop-Wizard/releases?per_page=30`.
- `` downloads: `${updates.downloads}/${updates.repo}/releases/download/` ``: where the
  repository's release files are, such as
  `https://github.com/Camby10101/Desktop-Wizard/releases/download/`. Nothing from anywhere else is
  downloaded, except from where a renamed repository's releases now are (see
  [`ownDownloads()`](#release-item-isobject-owndownloads-and-releaseof)).
- `publicKey: updates.publicKey`: the release key's public half from `tenant.json`. Only an
  update signed with the key's private half, which stays off GitHub, is ever installed.
- `installer: UPDATE_FILE`: as the comment says, which of the release's files is this OS's:
  Windows' installer, or the Mac app's zip (see
  [`platform.ts`](#srcmainplatformts-windows-and-macos)).
- `saveDownload(join(app.getPath('temp'), ...), name, chunks, UPDATE_KIND)`: the file is saved in a
  folder of its own in the temporary folder (`%TEMP%\Desktop Wizard update` on Windows), and must
  be the kind of file this OS's update is.
- `install: app.isPackaged ? installUpdate : null`: as the comment says, the update installs on
  its own: it waits for this app to quit, replaces it, and starts the new version
  (`installUpdate()` in [`platform.ts`](#srcmainplatformts-windows-and-macos)). A development run
  (`npm run dev`) has no installed copy to replace, so there it's `null` and checking stops once
  the file is downloaded.
- `notify`, `quit: () => app.quit()`: the notification helper above ("Updating to …"), and
  quitting, which goes through `before-quit` and so saves the draft first.
- `onState: (state) => {`: every change goes to the pages on `IPC.updateState`, for the settings
  menu's row. `if (state.status === 'downloaded')`: in a development run, the log says where the
  file was saved, so the whole check can be tried without installing anything.
- `onError: (message, error) => log(message, error)`: why a check failed goes to the problem log;
  the menu shows a short reason.
- `openBrowser`: opens a web address in the default browser (`shell.openExternal()`). The Google
  sign-in opens Google's page with it, and the IPC handlers open Google's apps and Gmail with it.

#### The Google account and Mail

<!-- code: apps/desktop/src/main/index.ts#start.googleStatus,google,mailMemoryPath,mail -->

[`src/main/index.ts`, lines 494–532](../../apps/desktop/src/main/index.ts#L494-L532)

```ts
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
```

<!-- /code -->

As the comment says, the Google account, and its Gmail inbox, which is checked in the background
while someone is signed in. How both work is in [Google sign-in and Mail](3-google.md); this is
where they're given what they need.

- `let googleStatus`: the account's status as last heard, so `onState` can tell when a sign-in has
  just ended (below). It starts as `loading`, like the account's own state.
- `clientId: tenant.google?.clientId ?? ''`, `clientSecret: tenant.google?.clientSecret`: the app's
  OAuth client from `tenant.json`. Without a `google` block, or with an empty ID (as the
  `desktop-wizard` tenant ships, until someone follows [GOOGLE_SETUP.md](../GOOGLE_SETUP.md)), the
  account stays `not-set-up`.
- `endpoints: devOverride?.googleEndpoints`: as the comment says, dev runs only: a test server on
  this PC instead of Google (see
  [`DevOverrideSchema`](#testserverurl-devoverrideschema-and-devoverride)). In an installed copy
  `devOverride` is always `null`, so it talks only to Google.
- `store: new SecretStore(join(userData, 'google.bin'), safeStorageEncryptor)`: where the refresh
  token is kept, encrypted (see [`safeStorageEncryptor`](#safestorageencryptor) below). As the
  comment says, it never leaves the main process. The comment says "this Windows user (DPAPI)":
  on a Mac, `safeStorage` keeps its key in the Keychain instead.
- `fetch: netFetch`: Google through the proxy, like everything else.
- `listen: () => listenForRedirect()`: a fresh loopback listener for each sign-in, on a port the
  system picks.
- `onState: (state) => {`: every change of the account goes to the pages on `IPC.googleState`, and
  to `mail.accountChanged(state)`, which starts or stops checking the inbox. `mail` is only
  declared a few lines down, which is fine: the callback only runs once `init()` (below) has read
  the saved sign-in, by which time it exists.
- `if (googleStatus === 'signing-in' && state.status !== 'signing-in') bubble.expand()`: as the
  comment says, signing in took the user to their browser, so once it's over (signed in, failed or
  cancelled) the panel comes back to show how it went.
- `onError: (message, error) => log(message, error)`: problems go to the log. `GoogleAccount`
  never passes it a token.
- `mailMemoryPath`: `mail.json` in the data folder, which holds only when the Mail page was last
  looked at. No email is ever written to disk.
- `memory: { load: ..., save: ... }`: as the comment says, reading and writing that one value.
  `readJsonFile(mailMemoryPath, MailMemorySchema)` checks the file; a missing or damaged one counts
  as empty (`{}`), and `Mail` then starts afresh. `writeJsonFile()` saves it safely, and
  `void (await ...)` turns the `true` or `false` it returns into nothing, as `save()` should.
- `onFeed: (feed) => broadcast(IPC.mailFeed, feed)`: every change of the inbox goes to the pages.
- `onNews: () => bubble.react('scroll')`: as the comment says, when a new email comes in, she hops
  up holding a scroll.
- `void google.init()`: as the comment says, reads the saved sign-in, if there is one; checking the
  inbox starts from there (through `onState`). It isn't awaited, so nothing here waits, as the
  comment in [The two windows](#the-two-windows) requires.

#### IPC, the tray and display changes

<!-- code: apps/desktop/src/main/index.ts#start.onDisplayChange -->

[`src/main/index.ts`, lines 588–592](../../apps/desktop/src/main/index.ts#L588-L592)

```ts
const onDisplayChange = () => {
  // The screen saver's windows no longer fit the screens: it ends, and she comes back.
  screenSaver.stop()
  bubble.displayChanged()
}
```

<!-- /code -->

Everything else in this part of `start()` is plain statements:

- `registerIpc({`: connects the pages' requests to the services (see
  [`registerIpc()`](#registeripc)). It's given both windows (only they may call in), every
  service, `openBrowser`, the Google account and `mail`, and `updater`, which is `null` without
  `updates`.
- `fullScreen`: hiding from full-screen apps, or `null` where it can't (not Windows).
- `uninstall: () => uninstallApp(PRODUCT_NAME, existsSync, ...)`: Settings → Uninstall, done the
  way this OS does it (see [`platform.ts`](#srcmainplatformts-windows-and-macos)): on Windows, the
  uninstaller next to the `.exe`, which is named after the product (`PRODUCT_NAME`); on a Mac, the
  app moved to the Bin. `existsSync` checks the uninstaller is there; failures go to the log.
- `actions: createActionHandlers({`: the commands behind the Screenshot, Screen saver and Close
  icons (`actions.ts`). It's given the controller, which Screenshot hides the windows with and
  Close says goodbye with.
- `startScreenSaver: () => screenSaver.start()`: what the screen saver icon starts (see
  [The screen saver](#the-screen-saver)).
- `castSpell`: the Spells menu's spells (see
  [Her clones, and casting spells](#her-clones-and-casting-spells)).
- `screenSaver`: the screen saver itself, which `registerIpc()` tells when one of its pages says
  the user is back (`wakeFrom()`).
- `pointerOverBubble: () => ...`: whether her window is showing and the mouse pointer is inside it
  (`isInside()` from `src/shared/geometry.ts`). Her page asks, as it isn't always told when the
  pointer leaves.
- `getState: () => ({`: builds the snapshot a page asks for when it first loads: the bubble's mode
  and corner, the character's pose (`bubble.currentPose`) and size (`bubble.size`), the draft, the
  settings, the branding (`brandingOf(tenant)`) and the app version (`app.getVersion()`, from
  `package.json`). After that the page keeps up through the broadcasts above.
- `tray = createTray({`: adds the icon in the notification area. `onOpen` opens the panel (see
  [`createTray()`](#createtray)).
- `onQuit: () => {`: as the comment says, the tray's Quit does as the Close icon does: she vanishes
  into white motes where she stands (`bubble.farewell()`), and once she's gone the app quits.
  First, `screenSaver.dispose()` closes the screen saver's windows at once, if it's on, so they
  don't sit over the screens while she says goodbye.
- `screen.on('display-added', onDisplayChange)`: the same handler also runs for
  `display-removed` and `display-metrics-changed` (a resolution, scaling or taskbar change). As
  its comment says, the screen saver's windows no longer fit the screens, so it ends
  (`screenSaver.stop()`, which does nothing if it isn't on), and she comes back once it has faded.
  Then `BubbleController.displayChanged()` stands the character back on the taskbar near its
  corner, or on the main display if its own display was unplugged.

#### Quitting

<!-- code: apps/desktop/src/main/index.ts#start.shuttingDown -->

[`src/main/index.ts`, lines 597–598](../../apps/desktop/src/main/index.ts#L597-L598)

```ts
// Save the text box before quitting. before-quit fires again after the second app.quit().
let shuttingDown = false
```

<!-- /code -->

The `app.on('before-quit', (event) => {` handler that follows makes sure the draft reaches the
disk before the app closes. `before-quit` fires when something calls `app.quit()`: the tray's
Quit or the Close icon, once she has vanished (just under a second), or an update or Uninstall,
straight away. It doesn't fire when Windows shuts down or logs off, which is what the
`session-end` handler at the end is for.

- `if (shuttingDown) return`: the handler ends by calling `app.quit()` again, which fires
  `before-quit` a second time. This flag lets that second one through.
- `event.preventDefault()`: cancels this first quit, to make time for the steps below.
- `bubble.dispose()`, `clones.stop()`, `vision.stop()`, `effects.stop()`, `familiar.stop()`,
  `screenSaver.dispose()`: stops the bubble's animation timers, and closes the clones' window if
  the clones are about, the vision's if she's having one, a spell's effects if they're showing,
  her cat's if it's there and the screen saver's windows if it's on. `fullScreen?.dispose()` and
  `shellProbe?.dispose()` stop watching for full-screen apps and looking at Windows' shell. The
  loop over `stopKeepingOnTop` ends the windows' on-top checks.
- `google.cancelSignIn()`: stops waiting for a sign-in in the browser, if one is under way, which
  closes its loopback listener. `mail.dispose()` stops checking the inbox.
- `tray?.destroy()`: removes the tray icon now. Otherwise it can linger in the tray until the
  mouse passes over it.
- `Promise.race([notes.flush(), timeout])`: waits for the draft to be written, or
  `SHUTDOWN_TIMEOUT_MS` (2 seconds), whichever comes first, so a stuck disk can't stop the app
  from closing. `.finally(() => app.quit())` then quits for real.
- `panelWindow.on('session-end', () => notes.flushSync())`: when Windows logs off or shuts down,
  it doesn't wait for asynchronous work, so `session-end` (a Windows-only window event) saves the
  draft with a blocking write instead.

Finally, `await windowsReady` waits until both pages have painted, and `bubble.start()` stands the
character on the taskbar in its corner and shows it. Waiting avoids showing a window before its
page has drawn anything. `fullScreen?.set(...)` then starts watching for full-screen apps, if
Hide in full-screen apps is on. Then, as the comment says,
`bubbleWindow.webContents.send(IPC.bubbleArrive)` tells the bubble's page that her window is
showing, and the page plays her forming out of white motes (`BubbleView`, see
[The pages](6-renderer-pages.md)), so she appears rather than just being there, and none of it is
lost before the window shows.

<!-- code: apps/desktop/src/main/index.ts#start.stopWatchingFront -->

[`src/main/index.ts`, lines 626–640](../../apps/desktop/src/main/index.ts#L626-L640)

```ts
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
```

<!-- /code -->

Then, for its first ten minutes, the app makes sure the bubble isn't stuck behind other apps'
windows (`bubble/frontCheck.ts`, see [The bubble](4-bubble.md)). Started by Windows at sign-in,
after other apps, the bubble could end up behind them even though its window was always on top.
As the comment says, the check uses Windows' own shell, so on a Mac it's a function that does
nothing (`() => {}`).

- `isResting: () => bubble.currentMode === 'collapsed'`: only a character standing on the taskbar
  (or strolling along it, which is still `collapsed`) is checked; while the panel is open, or the
  character is being dragged or falling, the user can see it.
- `getNativeWindowHandle().readBigUInt64LE(0).toString()`: the bubble window's Windows handle
  (`HWND`), which the check gives Windows to ask about that window. Electron hands it over as the
  bytes of a 64-bit number.
- `process.pid`: this app's process, so another of its own windows (the open panel) at the
  bubble's centre doesn't count as covering it.
- `bringToFront(bubbleWindow, reshow)`: what the check does when the bubble isn't in front
  (`bubble/windows.ts`).
- `app.once('before-quit', stopWatchingFront)`: no checks after quitting has begun.

### `safeStorageEncryptor`

<!-- code: apps/desktop/src/main/index.ts#safeStorageEncryptor -->

[`src/main/index.ts`, lines 644–649](../../apps/desktop/src/main/index.ts#L644-L649)

```ts
/** Windows DPAPI through Electron: only this Windows user can decrypt what it encrypts. */
const safeStorageEncryptor: Encryptor = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (text) => safeStorage.encryptString(text),
  decrypt: (data) => safeStorage.decryptString(data),
}
```

<!-- /code -->

The encryption `SecretStore` uses for the saved Google sign-in. `SecretStore` only knows the small
`Encryptor` interface (so the tests can give it a fake); this object fills it in with Electron's
`safeStorage`.

- `safeStorage`: Electron's API for encrypting strings with the operating system's own
  protection. On Windows that's _DPAPI_, which ties the encrypted data to the signed-in Windows
  user, so another user of the same PC can't decrypt it. (On a Mac, which the comment doesn't
  mention, the key is kept in the user's Keychain.)
- `isAvailable`: `safeStorage` only works once the app is ready. Nothing calls these methods
  before then: the `SecretStore` is created inside `start()`, and first used by `google.init()`.

### `readDevOverride()`

<!-- code: apps/desktop/src/main/index.ts#readDevOverride -->

[`src/main/index.ts`, lines 651–659](../../apps/desktop/src/main/index.ts#L651-L659)

```ts
/**
 * Dev runs only: settings from a JSON file named by DESKTOP_ASSIST_DEV_CONFIG (see
 * DevOverrideSchema), e.g. a Google client of the developer's own, or a test server.
 */
async function readDevOverride(): Promise<DevOverride | null> {
  const path = !app.isPackaged ? process.env['DESKTOP_ASSIST_DEV_CONFIG'] : undefined
  if (!path) return null
  return DevOverrideSchema.parse(JSON.parse(await readFile(path, 'utf8')))
}
```

<!-- /code -->

As its comment says, dev runs only: settings from a JSON file named by the
`DESKTOP_ASSIST_DEV_CONFIG` environment variable, for example a Google client of the developer's
own, or a test server in place of Google, without editing `tenant.json`.

- `!app.isPackaged ? process.env['DESKTOP_ASSIST_DEV_CONFIG'] : undefined`: an installed copy never
  reads the variable, so nobody can point a user's copy at another server by setting it.
- `return null`: no file, so nothing is overridden.
- `DevOverrideSchema.parse(JSON.parse(await readFile(path, 'utf8')))`: the file is checked against
  [`DevOverrideSchema`](#testserverurl-devoverrideschema-and-devoverride), in which every field is
  optional. A file that isn't JSON, or doesn't fit, throws, and the app shows the error instead of
  starting.

### `withDevOverride()`

<!-- code: apps/desktop/src/main/index.ts#withDevOverride -->

[`src/main/index.ts`, lines 661–672](../../apps/desktop/src/main/index.ts#L661-L672)

```ts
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
```

<!-- /code -->

As its comment says, `tenant.json` with a dev run's overrides.

- `if (!override) return tenant`: no override file, so the tenant is used as it is.
- `override.startPage ?? tenant.startPage`: the override's choice if it has one, otherwise the
  tenant's.
- `override.google ? { clientId: '', ...tenant.google, ...override.google } : tenant.google`: `...`
  copies an object's properties, and later ones win, so the override's fields replace the
  tenant's. `clientId: ''` comes first so the result always has a client ID, even when the tenant
  has no `google` block and the override gives only a secret. The merge only happens when the
  override has a `google`.
- `override.updates ? { ...tenant.updates, ...override.updates } : tenant.updates`: the same for
  Check for updates, so a dev run can point it at a test server.
- `TenantSchema.parse({`: the result is checked again as a whole tenant, so an override can't
  produce an invalid config, and the defaults (GitHub's addresses for `updates`) are filled in.
- `googleEndpoints` isn't part of the tenant: `start()` hands it straight to `GoogleAccount`.

### `toArea` and `electronDisplays`

<!-- code: apps/desktop/src/main/index.ts#toArea,electronDisplays -->

[`src/main/index.ts`, lines 674–689](../../apps/desktop/src/main/index.ts#L674-L689)

```ts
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
```

<!-- /code -->

The adapter between Electron's `screen` module and the `Displays` interface `BubbleController`
uses (see [The bubble](4-bubble.md)). Keeping Electron behind this small interface is what lets
`tests/bubbleController.test.ts` run the controller with two fake displays.

- `toArea`: keeps only what the controller needs from a display: its ID, its bounds (the whole
  screen) and its work area (the screen minus the taskbar).
- `DIPs`: device-independent pixels. On a display scaled to 150%, one DIP is 1.5 physical pixels.
  Electron's window positions and display sizes are all in DIPs, so the controller never has to
  think about scaling.
- `screen.getAllDisplays().find((d) => d.id === id)`: the connected display with that ID.
  `return display && toArea(display)`: if no display has that ID any more (it was unplugged),
  this returns `undefined` rather than throwing.
- `Math.round(point.x)`: the bubble's position can be fractional while it animates, but this
  Electron call takes whole numbers.
- `screen.getCursorScreenPoint()`: where the mouse pointer is, used while dragging the bubble.

These are defined at module level, before the app is ready, but `screen` is only touched when a
method is called, which happens after `start()` has begun. `Performances` uses the same adapter.

### `fail()`

<!-- code: apps/desktop/src/main/index.ts#fail -->

[`src/main/index.ts`, lines 691–695](../../apps/desktop/src/main/index.ts#L691-L695)

```ts
function fail(error: unknown): void {
  console.error(error)
  dialog.showErrorBox('Desktop Wizard could not start', String(error))
  app.exit(1)
}
```

<!-- /code -->

Shows a plain error box and exits. It's the `.catch()` of `app.whenReady().then(start)`, so it
runs for any error during startup: an invalid `tenant.json`, an unreadable dev override file or
preferences file, and so on. Errors after `start()` has finished don't come here.

- `dialog.showErrorBox(...)`: a simple, blocking message box. Unlike most dialogs, Electron allows
  it before the app is ready.
- `app.exit(1)`: quits immediately with exit code 1, closing any windows already created and
  without firing `before-quit`. There's nothing to save yet, and an app that half-started would
  otherwise keep running with nothing on screen.

## `src/main/log.ts`: the problem log

A small log of problems, written to `%APPDATA%\Desktop Wizard\logs\desktop-wizard.log` (in a dev
run, the `Desktop Wizard (Dev)` folder) and printed to the terminal as well. An installed copy has
no terminal, so without this file there would be no way to see why something failed on a user's
computer, for example why Google refused their sign-in or Gmail an inbox check. `start()` in
`index.ts` creates the one log and gives it to the error callbacks of `NotesStore`,
`ClaudeDesktop`, `GoogleAccount`, `Mail` and `Updater`, the uninstaller, the bubble controller's
notes and the watch that keeps her in front. The module-level code writes one line to the same
file, through a `createLog()` of its own, when it refuses a debugging switch. It's never given
tokens, only errors and short messages.

### `MAX_LOG_BYTES` and `Log`

<!-- code: apps/desktop/src/main/log.ts#MAX_LOG_BYTES,Log -->

[`src/main/log.ts`, lines 4–7](../../apps/desktop/src/main/log.ts#L4-L7)

```ts
/** When the log passes this size it's moved to `<name>.old` and a new one is started. */
const MAX_LOG_BYTES = 1_000_000

export type Log = (message: string, detail?: unknown) => void
```

<!-- /code -->

- `MAX_LOG_BYTES = 1_000_000`: about 1 MB. Past that, the file is renamed to
  `desktop-wizard.log.old` (replacing any older one) and a new log is started, so the two files
  together stay around 2 MB at most.
- `type Log = (message: string, detail?: unknown) => void`: the type of a function. Callers pass a
  short message and, optionally, the thing that went wrong (usually an error).

### `createLog()`

<!-- code: apps/desktop/src/main/log.ts#createLog -->

[`src/main/log.ts`, lines 9–25](../../apps/desktop/src/main/log.ts#L9-L25)

```ts
/**
 * A small log file for problems (and the terminal, in dev runs), so an installed copy, which has
 * no terminal, can still be diagnosed. Never pass it tokens: only errors and summaries.
 */
export function createLog(path: string): Log {
  return (message, detail) => {
    const line = `${new Date().toISOString()} ${message}${detail === undefined ? '' : ` ${describe(detail)}`}`
    console.error(line)
    try {
      mkdirSync(dirname(path), { recursive: true })
      if (sizeOf(path) > MAX_LOG_BYTES) renameSync(path, `${path}.old`)
      appendFileSync(path, `${line}\n`)
    } catch {
      // Logging must never break the app.
    }
  }
}
```

<!-- /code -->

Returns the logging function for one file. The returned function remembers `path` (a _closure_),
so callers only ever pass the message and detail.

- `new Date().toISOString()`: each line starts with the time, in UTC (for example
  `2026-10-08T09:15:00.000Z`), then the message, then the detail as described by
  [`describe()`](#describe).
- `console.error(line)`: the same line in the terminal, for dev runs.
- `mkdirSync(dirname(path), { recursive: true })`: creates the `logs` folder if it isn't there.
  The file calls are synchronous (the `...Sync` versions), which keeps this simple; the log is
  only written when something goes wrong, so the short pause doesn't matter.
- `if (sizeOf(path) > MAX_LOG_BYTES) renameSync(path, ...)`: checked before every line. Renaming
  onto an existing `.old` file replaces it.
- `catch`: as the comment says, logging must never break the app. If the disk is full or the file
  is locked, that line is simply lost (it was still printed to the terminal).

### `sizeOf()`

<!-- code: apps/desktop/src/main/log.ts#sizeOf -->

[`src/main/log.ts`, lines 27–33](../../apps/desktop/src/main/log.ts#L27-L33)

```ts
function sizeOf(path: string): number {
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}
```

<!-- /code -->

The log file's size in bytes. `statSync` throws if the file doesn't exist yet, which counts as 0.

### `describe()`

<!-- code: apps/desktop/src/main/log.ts#describe -->

[`src/main/log.ts`, lines 35–63](../../apps/desktop/src/main/log.ts#L35-L63)

```ts
/** An error with the details that matter (status, request ID, response body, cause), or JSON. */
export function describe(detail: unknown): string {
  if (detail instanceof Error) {
    const extra = detail as Error & {
      status?: unknown
      statusCode?: unknown
      requestID?: unknown
      requestId?: unknown
      body?: unknown
      error?: unknown
    }
    const fields = {
      status: extra.status ?? extra.statusCode,
      requestId: extra.requestID ?? extra.requestId,
      // What the server said: some errors keep it in `body`, others in `error`.
      body: extra.body ?? extra.error,
    }
    const known = Object.entries(fields).filter(([, value]) => value != null)
    const parts = [`${detail.name}: ${detail.message}`]
    if (known.length) parts.push(JSON.stringify(Object.fromEntries(known)))
    if (detail.cause !== undefined) parts.push(`(cause: ${describe(detail.cause)})`)
    return parts.join(' ')
  }
  try {
    return JSON.stringify(detail)
  } catch {
    return String(detail)
  }
}
```

<!-- /code -->

Turns the `detail` into one line of text. Errors need special handling: `JSON.stringify` of an
`Error` gives `{}`, because its message and name aren't the kind of property JSON includes.

- `detail as Error & {`: tells TypeScript the error may also have these extra fields, so they can
  be read. `&` combines two types.
- `extra.status ?? extra.statusCode`, `extra.requestID ?? extra.requestId`: libraries name these
  differently, so whichever exists is taken. In this app it's mostly `GmailError` (in
  `Mail.ts`) that has a `status`, the HTTP status Gmail answered with; nothing in it sets a
  request ID at the moment, but an error from a library might.
- `body: extra.body ?? extra.error`: as the comment says, what the server said, which some errors
  keep in `body` and others in `error`, so either is logged.
- `value != null`: `!=` (rather than `!==`) is false for both `null` and `undefined`, so fields
  the error doesn't have are left out.
- `JSON.stringify(Object.fromEntries(known))`: the fields found, as JSON, for example
  `{"status":403}` for a `GmailError`.
- `describe(detail.cause)`: an error can carry the error that caused it in `cause`. When Google
  or Gmail can't be reached, `GoogleUnavailableError` wraps the network's own error this way, so
  the cause is described too (and its cause, and so on, since `describe()` calls itself).
- `return JSON.stringify(detail)`: anything that isn't an error is written as JSON.
  `JSON.stringify` throws for some values (an object that refers to itself, for example), and
  `String(detail)` is used instead.

## `src/main/ipc.ts`: handling requests from the pages

_IPC_ (inter-process communication) is how the pages, which run in separate renderer processes,
ask the main process to do things. The preload script gives each page `window.assist`, whose
functions send messages on named channels (listed in `src/shared/ipc.ts`; see
[Shared code and the preload bridge](1-shared-and-preload.md)). This file registers the main
process's answer to nearly every channel; the one exception is a trick's page saying it's ready,
which `start()` answers itself.

Two rules apply to every request: it must come from one of the app's own two windows, and its
argument must pass a _zod schema_. (The one exception is the screen saver's "the user is back",
which comes from its own windows and carries nothing; see `registerIpc()`.) zod is a validation
library: a schema describes the shape a value must have (a string of at most so many characters,
one of three words, and so on), and `schema.parse(value)` returns the value if it matches or
throws if it doesn't. The pages are trusted code, but checking at this boundary means a bug or an
injected script in a page can't send the main process something unexpected.

Nearly every channel is always answered. The one exception is Check for updates, whose channels
have handlers only when the tenant has `updates`.

### `IpcContext`

<!-- code: apps/desktop/src/main/ipc.ts#IpcContext -->

[`src/main/ipc.ts`, lines 27–56](../../apps/desktop/src/main/ipc.ts#L27-L56)

```ts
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
```

<!-- /code -->

Everything the handlers need, passed in by `start()` in `index.ts`. The main process's services
are created there, so this file only needs their types, not how to build them.

- `windows: BrowserWindow[]`: the bubble and panel windows; requests from any other page are
  refused (the clones', the vision's and the spells' windows included: their pages never call in).
  The screen saver's pages only ever say the user is back, which goes to `screenSaver` instead.
- `controller`, `notes`, `screenshots`, `settings`: the bubble controller, the draft, the
  screenshots and the preferences.
- `claudeDesktop: ClaudeDesktop`: as the comment says, hands questions to Claude Desktop, which is
  where every question goes (see [Claude Desktop](8-claude-desktop.md)).
- `openBrowser(url)`: as the comment says, opens a link in the default browser. Google's apps and
  Gmail are opened with it.
- `google: GoogleAccount`, `mail: Mail`: the Google account and the Gmail inbox (see
  [Google sign-in and Mail](3-google.md)). As the comment says, the account is used for Mail, and
  so that Google's apps open in it.
- `updater: Updater | null`: as the comment says, Check for updates, or `null` without `updates`.
- `castSpell(spell: Spell): void`: as the comment says, the Spells menu: casts one of her spells
  (`castSpell` in `start()`).
- `screenSaver: { wakeFrom(senderId: number): void }`: as the comment says, the screen saver,
  which its own windows' pages wake; they aren't among `windows`. Only the one method is needed,
  so that's all the type asks for (`ScreenSaver` in `src/main/screenSaver.ts` has it).
- `uninstall(): UninstallResult | Promise<UninstallResult>`: Settings → Uninstall, ready-wired in
  `start()`. Windows' answers at once; a Mac's waits for the app to reach the Bin, hence the
  promise.
- `fullScreen: { set(on: boolean): void } | null`: as the comment says, stepping out of the way of
  full-screen apps, or `null` where that can't be done (anywhere but Windows).
- `pointerOverBubble(): boolean`: as the comment says, whether the mouse pointer is over her
  window, while it's showing.
- `getState(): AppState`: builds the full snapshot a page asks for when it first loads (defined
  in `start()`).

### `NoArgs`, `FilePath`, `GmailId` and `ExternalUrl`

<!-- code: apps/desktop/src/main/ipc.ts#NoArgs,FilePath,GmailId,ExternalUrl -->

[`src/main/ipc.ts`, lines 58–73](../../apps/desktop/src/main/ipc.ts#L58-L73)

```ts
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
```

<!-- /code -->

Schemas used by several channels.

- `z.undefined()`: for channels that take no argument. `ipcRenderer.invoke(channel)` with no
  argument arrives as `undefined`; anything else is rejected.
- `FilePath`: only checks for a sensible string. The real check, that the file is inside the
  screenshots folder, is done by `ScreenshotService` (`owns()`).
- `GmailId`: as the comment says, Gmail's ID for an email or a conversation: 1 to 64 letters,
  digits, `_` or `-`. Gmail's IDs are usually 16 hex digits, so this is generous, but it
  keeps anything that could change the meaning of an address (`/`, `?`, `#`, `.`) out of the
  addresses `Mail` builds from it.
- `.refine(...)`: adds a custom check to a schema. Here, as the comment says, the string must parse
  as a URL and use `http:`, `https:` (opened in the browser) or `mailto:` (opened in the email
  app), so a page can't open a local file (`file:`), run script (`javascript:`) or launch another
  program through its own URL scheme. `new URL()` throws for text that isn't a URL, hence the
  `try`/`catch`.

### `registerIpc()`

<!-- code: apps/desktop/src/main/ipc.ts#registerIpc -->

[`src/main/ipc.ts`, lines 75–267](../../apps/desktop/src/main/ipc.ts#L75-L267)

```ts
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
```

<!-- /code -->

Registers a handler for every channel the app uses, once, at startup. The first part sets up a
sender check and two helpers; the rest is one line (or a few) per channel, grouped by area.
Claude Desktop's channels and Check for updates' are registered by two inner functions,
`registerClaudeDesktop()` and `registerUpdates()`.

**The sender check and the two helpers**

- `trusted`: whether a message came from one of the app's two windows. `event.sender` is the
  _WebContents_ (Electron's object for the page inside a window) that sent it, and each one has a
  unique `id`. The windows already refuse to open other pages or navigate away
  (`bubble/windows.ts`), so this is a second line of defence.
- `function handle<S extends z.ZodType, R>(`: for request-and-reply channels, which the page
  calls with `ipcRenderer.invoke()` and gets a promise back. `S` and `R` are _type parameters_:
  `S` is the schema's type and `R` the result's, so each call is type-checked against its schema.
- `z.output<S>`: the TypeScript type a schema produces, so `run` receives a correctly typed
  argument.
- `throw new Error(...)`, `schema.parse(raw)`: when a handler throws (an untrusted sender, or an
  argument that fails the schema), Electron rejects the page's promise with the error message.
- `function on<S extends z.ZodType>(`: for one-way messages, which the page sends with
  `ipcRenderer.send()` and gets nothing back. These are the frequent ones (clicks, every
  keystroke, the pointer moving). With no reply to carry an error, a bad message is simply
  dropped (`safeParse` checks without throwing).

**The bubble and the windows**

- `handle(IPC.getState, ...)`: the snapshot each page loads at startup.
- `ipcMain.on(IPC.screensaverWake, ...)`: as the comment says, from the screen saver's pages, which
  aren't among `windows`, so it's registered straight on `ipcMain` rather than through `on()`,
  whose `trusted` check would drop it. Instead `ctx.screenSaver.wakeFrom(event.sender.id)` hands
  over the sender's id, and the screen saver listens only to its own windows' pages. It carries no
  argument, so there's nothing to check, and the worst another page could do is end the screen
  saver.
- `IPC.bubbleClick`, `IPC.bubbleDragStart`, `IPC.bubbleDragEnd`, `IPC.collapse`: forwarded to the
  matching `BubbleController` methods.
- `z.number().finite().optional()`: the bubble click's press time, a real number (not `NaN` or
  infinity), or nothing.
- `IPC.bubbleDragHold` → `dragHeld()`: while she's carried, her page says every so often that the
  mouse button is still down. If that stops (a release the page never heard about, say), the
  controller lets her go rather than leave her stuck to the pointer.
- `IPC.bubblePet` → `pet()`: she was double-clicked, so she gets hearts and a happy wiggle.
- `handle(IPC.bubblePointerInside, ...)`: whether the pointer is over her window now
  (`ctx.pointerOverBubble()`). Her page uses it to check her glow, as it isn't always told when
  the pointer leaves.
- `setIgnoreMouseEvents(!interactive, { forward: true })`: click-through for the panel. While the
  pointer is over a see-through area, the page asks for mouse input to be ignored, so clicks go to
  the window underneath; `forward: true` keeps sending pointer movement to the page so it can
  tell when the pointer comes back over real UI. `BrowserWindow.fromWebContents()` finds the
  window that sent the message.

**Actions, links and the clipboard**

- `z.enum(COMMAND_ACTION_IDS)`: only the `command` actions (Screenshot, Screen saver and Close)
  are accepted. `ctx.actions[id]()` runs the matching handler from `actions.ts` and returns its
  result, which the panel shows as a toast. The other icons (Ask Claude, Apps, Mail, Settings and
  Spells) are `popover` actions that never leave the page; what's in them has channels of its own
  (below).
- `handle(IPC.appUninstall, NoArgs, () => ctx.uninstall())`: Settings → Uninstall. On success the
  app is already quitting.
- `shell.openExternal(url)`: opens a link from the panel in the default browser, after
  `ExternalUrl` has checked it (an email link opens the email app instead). The pages use it for
  Claude Desktop's download page and for "More Google apps".
- `z.string().max(1_000_000)`: text to copy, capped at a million characters (`_` is just a digit
  separator). `clipboard.writeText` puts it on the clipboard. The bridge offers it as
  `assist.copyText()`, though no page calls it at the moment.

**The draft**

- `on(IPC.notesSetText, ...)`: sent on every keystroke, so it's one-way. The length cap matches
  what `NotesStore` keeps (`MAX_NOTE_LENGTH`).
- `IPC.notesAttachLatest`: attaches the newest screenshot in the folder that isn't attached yet
  (`ctx.notes.isAttached` tells `latest()` which to pass over), so each click goes one screenshot
  further back. With nothing left it answers `no-more` if some are attached (every screenshot
  is), or `no-screenshots` if there are none at all; the page shows either as an error.
- `z.string().min(1).max(64)`: an attachment ID (a UUID, 36 characters).
- `IPC.notesClear`: empties the text box and removes its screenshots (Clear text box in the
  Settings menu). It returns the empty draft, which the panel shows.

**Screenshots and settings**

- `IPC.screenshotThumbnail`, `IPC.screenshotOpen`, `IPC.screenshotsOpenFolder`: a small preview
  for a chip, opening a screenshot in the default image viewer, and opening the folder. The two
  that take a path refuse one outside the screenshots folder.
- `IPC.settingsGet`, `IPC.settingsSetAutoStart`, `IPC.settingsSetAutoSend`: the Settings menu.
  Each returns the full, current settings, so the menu always shows what actually took effect.
  (The menu offers "Send in Claude automatically" only where the app can press send in Claude
  Desktop, which is Windows.)
- `IPC.settingsSetHideInFullScreen`: the Hide in full-screen apps switch. The choice is saved, and
  then `ctx.fullScreen?.set(hide)` starts or stops watching for full-screen apps; `?.` skips that
  where there's no watcher.
- `IPC.settingsSetTheme`, `z.enum(['dark', 'light'])`: the settings menu's Light mode switch.
- `IPC.settingsSetHabits`: the menu's Stand still, No idle animations and No hat switches. The
  schema is an object with any of `standStill`, `noIdles` and `noHat`, each `true` or `false`;
  `.strict()` refuses any other field, so a page can't slip some other preference in.
  `ctx.settings.setHabits()` saves the change and returns the settings as they now are, which
  `ctx.controller.setHabits()` applies to her at once (she stops a walk of her own, say). As the
  comment says, when the hat was switched, `IPC.hatChanged` tells her windows, which redraw her
  with or without it. `window.isDestroyed()` skips a window that's already closed (while the app
  quits, say). Then the page gets the settings back.
- `IPC.settingsSetRobeColor`: the robe colour picker. The schema is the same as the preference's:
  `#` and six hex digits, or `null` for the accent colour again. As the comment says, it's saved
  and her windows are told (`IPC.robeColorChanged`), so she changes as it's picked.
- `IPC.characterSetSize`: the Smaller and Bigger buttons under Size in the settings menu.
  `z.number().refine(...)` accepts only one of `CHARACTER_SIZES` (from `src/shared/geometry.ts`);
  `CHARACTER_SIZES as readonly number[]` lets `includes()` take any number, since on the list's own
  type it would only take one of those exact sizes. `ctx.controller.setScale(scale)` resizes the
  character (or makes her as big as fits her display, if that's smaller), and
  `ctx.settings.setCharacterScale(scale)` saves the size asked for, not the size she may have been
  kept to, so next time she starts at that size again wherever it fits. The answer is her size as
  it now is (a `CharacterSize`).
- `IPC.characterCastSpell`, `z.enum(SPELLS)`: a spell from the Spells menu. Only the names in
  `SPELLS` (`src/shared/spells.ts`) pass, and `ctx.castSpell(spell)` casts it (see
  [Her clones, and casting spells](#her-clones-and-casting-spells)). It answers nothing; the page
  sees what happens through her pose.
- `IPC.settingsSetFavoriteApp`: a star on the apps page. Its schema,
  `z.object({ id: ..., favorite: z.boolean() })`, checks an object field by field, and
  `({ id, favorite })` unpacks it.

**Google's apps**

- `handle(IPC.appsOpen, z.enum(GOOGLE_APP_IDS), ...)`: opens one of Google's apps from the apps
  page. As the comment says, the page sends only the app's ID, and the address is made here, from
  `GOOGLE_APPS` in `src/shared/googleApps.ts`, so the page can't open anything else this way.
  `z.enum()` lets through only IDs on that list, which is why `find(...)!` can promise TypeScript
  that the app is there.
- `googleAppUrl(app, ctx.google.user?.email ?? null)`: the app's address, with the signed-in
  account's email added (`authuser`) so the app opens in that account even when the browser is
  signed in to several. Without a Google sign-in it's the plain address, and the browser uses
  whichever account it has.
- `ctx.controller.collapse()`: as the comment says, the browser is coming to the front, so the
  panel closes to get out of its way.

**The Google account**

- `handle(IPC.googleGet, NoArgs, () => ctx.google.current)`: the account's state (not set up,
  loading, signed out, perhaps with a message, signing in, or signed in and as whom), which the
  panel asks for when it loads.
- `() => void ctx.google.signIn()`: as the comment says, signing in happens in the browser and can
  take minutes. `void` discards the promise, so the page's call returns at once; progress arrives
  as `IPC.googleState` broadcasts.
- `ctx.google.cancelSignIn()`, `ctx.google.signOut()`: stop waiting for the browser, and sign out
  (which also asks Google to revoke the sign-in).
- No handler returns a token: as the comment says, the pages only ever see the state and the
  user's name and email.

**Mail**

- `handle(IPC.mailGet, z.boolean(), (refresh) => ctx.mail.refresh(refresh))`: the inbox. With
  `true` it's checked again first; with `false` only if the last check is more than a few seconds
  old. The preload always sends `true` or `false`.
- `IPC.mailMarkSeen`: the Mail page was looked at, so its emails no longer count as new.
- `z.string().max(500)`: a search, capped.
- `handle(IPC.mailOpen, GmailId, ...)`: one email, by its ID, as plain text (see
  [`Mail.open()`](3-google.md)).
- `IPC.mailOpenInGmail`: opens an email's conversation in Gmail in the browser, by the
  conversation's ID. `ctx.mail.gmailLink(threadId)` builds the address, in the signed-in account;
  it's `null` if nobody is signed in, and the page is told `false`. Otherwise the browser opens,
  the panel closes, and the answer is `true`.

**Claude Desktop and updates**

- `registerClaudeDesktop(ctx.claudeDesktop)`: always, since every question goes to Claude Desktop.
- `if (ctx.updater) registerUpdates(ctx.updater)`: only with `updates`. If a page called one of its
  channels anyway, Electron would reject its promise, because nothing is registered for it.
- `function registerUpdates(...)`, `function registerClaudeDesktop(...)`: declared inside
  `registerIpc()`, so they can use `handle()` and `ctx`. They're called above the lines that
  declare them, which works because JavaScript sets up a block's `function` declarations before
  running it (this is called _hoisting_).

**Check for updates** (`registerUpdates()`)

- `handle(IPC.updatesGet, NoArgs, () => updater.current)`: how the last check went, which the
  panel asks for when it loads.
- `void updater.checkAndInstall()`, `return updater.current`: as the comment says, checking,
  downloading and installing take a while, so the call doesn't wait for them. `checkAndInstall()`
  has already set `checking` before its first `await`, so the answer is `checking` (or, if a check
  was already under way, how that one is going). Progress arrives as `IPC.updateState`
  broadcasts.

**Claude Desktop** (`registerClaudeDesktop()`)

- `IPC.claudeDesktopInstalled`: whether Claude Desktop is installed, which the panel asks each
  time it opens. When it isn't, the panel says so and offers its download page.
- `handle(IPC.claudeDesktopAsk, ...)`: as the comment says, hands the draft to Claude Desktop (see
  [`ClaudeDesktop.ask()`](8-claude-desktop.md)): the text from the box plus the screenshots
  attached to the draft. The length cap is the draft's own; `ask()` applies Claude Desktop's
  lower limit itself and answers `too-long`.
- `if (!result.ok) return result`: a failure (`empty`, `too-long`, `not-installed`,
  `missing-screenshot` or `failed`) goes straight back to the panel, which shows a toast. The
  draft is kept.
- `ctx.controller.collapse()`: on success Claude Desktop comes to the front with the question, so
  the panel closes to get out of its way. `ask()` returns as soon as Claude is opening, so this
  happens straight away; sending the question in Claude carries on in the background.
- `{ ...result, notes: ctx.notes.clear() }`: the outcome (including how many screenshots were
  copied) plus the emptied draft, so the text box clears.

## `src/main/actions.ts`: the action icons' commands

The action icons above the bubble come from a registry in `src/shared/actions.ts`. Each action
is either a `popover` (opens UI inside the panel, handled entirely by the page) or a `command`
(runs in the main process). This file has the main-process side of the three commands:
Screenshot, Screen saver and Close.

### `ActionHandlers` and `createActionHandlers()`

<!-- code: apps/desktop/src/main/actions.ts#ActionHandlers,createActionHandlers -->

[`src/main/actions.ts`, lines 6–37](../../apps/desktop/src/main/actions.ts#L6-L37)

```ts
export type ActionHandlers = Record<CommandActionId, () => Promise<ActionResult>>

/** Main-process handlers for the `command` actions in the registry (src/shared/actions.ts). */
export function createActionHandlers(deps: {
  controller: BubbleController
  screenshots: ScreenshotService
  /** Starts the screen saver (main/screenSaver.ts). */
  startScreenSaver: () => void
  quit: () => void
}): ActionHandlers {
  return {
    async screenshot() {
      try {
        await deps.controller.whileHidden(() => deps.screenshots.capture())
        return { ok: true, message: 'Screenshot saved' }
      } catch (error) {
        console.error('Screenshot failed', error)
        return { ok: false, message: "Couldn't take a screenshot" }
      }
    },
    async screensaver() {
      deps.controller.collapse()
      deps.startScreenSaver()
      return { ok: true }
    },
    async close() {
      // She vanishes into white motes first, then the app quits.
      deps.controller.farewell(deps.quit)
      return { ok: true }
    },
  }
}
```

<!-- /code -->

`createActionHandlers()` returns one async function per command action. `start()` in
`index.ts` creates them, and `registerIpc()` runs one when the page sends
`IPC.invokeAction`. The `{ ok, message }` each returns is shown by the panel as a toast.

- `Record<CommandActionId, () => Promise<ActionResult>>`: `Record<K, V>` is a TypeScript type for
  an object with a `V` under every key in `K`. `CommandActionId` is the list of command actions
  (`'screenshot' | 'screensaver' | 'close'`), so if a new command is added to the registry, this
  file won't compile until it has a handler.
- `startScreenSaver: () => void`: as its comment says, starts the screen saver
  (`ScreenSaver.start()` in `src/main/screenSaver.ts`), passed in so this file needn't know how.
- `deps.controller.whileHidden(() => deps.screenshots.capture())`: hides both windows, waits for
  the system to repaint the area under them, takes the screenshot, then brings the panel back.
  This way the app isn't in its own screenshot.
- `catch (error)`: any failure (including `whileHidden()` refusing because the panel isn't open)
  becomes a friendly message; the details go to the terminal.
- `async screensaver()`: the screen saver icon (a sunset). `deps.controller.collapse()` closes the
  panel first, then `deps.startScreenSaver()` covers the screens; she vanishes as they whiten (the
  screen saver's `onStart`, `BubbleController.sleep()`). It returns at once with nothing to say,
  so there's no toast.
- `async close()`: the Close icon (a power button). As the comment says, she vanishes into white
  motes first, then the app quits: `deps.controller.farewell(deps.quit)` closes the panel, plays
  her `vanish` pose where she stands, and calls `deps.quit` once she's gone, just under a second
  later. The handler returns at once, with nothing to say, so the panel shows no toast. It's
  `async` only so that it fits the type: every handler returns a promise.
- `deps.quit`: `app.quit()`, which goes through the `before-quit` handler in `index.ts`, so the
  draft is saved first.

## `src/main/platform.ts`: Windows and macOS

As the comment at the top says, the main process's side of what differs between Windows and
macOS: which system this is, what works on it, and the few Electron calls that are made
differently. Everything else in the main process is the same on both. What works where is listed
in `src/shared/platform.ts` (`OS_FEATURES`), which the pages read too, so the panel and the main
process always agree. Keeping every difference here means the rest of the code asks
`FEATURES.updates` or calls `installUpdate()` instead of checking the system itself.

### `OS` and `FEATURES`

<!-- code: apps/desktop/src/main/platform.ts#OS,FEATURES -->

[`src/main/platform.ts`, lines 11–19](../../apps/desktop/src/main/platform.ts#L11-L19)

```ts
// The main process's side of what differs between Windows and macOS: the OS this is, what works on
// it (shared/platform.ts), and the few Electron calls that are made differently. Everything else in
// the main process is the same on both.

/** The OS the app is running on. */
export const OS: OsName = osOf(process.platform)

/** What works on it, and what things are called there. */
export const FEATURES: OsFeatures = OS_FEATURES[OS]
```

<!-- /code -->

- `osOf(process.platform)`: Node's name for the system, turned into `'windows'` or `'mac'`. macOS
  is `darwin`; anything else is taken as Windows.
- `OS_FEATURES[OS]`: what works on this system and what things are called there: Settings' name
  for starting at sign-in ("Start with Windows" or "Open at login"), the paste keys, whether she
  can look at the system's shell (her taskbar tricks, peeks and hiding in full-screen apps, Windows
  only for now), whether the app can press send in Claude Desktop (Windows only), and whether
  Check for updates can install an update (both).

### `APP_ID` and `PRODUCT_NAME`

<!-- code: apps/desktop/src/main/platform.ts#APP_ID,PRODUCT_NAME -->

[`src/main/platform.ts`, lines 21–31](../../apps/desktop/src/main/platform.ts#L21-L31)

```ts
/**
 * The app's ID: Windows knows the install by it (and shows it on notifications). The same as
 * electron-builder.cjs's `appId`.
 */
const APP_ID = 'com.desktopwizard.app'

/**
 * The installer's product name (electron-builder.cjs): its data folder, its .exe and its uninstaller
 * are named after it.
 */
export const PRODUCT_NAME = 'Desktop Wizard'
```

<!-- /code -->

Two names that must match `electron-builder.cjs`, as the comments say.

- `APP_ID`: `com.desktopwizard.app`, the `appId` the installer is built with. Windows knows the
  install by it and labels the app's notifications with it, so a mismatch would show notifications
  under the wrong name. Only `setUpApp()` uses it, so it isn't exported.
- `PRODUCT_NAME`: `Desktop Wizard`, the installer's product name. The data folder, the `.exe` and
  the uninstaller are named after it, so the module-level code in `index.ts` uses it for the
  userData folder and the uninstaller is looked for by it.

### `setUpApp()`

<!-- code: apps/desktop/src/main/platform.ts#setUpApp -->

[`src/main/platform.ts`, lines 33–42](../../apps/desktop/src/main/platform.ts#L33-L42)

```ts
/**
 * Sets the app up for its OS before any window opens. On Windows, its ID (for notifications and
 * the taskbar). On a Mac, no Dock icon or ⌘Tab entry: she lives on the screen, as she does on
 * Windows, where her windows are kept off the taskbar (the Mac build also says so in its
 * Info.plist, LSUIElement, so it never shows even as it starts).
 */
export function setUpApp(): void {
  if (OS === 'windows') app.setAppUserModelId(APP_ID)
  else app.dock?.hide()
}
```

<!-- /code -->

Called at the top of `start()`, before any window opens. As the comment says:

- On Windows, `app.setAppUserModelId(APP_ID)` gives the running app its ID, for notifications and
  the taskbar.
- On a Mac, `app.dock?.hide()` removes the Dock icon and the ⌘Tab entry: she lives on the screen,
  as she does on Windows, where her windows are kept off the taskbar. `?.` because `app.dock` only
  exists on a Mac. The Mac build also says so in its `Info.plist` (`LSUIElement`), so the icon
  never shows even while the app starts.

### `overlayOptions()` and `afterOverlayCreated()`

<!-- code: apps/desktop/src/main/platform.ts#overlayOptions,afterOverlayCreated -->

[`src/main/platform.ts`, lines 44–61](../../apps/desktop/src/main/platform.ts#L44-L61)

```ts
/**
 * The window options that make an overlay window (her, the panel, the effects) a tool window on
 * this OS. On Windows, a toolbar window: kept off the taskbar and Alt+Tab. On a Mac, an ordinary
 * window, which afterOverlayCreated() then puts on every Space.
 */
export function overlayOptions(): Partial<BrowserWindowConstructorOptions> {
  return OS === 'windows' ? { type: 'toolbar' } : {}
}

/**
 * Once an overlay window is made: on a Mac, it's shown on every Space (desktop) and over
 * full-screen apps, as an always-on-top window is on Windows, and left out of Mission Control.
 */
export function afterOverlayCreated(win: BrowserWindow): void {
  if (OS !== 'mac') return
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setHiddenInMissionControl(true)
}
```

<!-- /code -->

What makes her windows (her, the panel, the effects) float over everything without showing up as
windows of their own.

- `overlayOptions()`: extra options for `new BrowserWindow(...)`. On Windows, `type: 'toolbar'`
  makes a tool window, which Windows keeps off the taskbar and Alt+Tab. On a Mac, nothing extra.
- `afterOverlayCreated(win)`: on a Mac, once the window is made,
  `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` shows it on every Space
  (desktop) and over full-screen apps, as an always-on-top window is on Windows, and
  `setHiddenInMissionControl(true)` leaves it out of Mission Control. On Windows it does nothing.

### `UPDATE_FILE` and `UPDATE_KIND`

<!-- code: apps/desktop/src/main/platform.ts#UPDATE_FILE,UPDATE_KIND -->

[`src/main/platform.ts`, lines 63–65](../../apps/desktop/src/main/platform.ts#L63-L65)

```ts
/** Which of a release's files is this OS's update, and what kind of file it is when downloaded. */
export const UPDATE_FILE = OS === 'mac' ? MAC_UPDATE : WINDOWS_UPDATE

export const UPDATE_KIND = OS === 'mac' ? /\.zip$/i : /\.exe$/i
```

<!-- /code -->

As the comment says, which of a release's files is this system's update, and what kind of file it
must be once downloaded: the installer (`.exe`) on Windows, a zip of the app on a Mac. `start()`
gives the first to `Updater` and the second to `saveDownload()` (see
[`src/main/updates.ts`](#srcmainupdatests-checking-for-updates)).

### `macBundle` and `runDetached`

<!-- code: apps/desktop/src/main/platform.ts#macBundle,runDetached -->

[`src/main/platform.ts`, lines 67–72](../../apps/desktop/src/main/platform.ts#L67-L72)

```ts
/** The .app a Mac copy runs from, if it can be replaced or moved to the Bin (see appBundleOf). */
const macBundle = () => appBundleOf(app.getPath('exe'))

/** Starts a command on its own, so it carries on once this app has quit. */
const runDetached = (command: string, args: string[]) =>
  spawn(command, args, { detached: true, stdio: 'ignore' }).unref()
```

<!-- /code -->

- `macBundle()`: the `.app` a Mac copy runs from, worked out from the running program's path by
  `appBundleOf()` in `macUpdate.ts`. It's `null` if the copy isn't one that can be replaced or
  moved to the Bin, such as one run straight from its disk image.
- `runDetached(command, args)`: starts a program on its own. `detached: true` lets it outlive this
  app, `stdio: 'ignore'` gives it no connection to this app's output, and `.unref()` means this app
  doesn't wait for it before quitting. Both the Windows installer and the uninstaller need that,
  since they can only do their work once the app has gone.

### `installUpdate()`

<!-- code: apps/desktop/src/main/platform.ts#installUpdate -->

[`src/main/platform.ts`, lines 74–95](../../apps/desktop/src/main/platform.ts#L74-L95)

```ts
/**
 * Installs a downloaded update, already checked against the release key, which carries on once
 * this app quits. On Windows the installer replaces the app and starts it again; on a Mac the
 * zip's app takes the old one's place, and is opened (macUpdate.ts).
 */
export function installUpdate(path: string): void {
  if (OS === 'windows') return runDetached(path, INSTALLER_ARGS)
  installMacUpdate(path, {
    bundle: macBundle(),
    pid: process.pid,
    staging: join(app.getPath('temp'), 'Desktop Wizard update'),
    writable: (folder) => {
      try {
        accessSync(folder, constants.W_OK)
        return true
      } catch {
        return false
      }
    },
    runDetached,
  })
}
```

<!-- /code -->

Installs a downloaded update that `Updater` has already checked against the release key, as the
comment says. `start()` gives it to `Updater` as `install`, in an installed copy only. It carries
on once the app quits, which `Updater` makes it do next.

- On Windows, `runDetached(path, INSTALLER_ARGS)`: the installer, told it's an update (see
  [`INSTALLER_ARGS`](#installer_args)). It waits for the app to close, replaces it and starts it
  again.
- On a Mac, `installMacUpdate(path, {...})` (in `macUpdate.ts`) starts a small shell script on its
  own that unpacks the zip into `staging`, waits for this process (`pid`) to end, puts the new app
  in place of the old one and opens it. `writable` checks the app's folder can be written to
  first: if it can't, or `bundle` is `null`, it throws without changing anything, and `Updater`
  reports that it couldn't start the installer instead of quitting.

### `uninstallApp()`

<!-- code: apps/desktop/src/main/platform.ts#uninstallApp -->

[`src/main/platform.ts`, lines 97–128](../../apps/desktop/src/main/platform.ts#L97-L128)

```ts
/**
 * Settings → Uninstall: on Windows, the uninstaller (next to the .exe); on a Mac, the app to the
 * Bin, as dragging it there does. Either way she stops starting at login, and her data is kept.
 */
export function uninstallApp(
  productName: string,
  exists: (path: string) => boolean,
  quit: () => void,
  onError: (error: unknown) => void,
): UninstallResult | Promise<UninstallResult> {
  const stopStartingAtLogin = () => app.setLoginItemSettings({ openAtLogin: false })
  if (OS === 'mac') {
    return uninstallMac({
      isPackaged: app.isPackaged,
      bundle: macBundle(),
      stopStartingAtLogin,
      trash: (path) => shell.trashItem(path),
      quit,
      onError,
    })
  }
  return uninstall({
    isPackaged: app.isPackaged,
    exePath: app.getPath('exe'),
    productName,
    exists,
    stopStartingWithWindows: stopStartingAtLogin,
    runDetached: (path) => runDetached(path, []),
    quit,
    onError,
  })
}
```

<!-- /code -->

Settings → Uninstall, as the comment says, done each system's way. Either way the app stops
starting at sign-in and the user's data is kept.

- `stopStartingAtLogin`: `app.setLoginItemSettings({ openAtLogin: false })`, so the system isn't
  left trying to start an app that no longer exists.
- On a Mac, [`uninstallMac()`](#srcmainuninstallts-uninstalling) moves the app to the Bin
  (`shell.trashItem`), as dragging it there does, and quits. The user can still put it back.
- On Windows, [`uninstall()`](#uninstall) starts the uninstaller next to the `.exe` and quits.
- `productName`, `exists`, `quit` and `onError` come from `start()`, which passes this function's
  result straight back to the Settings menu.

## `src/main/uninstall.ts`: uninstalling

Settings → **Uninstall Desktop Wizard** removes the app without a trip to the system's own
settings. On Windows, the installer (electron-builder's NSIS installer, see
`electron-builder.cjs`) puts an uninstaller next to the app's `.exe`; `uninstall()` finds it,
starts it, and quits so it can delete the app's files. On a Mac, `uninstallMac()` moves the app to
the Bin and quits. Everything that touches the system is passed in, so `tests/uninstall.test.ts`
(Windows) and `tests/mac.test.ts` check them with fakes. [`uninstallApp()`](#uninstallapp) in
`platform.ts` picks one and fills in what it needs, `start()` in `index.ts` wires it up (see
[IPC, the tray and display changes](#ipc-the-tray-and-display-changes)), and the settings menu
calls it through `IPC.appUninstall`. Below are the Windows parts; `uninstallMac()` follows the
same steps, with the Bin in place of the uninstaller.

### `UninstallDeps` and `uninstallerPath()`

<!-- code: apps/desktop/src/main/uninstall.ts#UninstallDeps,uninstallerPath -->

[`src/main/uninstall.ts`, lines 4–23](../../apps/desktop/src/main/uninstall.ts#L4-L23)

```ts
export interface UninstallDeps {
  /** Only an installed copy has an uninstaller; `npm run dev` doesn't. */
  isPackaged: boolean
  /** The running .exe, which the uninstaller sits next to. */
  exePath: string
  /** The installer's product name: the uninstaller is "Uninstall <productName>.exe". */
  productName: string
  exists(path: string): boolean
  /** Turns "Start with Windows" off, so no startup entry is left pointing at a deleted .exe. */
  stopStartingWithWindows(): void
  /** Starts the uninstaller on its own, so it carries on once this app has quit. */
  runDetached(path: string): void
  quit(): void
  onError?(error: unknown): void
}

/** Where electron-builder's installer puts the uninstaller: next to the app's .exe. */
export function uninstallerPath(exePath: string, productName: string): string {
  return join(dirname(exePath), `Uninstall ${productName}.exe`)
}
```

<!-- /code -->

- `isPackaged`: a dev run has no uninstaller, so there's nothing to do.
- `exePath`: the running `Desktop Wizard.exe`, whose folder holds the uninstaller.
- `stopStartingWithWindows()`: as the comment says, so Windows isn't left with a startup entry
  for an `.exe` that no longer exists.
- `runDetached(path)`: starts the uninstaller as a separate process that keeps running after this
  one quits.
- `uninstallerPath()`: `join(dirname(exePath), ...)`, the `.exe`'s folder plus
  `Uninstall Desktop Wizard.exe`, the name the installer gives it.

### `uninstall()`

<!-- code: apps/desktop/src/main/uninstall.ts#uninstall -->

[`src/main/uninstall.ts`, lines 25–44](../../apps/desktop/src/main/uninstall.ts#L25-L44)

```ts
/**
 * Removes Desktop Wizard from this PC: starts its uninstaller (which shows its own progress and
 * takes the app, its Start menu shortcut and its uninstall entry away), then quits so the files
 * can be deleted. The data folder (%APPDATA%\Desktop Wizard: preferences, the text box, logs) and
 * the screenshots in Pictures are kept, as with any uninstall from Windows Settings.
 */
export function uninstall(deps: UninstallDeps): UninstallResult {
  if (!deps.isPackaged) return { ok: false, reason: 'not-installed' }
  const uninstaller = uninstallerPath(deps.exePath, deps.productName)
  if (!deps.exists(uninstaller)) return { ok: false, reason: 'missing' }
  try {
    deps.stopStartingWithWindows()
    deps.runDetached(uninstaller)
  } catch (error) {
    deps.onError?.(error)
    return { ok: false, reason: 'failed' }
  }
  deps.quit()
  return { ok: true }
}
```

<!-- /code -->

What Settings → Uninstall runs. As the comment says, the uninstaller does the removing, with its
own progress window, and the data folder and the screenshots are kept, as they would be after
uninstalling from Windows Settings.

- `if (!deps.isPackaged) return { ok: false, reason: 'not-installed' }`: the menu item is greyed
  out in a dev run anyway; this is a second guard.
- `if (!deps.exists(uninstaller))`: no uninstaller next to the `.exe` (a copy that wasn't
  installed with the installer, say). The panel suggests Windows Settings → Apps instead.
- `deps.stopStartingWithWindows()`, `deps.runDetached(uninstaller)`: in that order, inside a
  `try`, so a failure to start the uninstaller is logged and reported (`failed`) and the app keeps
  running.
- `deps.quit()`: the app quits (through `before-quit`, which saves the draft), so the uninstaller
  can delete its files. The uninstaller is already running by then.

## `src/main/updates.ts`: checking for updates

Settings → **Check for updates** keeps the app up to date without a trip to an installer. New
versions are published as _releases_ of the tenant's GitHub repository (`updates.repo`): each one
is tagged with its version, such as `v2.0.1`, and has the installer
(`Desktop Wizard-Setup-2.0.1.exe`) attached. One click does the whole job: ask GitHub's API for
the repository's releases and take the highest version (see `newestRelease()`); if it's newer than
this copy (`app.getVersion()`), download its installer, check it's exactly the file GitHub has
(its size and SHA-256) and that it's signed with the _release key_, and run it as an update. The
installer waits for the app to quit, replaces it silently and starts the new version; the app says
so in a notification and quits. On a Mac the release's zip is downloaded instead, and takes the
old app's place (see [`installUpdate()`](#installupdate)). GitHub answers without a sign-in, so
there's no secret in the app. Only a tenant with `updates` has any of this; the `desktop-wizard`
tenant has none.

The signature is what makes an update trustworthy beyond GitHub itself. Each release carries
`<installer>.sig`, made by
[`scripts/release-signing.mjs`](#scriptsrelease-signingmjs-signing-a-release) with the private
half of the release key, which never goes on GitHub. Every copy has the public half
(`updates.publicKey` in `tenant.json`) and refuses an installer it doesn't match. So someone who
gets into the GitHub account can publish a release, but no copy will install it.

Everything outside (the network, the disk, starting the installer, the notification, quitting) is
passed in, so `tests/updates.test.ts` runs it against a fake GitHub. `start()` in `index.ts`
creates it when the tenant has `updates` (see
[The network, checking for updates and the browser](#the-network-checking-for-updates-and-the-browser)),
and the settings menu calls it through `IPC.updatesCheck`.

### `INSTALLER_ARGS`

<!-- code: apps/desktop/src/main/updates.ts#INSTALLER_ARGS -->

[`src/main/updates.ts`, lines 9–14](../../apps/desktop/src/main/updates.ts#L9-L14)

```ts
/**
 * What the installer is told when it runs as an update, as electron-builder's own updater does:
 * `--updated` (it's an update: wait for the running app to close, keep the user's data), `/S`
 * (silently, no window) and `--force-run` (start the app again when it's done).
 */
export const INSTALLER_ARGS = ['--updated', '/S', '--force-run']
```

<!-- /code -->

What the installer is told when it runs as an update. As the comment says, these are what
electron-builder's own updater passes to its NSIS installer, so the installer already knows them:

- `--updated`: this is an update. The installer waits for the running app to close before
  replacing it, and keeps the user's data.
- `/S`: _silent_, NSIS's standard switch: no installer window, no questions.
- `--force-run`: start the app again once it's installed, so the user gets the new version
  straight back.

### `parseVersion()` and `isNewer()`

<!-- code: apps/desktop/src/main/updates.ts#parseVersion,isNewer -->

[`src/main/updates.ts`, lines 22–37](../../apps/desktop/src/main/updates.ts#L22-L37)

```ts
/** A version as numbers: "v1.2.3" is [1, 2, 3]. Null if it isn't one. */
export function parseVersion(value: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(value.trim())
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}

/** Whether `candidate` is a later version than `current`. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate)
  const b = parseVersion(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i]! > b[i]!
  }
  return false
}
```

<!-- /code -->

- `parseVersion(value)`: a version as three numbers, as the comment says. The pattern allows a
  leading `v` (GitHub tags are usually `v1.2.3`) and ignores anything after a `-` or `+` (such as
  `-beta.1`). `[number, number, number]` is a _tuple_: a list of exactly three numbers. Anything
  else is `null`.
- `isNewer(candidate, current)`: compares part by part: major, then minor, then patch. The first
  part that differs decides, so `1.10.0` is newer than `1.9.9` (which comparing them as text would
  get wrong). Equal versions, or one that can't be read, aren't newer, so the app never "updates"
  to something it doesn't understand.
- `a[i]!`: the `!` tells TypeScript the element is there; with `noUncheckedIndexedAccess` on, it
  would otherwise count every element of an array as possibly missing.

### `Release`, `Item`, `isObject`, `ownDownloads()` and `releaseOf()`

<!-- code: apps/desktop/src/main/updates.ts#Release,Item,isObject,ownDownloads,releaseOf -->

[`src/main/updates.ts`, lines 39–110](../../apps/desktop/src/main/updates.ts#L39-L110)

```ts
/** A release with an installer attached. */
export interface Release {
  version: string
  installer: {
    name: string
    url: string
    size: number
    /** The installer's SHA-256 as GitHub worked it out (hex), if it says. */
    sha256: string | null
  }
  /** Where the installer's signature is (`<installer>.sig`, on the same release), if it has one. */
  signature: string | null
}

type Item = Record<string, unknown>

const isObject = (value: unknown): value is Item =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Where a renamed or moved repository's release files are downloaded from, by the release's own
 * page (`html_url`, https://github.com/<owner>/<name>/releases/tag/<tag>) on the same site as
 * `downloads`; null if the page isn't one there. GitHub sends requests for a repository's old name
 * on to its new one, but names the files in its answer by the new name.
 */
export function ownDownloads(htmlUrl: unknown, downloads: string): string | null {
  const site = /^(https?:\/\/[^/]+\/)[^/]+\/[^/]+\/releases\/download\/$/.exec(downloads)?.[1]
  if (!site || typeof htmlUrl !== 'string' || !htmlUrl.startsWith(site)) return null
  const repo = /^([\w.-]+)\/([\w.-]+)\/releases\/tag\//.exec(htmlUrl.slice(site.length))
  return repo ? `${site}${repo[1]}/${repo[2]}/releases/download/` : null
}

/**
 * The release in GitHub's answer for a repository's latest release, if it's a version with this
 * OS's file (`installer`: Windows' `Setup….exe` unless given), downloaded from the repository's own
 * releases:
 * `downloads` (https://github.com/<owner>/<name>/releases/download/), or, if the repository has
 * since been renamed or moved (GitHub answers for it under the old name), wherever the release's
 * own page says it now is (ownDownloads). Its signature is the file of the same name plus `.sig`.
 * The installer only runs if that signature is the release key's, wherever it came from.
 */
export function releaseOf(
  payload: unknown,
  downloads: string,
  installer: RegExp = WINDOWS_UPDATE,
): Release | null {
  if (!isObject(payload) || payload['draft'] === true || payload['prerelease'] === true) return null
  const version = parseVersion(typeof payload['tag_name'] === 'string' ? payload['tag_name'] : '')
  if (!version) return null
  const assets = Array.isArray(payload['assets']) ? payload['assets'].filter(isObject) : []
  const moved = ownDownloads(payload['html_url'], downloads)
  const fromRepo = (a: Item) =>
    typeof a['browser_download_url'] === 'string' &&
    (a['browser_download_url'].startsWith(downloads) ||
      (moved !== null && a['browser_download_url'].startsWith(moved)))
  const asset = assets.find(
    (a) => typeof a['name'] === 'string' && installer.test(a['name']) && fromRepo(a),
  )
  if (!asset) return null
  const digest = typeof asset['digest'] === 'string' ? asset['digest'] : ''
  const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(digest)?.[1]?.toLowerCase() ?? null
  const signature = assets.find((a) => a['name'] === `${asset['name']}.sig` && fromRepo(a))
  return {
    version: version.join('.'),
    installer: {
      name: String(asset['name']),
      url: String(asset['browser_download_url']),
      size: typeof asset['size'] === 'number' ? asset['size'] : 0,
      sha256,
    },
    signature: signature ? String(signature['browser_download_url']) : null,
  }
}
```

<!-- /code -->

`Release` is a release worth installing: its version (`1.0.1`), its installer's name, address,
size and SHA-256, and where its signature is. `Item` is any JSON object, and `isObject` checks a
value is one (not `null` or an array) before its fields are read. `ownDownloads()` copes with a
renamed repository, and `releaseOf()` reads GitHub's answer for a repository's latest release, as
the comment says.

`ownDownloads(htmlUrl, downloads)`: as its comment says, where a renamed or moved repository's
release files are now. The repository was renamed from `Camby10101/Desktop-Assist` to
`Camby10101/Desktop-Wizard` in 2.1.1. Copies built before then still ask GitHub about the old name;
GitHub answers, but names every file in its answer by the new name, so without this the files would
fail the "from the repository's own releases" check below, and those copies could never update.

- `site`: the start of `downloads` (`https://github.com/`), if `downloads` has the usual
  `<owner>/<name>/releases/download/` shape; otherwise `null`.
- `htmlUrl.startsWith(site)`: the release's own page (`html_url` in GitHub's answer) must be on the
  same site. Anything else (not a string, another site) gives `null`.
- `repo`: the owner and name from the page's address (`Camby10101/Desktop-Wizard/releases/tag/…`).
  `[\w.-]+` allows only the letters, digits, `_`, `.` and `-` GitHub names are made of, so nothing
  else can be smuggled into the address built from it.
- `` `${site}${repo[1]}/${repo[2]}/releases/download/` ``: that repository's release files. So the
  files are only ever taken from the repository the release itself belongs to, on GitHub, and the
  signature check still decides whether anything runs.

In `releaseOf()`:

- `payload['draft'] === true || payload['prerelease'] === true`: drafts and pre-releases are never
  installed. GitHub's "latest release" is never one of those anyway, so this is a second guard.
- `parseVersion(... payload['tag_name'] ...)`: the release's tag must be a version.
  `version.join('.')` writes it without the `v`.
- `assets`: the files attached to the release. `/setup.*\.exe$/i` picks the installer by its name
  (electron-builder calls it `<product>-Setup-<version>.exe`); any other files attached to the
  release are ignored.
- `moved = ownDownloads(payload['html_url'], downloads)`: where the release's own repository keeps
  its files, if it has been renamed (`null` if its page can't be read).
- `fromRepo(a)`: the file must come from the repository's own releases
  (`browser_download_url` starts with `downloads`, or with `moved`), so even a strange answer can't
  make the app download something from elsewhere. Both the installer and its signature must pass
  it.
- `/^sha256:([0-9a-f]{64})$/i.exec(digest)`: GitHub works out each attached file's SHA-256 itself
  and gives it as `digest`, written `sha256:` and 64 hex digits. `?.[1]` takes the digits if it
  matched; `?? null` covers a release without a digest (older ones), which is checked by its size
  alone.
- `size: typeof asset['size'] === 'number' ? asset['size'] : 0`: the file's size in bytes, or 0
  when GitHub doesn't say.
- ``a['name'] === `${asset['name']}.sig` ``: the signature is the file named like the installer
  plus `.sig`. GitHub renames uploads the same way (a space becomes a `.`), so the two names still
  match. `signature: null` if there's none; `Updater` then refuses the release.

### `signedText()` and `isSigned()`

<!-- code: apps/desktop/src/main/updates.ts#signedText,isSigned -->

[`src/main/updates.ts`, lines 141–172](../../apps/desktop/src/main/updates.ts#L141-L172)

```ts
/**
 * What a release's signature signs: the version and the installer's SHA-256. Signing the version
 * too means a genuine older installer can't be passed off as a newer release.
 * scripts/release-signing.mjs signs the same text. It still says "desktop-assist", from the app's
 * old name: copies from then check updates against exactly this text.
 */
export function signedText(version: string, sha256: string): string {
  return `desktop-assist-update ${version} sha256:${sha256}`
}

/**
 * Whether `signature` is the release key's signature of `version` and `sha256`. `publicKey` is
 * the key's public half as tenant.json has it: an Ed25519 key, base64 (SPKI).
 */
export function isSigned(
  publicKey: string,
  version: string,
  sha256: string,
  signature: Uint8Array,
): boolean {
  try {
    const key = createPublicKey({
      key: Buffer.from(publicKey, 'base64'),
      format: 'der',
      type: 'spki',
    })
    if (key.asymmetricKeyType !== 'ed25519') return false
    return verify(null, Buffer.from(signedText(version, sha256)), key, signature)
  } catch {
    return false
  }
}
```

<!-- /code -->

How a signature is checked.

- `signedText(version, sha256)`: what's signed, as the comment says: one line with the version
  and the installer's SHA-256, such as `desktop-assist-update 1.0.1 sha256:3f…`. Signing the
  SHA-256 instead of the whole file means the check needs no second pass over a 100 MB download.
  Signing the version too means a genuine older installer (with its own genuine signature) can't
  be attached to a new release to put copies back on an old version.
  `scripts/release-signing.mjs` builds the same text, and a test checks the two agree. As the
  comment says, it still starts `desktop-assist`, from the app's old name: copies of 1.0.0 check
  updates against exactly this text, so it must never change.
- `isSigned(publicKey, version, sha256, signature)`: `createPublicKey` reads the public half from
  `tenant.json`: base64 of the key in the standard _SPKI_ form (`format: 'der'` is that form's
  binary encoding). The key must be an _Ed25519_ key, a modern signature scheme with short keys
  and signatures (32 and 64 bytes). `verify(null, text, key, signature)` is Node's check; the
  `null` is the hash to use, which Ed25519 chooses itself. Anything unreadable (a key that isn't
  one) counts as not signed, so it never throws.

### `Fetch` and `UpdaterDeps`

<!-- code: apps/desktop/src/main/updates.ts#Fetch,UpdaterDeps -->

[`src/main/updates.ts`, lines 174–210](../../apps/desktop/src/main/updates.ts#L174-L210)

```ts
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface UpdaterDeps {
  /** This copy's version (package.json). */
  currentVersion: string
  /**
   * GitHub's API address for the repository's releases, newest first:
   * …/repos/<owner>/<name>/releases?per_page=30 (see newestRelease).
   */
  releasesUrl: string
  /** Where the repository's release files are downloaded from; nothing else is downloaded. */
  downloads: string
  /** Which of a release's files is this OS's: Windows' installer unless given (MAC_UPDATE). */
  installer?: RegExp
  /**
   * The release key's public half (tenant.json `updates.publicKey`). An installer only runs if
   * its release has a signature made with the key's private half, which is kept off GitHub: someone
   * who gets into the GitHub account still can't publish an update.
   */
  publicKey: string
  fetch: Fetch
  /**
   * Saves the installer's chunks as they come in, replacing any earlier download; its path. If
   * the chunks fail (not the release's file), nothing is kept.
   */
  save(name: string, chunks: AsyncIterable<Uint8Array>): Promise<string>
  /**
   * Runs the installer on its own (it carries on once this app has quit) with INSTALLER_ARGS.
   * False in a development run, which has no installed copy to replace: it stops at downloading.
   */
  install: ((path: string) => void) | null
  /** Tells the user the app is about to close for the update. */
  notify(message: { title: string; body: string }): void
  quit(): void
  onState(state: UpdateState): void
  onError?(message: string, error?: unknown): void
}
```

<!-- /code -->

`Fetch` is the shape of the standard `fetch()`; `index.ts` passes Electron's (`netFetch`), so a
proxy set in Windows is used. `UpdaterDeps` is everything `Updater` needs from outside:

- `currentVersion`: this copy's version, from `package.json`.
- `releasesUrl`, `downloads`: as their comments say, GitHub's address for the repository's
  releases, and the only place installers are downloaded from.
- `publicKey`: the release key's public half, as the comment says.
- `save(name, chunks)`: as the comment says, saves the installer as it arrives and returns where
  it is (`saveDownload()` below). `AsyncIterable<Uint8Array>` is a source of chunks of bytes that
  arrive one at a time.
- `install`: starts the installer on its own, with `INSTALLER_ARGS`. As the comment says, it's
  `null` in a development run, which then stops at downloading.
- `notify(message)`, `quit()`: a Windows notification, and quitting the app.
- `onState(state)`: called on every change; `index.ts` broadcasts it to the pages.
- `onError?(message, error?)`: a line for the problem log.

### `Updater`

<!-- code: apps/desktop/src/main/updates.ts#Updater.class -->

[`src/main/updates.ts`, lines 212–218](../../apps/desktop/src/main/updates.ts#L212-L218)

```ts
/**
 * Settings → Check for updates: asks GitHub for the repository's releases and, if the newest (by
 * version) is newer than this copy, downloads its installer, checks it's exactly the file GitHub has and that the release key
 * signed it, and runs it. The installer replaces this copy silently and starts the new one; this
 * app quits to let it.
 */
export class Updater {
  // …
}
```

<!-- /code -->

The class `index.ts` and `ipc.ts` use, with the comment that sums it up.

<!-- code: apps/desktop/src/main/updates.ts#Updater.state,constructor,current -->

[`src/main/updates.ts`, lines 219–225](../../apps/desktop/src/main/updates.ts#L219-L225)

```ts
private state: UpdateState = { status: 'idle' }

constructor(private readonly deps: UpdaterDeps) {}

get current(): UpdateState {
  return this.state
}
```

<!-- /code -->

- `state`: how the last check is going (`UpdateState`), `idle` until the first one. Every change
  goes through `setState()`, which also reports it.
- `get current()`: the state as it is now, for `IPC.updatesGet` and the tests.

### `Updater.checkAndInstall()`

<!-- code: apps/desktop/src/main/updates.ts#Updater.checkAndInstall -->

[`src/main/updates.ts`, lines 227–272](../../apps/desktop/src/main/updates.ts#L227-L272)

```ts
/** The whole job, one click: check, and if there's an update, download and install it. */
async checkAndInstall(): Promise<UpdateState> {
  if (['checking', 'downloading', 'installing'].includes(this.state.status)) return this.state
  this.setState({ status: 'checking' })
  let newest: ReturnType<typeof newestRelease>
  try {
    newest = await this.latest()
  } catch (error) {
    return this.fail("Couldn't check for updates", error)
  }
  const { release, unfinished } = newest
  if (!release || !isNewer(release.version, this.deps.currentVersion)) {
    // A newer version is out, but its release has no installer to download yet: say so, rather
    // than that this copy is up to date.
    if (unfinished && isNewer(unfinished, this.deps.currentVersion)) {
      this.deps.onError?.(`Release ${unfinished} has no installer (and .sig) attached`)
      return this.setState({
        status: 'error',
        message: `Version ${unfinished} is out, but its installer isn't attached yet`,
      })
    }
    return this.setState({ status: 'up-to-date', version: this.deps.currentVersion })
  }
  const { version } = release
  let path: string
  try {
    path = await this.download(release)
  } catch (error) {
    const doing =
      error instanceof Unsigned ? `Didn't install ${version}` : `Couldn't download ${version}`
    return this.fail(doing, error)
  }
  if (!this.deps.install) return this.setState({ status: 'downloaded', version, path })
  this.setState({ status: 'installing', version })
  try {
    this.deps.install(path)
  } catch (error) {
    return this.fail(`Couldn't start the ${version} installer`, error)
  }
  this.deps.notify({
    title: `Updating to ${version}`,
    body: 'Desktop Wizard will close and start again in a moment.',
  })
  this.deps.quit()
  return this.state
}
```

<!-- /code -->

The whole job, from one click, as the comment says.

- `if (['checking', 'downloading', 'installing'].includes(this.state.status)) return this.state`:
  one check at a time. A second click while one is under way just gets how it's going.
- `newest = await this.latest()`: the newest release with its installer attached, or `null` if
  there's none, and `unfinished`, any newer version whose release has no installer yet (see
  `newestRelease()`). A failure becomes an `error` state ("Couldn't check for updates. …", see
  `fail()`).
- `if (!release || !isNewer(release.version, this.deps.currentVersion))`: no release, or one that
  isn't newer than this copy. If a newer version is out without its installer (`unfinished`), the
  menu says so ("Version 2.3.0 is out, but its installer isn't attached yet") and the log says
  which; otherwise `up-to-date`, with this copy's version for the menu to show.
- `path = await this.download(release)`: downloads the installer and checks it. A failure, or a
  file that isn't the release's, is `Couldn't download 1.0.1. …`; one the release key didn't sign
  (`Unsigned`) is `Didn't install 1.0.1. …`, since downloading wasn't the problem.
- `if (!this.deps.install) return this.setState({ status: 'downloaded', version, path })`: a
  development run stops here.
- `this.setState({ status: 'installing', version })`, `this.deps.install(path)`: the installer
  starts, waiting for the app to quit. If it can't even be started, that's an error and the app
  stays open.
- `this.deps.notify({ ... })`: tells the user the app is about to close and start again ("Updating
  to 1.0.1"), so it doesn't look like a crash.
- `this.deps.quit()`: the app quits (through `before-quit`, which saves the draft), and the
  installer gets on with it.

### `Updater.latest()`

<!-- code: apps/desktop/src/main/updates.ts#Updater.latest -->

[`src/main/updates.ts`, lines 274–284](../../apps/desktop/src/main/updates.ts#L274-L284)

```ts
private async latest(): Promise<ReturnType<typeof newestRelease>> {
  const response = await this.deps.fetch(this.deps.releasesUrl, {
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(15_000),
  })
  // No such repository (yet).
  if (response.status === 404) return { release: null, unfinished: null }
  if (response.status === 403 || response.status === 429) throw new Busy()
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  return newestRelease(await response.json(), this.deps.downloads, this.deps.installer)
}
```

<!-- /code -->

Asks GitHub's API for the repository's releases, and picks out the newest (`newestRelease()`).

- `Accept: 'application/vnd.github+json'`: GitHub's own JSON format, which its documentation asks
  for. `X-GitHub-Api-Version: '2022-11-28'` pins the version of the API, so a later change at
  GitHub can't change the shape of the answer.
- `signal: AbortSignal.timeout(15_000)`: gives up after 15 seconds, so the menu can't spin for
  ever.
- `if (response.status === 404)`: as the comment says, GitHub answers "not found" for a repository
  that isn't there (yet): nothing to install.
- `response.status === 403 || response.status === 429`: GitHub turned the request away. It limits
  how often apps that don't sign in can ask, so this becomes `Busy` and "try again in a few
  minutes".
- `newestRelease(await response.json(), this.deps.downloads)`: reads the answer, a list of
  releases, newest first.

### `newestRelease()`

<!-- code: apps/desktop/src/main/updates.ts#newestRelease -->

[`src/main/updates.ts`, lines 112–139](../../apps/desktop/src/main/updates.ts#L112-L139)

```ts
/**
 * The newest release in GitHub's list of a repository's releases, by version: whatever order they
 * were published in, and whichever one GitHub calls the latest (a release published after a newer
 * one becomes "latest" unless that's unticked). Drafts and pre-releases don't count, nor tags that
 * aren't versions. `release` is the newest with its installer attached (see releaseOf);
 * `unfinished`, the version of any newer one still without its installer, or null.
 */
export function newestRelease(
  payload: unknown,
  downloads: string,
  installer: RegExp = WINDOWS_UPDATE,
): { release: Release | null; unfinished: string | null } {
  let release: Release | null = null
  let unfinished: string | null = null
  for (const item of Array.isArray(payload) ? payload : []) {
    if (!isObject(item) || item['draft'] === true || item['prerelease'] === true) continue
    const version = parseVersion(typeof item['tag_name'] === 'string' ? item['tag_name'] : '')
    if (!version) continue
    const found = releaseOf(item, downloads, installer)
    if (found) {
      if (!release || isNewer(found.version, release.version)) release = found
    } else if (!unfinished || isNewer(version.join('.'), unfinished)) {
      unfinished = version.join('.')
    }
  }
  if (unfinished && release && !isNewer(unfinished, release.version)) unfinished = null
  return { release, unfinished }
}
```

<!-- /code -->

The release to update to, from GitHub's list of the repository's releases.

- It goes through every release, skipping drafts, pre-releases and tags that aren't versions
  (`parseVersion()`), so `2.3.0` and `v2.3.0` both count and `nightly` doesn't.
- `releaseOf(item, downloads)`: the release's installer and signature, if it has them attached.
  The highest version that has keeps `release`: by version, not by the order GitHub lists them or
  which one it calls the latest, so publishing an older version after a newer one changes nothing.
- A release with no installer (published, but its files not attached yet) keeps its version as
  `unfinished`, the highest such, but only if it's newer than `release`: that's what
  `checkAndInstall()` tells the user about.

### `Updater.download()`

<!-- code: apps/desktop/src/main/updates.ts#Updater.download -->

[`src/main/updates.ts`, lines 286–331](../../apps/desktop/src/main/updates.ts#L286-L331)

```ts
/**
 * Downloads the installer, checking its size and SHA-256 against the release's, and its
 * signature against the release key.
 */
private async download(release: Release): Promise<string> {
  const { installer, version } = release
  const signature = await this.signature(release)
  const { publicKey } = this.deps
  const response = await this.deps.fetch(installer.url)
  if (!response.ok || !response.body) throw new Error(`The download answered ${response.status}`)
  const total = installer.size || Number(response.headers.get('content-length')) || 0
  const hash = createHash('sha256')
  let received = 0
  let shown = -1
  const progress = (percent: number) => {
    if (percent === shown) return
    shown = percent
    this.setState({ status: 'downloading', version, percent })
  }
  progress(0)
  const reader = response.body.getReader()
  // The file's chunks as they arrive, hashed and counted on their way to the disk. At the end it
  // must be the release's file, signed with the release key, or saving fails (and the file is
  // deleted).
  async function* chunks(): AsyncGenerator<Uint8Array> {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      hash.update(value)
      received += value.length
      progress(total ? Math.min(99, Math.floor((received / total) * 100)) : 0)
      yield value
    }
    if (installer.size && received !== installer.size) {
      throw new Mismatch(`it's ${received} bytes, not ${installer.size}`)
    }
    const sha256 = hash.digest('hex')
    if (installer.sha256 && sha256 !== installer.sha256) {
      throw new Mismatch("its SHA-256 isn't the release's")
    }
    if (!isSigned(publicKey, version, sha256, signature)) {
      throw new Unsigned("its signature doesn't match")
    }
  }
  return this.deps.save(installer.name, chunks())
}
```

<!-- /code -->

Downloads the installer, as the comment says, checking it on the way: the file must be exactly
the release's and signed with the release key, or it's never run.

- `const signature = await this.signature(release)`: the signature first (see `signature()`
  below). A release without one is refused before anything big is downloaded.
  `const { publicKey } = this.deps` copies the key out for the generator below, which, being a
  plain `function`, has no `this`.
- `await this.deps.fetch(installer.url)`: GitHub sends the download on to where it stores release
  files, and `fetch` follows.
- `const total = installer.size || Number(response.headers.get('content-length')) || 0`: the size
  to show progress against: the release's, or what the download says, or unknown.
- `createHash('sha256')`: Node's hashing, fed each chunk as it arrives, so the SHA-256 of the whole
  file is ready at the end without reading it again.
- `const progress = (percent: number) => {`: reports `downloading` with the percentage, but only
  when the whole number changes. A large download comes in thousands of chunks, and the pages only
  need a hundred updates at most.
- `response.body.getReader()`: reads the download's body chunk by chunk.
- `async function* chunks()`: an _async generator_. The `*` makes it a function that hands out
  values one at a time (`yield value`) as whoever is reading asks for them, waiting (`await`) in
  between. Here it reads the next chunk, adds it to the hash and the count, reports progress
  (stopping at 99% until the file has been checked), and passes it on to be saved.
- `if (installer.size && received !== installer.size)`, `sha256 !== installer.sha256`: after the
  last chunk, the size and the SHA-256 must be the release's. As the comment says, if they aren't,
  `Mismatch` is thrown inside the generator, so it surfaces in `save()` as a failed write, and the
  file is deleted. A file that isn't the release's never stays on disk to be run.
- `if (!isSigned(publicKey, version, sha256, signature))`: then the signature must be the release
  key's, for this version and exactly this file. If not, `Unsigned` is thrown the same way, and
  the file is deleted too.
- `return this.deps.save(installer.name, chunks())`: saving pulls the chunks through the
  generator, and returns where the file is.

### `Updater.signature()`

<!-- code: apps/desktop/src/main/updates.ts#Updater.signature -->

[`src/main/updates.ts`, lines 333–343](../../apps/desktop/src/main/updates.ts#L333-L343)

```ts
/** The release's signature of its installer (64 bytes, base64 in `<installer>.sig`). */
private async signature(release: Release): Promise<Uint8Array> {
  if (!release.signature) throw new Unsigned('the release has no signature')
  const response = await this.deps.fetch(release.signature, {
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`The signature's download answered ${response.status}`)
  const signature = Buffer.from((await response.text()).trim(), 'base64')
  if (signature.length !== 64) throw new Unsigned("its signature file isn't a signature")
  return signature
}
```

<!-- /code -->

Downloads the release's signature, as the comment says.

- `if (!release.signature) throw new Unsigned('the release has no signature')`: no `.sig` on the
  release (it was forgotten, or the release wasn't made by someone with the key).
- `AbortSignal.timeout(15_000)`: the file is tiny, so 15 seconds is plenty.
- `Buffer.from((await response.text()).trim(), 'base64')`: the file is one line of base64, which
  must come to the 64 bytes of an Ed25519 signature. Anything else (an error page, say) is
  `Unsigned` too.

### `Updater.fail()` and `Updater.setState()`

<!-- code: apps/desktop/src/main/updates.ts#Updater.fail,setState -->

[`src/main/updates.ts`, lines 345–366](../../apps/desktop/src/main/updates.ts#L345-L366)

```ts
private fail(doing: string, error: unknown): UpdateState {
  this.deps.onError?.(`${doing}:`, error)
  const reason =
    error instanceof Busy
      ? 'GitHub is busy; try again in a few minutes.'
      : error instanceof Mismatch
        ? `The download isn't the release's file (${error.message}); try again.`
        : error instanceof Unsigned
          ? `It isn't signed with the release key (${error.message}), so it may not be genuine. Let IT know.`
          : /fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ERR_|network|abort|timeout/i.test(
                String(error),
              )
            ? "Couldn't reach GitHub. Check you're online and try again."
            : 'Try again later.'
  return this.setState({ status: 'error', message: `${doing}. ${reason}` })
}

private setState(state: UpdateState): UpdateState {
  this.state = state
  this.deps.onState(state)
  return state
}
```

<!-- /code -->

- `fail(doing, error)`: logs the details and sets an `error` state with what was being done and a
  plain-English reason: GitHub is busy (`Busy`); the download isn't the release's file
  (`Mismatch`, with what was wrong); it isn't signed with the release key (`Unsigned`, "so it may
  not be genuine. Let IT know."); GitHub couldn't be reached (the usual signs of no connection,
  plus `ERR_`, Chromium's network errors, and `abort` or `timeout`, the 15-second limit); or just
  "Try again later." The menu shows the message under Check for updates.
- `setState(state)`: records the new state, reports it (`onState`) and returns it, so
  `checkAndInstall()` can `return this.setState(...)`.

### `saveDownload()`

<!-- code: apps/desktop/src/main/updates.ts#saveDownload -->

[`src/main/updates.ts`, lines 369–393](../../apps/desktop/src/main/updates.ts#L369-L393)

```ts
/**
 * Saves a downloaded update in `dir` (emptied first, so old downloads don't pile up) and returns
 * its path. Only this OS's kind of file (`kind`: an `.exe` unless given), and only the file's own
 * name is used. If the download fails part way (or turns out not to be the release's file), the
 * partial file is deleted.
 */
export async function saveDownload(
  dir: string,
  name: string,
  chunks: AsyncIterable<Uint8Array>,
  kind: RegExp = /\.exe$/i,
): Promise<string> {
  const file = basename(name)
  if (!kind.test(file)) throw new Error(`${file} isn't an installer`)
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  const path = join(dir, file)
  try {
    await pipeline(Readable.from(chunks), createWriteStream(path))
  } catch (error) {
    await rm(path, { force: true })
    throw error
  }
  return path
}
```

<!-- /code -->

Saves the downloaded installer, as the comment says. `index.ts` gives it the folder
`%TEMP%\Desktop Wizard update`.

- `basename(name)`: only the file's own name is used, so a name with folders in it (`..\x.exe`,
  say) can't write anywhere but `dir`.
- `if (!/\.exe$/i.test(file))`: only an installer is ever saved.
- `rm(dir, { recursive: true, force: true })`, `mkdir(dir, { recursive: true })`: empties the
  folder first, so old downloads don't pile up.
- `pipeline(Readable.from(chunks), createWriteStream(path))`: `Readable.from` turns the chunks into
  a Node stream, and `pipeline` copies it into the file, waiting whenever the disk is slower than
  the network. If either side fails (the download breaks off, or the generator throws `Mismatch` at
  the end), the whole pipeline fails.
- `catch (error) { await rm(path, { force: true }); throw error }`: the partial file is deleted,
  and the failure passed on to `Updater`.

### `Busy`, `Mismatch` and `Unsigned`

<!-- code: apps/desktop/src/main/updates.ts#Busy,Mismatch,Unsigned -->

[`src/main/updates.ts`, lines 395–402](../../apps/desktop/src/main/updates.ts#L395-L402)

```ts
/** GitHub turned the request away (its limit for apps that don't sign in). */
class Busy extends Error {}

/** The download isn't the file the release has. */
class Mismatch extends Error {}

/** The release isn't signed with the release key: it may not be genuine, so it's never run. */
class Unsigned extends Error {}
```

<!-- /code -->

Three kinds of error, as their comments say, so `fail()` can tell them apart (`instanceof`) and
say something useful: GitHub turned the request away, the download isn't the release's file, or
it isn't signed with the release key. Each is a plain `Error` under a class name of its own, with
nothing added.

## `scripts/release-signing.mjs`: signing a release

The other half of the signature check: the script that makes the release key and signs each
release's installer with it. It runs on the PC that builds releases, not in the app, and it's
plain JavaScript run by Node, like the Code Guide's scripts. `npm run release:key` makes the key
(once), and `npm run dist` ends by signing the installer it built. How to use it is in
[RELEASING.md](../RELEASING.md).

<!-- code: scripts/release-signing.mjs#ROOT,KEY,signedText,publicKeyOf,signInstaller -->

[`scripts/release-signing.mjs`, lines 26–41](../../scripts/release-signing.mjs#L26-L41)

```js
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const KEY =
  process.env.DESKTOP_ASSIST_RELEASE_KEY || join(homedir(), '.desktop-assist', 'release-key.pem')

/** What's signed: the same text as signedText() in apps/desktop/src/main/updates.ts. */
export const signedText = (version, sha256) => `desktop-assist-update ${version} sha256:${sha256}`

/** A key's public half as tenant.json has it: base64 (SPKI). */
export const publicKeyOf = (key) =>
  createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64')

/** The signature of an installer for a version, base64, as the `.sig` file has it. */
export function signInstaller(privateKey, version, installer) {
  const sha256 = createHash('sha256').update(installer).digest('hex')
  return sign(null, Buffer.from(signedText(version, sha256)), privateKey).toString('base64')
}
```

<!-- /code -->

- `KEY`: where the private half is: `%USERPROFILE%\.desktop-assist\release-key.pem`, outside the
  repository so it can't be committed by mistake, or the file named in
  `DESKTOP_ASSIST_RELEASE_KEY`. Both keep the app's old name, so the key stays where it was.
- `signedText(version, sha256)`: the same text as `signedText()` in `updates.ts`, old name and all.
  The script can't import the app's TypeScript, so it's written twice; `tests/updates.test.ts`
  signs with this script and checks with the app, so the two can't drift apart unnoticed.
- `publicKeyOf(key)`: a key's public half as `tenant.json` has it: the SPKI form, base64.
- `signInstaller(privateKey, version, installer)`: the SHA-256 of the installer's bytes, then
  Node's `sign()` over the text, as base64: what goes in the `.sig` file.

<!-- code: scripts/release-signing.mjs#makeKey -->

[`scripts/release-signing.mjs`, lines 60–75](../../scripts/release-signing.mjs#L60-L75)

```js
function makeKey() {
  if (existsSync(KEY)) {
    fail(`There's already a release key, ${KEY}. It's never replaced: copies only trust that one.`)
  }
  const { privateKey } = generateKeyPairSync('ed25519')
  mkdirSync(dirname(KEY), { recursive: true })
  writeFileSync(KEY, privateKey.export({ type: 'pkcs8', format: 'pem' }), {
    mode: 0o600,
    flag: 'wx',
  })
  console.log(`Made the release key: ${KEY}`)
  console.log('Keep a copy somewhere safe, such as a password manager. Without it, copies of')
  console.log("Desktop Wizard can't be updated from Settings; with it, anyone can sign an update.")
  console.log(`\nIts public half, for "updates": { "publicKey": ... } in tenant.json:`)
  console.log(publicKeyOf(privateKey))
}
```

<!-- /code -->

`npm run release:key`. It refuses if there's already a key, since copies only trust the one whose
public half they have, and replacing it by accident would cut them off from updates.
`generateKeyPairSync('ed25519')` makes a new key pair; the private half is saved in the standard
PKCS #8 form (`flag: 'wx'` fails rather than overwrite a file). It prints the public half for
`tenant.json` and a reminder to keep a copy of the file; the private half is never printed.

<!-- code: scripts/release-signing.mjs#signRelease -->

[`scripts/release-signing.mjs`, lines 77–110](../../scripts/release-signing.mjs#L77-L110)

```js
function signRelease() {
  const tenantName = process.env.TENANT ?? 'desktop-wizard'
  const tenant = JSON.parse(readFileSync(join(ROOT, 'tenants', tenantName, 'tenant.json'), 'utf8'))
  if (!tenant.updates) {
    console.log(`${tenantName} doesn't update from GitHub: nothing to sign.`)
    return
  }
  const app = JSON.parse(readFileSync(join(ROOT, 'apps/desktop/package.json'), 'utf8'))
  const installer = join(ROOT, 'apps/desktop/dist', `${app.productName}-Setup-${app.version}.exe`)
  if (!existsSync(installer)) fail(`There's no ${installer} to sign; build it with npm run dist.`)
  let privateKey
  try {
    privateKey = releaseKey(tenant.updates.publicKey)
  } catch (error) {
    fail(
      `${error.message} So the installer isn't signed, and copies won't take it as an update: ` +
        'put the key in place and run "node scripts/release-signing.mjs sign"; see docs/RELEASING.md.',
    )
  }
  const file = readFileSync(installer)
  const signature = signInstaller(privateKey, app.version, file)
  // Checked as the app checks it, with the public half from tenant.json.
  const sha256 = createHash('sha256').update(file).digest('hex')
  const publicKey = createPublicKey({
    key: Buffer.from(tenant.updates.publicKey, 'base64'),
    format: 'der',
    type: 'spki',
  })
  const text = Buffer.from(signedText(app.version, sha256))
  if (!verify(null, text, publicKey, Buffer.from(signature, 'base64')))
    fail('The signature failed its check.')
  writeFileSync(`${installer}.sig`, `${signature}\n`)
  console.log(`Signed: ${installer}.sig (attach it to the release with the installer)`)
}
```

<!-- /code -->

The last step of `npm run dist`.

- `if (!tenant.updates)`: a tenant without updates has nothing to sign.
- `installer`: the file electron-builder just built, named from `productName` and `version` in
  `apps/desktop/package.json`, as `artifactName` in `electron-builder.cjs` names it.
- `if (!existsSync(KEY))`: without the key, the build stops here and says how to sign later.
- `publicKeyOf(privateKey) !== tenant.updates.publicKey`: the key must be the one copies trust;
  signing with any other would make a release every copy refuses.
- `verify(null, text, publicKey, ...)`: the new signature is checked just as the app will check
  it, with the public half from `tenant.json`, before `<installer>.exe.sig` is written next to the
  installer.

<!-- code: scripts/release-signing.mjs#fail -->

[`scripts/release-signing.mjs`, lines 112–115](../../scripts/release-signing.mjs#L112-L115)

```js
function fail(message) {
  console.error(message)
  process.exit(1)
}
```

<!-- /code -->

Prints why and stops with exit code 1, so `npm run dist` fails visibly. The `if` at the end of the
file (not shown) runs `key` or `sign` only when the script is run directly, so the test can import
`signInstaller` without anything happening.

## `src/main/tenant.ts`: the tenant config

A _tenant_ is one edition's branding and settings, from `tenants/<id>/tenant.json`. This file
defines the shape of that file as zod schemas, plus a small helper. `start()` in `index.ts` checks
the bundled config with `TenantSchema.parse()`, and `tests/tenants.test.ts` checks every tenant
folder the same way, so a mistake is caught by the tests before it reaches a build.

Besides the branding (the name, the accent colour, the icons above the bubble and the page the
panel opens on), a tenant can have two blocks of settings. `google` is the app's OAuth client in
Google Cloud, which signing in with Google needs, and with it the Mail icon (see
[`../GOOGLE_SETUP.md`](../GOOGLE_SETUP.md)). `updates` names a GitHub repository whose releases
carry the installer, so Settings can offer Check for updates. The `desktop-wizard` tenant has a
`google` block, with the client ID left blank until one is made, and no `updates`.

None of the values here are secret. The client ID identifies the app to Google, and, as
[`GoogleSchema`](#googleschema-and-googleconfig) explains, Google doesn't treat a desktop app's
"client secret" as a secret either.

### `GoogleSchema` and `GoogleConfig`

<!-- code: apps/desktop/src/main/tenant.ts#GoogleSchema,GoogleConfig -->

[`src/main/tenant.ts`, lines 5–20](../../apps/desktop/src/main/tenant.ts#L5-L20)

```ts
/**
 * Signing in with Google, for Mail: the app's OAuth client in Google Cloud (a "Desktop app"
 * client; see docs/GOOGLE_SETUP.md). Left empty until one is made, and then nobody can sign in.
 */
export const GoogleSchema = z.object({
  /** Identifies the app to Google ("….apps.googleusercontent.com"). Not secret. */
  clientId: z.string(),
  /**
   * Google gives a Desktop app client a "secret" too, and asks for it when a sign-in is finished.
   * An app that's installed on people's PCs can't keep a secret, and Google doesn't treat this one
   * as one: PKCE is what protects the sign-in. Sent when set.
   */
  clientSecret: z.string().optional(),
})

export type GoogleConfig = z.infer<typeof GoogleSchema>
```

<!-- /code -->

As the comment says, how the app signs in with Google, for Mail (see
[Google sign-in and Mail](3-google.md)): the app's OAuth client, made in Google Cloud as a
"Desktop app" client.

- `clientId: z.string()`: allowed to be empty, so a tenant can ship before the client has been
  made. Until there is one, nobody can sign in: [`hasGoogle()`](#hasgoogle-and-brandingof) says
  no, and the Mail page says signing in with Google isn't set up in this copy.
- `clientSecret: z.string().optional()`: Google hands a Desktop app client a "secret" as well, and
  asks for it when a sign-in is finished. As the comment explains, an app installed on people's
  computers can't keep anything secret, and Google doesn't count on it: PKCE is what protects the
  sign-in (see [Google sign-in and Mail](3-google.md)). It's sent only when it's set.
- `GoogleConfig`: the TypeScript type, worked out from the schema.

### `UpdatesFields`, `UpdatesSchema` and `UpdatesConfig`

<!-- code: apps/desktop/src/main/tenant.ts#UpdatesFields,UpdatesSchema,UpdatesConfig -->

[`src/main/tenant.ts`, lines 22–45](../../apps/desktop/src/main/tenant.ts#L22-L45)

```ts
/**
 * Updating from Settings: the GitHub repository whose releases carry the installer. Releases are
 * read from GitHub's public API, so the repository must be public; no token is needed.
 */
const UpdatesFields = z.object({
  /** "owner/name". */
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  /** GitHub's API. */
  api: z.url({ protocol: /^https?$/ }),
  /** Where release files come from: <downloads>/<repo>/releases/download/…; nothing else is. */
  downloads: z.url({ protocol: /^https?$/ }),
  /**
   * The release key's public half, from `npm run release:key`: an Ed25519 key, base64. Only
   * installers signed with its private half are run (see docs/RELEASING.md).
   */
  publicKey: z.string().regex(/^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{43}=$/, 'an Ed25519 public key'),
})

export const UpdatesSchema = UpdatesFields.extend({
  api: UpdatesFields.shape.api.default('https://api.github.com'),
  downloads: UpdatesFields.shape.downloads.default('https://github.com'),
})

export type UpdatesConfig = z.infer<typeof UpdatesSchema>
```

<!-- /code -->

Where Check for updates looks for new releases, and the key they must be signed with. A tenant
that offers updates has, for example, `"updates": { "repo": "owner/name", "publicKey": "MCow…" }`
in its `tenant.json`. The `desktop-wizard` tenant has none, so its Settings has no Check for
updates.

- `repo`: the GitHub repository, as "owner/name". `[\w.-]+` is one or more letters, digits, `_`,
  `.` or `-` (`\w` covers the first three), so the pattern is two such names with one `/`
  between them, and nothing else can end up in the addresses built from it. As the comment says,
  releases are read from GitHub's public API, so the repository must be public; no token is
  needed.
- `api`: GitHub's API. `http` is allowed as well as `https`, so a dev run can point it at a test
  server on the PC.
- `downloads`: as the comment says, where release files come from: an installer is only
  downloaded from `<downloads>/<repo>/releases/download/`.
- `publicKey`: the release key's public half, which every update must be signed with. It's
  required, so a tenant can't offer updates without signatures. `MCowBQYDK2VwAyEA` is how every
  Ed25519 public key starts in this form (the part that says "Ed25519 key, 32 bytes"); the 43
  characters and `=` after it are the key itself.
- `UpdatesSchema = UpdatesFields.extend({ ... })`: the same fields, with GitHub's own addresses as
  defaults (`https://api.github.com` and `https://github.com`), so a tenant only names its
  repository. `.extend()` replaces those two fields, and `UpdatesFields.shape.api` is the original
  field's schema, to add `.default(...)` to. The fields are kept separately so the dev override
  can use them without the defaults (see
  [`DevOverrideSchema`](#testserverurl-devoverrideschema-and-devoverride)).
- `UpdatesConfig`: the TypeScript type, with `api` and `downloads` always there.

### `START_PAGES`

<!-- code: apps/desktop/src/main/tenant.ts#START_PAGES -->

[`src/main/tenant.ts`, lines 47–51](../../apps/desktop/src/main/tenant.ts#L47-L51)

```ts
/**
 * What the panel opens on: the text box for asking Claude (`ask`), or the Google apps (`apps`).
 * The other one is behind its icon (`ask` or `apps` in `actions`).
 */
export const START_PAGES = ['ask', 'apps'] as const satisfies StartPage[]
```

<!-- /code -->

What the panel opens on, as the comment says: the text box for asking Claude (`ask`), or Google's
apps (`apps`). The `desktop-wizard` tenant leaves it out, so it opens on the text box, with the
apps behind the Apps icon.

- `as const`: makes the list's type the two exact strings, read-only, rather than `string[]`.
  That's what `z.enum()` needs to produce the `'ask' | 'apps'` type.
- `satisfies StartPage[]`: checks every entry is a `StartPage` (the type in `src/shared/types.ts`
  that the pages see) without changing the list's own type. A misspelt entry is a compile error.

### `TenantSchema` and `Tenant`

<!-- code: apps/desktop/src/main/tenant.ts#TenantSchema,Tenant -->

[`src/main/tenant.ts`, lines 53–75](../../apps/desktop/src/main/tenant.ts#L53-L75)

```ts
export const TenantSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    appName: z.string().min(1),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a #RRGGBB colour'),
    actions: z
      .array(z.enum(ACTION_IDS))
      .min(1)
      .refine((ids) => new Set(ids).size === ids.length, 'actions must not repeat'),
    startPage: z.enum(START_PAGES).default('ask'),
    /** Signing in with Google; needed for the Mail icon. */
    google: GoogleSchema.optional(),
    /** Offers Check for updates in Settings. */
    updates: UpdatesSchema.optional(),
  })
  .refine((tenant) => !tenant.actions.includes('mail') || tenant.google !== undefined, {
    message: 'the mail action needs google',
  })
  .refine((tenant) => tenant.startPage !== 'apps' || tenant.actions.includes('ask'), {
    message: 'starting on the apps page needs the ask action, to reach the text box',
  })

export type Tenant = z.infer<typeof TenantSchema>
```

<!-- /code -->

The whole `tenant.json`.

- `id: z.string().regex(/^[a-z0-9-]+$/)`: lowercase letters, digits and hyphens only. It must
  also match the tenant's folder name; the tenants test checks that.
- `accentColor`: a `#RRGGBB` colour. The second argument of `regex()` is the error message.
- `z.array(z.enum(ACTION_IDS)).min(1)`: which icons appear above the bubble, in order. Each must
  be a known action, and there must be at least one.
- `.refine((ids) => new Set(ids).size === ids.length, ...)`: a `Set` drops duplicates, so if it's
  smaller than the list, an action is listed twice.
- `startPage: z.enum(START_PAGES).default('ask')`: what the panel opens on; the text box unless
  the tenant says otherwise. Because of `.default()`, `startPage` is always there in the `Tenant`
  type, so the code never has to handle it missing.
- `google: GoogleSchema.optional()`: as the comment says, signing in with Google, which the Mail
  icon needs. The apps page doesn't: without a Google account it opens Google's apps in whichever
  account the browser has.
- `updates: UpdatesSchema.optional()`: as the comment says, offers Check for updates in Settings.
- `.refine((tenant) => !tenant.actions.includes('mail') || tenant.google !== undefined, ...)`: a
  check on the whole object, so it can compare fields: a tenant that shows the Mail icon must have
  a `google` block. `||` reads "either there's no Mail icon, or there's a `google` block". If the
  check fails, parsing throws with `message`. A blank client ID still passes, so a tenant can ship
  the icon before the client is made.
- `.refine((tenant) => tenant.startPage !== 'apps' || tenant.actions.includes('ask'), ...)`: a
  tenant that opens on the apps page must show the Ask Claude icon, or there would be no way to
  reach the text box.
- `type Tenant = z.infer<typeof TenantSchema>`: the type derived from the schema, so the
  compile-time type and the run-time check can't drift apart.

### `hasGoogle()` and `brandingOf()`

<!-- code: apps/desktop/src/main/tenant.ts#hasGoogle,brandingOf -->

[`src/main/tenant.ts`, lines 77–90](../../apps/desktop/src/main/tenant.ts#L77-L90)

```ts
/** Google sign-in is set up: there's a client ID. */
export const hasGoogle = (tenant: Tenant): boolean => Boolean(tenant.google?.clientId.trim())

export function brandingOf(tenant: Tenant): Branding {
  const { appName, accentColor, actions, startPage } = tenant
  return {
    appName,
    accentColor,
    actions,
    startPage,
    google: hasGoogle(tenant),
    updates: tenant.updates !== undefined,
  }
}
```

<!-- /code -->

- `hasGoogle(tenant)`: as its comment says, whether Google sign-in is set up: there's a client ID.
  `?.` reads `clientId` only if there's a `google` block, and `.trim()` makes a value of only
  spaces count as blank. `Boolean(...)` turns the result (`undefined` or a string) into `true` or
  `false`.
- `brandingOf(tenant)`: the part of the tenant the pages need: the name, the accent colour, the
  action list, the start page, whether Google sign-in is set up (`google`, just `true` or
  `false`), and whether Settings offers Check for updates (`updates: tenant.updates !== undefined`,
  the same). It goes into the state snapshot from `getState`. The object is rebuilt field by field
  rather than passed as is, so the Google client and the release key never go to the pages.

### `TestServerUrl`, `DevOverrideSchema` and `DevOverride`

<!-- code: apps/desktop/src/main/tenant.ts#TestServerUrl,DevOverrideSchema,DevOverride -->

[`src/main/tenant.ts`, lines 92–124](../../apps/desktop/src/main/tenant.ts#L92-L124)

```ts
/** A test server's address: https, or plain http on this PC only. */
const TestServerUrl = z
  .url()
  .refine((url) => url.startsWith('https://') || /^http:\/\/127\.0\.0\.1[:/]/.test(url), {
    message: 'must be https, or http://127.0.0.1',
  })

/**
 * Dev runs only: a JSON file (path in DESKTOP_ASSIST_DEV_CONFIG) can override `startPage`,
 * `google` and `updates`, so a development copy can use its own Google client, or a test server,
 * without editing tenant.json. Installed builds never read it.
 */
export const DevOverrideSchema = z.object({
  startPage: z.enum(START_PAGES).optional(),
  google: GoogleSchema.partial().optional(),
  // Without the defaults, so a partial override can't reset what tenant.json sets.
  updates: UpdatesFields.partial().optional(),
  /**
   * Where Google's sign-in and Gmail are reached, for a test server on this PC
   * (GOOGLE_ENDPOINTS's names; plain http only to 127.0.0.1).
   */
  googleEndpoints: z
    .object({
      auth: TestServerUrl,
      token: TestServerUrl,
      revoke: TestServerUrl,
      gmail: TestServerUrl,
    })
    .partial()
    .optional(),
})

export type DevOverride = z.infer<typeof DevOverrideSchema>
```

<!-- /code -->

The shape of the dev-only override file read by [`readDevOverride()`](#readdevoverride) and
merged into the tenant by [`withDevOverride()`](#withdevoverride). `.partial()` makes every field
of a schema optional, so the file only needs the settings it changes.

- `TestServerUrl`: as its comment says, a test server's address: `https`, or plain `http` only to
  `127.0.0.1`, this computer. `[:/]` after the address means a port or a path must follow, so
  `http://127.0.0.1.example.com` doesn't count.
- `startPage: z.enum(START_PAGES).optional()`: lets a dev run try the other start page.
- `google: GoogleSchema.partial().optional()`: lets a dev run use a Google client of its own,
  without editing `tenant.json`.
- `updates: UpdatesFields.partial().optional()`: the same for Check for updates, such as a test
  server in place of GitHub's API (`api`). As the comment says, it's built from the fields without
  the defaults: otherwise an override that only gives `api` would also get `downloads` set to
  GitHub's, and the merge in `withDevOverride()` would replace the tenant's.
- `googleEndpoints`: as the comment says, where Google's sign-in and Gmail are reached, for a test
  server on this computer. The names are those of `GOOGLE_ENDPOINTS` in
  [`GoogleAccount.ts`](3-google.md), and each must be a `TestServerUrl`. It isn't part of the
  tenant: `start()` hands it straight to `GoogleAccount`.
- `DevOverride`: the TypeScript type, worked out from the schema.

## `src/main/debugging.ts`: no debugging in an installed copy

<!-- code: apps/desktop/src/main/debugging.ts -->

[`src/main/debugging.ts`, lines 1–19](../../apps/desktop/src/main/debugging.ts#L1-L19)

```ts
/**
 * Command-line switches that would let another program on the PC look inside Desktop Wizard or
 * drive it: Chromium's remote debugging (the pages, whose bridge reaches Gmail with the user's
 * sign-in) and Node's inspector (the main process). An installed copy refuses to start with any
 * of them. Node's are also switched off in the .exe itself (the fuses in electron-builder.cjs).
 */
export const DEBUG_SWITCHES = [
  'remote-debugging-port',
  'remote-debugging-pipe',
  'inspect',
  'inspect-brk',
  'inspect-port',
  'inspect-wait',
]

/** The debugging switches the app was started with, from Electron's `app.commandLine.hasSwitch`. */
export function debugSwitches(hasSwitch: (name: string) => boolean): string[] {
  return DEBUG_SWITCHES.filter((name) => hasSwitch(name))
}
```

<!-- /code -->

The switches an installed copy refuses to start with, as the comment says. Started with
`--remote-debugging-port=9222`, an Electron app lets any program on the PC connect to that port
and run code in its pages. Desktop Wizard's panel has the `window.assist` bridge, which can read
the user's Gmail through the app's sign-in, so that would hand another program the user's mail.
`--remote-debugging-pipe` does the same over a pipe. `--inspect` and its relatives start Node's
debugger in the main process, which holds the Google sign-in itself; the fuses in
`electron-builder.cjs` already make the `.exe` ignore those, and listing them here is a second
guard.

- `debugSwitches(hasSwitch)`: the switches from the list that the app was started with. It's given
  `app.commandLine.hasSwitch` rather than calling it, so `tests/debugging.test.ts` can try it
  without Electron. Chromium's own parsing finds a switch however it's written (`--x`, `-x`, or
  `/x` on Windows, any case), which a search of `process.argv` would miss.
- The module-level code in `index.ts` exits when this isn't empty (see
  [Module-level code](#module-level-code)).

## `src/main/settings.ts`: the user's preferences

`SettingsService` keeps the user's preferences in `preferences.json` in the userData folder:
whether questions are sent in Claude Desktop automatically, the Google apps starred on the apps
page, light or dark mode, whether the character stands still, does her idle animations and wears
her hat, whether she steps out of the way of full-screen apps, her robe's colour, her size, where
the bubble was dragged to, and whether "Start with Windows" has been set up. It also reports the
settings the Settings menu shows. Created in `start()`; the Settings menu reaches it through the
`settings...` IPC channels, and its size buttons through `characterSetSize`.

### `PreferencesSchema` and `Preferences`

<!-- code: apps/desktop/src/main/settings.ts#PreferencesSchema,Preferences -->

[`src/main/settings.ts`, lines 9–40](../../apps/desktop/src/main/settings.ts#L9-L40)

```ts
const PreferencesSchema = z.object({
  autoStartInitialized: z.boolean().optional(),
  /** Send the question in Claude Desktop, not just fill it in. On unless turned off. */
  autoSend: z.boolean().optional(),
  /** Light or dark mode; dark until the user switches. */
  theme: z.enum(['dark', 'light']).optional(),
  /** She stays where she stands, and doesn't do her idle animations: both off unless turned on. */
  standStill: z.boolean().optional(),
  noIdles: z.boolean().optional(),
  /** Her hat off (Settings → No hat); she wears it unless this is on. */
  noHat: z.boolean().optional(),
  /** She steps out of the way of full-screen apps (Settings); on unless turned off. */
  hideInFullScreen: z.boolean().optional(),
  /** Her robe's colour, chosen in Settings; the accent colour unless one is. */
  robeColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .nullable()
    .optional(),
  /** Google apps starred on the apps page (their IDs), shown first. */
  favoriteApps: z.array(z.string().min(1).max(200)).max(500).optional(),
  /** How big she is, as a multiple of her usual size (see CHARACTER_SIZES). */
  characterScale: z.number().min(0.1).max(10).optional(),
  /** Where the bubble was dragged to: a corner of a particular display. */
  bubbleAnchor: z
    .object({
      displayId: z.number(),
      corner: z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right']),
    })
    .optional(),
})

type Preferences = z.infer<typeof PreferencesSchema>
```

<!-- /code -->

- `PreferencesSchema`: what the file may contain. Every field is optional, so a missing field
  just means "not set yet", and an older file still loads after a new preference is added. It
  isn't exported: nothing else reads the file.
- `autoStartInitialized`: whether "Start with Windows" has been switched on once already (see
  [`init()`](#settingsserviceinit)).
- `autoSend`: "Send in Claude automatically", for Claude Desktop. As the comment says, it's on
  unless the user has turned it off: a missing value counts as on (see `get()`).
- `theme`: light or dark mode; as the comment says, dark until the user switches.
- `standStill`, `noIdles`: Stand still (she doesn't wander about on her own) and No idle animations
  (she doesn't do her habits on her own). As the comment says, both are off unless the user turns
  them on, so a missing value counts as off (see `get()`).
- `noHat`: Settings → No hat. She wears her hat unless this is on.
- `hideInFullScreen`: Hide in full-screen apps. Unlike the others it's on unless the user turns it
  off, so a missing value counts as on. Only Windows can watch for full-screen apps (see
  [The bubble controller](#the-bubble-controller) in `start()`).
- `robeColor`: the robe colour picked in Settings, as `#` and six hex digits in either case.
  `.nullable()` lets the file hold `null`, which is what choosing the accent colour again saves;
  a missing value means the same.
- `favoriteApps`: the IDs of the Google apps starred on the apps page. Each ID is 1 to 200
  characters and `.max(500)` keeps a damaged file from holding an endless list. They aren't
  checked against `GOOGLE_APP_IDS`: an ID the apps page doesn't know just matches nothing.
- `characterScale`: as the comment says, how big the character is, as a multiple of her usual size
  (one of `CHARACTER_SIZES` in `src/shared/geometry.ts`). The schema only asks for a number from
  0.1 to 10, so a damaged file can't hold anything absurd; `BubbleController` snaps whatever is
  there to the nearest of her sizes (`snapSize()`).
- `bubbleAnchor`: a display ID and one of the four corners (`BubbleAnchor` in
  `BubbleController.ts`). The character only ever saves a bottom corner, but the schema still
  accepts all four, so a top corner saved by an older version still loads; the controller then
  takes it as the bottom corner below it.
- `type Preferences = z.infer<typeof PreferencesSchema>`: the type derived from the schema.

### `SettingsService`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.prefs,saving,constructor -->

[`src/main/settings.ts`, lines 43–49](../../apps/desktop/src/main/settings.ts#L43-L49)

```ts
private prefs: Preferences = {}

private saving: Promise<unknown> = Promise.resolve()

constructor(
  private readonly preferencesPath: string,
  private readonly screenshotsDir: string,
) {}
```

<!-- /code -->

- `private prefs: Preferences = {}`: the preferences in memory. Reads come from here; every
  change is also written to the file.
- `private saving: Promise<unknown> = Promise.resolve()`: the most recent write to the file, so
  the next one can wait for it (see [`save()`](#settingsservicesave)). It starts as an
  already-finished promise, so the first write doesn't wait for anything.
- `private readonly preferencesPath: string`: a TypeScript shorthand. A parameter marked
  `private` (or `public`, `readonly`) in a constructor is also stored as a field of the same
  name, which is why the constructor body is empty.
- `screenshotsDir`: not a preference; it's included in the settings so the menu can show where
  screenshots go.

### `SettingsService.init()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.init -->

[`src/main/settings.ts`, lines 51–61](../../apps/desktop/src/main/settings.ts#L51-L61)

```ts
/** Loads preferences. The first time an installed build runs, turns on "Start with Windows". */
async init(): Promise<void> {
  const result = await readJsonFile(this.preferencesPath, PreferencesSchema)
  this.prefs = result.status === 'ok' ? result.value : {}
  // Before any window shows, so it never flashes the other mode.
  nativeTheme.themeSource = this.get().theme
  if (app.isPackaged && !this.prefs.autoStartInitialized) {
    this.setAutoStart(true)
    await this.save({ autoStartInitialized: true })
  }
}
```

<!-- /code -->

Loads the file once at startup (called from `start()`).

- `readJsonFile(this.preferencesPath, PreferencesSchema)`: reads and checks the file (see
  `storage/jsonFile.ts` in [The draft, screenshots and safe files](5-drafts-and-screenshots.md)).
  If it's missing or damaged, the result isn't `ok` and the defaults (`{}`) are used; the damaged
  file is replaced at the next save. A file that exists but can't be read at all (a permissions
  error) throws, and startup ends with the error box from [`fail()`](#fail).
- `nativeTheme.themeSource = this.get().theme`: applies the saved light or dark mode (see
  [`setTheme()`](#settingsservicesettheme)). `init()` runs before the windows are created, so, as
  the comment says, no window ever shows in the other mode first.
- `if (app.isPackaged && !this.prefs.autoStartInitialized)`: the first time an installed build
  runs, "Start with Windows" (on a Mac, "Open at login") is switched on and `autoStartInitialized`
  is saved. Because of that flag it happens only once: if the user turns it off later, it stays
  off. A dev run never touches it.

### `SettingsService.get()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.get -->

[`src/main/settings.ts`, lines 63–82](../../apps/desktop/src/main/settings.ts#L63-L82)

```ts
get(): Settings {
  const available = app.isPackaged
  return {
    os: OS,
    // Read from Windows each time: the user can also switch it off in Windows' Settings > Apps >
    // Startup, which leaves the entry there but skips it (see startsAtSignIn).
    autoStart: available && startsAtSignIn(app.getLoginItemSettings()),
    autoStartAvailable: available,
    screenshotsDir: this.screenshotsDir,
    autoSend: this.prefs.autoSend ?? true,
    favoriteApps: this.prefs.favoriteApps ?? [],
    theme: this.prefs.theme ?? 'dark',
    standStill: this.prefs.standStill ?? false,
    noIdles: this.prefs.noIdles ?? false,
    noHat: this.prefs.noHat ?? false,
    hideInFullScreen: this.prefs.hideInFullScreen ?? true,
    robeColor: this.prefs.robeColor ?? null,
    canUninstall: available,
  }
}
```

<!-- /code -->

The current settings, as the Settings menu shows them (`Settings` in `src/shared/types.ts`).

- `const available = app.isPackaged`: starting at sign-in only makes sense for an installed
  build. A dev run would register the development copy of Electron.
- `os: OS`: which system the app is running on (`'windows'` or `'mac'`, from
  [`platform.ts`](#srcmainplatformts-windows-and-macos)), so the menu can use that system's words
  and leave out what it can't do.
- `startsAtSignIn(app.getLoginItemSettings())`: whether the app will really start at sign-in. It's
  read every time rather than remembered, because the user can also change it outside the app. As
  the comment says, switching it off in Windows' Settings > Apps > Startup leaves the app's entry
  in the list but skips it; `startsAtSignIn()` (in `autoStart.ts`) counts that as off, so the
  switch in the menu doesn't wrongly show on.
- `this.prefs.autoSend ?? true`: `??` uses the right-hand value when the left is `null` or
  `undefined`, so "Send in Claude automatically" is on until the user turns it off.
- `favoriteApps: this.prefs.favoriteApps ?? []`: no stars until the user adds some.
- `theme: this.prefs.theme ?? 'dark'`: dark until the user switches.
- `standStill`, `noIdles` and `noHat`, each `?? false`: she wanders about, does her idle
  animations and wears her hat until the user says otherwise.
- `hideInFullScreen: this.prefs.hideInFullScreen ?? true`: she steps out of the way of
  full-screen apps until the user turns it off.
- `robeColor: this.prefs.robeColor ?? null`: `null` means the tenant's accent colour.
- `canUninstall: available`: only an installed build has an uninstaller.

### `SettingsService.setAutoStart()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.setAutoStart -->

[`src/main/settings.ts`, lines 84–91](../../apps/desktop/src/main/settings.ts#L84-L91)

```ts
/**
 * Starts the app at sign-in or not. Turning it on also switches it back on in Windows' own Startup
 * apps (`enabled`), in case it was switched off there.
 */
setAutoStart(enabled: boolean): Settings {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: enabled, enabled })
  return this.get()
}
```

<!-- /code -->

Turns "Start with Windows" (on a Mac, "Open at login") on or off. `app.setLoginItemSettings()`
adds or removes the app's entry in the user's startup list (on Windows, a "Run" entry in the
user's part of the registry). `openAtLogin: enabled` is the entry itself; as the comment says,
`enabled` also switches it back on in Windows' own Startup apps, in case the user had switched it
off there, so turning it on in the menu really does turn it on. Nothing is saved in
`preferences.json`, since the system itself is the record. In a dev run it does nothing. Returns
the new settings, so the menu shows what actually happened; in a dev run that's still "off".

### `SettingsService.setAutoSend()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.setAutoSend -->

[`src/main/settings.ts`, lines 93–96](../../apps/desktop/src/main/settings.ts#L93-L96)

```ts
async setAutoSend(autoSend: boolean): Promise<Settings> {
  await this.save({ autoSend })
  return this.get()
}
```

<!-- /code -->

Saves "Send in Claude automatically" and returns the settings as they now are. It takes effect
from the next question: `ClaudeDesktop` reads it through its `autoSend()` dependency each time it
hands a question over.

### `SettingsService.setTheme()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.setTheme -->

[`src/main/settings.ts`, lines 98–106](../../apps/desktop/src/main/settings.ts#L98-L106)

```ts
/**
 * Light or dark mode for every Desktop Wizard window, whatever Windows uses: Electron's
 * `themeSource` sets what the pages see as prefers-color-scheme, which the styles follow.
 */
async setTheme(theme: Theme): Promise<Settings> {
  nativeTheme.themeSource = theme
  await this.save({ theme })
  return this.get()
}
```

<!-- /code -->

Switches every Desktop Wizard window between light and dark, and saves the choice.

- `nativeTheme.themeSource = theme`: Electron's `nativeTheme.themeSource` decides which mode the
  app's pages are told the system is in: `'dark'` or `'light'` overrides the system's own setting
  (`'system'`, the default, would follow it). The pages see it as the CSS media feature
  `prefers-color-scheme`, which both the hand-written dark styles in `styles.css` and Tailwind's
  `dark:` classes follow. So both windows switch at once, without the pages doing anything.
- `await this.save({ theme })`, `return this.get()`: saved for next time, and the new settings go
  back to the panel, which updates the Light mode switch.

### `SettingsService.setHabits()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.setHabits -->

[`src/main/settings.ts`, lines 108–112](../../apps/desktop/src/main/settings.ts#L108-L112)

```ts
/** Whether she wanders about, does her idle animations, and wears her hat (any of them). */
async setHabits(habits: Partial<Habits>): Promise<Settings> {
  await this.save(habits)
  return this.get()
}
```

<!-- /code -->

Saves Stand still, No idle animations, No hat or any mix of them, and returns the settings as
they now are. As its comment says, they're whether she wanders about, whether she does her idle
animations on her own, and whether she wears her hat.

- `habits: Partial<Habits>`: `Habits` (from `src/shared/types.ts`) is `standStill`, `noIdles` and
  `noHat`; `Partial` makes each optional, so the menu sends only the switch that was flipped, and
  the others are left as they were. `ipc.ts` has already checked that nothing else is in it.
- `await this.save(habits)`: `save()` merges what it's given into the preferences, so this needs
  nothing more.
- Unlike the theme, nothing else happens here: `ipc.ts` passes the result to
  `BubbleController.setHabits()`, which changes what she does at once, and tells her windows when
  the hat changes so they redraw her.

### `SettingsService.setHideInFullScreen()` and `SettingsService.setRobeColor()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.setHideInFullScreen,setRobeColor -->

[`src/main/settings.ts`, lines 114–124](../../apps/desktop/src/main/settings.ts#L114-L124)

```ts
/** Whether she steps out of the way of full-screen apps. */
async setHideInFullScreen(hideInFullScreen: boolean): Promise<Settings> {
  await this.save({ hideInFullScreen })
  return this.get()
}

/** Her robe's colour (`#rrggbb`), or null for the accent colour again. */
async setRobeColor(robeColor: string | null): Promise<Settings> {
  await this.save({ robeColor })
  return this.get()
}
```

<!-- /code -->

Save Hide in full-screen apps and the robe's colour, and return the settings as they now are.
Like `setHabits()`, neither does anything else itself: `ipc.ts` switches the full-screen watcher
on or off, and sends the new colour to her windows so she changes as it's picked.

### `SettingsService.setFavoriteApp()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.setFavoriteApp -->

[`src/main/settings.ts`, lines 126–131](../../apps/desktop/src/main/settings.ts#L126-L131)

```ts
/** Stars a Google app on the apps page, or takes its star away. */
async setFavoriteApp(id: string, favorite: boolean): Promise<Settings> {
  const others = (this.prefs.favoriteApps ?? []).filter((favoriteId) => favoriteId !== id)
  await this.save({ favoriteApps: favorite ? [...others, id] : others })
  return this.get()
}
```

<!-- /code -->

Stars one of Google's apps on the apps page, or takes the star away, and returns the settings
with the new list, which the panel adopts.

- `const others = (...).filter((favoriteId) => favoriteId !== id)`: the list without this app,
  whatever it was before. So starring twice doesn't add it twice.
- `favorite ? [...others, id] : others`: starring adds it at the end; unstarring leaves it out.
  The order here doesn't matter: the page shows starred apps first but in their usual order
  (`orderApps()` in `src/shared/googleApps.ts`).

### `SettingsService.bubbleAnchor` and `SettingsService.setBubbleAnchor()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.bubbleAnchor,setBubbleAnchor -->

[`src/main/settings.ts`, lines 133–139](../../apps/desktop/src/main/settings.ts#L133-L139)

```ts
get bubbleAnchor(): BubbleAnchor | null {
  return this.prefs.bubbleAnchor ?? null
}

async setBubbleAnchor(anchor: BubbleAnchor): Promise<void> {
  await this.save({ bubbleAnchor: anchor })
}
```

<!-- /code -->

Where the character lives. `get bubbleAnchor()` is a _getter_: it's read like a property
(`settings.bubbleAnchor`, in `start()`), but runs this code. It returns `null` if the character
has never been moved, and `BubbleController` then uses the bottom-right corner of the main
display. `setBubbleAnchor()` is called by `onAnchorChange` in `start()` each time the character
settles near the other bottom corner or on another display.

### `SettingsService.characterScale` and `SettingsService.setCharacterScale()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.characterScale,setCharacterScale -->

[`src/main/settings.ts`, lines 141–148](../../apps/desktop/src/main/settings.ts#L141-L148)

```ts
/** Her size as chosen in Settings, or null if it's never been changed. */
get characterScale(): number | null {
  return this.prefs.characterScale ?? null
}

async setCharacterScale(scale: number): Promise<void> {
  await this.save({ characterScale: scale })
}
```

<!-- /code -->

The character's size, saved the same way as where she lives. As the comment says, the getter
returns her size as chosen (under Size in the settings menu), or `null` if it's never been
changed; `start()` passes it to `BubbleController` as `initialScale`, which starts her at her
usual size for `null`. `setCharacterScale()` is called by the `characterSetSize` handler in
`registerIpc()` each time the user makes her smaller or bigger. It saves the size the user asked
for, even when her screen only has room for less.

### `SettingsService.save()`

<!-- code: apps/desktop/src/main/settings.ts#SettingsService.save -->

[`src/main/settings.ts`, lines 150–157](../../apps/desktop/src/main/settings.ts#L150-L157)

```ts
private async save(changes: Preferences): Promise<void> {
  this.prefs = { ...this.prefs, ...changes }
  // One write at a time, in order, so an older save can't finish last and overwrite a newer one.
  const snapshot = this.prefs
  const write = this.saving.then(() => writeJsonFile(this.preferencesPath, snapshot))
  this.saving = write.catch(() => {})
  await write
}
```

<!-- /code -->

Merges the changes into the preferences in memory, then writes the whole object to the file.
Writes are queued: each one starts only after the previous one has finished.

- `{ ...this.prefs, ...changes }`: later properties win, so only the changed fields are replaced.
- `const snapshot = this.prefs`: the preferences as they are now, including this change. A queued
  write may start a little later, but it writes exactly this.
- `this.saving.then(() => writeJsonFile(this.preferencesPath, snapshot))`: waits for the previous
  write, then writes this one. Without the queue, two saves close together could finish in the
  wrong order and leave the older preferences on disk.
- `writeJsonFile(...)`: writes to a temporary file and then renames it over the old one, so a
  crash mid-write can't leave a half-written file.
- `this.saving = write.catch(() => {})`: the next save waits for this one, but a failed write
  mustn't stop all later saves, so the queue's copy ignores the error.
- `await write`: the caller still gets this write's own result, so a failure is reported to
  whoever asked for the save.

## `src/main/tray.ts`: the tray icon

The icon in the Windows notification area (by the clock), or in the menu bar on a Mac. Clicking
it opens the panel, and its right-click menu has Open and Quit. It matters because the app has no
taskbar button, Dock icon or window frame: this is the one place that always shows the app is
running and offers a way to quit. The icon is the tenant's `logo.png` (for Desktop Wizard, her
hat), or a plain circle in the accent colour if the tenant has none.

### `logos`, `logoPath`, `TRAY_SIZE` and `SCALE_FACTORS`

<!-- code: apps/desktop/src/main/tray.ts#logos,logoPath,TRAY_SIZE,SCALE_FACTORS -->

[`src/main/tray.ts`, lines 4–15](../../apps/desktop/src/main/tray.ts#L4-L15)

```ts
// The tenant's logo. Only a PNG can be used: Windows can't draw a
// tray icon from SVG. `?asset` makes the build copy the file and gives its path at runtime.
const logos = import.meta.glob<string>('@tenant/logo.png', {
  query: '?asset',
  import: 'default',
  eager: true,
})

const logoPath = Object.values(logos)[0]

/** The tray icon is 16px at 100% display scaling; Windows picks the size for each scaling. */
const TRAY_SIZE = 16

const SCALE_FACTORS = [1, 1.25, 1.5, 2]
```

<!-- /code -->

- `import.meta.glob<string>('@tenant/logo.png', {`: a Vite build feature. At build time it finds
  every file matching the pattern and puts them in an object, keyed by path. Unlike a plain
  `import`, it doesn't break the build when nothing matches: a tenant with only a `logo.svg` just
  gets an empty object.
- `query: '?asset'`: an electron-vite feature for the main process. The build copies the file into
  its output and the import gives the file's path at run time, rather than its contents.
- `import: 'default', eager: true`: take each match's default export (the path) straight away,
  rather than a function that loads it later.
- `Object.values(logos)[0]`: the logo's path, or `undefined` if the tenant has no `logo.png`.
- `TRAY_SIZE = 16`: tray icons are 16×16 at 100% display scaling. `SCALE_FACTORS` are the common
  Windows scalings (100%, 125%, 150%, 200%) that get an image of their own.

### `createTray()`

<!-- code: apps/desktop/src/main/tray.ts#createTray -->

[`src/main/tray.ts`, lines 17–34](../../apps/desktop/src/main/tray.ts#L17-L34)

```ts
export function createTray(options: {
  appName: string
  accentColor: string
  onOpen: () => void
  onQuit: () => void
}): Tray {
  const tray = new Tray(trayImage(options.accentColor))
  tray.setToolTip(options.appName)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Open ${options.appName}`, click: options.onOpen },
      { type: 'separator' },
      { label: 'Quit', click: options.onQuit },
    ]),
  )
  tray.on('click', options.onOpen)
  return tray
}
```

<!-- /code -->

Called once from `start()`, which keeps the returned `Tray` in the module-level `tray` variable.

- `new Tray(trayImage(options.accentColor))`: adds the icon, using the image from
  [`trayImage()`](#trayimage).
- `tray.setToolTip(options.appName)`: the text shown when the mouse rests on the icon.
- `Menu.buildFromTemplate([...])`: builds the right-click menu from a list of items: a label and a
  `click` function, or a separator.
- `tray.on('click', options.onOpen)`: a left-click opens the panel too.

### `trayImage()`

<!-- code: apps/desktop/src/main/tray.ts#trayImage -->

[`src/main/tray.ts`, lines 36–61](../../apps/desktop/src/main/tray.ts#L36-L61)

```ts
/**
 * The logo, resized smoothly for each display scaling (letting Windows shrink the 512px image
 * itself looks jagged). A tenant without logo.png gets a plain circle in its accent colour.
 */
function trayImage(accentColor: string): NativeImage {
  const logo = logoPath ? nativeImage.createFromPath(logoPath) : null
  if (!logo || logo.isEmpty()) {
    const size = TRAY_SIZE * 2
    return nativeImage.createFromBitmap(circleBitmap(size, accentColor), {
      width: size,
      height: size,
      scaleFactor: 2,
    })
  }
  const image = nativeImage.createEmpty()
  for (const scaleFactor of SCALE_FACTORS) {
    const size = Math.round(TRAY_SIZE * scaleFactor)
    image.addRepresentation({
      scaleFactor,
      width: size,
      height: size,
      buffer: logo.resize({ width: size, height: size, quality: 'best' }).toPNG(),
    })
  }
  return image
}
```

<!-- /code -->

Builds the icon image. A _NativeImage_ is Electron's image object, and one NativeImage can hold
several versions of the same picture (_representations_), one per display scaling.

- `nativeImage.createFromPath(logoPath)`: loads the PNG. If the file can't be read or decoded,
  the image is empty (`isEmpty()`), and the fallback is used as if there were no logo.
- `nativeImage.createFromBitmap(circleBitmap(size, accentColor), {`: the fallback, made from raw
  pixels drawn by [`circleBitmap()`](#circlebitmap) at 32×32. `scaleFactor: 2` says that bitmap
  is meant for 200% scaling, so the image counts as 16×16 and is scaled down on a 100% display.
- `nativeImage.createEmpty()`, `image.addRepresentation({`: starts with an empty image and adds
  the logo at 16, 20, 24 and 32 pixels, one per scaling. The icon on each display then uses the
  version made for its scaling.
- `logo.resize({ width: size, height: size, quality: 'best' }).toPNG()`: the logo file is 512×512.
  Shrinking it here with the best-quality filter looks smooth, while leaving Windows to shrink it
  that far looks jagged (as the comment says).

## `src/main/trayIcon.ts`: drawing the fallback tray icon

Draws a tray icon in code: a filled circle in the tenant's accent colour. `trayImage()` uses it
only for a tenant that has no `logo.png`. It has no Electron imports, so `tests/trayIcon.test.ts`
can check the pixels directly.

### `circleBitmap()`

<!-- code: apps/desktop/src/main/trayIcon.ts#circleBitmap -->

[`src/main/trayIcon.ts`, lines 1–22](../../apps/desktop/src/main/trayIcon.ts#L1-L22)

```ts
/**
 * A filled, anti-aliased circle as raw premultiplied BGRA pixels: the format
 * nativeImage.createFromBitmap expects on Windows. The tray icon for a tenant without logo.png.
 */
export function circleBitmap(size: number, hexColor: string): Buffer {
  const [r, g, b] = parseHexColor(hexColor)
  const pixels = Buffer.alloc(size * size * 4)
  const centre = size / 2
  const radius = size / 2 - 0.5
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x + 0.5 - centre, y + 0.5 - centre)
      const alpha = Math.min(1, Math.max(0, radius - distance + 0.5))
      const i = (y * size + x) * 4
      pixels[i] = Math.round(b * alpha)
      pixels[i + 1] = Math.round(g * alpha)
      pixels[i + 2] = Math.round(r * alpha)
      pixels[i + 3] = Math.round(255 * alpha)
    }
  }
  return pixels
}
```

<!-- /code -->

Returns the raw pixels of a `size`×`size` image: a circle filling the square, with a smooth edge.

- `Buffer.alloc(size * size * 4)`: four bytes per pixel, all zero to begin with (fully
  transparent). Pixels go row by row, so pixel (x, y) starts at byte `(y * size + x) * 4`.
- `Math.hypot(x + 0.5 - centre, y + 0.5 - centre)`: the distance from the middle of this pixel to
  the centre of the circle.
- `Math.min(1, Math.max(0, radius - distance + 0.5))`: how much of the pixel the circle covers,
  roughly. 1 when the pixel's middle is at least half a pixel inside the edge, 0 when it's at
  least half a pixel outside, and in between on the edge. This smooth edge is called
  _anti-aliasing_; without it the circle would look jagged.
- `radius = size / 2 - 0.5`: leaves half a pixel of room so the soft edge fits inside the square.
- `pixels[i] = Math.round(b * alpha)`: the bytes go blue, green, red, alpha (_BGRA_), the order
  Windows uses. Each colour is multiplied by the coverage (_premultiplied_ alpha), which is the
  form `nativeImage.createFromBitmap` expects.

### `parseHexColor()`

<!-- code: apps/desktop/src/main/trayIcon.ts#parseHexColor -->

[`src/main/trayIcon.ts`, lines 24–28](../../apps/desktop/src/main/trayIcon.ts#L24-L28)

```ts
export function parseHexColor(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!match) throw new Error(`Not a #RRGGBB colour: ${hex}`)
  return [parseInt(match[1]!, 16), parseInt(match[2]!, 16), parseInt(match[3]!, 16)]
}
```

<!-- /code -->

Turns `#RRGGBB` into three numbers from 0 to 255.

- `/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i`: exactly a `#` and three pairs of hex digits;
  the `i` flag allows upper or lower case. The short form `#fff` is rejected.
- `parseInt(match[1]!, 16)`: reads one pair as a base-16 number. The `!` tells TypeScript the
  group is definitely there (the regex matched), because this project's settings make it treat
  any array element as possibly missing.

## `src/main/env.d.ts`: types for Vite's build features

A `.d.ts` file holds only type information and produces no code. This one lets TypeScript
understand the build-time features `tray.ts` uses, which plain TypeScript doesn't know about.

<!-- code: apps/desktop/src/main/env.d.ts -->

[`src/main/env.d.ts`, lines 1–9](../../apps/desktop/src/main/env.d.ts#L1-L9)

```ts
// Vite's additions to TypeScript for the main process, e.g. import.meta.glob and `?asset` imports.
/// <reference types="vite/client" />
/// <reference types="electron-vite/node" />

/**
 * The edition's Google client from tenants/<TENANT>/google.local.json (kept out of git), or null
 * without one. Put in by electron.vite.config.ts at build time.
 */
declare const __LOCAL_GOOGLE_CLIENT__: unknown
```

<!-- /code -->

- `/// <reference types="vite/client" />`: a _triple-slash directive_, which pulls in another
  package's type declarations. Vite's declarations add `import.meta.glob` and Vite's other
  `import.meta` extras.
- `/// <reference types="electron-vite/node" />`: electron-vite's declarations describe its
  special imports for the main process; for example, a `?asset` import is a file path (a
  `string`).
