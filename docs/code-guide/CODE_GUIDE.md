# Desktop Wizard: Code Guide

A walk through the whole project: what every file is for, and the actual code of every function
and method with an explanation of what it does and why. It covers the general edition of Desktop
Wizard, for anyone: a small pixel-art wizard who stands on the taskbar (or above the Dock on a
Mac) and opens a panel when clicked. From the panel, a question goes to the Claude Desktop app,
in the user's own Claude account; once they've signed in with Google, the Mail page reads their
Gmail inbox; and Google's apps open in the browser in that account. There are screenshots,
spells, a screen saver and a few settings too, and, left alone, she gets on with a life of her
own: strolling, habits, performances and reactions.

Desktop Wizard began as one company's desktop assistant. That edition, for Morse Micro, is kept
unchanged on the `morse-micro` branch, with the guide that describes it; this guide is about the
edition on `main`, whose tenant is `tenants/desktop-wizard/`. The repository is
`Camby10101/Desktop-Wizard` on GitHub.

The project was called Desktop Assist at first, and a few names only developers see still say
so: the npm packages (`desktop-assist` at the root and `@desktop-assist/desktop` for the app) and
the environment variables a developer can set (`DESKTOP_ASSIST_DEV_CONFIG` and
`DESKTOP_ASSIST_DEV_USER_DATA` for a dev run, `DESKTOP_ASSIST_RELEASE_KEY` for signing a
release).

This page is the overview. The code itself is in the [code walkthrough](#6-code-walkthrough),
one page per area of the app.

Contents:

1. [Background: how an Electron app is put together](#1-background-how-an-electron-app-is-put-together)
2. [How the pieces work together](#2-how-the-pieces-work-together)
3. [Repository root](#3-repository-root)
4. [Tenants (branding)](#4-tenants-branding)
5. [Desktop app configuration](#5-desktop-app-configuration)
6. [Code walkthrough](#6-code-walkthrough)
7. [Tests (`tests`)](#7-tests-tests)

---

## 1. Background: how an Electron app is put together

An Electron app is a Chromium browser and Node.js bundled together. It runs as several
processes, and the code is split the same way:

- **Main process** (`apps/desktop/src/main`): Node.js, one per app. Creates the windows, reads
  and writes files, owns the tray icon and screen capture, signs in to Google and reads Gmail, and
  hands questions to the Claude Desktop app.
- **Renderer** (`apps/desktop/src/renderer`): Chromium, one per window. Draws the UI with
  HTML, CSS and React. It **cannot** touch files, the network or the operating system.
- **Preload** (`apps/desktop/src/preload`): runs inside each renderer before the page loads,
  and hands the page a small, safe set of functions (`window.assist`).
- **Shared** (`apps/desktop/src/shared`): bundled into all three. Types and constants every
  side must agree on.

The renderer and the main process talk over **IPC** (inter-process communication): the
renderer sends a named message (a _channel_), and the main process handles it and optionally
replies. The main process can also push messages to the renderer, for example the inbox each
time it's checked. Every channel is listed in `src/shared/ipc.ts`.

**Why two windows?** The bubble and the panel are separate, transparent, always-on-top windows.
Both load the same web page; the URL's `?view=bubble` or `?view=panel` decides which UI it
shows. Keeping the bubble in its own tiny window means it never resizes when the panel opens (no
flicker), and only a small window (96×104 at the character's usual size) moves around during a
drag or a walk. (The bubble is now a small animated character standing on the taskbar, but the
code still calls it the bubble.) More kinds of window come and go: `?view=clones`, for thirty
seconds when her Clones spell is cast, `?view=vision`, for the few seconds of one of the
character's habits, `?view=spell`, for the eight of her spells drawn over the screen (all but
Clones, Teleport and Familiar), `?view=familiar`, `?view=trick` and `?view=battle`, for her cat
and her performances, and `?view=screensaver`, one over the whole of each display while the
screen saver is on.

**Click-through.** The panel window is a large rectangle, but most of it is transparent. So
that you can still click whatever is underneath those empty areas, the panel window starts out
_ignoring the mouse_. Windows still forwards pointer movement to the page, and while the pointer
is over a real piece of UI (anything marked `data-hit`), the page asks the main process to switch
mouse input back on. Each time the panel is shown, this is reset from the pointer's actual
position. The bubble window is **not** click-through: it's barely bigger than the bubble, and
depending on Windows' mouse forwarding there made clicks occasionally fall through the bubble
to the window behind it.

**Questions go to Claude Desktop.** The panel's text box doesn't chat with Claude itself: asking
opens a new chat in the Claude Desktop app with the question typed in, in the person's own Claude
account, so it counts against their own usage, and (on Windows, unless the user turns it off)
presses Enter there to send it. If Claude Desktop isn't installed, the panel says so and links to
its download page. Desktop Wizard has no Claude sign-in and no API key.

**Google sign-in and Mail: where Google is called, and how you're signed in.** Only the main
process talks to Google. You sign in with Google in your browser; the app keeps the resulting
_refresh token_ (a long-lived "stay signed in" pass) encrypted on disk, and uses it for
short-lived _access tokens_ for the Gmail API. The sign-in uses PKCE and a listener on this PC
only, so there's no secret in the app that matters. The app only ever reads mail: the Mail page
lists the newest emails in the inbox, searches all mail and shows an email as plain text, and new
mail puts a dot on the Mail icon. The pages only ever learn who is signed in and the emails as
text, never a token. A tenant without a Google client ID simply has no sign-in.

**Google's apps.** The apps page has seventeen of Google's apps (Gmail, Calendar, Drive, Docs and
so on), starred favourites first. Clicking one opens it in the browser, in the signed-in Google
account if there is one. The page sends only the app's ID; the main process makes the address,
so a page can't open anything else that way.

---

## 2. How the pieces work together

**Starting up** (`src/main/index.ts` → `start()`)

1. Validate `tenant.json` (with a dev run's overrides, if any), create the bubble and panel
   windows (both hidden), load the saved draft from disk, and load preferences.
2. Create the `BubbleController` (the bubble's state machine, with the character at the size
   saved last time), `Vision`, `SpellEffects`, `Clones` and her familiar's window (the windows for
   her vision, her spells and her cat), her performances, the `castSpell` function behind the
   Spells menu, the `ScreenSaver` and the `ScreenshotService`. Then a `ClaudeDesktop`, which hands
   questions to Claude Desktop; the `GoogleAccount`, with its sign-in kept encrypted in
   `google.bin`; `Mail`, which keeps the inbox up to date and remembers in `mail.json` what the
   user has seen; and, with `updates`, an `Updater` for Check for updates. Then the IPC handlers
   and tray.
3. `google.init()` reads the saved Google sign-in, without asking Google anything. If there is
   one, `Mail` starts checking the inbox. Without a Google client ID in `tenant.json`, the Mail
   page says sign-in isn't set up, and nothing else changes.
4. Once both pages have painted, `controller.start()` stands the character on the taskbar in its
   saved corner (bottom-right of the main display the first time), shows it, and starts the wait
   for the first thing it does on its own. The bubble's page shows her forming out of white motes
   as it starts (her `appear` pose, `BubbleView`).

**Asking in Claude Desktop** (see [Claude Desktop](8-claude-desktop.md))

1. Enter or **Ask in Claude** → `Panel.askInClaudeDesktop()` → IPC `assist:claude-desktop-ask`
   with the text → `ClaudeDesktop.ask()`.
2. `ask()` checks there's a question, that it's at most 12,000 characters (Claude Desktop cuts
   longer ones short), and that Claude Desktop is installed (something opens `claude://` links).
   If it isn't, the panel says so, with a link to Claude Desktop's download page.
3. Any attached screenshots are copied to the clipboard as one image
   (`ScreenshotService.forClipboard()` stacks several).
4. The link `claude://claude.ai/new?q=…` opens a new chat in Claude Desktop with the question
   typed in but not sent, in the person's own Claude account, so it counts against their own
   usage. `ask()` returns, and the panel closes and the draft is cleared. Desktop Wizard never
   calls Claude itself.
5. In the background (`ClaudeDesktop.finish()`), with **Send in Claude automatically** on and a
   question typed, `sendInClaude()` runs a hidden PowerShell helper (on Windows; a Mac doesn't
   offer the setting yet). Using Windows UI Automation, it waits until the focused text box
   belongs to Claude Desktop and holds exactly the question, then presses Ctrl+V (if there's a
   screenshot) and Enter, checking again before each key. Claude answers.
6. If it can't send (or the setting is off, or there's only a screenshot), nothing is pressed
   anywhere else, and a notification says what's left: press Ctrl+V to add the screenshot, or
   press Enter in Claude. If Claude's box already had other text in it (an unsent draft), nothing
   is pressed either, and the notification asks the user to check the question. Clicking a
   notification opens the panel.

**Signing in with Google** (see [Google sign-in and Mail](3-google.md))

1. **Sign in with Google**, on the Mail page, the Google apps page or in Settings →
   `window.assist.google.signIn()` → IPC `assist:google-sign-in` → `GoogleAccount.signIn()`. The
   state becomes `signing-in`, the panel says to finish in the browser, and the call returns at
   once; the panel follows along through `assist:google-state`.
2. `listenForRedirect()` starts a tiny web server on `127.0.0.1`, on a port the system picks, on
   this PC only. `signIn()` builds the address of Google's sign-in page, with the app's client ID,
   the server's address to come back to, what it asks for (who the user is, and reading their
   mail), a fresh PKCE challenge and a fresh `state`, and opens it in the default browser.
3. The user signs in at Google and allows Desktop Wizard to read their mail, and Google sends the
   browser back to `http://127.0.0.1:<port>/?code=…`. The little server answers "You can close
   this tab" and shuts down.
4. `signIn()` checks `state`, then swaps the code (plus the PKCE secret that only this app knows)
   for tokens. The refresh token, and who it's for, are saved encrypted (`SecretStore`, through
   Electron's `safeStorage`). The state becomes `signed-in`, the panel comes back, and `Mail`
   starts checking the inbox.
5. **Sign out** (in Settings) forgets the tokens, deletes the saved sign-in and asks Google to
   revoke it. The pages only ever learn whether someone is signed in and who, never a token.

**Mail** (when someone is signed in; see [Google sign-in and Mail](3-google.md))

1. Then and every 2 minutes, `Mail` asks the Gmail API for the 25 newest emails in the inbox,
   with an access token `GoogleAccount` renews as it runs out, and broadcasts the list
   (`assist:mail-feed`). It only ever reads: the one Gmail permission it asks for is read-only.
2. An unread email newer than the newest the Mail page has shown is new: the Mail icon gets a dot,
   and when one arrives she hops up holding a scroll. Opening the Mail page and leaving it
   (`window.assist.mail.markSeen()`) marks what it showed as seen, remembered in `mail.json`.
3. The Mail icon swaps the card to the Mail page, which lists the inbox
   (`window.assist.mail.get()`, checking again if the last check is more than a few seconds old)
   and can search all the user's mail as Gmail's search box does (`mail.search()`).
4. Clicking an email → `mail.open(id)` → `Mail.open()` fetches it and turns it into plain text in
   the main process, HTML included, so nothing in an email can run or load a picture. **Ask Claude
   about it** puts the email into the text box; **Open in Gmail** opens its conversation in the
   browser, in the signed-in account, and closes the panel.

**Google's apps**

1. The Apps icon swaps the card to the Google apps page (`GoogleAppsPage`): seventeen of Google's
   apps (`GOOGLE_APPS` in `src/shared/googleApps.ts`), starred ones first (`orderApps()`). The
   star on a tile → `settings.setFavoriteApp()` saves the app's ID (`favoriteApps` in
   `preferences.json`).
2. Clicking an app → `window.assist.apps.open(id)` → IPC `assist:apps-open` with just the app's
   ID. The main process makes the address itself (`googleAppUrl()`), adding the signed-in
   account's email so the app opens in that account even when the browser is signed in to
   several, opens it in the browser, and closes the panel. Without a Google sign-in the app opens
   in whichever account the browser has.
3. **More Google apps** opens Google's own list of its products in the browser.

**Uninstall**

Settings → **Uninstall Desktop Wizard** (click twice) → IPC `assist:app-uninstall` →
`uninstallApp()` in `src/main/platform.ts`. On Windows, `uninstall()` in `src/main/uninstall.ts`
turns off Start with Windows, starts the installer's "Uninstall Desktop Wizard.exe" and quits; on
a Mac, the app goes to the Bin. The data folder and screenshots are kept.

**Check for updates** (when the tenant has `updates`)

1. Settings → **Check for updates** → `window.assist.updates.check()` → IPC
   `assist:updates-check` → `Updater.checkAndInstall()` in `src/main/updates.ts`, which the call
   doesn't wait for; the menu row follows along through `assist:update-state`.
2. `Updater` asks GitHub's API for the tenant's repository's releases and takes the highest
   version with its installer attached. With no release, or none newer than this copy
   (`app.getVersion()`), the row says it's up to date, or that a newer version is out without its
   installer attached yet.
3. Otherwise it downloads the installer attached to the release (from the repository's own
   releases only) into `%TEMP%\Desktop Wizard update`, showing the percentage, and checks its size
   and SHA-256 against GitHub's, and its signature (the release's `.sig`) against the release
   key's public half in `tenant.json`; a file that doesn't match, or isn't signed, is deleted and
   never run.
4. On Windows, it starts the installer on its own with `--updated /S --force-run` (an update,
   silently, and start the app again after), shows a notification ("Updating to …") and quits.
   The installer waits for the app to close, replaces it and starts the new version; the user's
   data is kept. On a Mac, the release's zip takes the old app's place the same way. A
   development run stops after downloading.

**Typing in the text box**

`Composer` textarea → `Panel.changeDraft()` → `window.assist.notes.setText()` →
`NotesStore.setText()`. The store keeps the draft in memory and writes `notes.json` about half a
second after you stop typing, so an unsent message survives a restart.

**Taking a screenshot**

Camera icon → `Panel.runAction('screenshot')` → IPC `assist:invoke-action` → the `screenshot`
handler in `src/main/actions.ts` → `BubbleController.whileHidden()` hides both windows, waits for
the screen to repaint, then `ScreenshotService.capture()` saves the PNG. The windows come back and
the page shows a "Screenshot saved" toast. **Attach screenshot** then adds it to the draft as a
chip, and it goes with the next question: put on the clipboard and pasted into Claude Desktop.

**Size**

1. Settings (the gear) → **Size**, near the top of the settings menu (`SizeControl`), with Smaller
   and Bigger buttons. Each goes one step through `CHARACTER_SIZES` in `src/shared/geometry.ts`
   (from half her usual size to six times it), and no bigger than fits her screen (`nextSize()` in
   `lib/sizes.ts`).
2. A button → `window.assist.character.setSize()` → IPC `assist:character-set-size` →
   `BubbleController.setScale()`, then `SettingsService.setCharacterScale()` saves it
   (`characterScale` in `preferences.json`).
3. The controller keeps her to the biggest size at which her panel, with all its icons, still fits
   her display (`largestSize()`). She grows or shrinks where she stands, her feet on the taskbar,
   and both windows are resized to match (`bubbleMetrics()` and `panelLayout()` give everything's
   size and place at a size).
4. The new size is broadcast (`assist:size-changed`): the bubble's page draws her at it, and the
   panel moves the chat card and the icons out to suit. A smaller screen (or dropping her on one)
   shrinks her the same way, and she grows back to the size chosen once there's room again.

**Spells**

1. The wand icon → `Panel.runAction('spells')` opens the spells menu (`SpellsMenu`) beside it, with
   her eleven spells (`SPELLS` in `src/shared/spells.ts`). Picking one closes the menu →
   `window.assist.character.castSpell()` → IPC `assist:character-cast-spell` → `castSpell` in
   `src/main/index.ts`, which closes the panel, so the spell can be seen, and casts it:
   - **Clones**: `Clones.start()` with where she stands (`BubbleController.standing`), while she
     does her little `spell` fidget (`BubbleController.act()`). `Clones`
     (`src/main/bubble/clones.ts`) opens one see-through window along the bottom of her display
     (`cloneStrip()`), which never takes the mouse or the focus, with where she stands, her size,
     the accent colour and when they end in its address (`?view=clones&…`). That window's page,
     `ClonesView`, draws ten of her at her size and moves them itself, each wandering up and down
     the taskbar and stopping now and then, sometimes to wave (`lib/clones.ts`). They fade in, and
     out just before `Clones` closes the window thirty seconds later. Casting it again before then
     starts a new lot.
   - **Teleport**: `BubbleController.teleport()`: she dissolves into white motes (`vanish`), her
     window moves somewhere else along the taskbar near her corner (`wander.walkTarget()`), and she
     forms out of the motes there (`appear`).
   - **Familiar**: `Familiar.start()` (`src/main/familiar.ts`) with where she stands, while she
     does her little `spell` fidget: her black cat comes to her side for a minute, in a strip of
     its own along the taskbar.
   - **The other eight** (Butterflies, Starfall, Fireworks, Blizzard, Thunderstorm, Phoenix, Vortex
     and Explosion): `SpellEffects.start(spell)` (`src/main/bubble/spellEffects.ts`) opens a
     see-through window over her display's work area (`?view=spell&…`), and she plays the pose that
     goes with the spell (`CAST_POSE` in `src/shared/spells.ts`, through
     `BubbleController.act()`): her little `spell` fidget, a twirl, levitating, a butterfly coming
     to her finger, or her chant. Its page, `SpellView`, draws the spell as pixel art on a canvas,
     with the drawing function `SPELL_ART` picks: starfall's and the explosion's in
     `lib/spellArt.ts` (from `lib/spellMotion.ts`), the rest a file each in `lib/spells/`, all a
     pixel at a time through `lib/pixels.ts`. So shooting stars streak down the screen for ten
     seconds, rockets burst over it, snow blows and frost creeps in, a storm rolls over with
     lightning, a bird of fire loops across, a vortex swirls and implodes, or a swarm of butterflies
     flutters away.
   - **Explosion**, in particular: she chants for fifteen seconds while a pillar of magic circles
     rises above her, one after another, with a column of light and sparks; then the explosion goes
     off in the middle of the screen (a flash, a fireball, a shock wave and sparks). If someone
     clicks her or picks her up before the chant is done, it stops, and `onPoseChange` in
     `index.ts` calls the explosion off too (`SpellEffects.chanting`).
2. Anything the user does (a click, a drag) stops a spell's pose as it stops a fidget, and each
   effects window closes itself when its spell is over (`SPELL_EFFECT_MS`).

**Screen saver**

1. The sunset icon → `Panel.runAction('screensaver')` → IPC `assist:invoke-action` → the
   `screensaver` handler in `src/main/actions.ts` closes the panel and calls
   `ScreenSaver.start()` (`src/main/screenSaver.ts`).
2. `ScreenSaver` opens a window over the whole of every display (`?view=screensaver&…`), in front
   of the taskbar too (the `'screen-saver'` always-on-top level, set in `index.ts`), the one on her
   display taking the keyboard focus. Each page is told its scene (the sunset on her display, the
   stars on the others), when it started and the accent colour. Meanwhile
   `BubbleController.sleep()` has her dissolve into white motes and hides her window, and nothing
   can open the panel or pick her up.
3. Each page, `ScreenSaverView`, fades its screen to white over 1.5 seconds, then the scene in out
   of the white over 3.5 (`SCREEN_SAVER` in `src/shared/screenSaver.ts`), drawn as pixel art on a
   canvas by `lib/screensaver/`. On her screen: a banded evening sky with the sun setting behind
   rolling hills, clouds drifting, birds and fireflies, a dragon flying across the far sky every
   couple of minutes (`lib/screensaver/dragon.ts`: behind the hills, the other way and a different
   height each time), and her on the crest of the nearest hill, her back to us (her sprite's `back`
   pose, `gazeFrames()`, her arms drawn under her long hair), backlit, swaying in the breeze, her
   long shadow falling toward us. On the others: a night sky with stars falling without end.
4. Moving the mouse further than a bump of the desk would (`pointerWaker()` in
   `src/shared/screenSaver.ts`), a click, a scroll, a key, or the window losing the focus →
   `window.assist.screensaver.wake()` → IPC `assist:screensaver-wake` →
   `ScreenSaver.wakeFrom()`, which listens only to its own pages. It tells every page to fade away
   (`assist:screensaver-end`), closes the windows 0.8 seconds later, and `BubbleController.wake()`
   shows her window again: she forms out of white motes where she stood and gets on with her day.
   Plugging in or unplugging a screen ends it the same way; quitting closes it at once.

**Closing**

The Close icon → `Panel.runAction('close')` → IPC `assist:invoke-action` → the `close` handler in
`src/main/actions.ts`, or the tray's **Quit** → `BubbleController.farewell()`: the panel closes,
and she dissolves into white motes where she stands (her `vanish` pose: each pixel turns white,
goes, and a share of them rise as motes and fade to silver; `FADE` in `character/rig.ts`). Clicks
and drags are ignored meanwhile. When she's gone, 0.9 seconds later, the app quits, through the
`before-quit` handler, which saves the draft.

**Light or dark mode**

Settings (the gear) → **Light mode**, at the top of the settings menu →
`Panel.toggleTheme()` → `window.assist.settings.setTheme()` → IPC
`assist:settings-set-theme` → `SettingsService.setTheme()` sets Electron's
`nativeTheme.themeSource`, which every page sees as `prefers-color-scheme`, so both windows switch
at once, and saves the choice. Desktop Wizard is dark until the user switches, whatever Windows
uses; `SettingsService.init()` applies the saved mode before any window shows.

**Stand still, No idle animations and No hat**

Settings → **Stand still**, **No idle animations** or **No hat**, under Size (all off to start
with) → `window.assist.settings.setHabits()` with the one that was flipped → IPC
`assist:settings-set-habits` → `SettingsService.setHabits()` saves it (`standStill`, `noIdles`
and `noHat` in `preferences.json`), then `BubbleController.setHabits()` applies it at once. With
Stand still on she never walks on her own, not even back to her corner after being dropped far
from it (`wander.nextActivity()` gives a rest instead of a walk); with No idle animations on she
never fidgets, and only strolls; with both, she just stands, breathing and blinking, and no timer
runs at all. Spells still work either way. With No hat on (`noHat`), her hat comes off in everything
she
does: her windows are told (`assist:hat-changed`; her clones' and the screen saver's in their
address, `hat=off`), and `Character` redraws her frames without it (`setHat()` in `sprite.ts`:
from the front and side the rig leaves the hat out, and three-quarter on it uses
`DIAGONAL_HATLESS`, the picture with the top of her head drawn instead). Her hat trick is left out
of her habits meanwhile.

**Clicking the bubble**

`BubbleView` notes when the mouse button goes down, and on the click calls
`window.assist.bubbleClick(pressedAt)` → IPC `assist:bubble-click` →
`BubbleController.clickBubble(pressedAt)`. Collapsed, it opens the panel; open, it closes it. A
character that's walking stops where it is, and the panel opens beside it there.
Both windows can take the keyboard focus (a bubble that couldn't sometimes lost its mouse presses
on Windows), so pressing the bubble while the panel is open closes the panel as the button goes
down; the press time tells the controller that this click's job is done, and it doesn't reopen.

**The character on its own** (see [The bubble](4-bubble.md))

1. While the panel is closed, `BubbleController.scheduleActivity()` waits 8 to 20 seconds (5 to 12
   the first time), then `doActivity()` asks `wander.nextActivity()` what to do.
2. Usually it's a walk: `walkTo()` moves the bubble window along the taskbar a frame at a time, to
   somewhere else within 240 DIPs of its corner (`wander.walkTarget()`; further, and faster, when
   she's bigger), with the pose `walk-left` or `walk-right`. Once nobody has done anything with the
   character for 30 seconds, it's more often than not a fidget instead (a hop, a wave, a stretch, a
   sip of tea, a vision (rarely), a curtsy, gazing into a crystal ball, reading her spellbook, a
   little spell, levitating over a magic circle, a sit on the taskbar, a twirl, a butterfly landing
   on her finger, a doze, a glance about, juggling three glowing orbs, blowing magic bubbles, a
   will-o'-wisp going round her, a sneeze that bursts into sparkles or a little dance, never the
   same one twice in a row), which lasts as long as `FIDGET_MS` in `src/shared/character.ts` says.
3. Each change of pose is broadcast (`assist:pose-changed`), and `Character` in the bubble's page
   plays the matching frames of pixel art, facing the middle of the screen (drawn by the rig in
   `character/rig.ts`, animated by `character/sprite.ts`).
4. For the vision, `index.ts` also opens a window above her, from the top of the screen down to her
   feet (`Vision` in `src/main/bubble/vision.ts`, `?view=vision`), where `VisionView` draws a light
   falling on her and one of six little heroes (`lib/heroes.ts`, her own designs) coming down it to
   hover over her head and rising away, while she looks up at it. Both follow the timetable in
   `VISION` (`src/shared/character.ts`). Any other pose closes that window, and it closes itself
   when the habit's time is up.
5. Any change of mode (a click, a drag, a screenshot, the panel closing) stops whatever the
   character was doing on its own, where it is, and starts the 30 seconds again.
6. The settings **Stand still** and **No idle animations** take the walks or the fidgets (or both)
   out of this (see above).

**Dragging the bubble**

1. `BubbleView` sees the mouse pressed on the character and moved more than 5 pixels →
   `window.assist.bubbleDragStart()` → `BubbleController.startDrag()`. The change of mode stops
   anything the character was doing on its own, and its pose becomes `dragged`, so it dangles.
2. The controller notes where the character was grabbed and, 60 times a second, moves the bubble
   window to follow the mouse pointer (it reads the real pointer from the main process, which keeps
   it smooth across monitors with different scaling).
3. On release → `bubbleDragEnd()` → `endDrag()`: the display under the character is found, then the
   bottom corner on the side of it the character is on (`nearestCorner()`), and how far along the
   taskbar from that corner it was let go (`insetAt()`). If that display is too small for her size,
   she shrinks to fit (`fitScale()`). It falls straight down onto the taskbar, speeding up as it
   goes (`fall()`, with `wander.fallPosition()`). If it lands further from the corner than its zone
   (240 DIPs at her usual size), it then walks back, unless Stand still is on.
4. The new anchor (display + corner) is saved to `preferences.json` and broadcast to the panel,
   which re-lays itself out to open toward the middle of the screen: near the bottom-left corner the
   chat opens to the right of the character instead of the left. The panel opens from wherever the
   character stands. The character, told too, turns to face the middle of the screen.

---

## 3. Repository root

- `package.json`: The npm _workspaces_ root, named `desktop-assist`. `apps/*` are the packages
  (only `apps/desktop` for now). Its scripts (`dev`, `build`, `test`, `lint`, `typecheck`, `dist`,
  `dist:mac`) forward to the desktop app; `format` runs Prettier, `docs` refreshes the code
  walkthrough, `docs:pdf` and `docs:how` build the two PDFs, and `release:key` and `release` make
  the release key and publish a release.
- `package-lock.json`: Exact versions of every installed package, so every machine installs the
  same thing. Generated by npm; don't edit by hand.
- `.gitignore`: Keeps `node_modules/`, build output (`out/`, `dist/`) and logs out of git.
- `.gitattributes`: Keeps line endings as LF in git and on disk, matching Prettier.
- `.prettierrc.json`: Code formatting rules (no semicolons, single quotes, 100-character lines).
  Run `npm run format` to apply. Code inside the docs' Markdown is left alone, because it's copied
  from the source.
- `.prettierignore`: Files Prettier must not touch (build output, the lock file).
- `README.md`: What the app does and how to run, test and build it.
- `docs/GOOGLE_SETUP.md`: Setting up Google sign-in: a Google Cloud project with an OAuth client
  for a desktop app, whose client ID goes in `tenant.json`, and who can sign in.
- `docs/CLAUDE_DESKTOP_SETUP.md`: What a PC needs so questions open in Claude Desktop (Claude
  Desktop installed and signed in), and how to check it works.
- `docs/CUSTOMIZING.md`: Adding to the character (a habit, a toy or visitor, a reaction, a
  performance, a colour), and a map of where every part of her is.
- `docs/MAC.md`: Running on macOS: how Windows and Mac share one codebase, what works on a Mac so
  far, and what's still to do.
- `docs/RELEASING.md`: Releasing a new version: the release key, raising the version number,
  building and signing the installer, and publishing it as a GitHub release that Check for updates
  picks up; keeping releases safe, and what's locked down in the `.exe`.
- `docs/PLAN.md`: The plan the app was first built from: tech stack, architecture, milestones,
  decisions and open questions.
- `docs/how-it-works/` and `docs/how-it-works.pdf`: "How the code works", a guided tour of the app
  for someone learning the code, with diagrams and walkthroughs; this guide is the full reference
  beside it.
- `docs/code-guide/`: The Code Guide: this overview (`CODE_GUIDE.md`) and the code walkthrough
  pages (see section 6).
- `docs/CODE_GUIDE.pdf`: The whole Code Guide as one PDF, built from these pages by
  `npm run docs:pdf`.
- `scripts/code-guide.mjs`: Copies the real code into the walkthrough pages (`npm run docs`), and
  checks they're up to date (`npm run docs:check`, also run by `npm test`).
- `scripts/code-guide-pdf.mjs`: Builds `docs/CODE_GUIDE.pdf` from the pages (`npm run docs:pdf`).
- `scripts/how-it-works-pdf.mjs`: Builds `docs/how-it-works.pdf` from `docs/how-it-works/`
  (`npm run docs:how`).
- `scripts/release-signing.mjs`: Makes the release key (`npm run release:key`, once) and signs
  each release's installer with it (a step of `npm run dist`), so Check for updates will install
  it. The key itself lives outside the repository.
- `scripts/publish-installer.mjs`: The last step of `npm run dist`: puts the Windows installer
  just built, with its signature (if the edition updates from GitHub and so is signed), in
  `installer/windows/` at the top of the repository, so the newest one can be downloaded from the
  repository's page.
- `scripts/publish-release.mjs`: `npm run release`: publishes the release on GitHub in one go,
  tagged with the version, with the installer and its signature attached, and signs the Mac build
  once GitHub Actions has attached it.

---

## 4. Tenants (branding)

A _tenant_ is one edition's branding. The build includes exactly one, chosen by the `TENANT`
environment variable (default `desktop-wizard`, the general edition). This is what makes the app
easy to re-brand.

- `tenants/README.md`: How tenants work.
- `tenants/desktop-wizard/tenant.json`: `id` (must match the folder name), `appName` (also the
  name of the screenshots folder), `accentColor` (the highlight colour, and her robe's unless the
  user picks another), `actions` (which icons appear above the bubble, from the bubble upward: for
  Desktop Wizard Google's apps, Mail, screenshot, settings, spells, the screen saver and close),
  `startPage` (what the panel opens on: `ask`, the text box, by default, or `apps`, Google's apps,
  whose `actions` then must include `ask` to reach the text box), `google` (the app's Google OAuth
  client: its client ID, left blank until one is made, and the "client secret" Google gives a
  desktop app, which isn't really secret; the Mail icon needs it) and, optionally, `updates` for
  Check for updates in Settings (the GitHub repository releases come from, the release key's
  public half, and optionally GitHub's addresses). Desktop Wizard has no `updates` yet, so its
  Settings has no Check for updates. None of these are secret. See
  [`../GOOGLE_SETUP.md`](../GOOGLE_SETUP.md).
- `tenants/desktop-wizard/icon.png`: The app's icon: her face and hat on a lavender tile.
  electron-builder makes it the `.exe` icon, which Windows also shows for the Start menu shortcut,
  the installer and the uninstaller, and the Mac app's icon.
- `tenants/desktop-wizard/logo.png`: The tray icon: her hat. It would also be the `.exe` icon
  without `icon.png`. A tenant with only a `logo.svg` gets a plain circle in the accent colour in
  the tray and Electron's default icon for the `.exe`.

---

## 5. Desktop app configuration

All in `apps/desktop/`.

- `package.json`: The desktop app's own package. `productName` ("Desktop Wizard") becomes the
  app's name and its data folder (`%APPDATA%\Desktop Wizard`). Its `name` is
  `@desktop-assist/desktop`: the workspace names come from the repository's first name, Desktop
  Assist, and nothing outside the build sees them. `main` points Electron at the built main
  process. Scripts: `dev`, `build`, `typecheck`, `lint`, `test`, `dist` (build the Windows
  installer, sign it with the release key and put it in `installer/windows/`) and `dist:mac` (build
  the Mac app). Every library is a `devDependency` because the build bundles them; the installer
  ships no `node_modules`. `electron` is pinned to an exact version because the installer builder
  requires it.
- `electron.vite.config.ts`: Build config for electron-vite, which compiles the three parts (main,
  preload, renderer). Defines the import shortcuts `@shared` → `src/shared` and `@tenant` →
  `tenants/<TENANT>`, turns on React and Tailwind for the renderer, and minifies the renderer.
  For the main process it also reads the tenant's git-ignored `google.local.json`, if there is
  one, into `__LOCAL_GOOGLE_CLIENT__` (used by `start()` in `src/main/index.ts`; see
  [GOOGLE_SETUP.md](../GOOGLE_SETUP.md)).
- `electron-builder.cjs`: Installer config: app ID, product name, include only the built `out/`
  folder, use the tenant's `icon.png` (or, without one, its `logo.png`) as the icon, build a
  per-user one-click NSIS installer (`Desktop Wizard-Setup-<version>.exe`) into `dist/`, and, for
  a Mac, one app for Apple silicon and Intel as a disk image and a zip. It's JavaScript rather than
  YAML so the icon can follow `TENANT`. The app ID is `com.desktopwizard.app`: Windows knows an
  install by it, so each new version installs over the old one, and it must not change
  (`platform.ts` uses it too). `extraMetadata.name` makes the install folder `desktop-wizard`
  (otherwise it would be named after the npm workspace). `electronFuses` sets Electron's built-in
  switches in the `.exe`: it can't be run as plain Node or with `NODE_OPTIONS` or Node's debugger,
  it loads only `app.asar` and checks it against a checksum in the `.exe`, and cookies are
  encrypted on disk.
- `tsconfig.json`: Points TypeScript at the two configs below.
- `tsconfig.node.json`: TypeScript settings for code that runs in Node: main, preload, shared,
  tests and config files. Strict mode on.
- `tsconfig.web.json`: TypeScript settings for the renderer (browser code with React/JSX).
- `vitest.config.ts`: Test runner config: the same `@shared`/`@tenant` shortcuts, run
  `tests/**/*.test.ts` in Node.
- `eslint.config.mjs`: Lint rules: recommended JavaScript and TypeScript rules everywhere, React
  Hooks rules for the renderer, and Prettier compatibility.

---

## 6. Code walkthrough

Each page goes through its files in order. For every function, method, class and type it shows
the real code, with a link to the exact lines on GitHub, then explains what it does and why,
with notes on the lines that need them. Read them in order the first time; after that, jump to
the area you're working on.

1. [Shared code and the preload bridge](1-shared-and-preload.md):
   `src/shared` (sizes and layout constants, the character's sizes and where things sit at each,
   the character's poses, the timetable of her vision and the numbers for her clones, her spells,
   their timings and the pose she casts each with, the screen saver's timings and what wakes it,
   the action list, data types (her settings, the Google account and Mail among them), the IPC
   contract, chip labels and "how long ago", the Claude Desktop download link, and Google's apps
   with their order) and `src/preload` (the `window.assist` bridge between the pages and the main
   process).
2. [Main process: startup, IPC and app plumbing](2-main-startup.md):
   `index.ts` (startup and shutdown, casting her spells, the screen saver's windows, and setting
   up Claude Desktop, the Google account and Mail), `log.ts` (the problem log), `ipc.ts` (handling
   requests from the pages), `actions.ts`, `platform.ts` (what differs between Windows and macOS),
   `uninstall.ts`, `updates.ts` (Check for updates: the latest GitHub release, downloaded,
   checked against its signature and installed) with `scripts/release-signing.mjs` (signing
   releases), `tenant.ts`, `debugging.ts` (no debugging in an installed copy), `settings.ts`, the
   tray icon.
3. [Google sign-in and Mail](3-google.md):
   `google/loopback.ts` (the browser coming back to the app after signing in),
   `google/GoogleAccount.ts` (signing in with PKCE, keeping the sign-in, and access tokens for
   Gmail), `storage/SecretStore.ts` (the sign-in, encrypted on disk), `google/mailText.ts`
   (reading Gmail's answers, and turning an email's HTML into plain text) and `google/Mail.ts`
   (the inbox, what's new, searching, and opening an email), with the reasons it's built that way
   and what's tested.
4. [The bubble](4-bubble.md):
   `bubble/` (`BubbleController`, with the character's size, Stand still and No idle animations,
   her spells' poses, the teleport, going away for the screen saver and saying goodbye as the app
   closes, the layout maths, `wander.ts` with what the character does on its own and how it falls,
   `clones.ts` with her clones' window, `vision.ts` with the window of her vision's light and
   hero, `spellEffects.ts` with the window of her spells' effects, creating the windows, and the
   check that keeps the bubble in front after starting), and `screenSaver.ts` (the screen saver's
   windows, one over every display).
5. [The draft, screenshots and safe files](5-drafts-and-screenshots.md):
   `notes/NotesStore.ts`, `screenshots/` (including stacking several screenshots into one image
   for the clipboard), `storage/jsonFile.ts`.
6. [The pages: entry points, styles, hooks and views](6-renderer-pages.md):
   `src/renderer`: `index.html`, `main.tsx`, `styles.css`, `lib/` (including how her clones
   wander), `hooks/`, `BubbleView` (the character's page, where she forms out of white motes as
   the app starts), `ClonesView` (her clones' page), `VisionView` and `lib/heroes.ts` (the light
   of her vision and the six little heroes, her own designs, one of whom comes down it),
   `SpellView` (her spells' effects, drawn on a canvas), `ScreenSaverView` (the screen saver: the
   fade to white, her sunset or the starfall, and waking on any input) and `PanelView`
   (everything around the bubble: the card's pages, the icons and the menus).
7. [The UI components](7-renderer-components.md):
   `src/renderer/src/components`: the card (a speech bubble with its tail pointing at her mouth,
   holding the text box), the Google apps page, the Mail page and the pieces those pages share,
   the settings menu (with Light mode, her size: `SizeControl.tsx` and `lib/sizes.ts`, her robe's
   colour: `RobeColorControl.tsx` and `lib/robeColors.ts`, and the switches, each a `ToggleRow`),
   the spells menu, the action icons, screenshot chips, and the character, an original elf mage in
   pixel art drawn by code: `character/raster.ts` (a tiny rasteriser), `character/rig.ts` (her
   skeleton and the shapes on it), `character/props/` (the things drawn round her),
   `character/pictures.ts` (the parts drawn by hand), `character/sprite.ts` and `moves/` (her
   animations), `Character.tsx` (playing a pose's frames at a given size, facing a given way) and
   `character.css` (the colours); then her spells' effects in pixel art (`lib/spellMotion.ts`,
   `lib/pixels.ts`, `lib/spellArt.ts` and `lib/spells/`, the six newer spells a file each); and
   last the screen saver's scenes in `lib/screensaver/`.
8. [Claude Desktop: handing questions over](8-claude-desktop.md):
   `claudeDesktop.ts` (opening a question in the Claude Desktop app with a link, the screenshots
   on the clipboard, the notifications, checking it's installed), `sendInClaude.ts` (sending the
   question there: a hidden PowerShell helper that uses Windows UI Automation to find Claude's
   text box, then presses Ctrl+V and Enter) and what's tested.

**Keeping it current.** The code on these pages is not typed by hand: each block is a marker
like `<!-- code: apps/desktop/src/main/ipc.ts#registerIpc -->` that `npm run docs` fills from the
source. After changing code, run `npm run docs`; `npm test` fails if a page shows code that no
longer matches. When you add a new function, add a marker and a short explanation for it on the
right page. The explanations are written by hand, so check they still hold when behaviour
changes. Then `npm run docs:pdf` rebuilds `docs/CODE_GUIDE.pdf`, the whole guide as one PDF.

---

## 7. Tests (`tests`)

Run with `npm test`. Each file tests code that doesn't need a real window or a real network;
Google, Gmail and GitHub are fakes where they're needed.

**The character, her spells and the screen saver**

- `layout.test.ts`: Where the character stands: on the taskbar (its window's bottom edge on the work
  area's) in either bottom corner, a top corner meaning the bottom one below it, further along
  toward the middle by its inset but never off the work area, and on displays not at the origin;
  turning a position back into an inset (`insetAt`, `maxInset`); the bottom corner for each half of
  the screen, measured from the character's centre; window sizes (with room above for her hat, at
  her usual size and at twice it, and rounding the fractional positions of a fall or a walk); that
  the panel window shares the bubble window's corner (a top corner being the top of her padding,
  below that room) and fits on screen wherever the character stands in its half of the screen; her
  sizes (from half her usual size to six times it, each a whole number of DIPs, any number snapped
  to the nearest, her window and box growing up from her feet while keeping 16 DIPs from the side,
  the chat card and the actions moving out beside and above her, and the biggest size that lets her
  panel fit the screen, never less than the smallest); and the clones' strip along the bottom of the
  work area, as tall as her window. The expected positions are worked out from `UI.bubbleSize`, so
  the tests follow a change of size.
- `wander.test.ts`: What the character does on its own: the waits (shorter after settling, longer
  after that), only strolling until it's been left alone 30 seconds and then, more often than not,
  one of its fidgets (picked by a second roll: the first, the hop, for a roll of 0, the last, the
  dance, for a roll near 1, and the vision about a fifth as often as any other), never the same one
  twice in a row, where it walks to (somewhere else in its zone at least 40 DIPs away, toward its
  corner or away from it, back into the zone from beyond it, and the far end of a zone too small to
  choose from), walking at walking speed without passing the target, and the fall (as long as
  gravity takes, a short hop when dropped over the taskbar, speeding up and landing exactly where it
  stands); and, as Settings allow, resting instead of walking when she's to stand still (still
  fidgeting once left alone), only ever walking without her idle animations, and doing nothing with
  neither.
- `moments.test.ts`: Her timed habits (yawning only late at night, confetti only on Friday
  evenings, and never out of their time); which performances can be drawn, the taskbar, pointer
  and battle ones a fifth as often; her reactions to the pointer (startled when it zips past
  close, pouncing when it's wiggled near her) and watching it, telling her page only when her gaze
  changes; and the new poses: each reaction as long as the main process waits, the performances'
  poses held, and hearts, confetti, a scroll and a bead of sweat drawn only when asked.
- `frontCheck.test.ts`: Reading the front check's answer, only digits taken as a window handle, what
  counts as needing help and how it's described, and the checks' timing: at 5 s, 20 s, 1, 3 and 10
  minutes, silent while the bubble is in front, bringing it back (hidden and shown again only when
  it was behind something) and logging it, saying when it's still not in front, waiting while the
  bubble is open, logging a check that failed, and stopping.
- `bubbleController.test.ts`: The bubble state machine with fake windows, a fake clock and two fake
  displays: starting on the taskbar, the saved corner and display (a top corner saved by an older
  version taken as the bottom one); on its own (standing, then strolling along the taskbar and
  standing again, walking both ways, fidgeting only after 30 seconds alone, never the same fidget
  twice in a row (with `random()` fixed at 0.5: a sit at 39 seconds, over by 46, then a levitate,
  within the first 64), and for as long as the fidget lasts, stopping where it is when clicked with
  the panel opening from there, nothing while the panel is open, and dangling instead of fidgeting
  when dragged); open/close, blur (including staying open when another app takes the focus back just
  as it opens), clicking the bubble (staying closed when the press on the bubble is what closed the
  panel, even for a slow click, and reopening straight away after clicking somewhere else, however
  quick), logging a click ignored while capturing; dragging (dangling from the mouse, falling
  straight down onto the taskbar, walking back toward the nearer corner when dropped far away,
  living near a corner of the other display, the panel re-placed, opening while it walks back,
  dropping it near its own corner keeping the corner); screenshots; display changes (including
  unplugging the character's display, stopping a walk to stand it back on a moved taskbar, and
  shrinking her to fit a smaller screen and growing her back once there's room); and her size
  (starting at her usual size, or at the size saved last time snapped to one of her sizes, growing
  where she stands with her feet on the taskbar, her corner side kept, both windows resized and the
  panel left open, no smaller than half, saying nothing when it doesn't change, kept to the biggest
  that fits a small screen, walking faster the bigger she is, and where she stands, for her clones);
  casting spells (a spell's pose for its time, then standing idle and wandering again, stopped by a
  click with what was to follow never coming, only while the panel is closed, and the teleport:
  vanishing, moving along the taskbar at least 40 DIPs while staying on it, with the panel moved to
  open from there, appearing, then standing); closing (vanishing, then quitting, with clicks and
  drags ignored meanwhile and nothing more done on her own); as Settings say (standing still: never
  walking, but still doing her idle animations once left alone; without idle animations, only
  strolling about; with both, nothing on her own at all; turned on mid-walk, stopping where she is,
  and turned off again, getting on with her day; and staying where she was dropped, however far from
  her corner); and the screen saver (sleeping: the panel closing, her vanishing, her window hiding
  and nothing done meanwhile; waking: her window showing, her forming out of white motes, then
  getting on with her day; staying gone when the screens change while she sleeps; and, woken before
  she's gone, coming straight back).
- `fullScreen.test.ts`: What counts as a full-screen app in front of her: one filling her whole
  screen, taskbar and all, without a title bar, on her screen only (not a maximised window, the
  desktop, the Start menu, the task switcher or her own windows), and a game or presentation
  Windows says has her screen; and `FullScreenWatch` checking every couple of seconds while it's
  on, carrying on when the shell doesn't answer, and stopping for good when disposed.
- `clones.test.ts`: Her clones. `Clones` in the main process, with a fake window and fake timers:
  one window along the taskbar (the whole width of the work area, as tall as her window), told where
  she stands, her size, the accent colour and when they end; closing it once their time is up;
  starting a new lot when asked again, closing the old one and giving the new one a full thirty
  seconds; and ten of her for thirty seconds. How they wander, in the page: all starting where she
  stands and setting off one after another, kept inside the window, walking somewhere at least a
  little way off and then stopping a while (and waiting that out), now and then waving when it
  stops, for as long as her wave takes, and stopping waving when it walks on, walking at about her
  speed for her size, each clone a little differently, and picking places either side far enough
  away (or staying put in a window too narrow to walk in).
- `familiar.test.ts`: Her familiar, the black cat. `Familiar`, the cat's window: a strip along her
  taskbar, told her size, where she is and when the cat goes, told where she goes and what she
  does only as often as it needs, staying longer when summoned during a visit, and summoned from
  the Spells menu after her teleport. The cat: appearing beside her, on the side toward the middle
  of the screen, joining in with what she does, following her when she walks off, wandering near
  her on its own without leaving the taskbar, with frames for every pose either way; and a visit
  from it, as a performance.
- `tricks.test.ts`: Her tricks with the taskbar's icons and other windows: the tricks' timelines
  (going to the icons and back, by magic when they're far, perching on one, swapping two over,
  juggling three), which taskbar buttons count as apps' and how they're grouped, getting a trick
  ready (`TaskbarTricks`), asking Windows' shell for the taskbar and the windows (`ShellProbe`),
  and the window tricks: which windows can be peeked round or have a portal opened on them, and
  what happens when one moves or goes while she's using it.
- `battle.test.ts`: Her battle with three monsters: drawn in pixels the size of hers, brought on
  from the far side of her screen, each squaring up, attacking her shield and being hit by a bolt
  from her hand, the screen shaking only as blows land; and `Battle` opening its window along the
  bottom of her screen and holding her where she stands, in step.
- `monsters.test.ts`: Sculpting the monsters: a ball lit from the upper left and outlined, parts
  mirrored to face the other way, every frame of every action at its monster's size either way,
  and a face shown only while it faces us.
- `spellEffects.test.ts`: Her spells' effects. `SpellEffects`, with a fake window and fake timers:
  one window over her display's work area, told the spell, her size, where she stands and how far
  down her feet are, when it was cast and the accent colour; closing once the spell is over; one
  spell at a time (a new one closes the old one); and knowing when the explosion is still at its
  chant, so stopping then calls it off, and when it's past it, so the bang goes ahead.
- `screenSaver.test.ts`: The screen saver. `ScreenSaver`, with a fake window, two fake displays
  and fake timers: a window over the whole of every display, taskbar and all, the sunset on hers
  (which takes the focus) and the stars elsewhere; starting once, however often it's asked; woken
  by one of its pages, every scene fading away, then the windows closing and her coming back;
  paying no attention to word from anything but its own pages; starting again once it's over; and
  closing at once when the app quits, without bringing her back. And `pointerWaker()`: more than a
  bump of the desk is needed to wake it, each bump measured from where the last one left the
  mouse.
- `screenSaverScenes.test.ts`: The screen saver's scenes, without a page, drawn on a `Painter` that
  records what it's asked to draw: dithering a quarter, a half and three quarters of the pixels
  evenly; the whole sky and the whole night painted, and the hills down to the bottom; her standing
  on the crest of the nearest hill, left of the sun, with the sun setting behind the hills; the sun
  moving only very slightly, and its stripes sliding down; the clouds drifting slowly right across
  the sky, round and round, all of them above the horizon; plenty drawn in every part of the sunset
  at any moment; and stars falling on the other screens without end, bigger than the spell's. And
  her, watching the sunset: her back to us (no face, nothing on her front, her hair over her back,
  her ears through it), swaying very slightly, round and round, and dimmed toward the dusk with a
  rim of warm light along her edges.
- `spellMotion.test.ts`: Her spells' pixel art, without a page: the seeded random numbers the same
  every time, and the noise between 0 and 1; shooting stars falling down to the left all through
  starfall, each within its life, and none after it; the pillar's magic circles above her hat and on
  the screen, each above the last and coming after it, all before 70% of the chant, and moved in
  from the edge when she's in a corner so most of each is on the screen; and the explosion bursting
  out fast, then growing slowly as it cools, with its shock wave racing out beyond it.
- `moreSpells.test.ts`: The six newer spells, without a page, drawn on a `Painter` that counts what
  it's asked to draw: each draws plenty on the screen half way through, moving or still (reduced
  motion), and nothing at all at its end. The fireworks: twenty rockets, the first from beside her,
  each bursting over the top half of the screen in time to be seen, the finale after its start. The
  thunderstorm: the clouds rolling in and away, and each bolt from the clouds to the ground while
  they're in, its branches heading down, one striking beside her. The blizzard building up and
  melting away, its frost never past a fifth of the screen, and the wind blowing one way. The vortex
  opening, holding, shrinking as it collapses and gone at the implosion. The butterflies coming out
  of her one after another, from her middle, climbing and flapping. The phoenix starting at her,
  leaving off the side away from her, flying only while it should, and heading back the way it came
  at the top of its loop.
- `sizes.test.ts`: Her size in Settings: saying it as people do ("½×", "¾×", "1.5×", "6×"), and
  stepping a size at a time, no bigger than fits the screen, stopping at either end.
- `robeColor.test.ts`: Her robe colour: her robe and hat coloured from the chosen colour (the hat
  darker), her usual colour without one; the ready-made colours, all different; the slider's hue
  turned into a colour and back; and her clones and the screen saver told the chosen colour.
- `vision.test.ts`: Her vision's window. `visionBounds()`: a column from the top of the screen
  down to her feet, centred on her, kept on the work area when she stands in a corner, and growing
  with her. `Vision`, with a fake window and fake timers: one window over her, told her size, where
  her middle is and when the vision started; closing when stopped (the habit ends, or someone
  clicks her); and closing itself once the habit is over. And `VISION`'s timetable: inside the
  habit's time, with the hero coming down before it rises.
- `heroes.test.ts`: The six little heroes of her vision (`lib/heroes.ts`): each someone
  different, with a light of their own, drawn in every pose standing on the bottom of their frame
  and inside it, in proportion (over five heads tall), blinking and waving, one picked at random
  but never the same twice running; what each does on the way down, on landing and on leaving
  (`heroPose`); and the burst of sparkles and the arc of stars as they land (`drawSummon`), just
  the stars with reduced motion.
- `sprite.test.ts`: The character's pixel art. The animations: every pose (her spells' three
  included) has frames, each a full 96 × 96 grid of palette colours, with the 8 rows of headroom
  above it, shown for some time; she stands on the bottom rows (her feet leave them only at the top
  of the hop, with her shadow still on the ground, while she's carried (with no shadow under her
  then), and while she levitates, with the magic circle's teal ring on the ground under her and gone
  once she lands); every fidget lasts exactly its `FIDGET_MS` and plays once, while idle, walking
  and dangling go round; vanishing and appearing last exactly their `SPELL_POSE_MS` and play once,
  while the chant goes round; vanishing dissolves her into white motes, from all of her to nothing,
  and appearing forms her out of them, ending exactly as she stands; facing left is the mirror image
  of facing right (but the dozer's z's still read the right way round), and a walk faces the way it
  goes; idle has at least three different frames (breathing and a blink) and the walk twelve; in a
  hop and while she levitates, her hat rises into the headroom but never out of the top of the
  frame; easing between poses comes in many small steps (a frame about every 40 ms, so every fidget
  but the glance has at least one frame per 160 ms of its length, and idle has 32 frames); and
  frames are drawn once, then kept. The rig: three different views (front, diagonal, side); a
  teacup, a spellbook and sparkles drawn only when asked for, and the newer habits' things too (a
  crystal ball between her hands, a butterfly on her raised hand part way through its visit but not
  before it arrives, z's above her head, a robe flared wider at the hem), and the newest habits'
  things only when asked (three orbs between her hands while she juggles, but none before or after;
  bubbles and the wand ring blown from in front of her mouth, seen diagonally; the will-o'-wisp,
  which beside her shows only on empty pixels, in front of her chest is drawn over her, and right
  behind her is hidden; and a sneeze's sparkles only while they fly); her hat as the highest thing
  in the picture and her long ears reaching out well past her face; her clothes patterned from every
  side (gold and a gem on the hat, gold embroidery on the robe, light cuffs and laces and gold
  buckles on the boots); from the front, her hair behind her, clear of her face and the middle of
  her robe, her fringe and locks reaching as far out on one side as the other, and none of it beside
  her sleeves below her locks; side on, her long hair down her back as one mass with a single
  outline, a full head of hair thick behind her shoulders and reaching the small of her back, as
  from the front, its ends in clumps of different lengths; her shading from every side (a broad band
  of shade across the side of her skirt away from the light, no lit hair under her hat and no lit
  skin under her hair); her face side on, with her cheek clear of hair, a tuft of hair under her
  ear, over the back of her jaw, and her eye wide open, its iris four pixels tall and at the front
  of her eye (so she looks the way she faces), with her chin no lower than five rows below the tip
  of her nose; her hat's crown at least two pixels wide below its tip and widening steadily down
  from it, with no notch, from the front and side on; a trail of sparkles on the ground behind her
  as she walks (in most of the walk's frames, none standing still), only ever on empty ground or her
  shadow; her hair rippling side on, the ends of her hair swaying back and forth through a ripple
  while her hat and the top of her head stay still, and a different shape in most of the walk's
  frames; looking up from every side, her irises right under her lids, as she does for most of the
  vision (but not in its first or last frame); her face (eyes, glint, blush and mouth); and sitting
  with her hips down near the taskbar. The rasteriser: filling a shape, shading the side away from
  the light (and a broad band across that side, for materials with a form shadow), lighting the edge
  toward it and outlining it; lines, polygons and stamps (mirrored too) in the right place; and
  limbs swinging forward with positive angles. And `framePaths` drawing exactly the frame, one path
  per colour.
- `catalogue.test.ts`: The character's catalogue: each habit's move filed with the others of its
  kind and nowhere else, one move for every pose, a colour in `character.css` for every colour
  letter, and every prop painter drawn once.

**Google sign-in, Mail and Google's apps**

- `googleAccount.test.ts`: `GoogleAccount` with a fake Google: no sign-in without a client ID;
  starting signed out, or signed in from a saved sign-in without asking Google, and an unreadable
  one removed; signing in with PKCE in the browser and keeping the refresh token encrypted (with
  or without a client secret); turning down a sign-in with the wrong `state` or an ID token for
  another app; the user not allowing it, cancelling, or not allowing mail; renewing the access
  token once for any number of callers; signed out when Google won't renew, still signed in when
  Google can't be reached; signing out here and at Google (and here when Google can't be reached),
  a renewal that finishes after signing out thrown away; and a test server's addresses.
- `mail.test.ts`: `Mail` with a fake Gmail: nothing until someone is signed in and has allowed
  it; the inbox, newest first, with which are unread; checking every few minutes, fetching only
  emails it hasn't seen; counting what came in, unread, since the page was last seen (including
  mail that arrived while the page was open, but not everything when the page closes before the
  first check), and hopping for what's new; remembering that across restarts; keeping the list
  when a check fails, and saying why (Gmail not turned on for the app, say); a new access token
  once when Gmail turns one down; stopping, and forgetting the list, on signing out; searching all
  mail; opening an email as text, fetching a part Gmail keeps apart; an email that's gone; and the
  link to a conversation in Gmail, in the signed-in account.
- `mailText.test.ts`: Reading Gmail's answers: a summary of an email, with what's missing filled
  in; the usual ways of writing a sender; encoded words in headers; HTML entities; HTML turned into
  text with its paragraphs, breaks and list items, never keeping anything that could run;
  invisible padding and extra blank lines dropped; the plain text taken when there's a choice, the
  HTML otherwise, attachments left out; a part read in its own character set; and a very long email
  cut short, saying so.
- `loopback.test.ts`: The browser-return listener: a port the system picks, at the root path (or
  a port it's given); catching the browser coming back, answering it and stopping; ignoring other
  paths and requests without an answer; showing the error the sign-in page sent back, safely
  escaped; Cancel; the timeout; and a port that's taken.
- `secretStore.test.ts`: Encrypted save and load, nothing saved, a file it can't decrypt treated as
  nothing saved, refusing to save without encryption, and clear.
- `googleApps.test.ts`: Google's apps: one of each, all on Google's own `https` sites, opening in
  the signed-in account, and favourites first in the usual order, with stars for apps that are gone
  skipped.

**Claude Desktop**

- `claudeDesktop.test.ts`: Handing questions to Claude Desktop, with fakes that record the order of
  events: the link (the documented `q`, spaces as `%20`, any text round-trips, no `q` without text),
  the two notifications' wording, copying screenshots before opening Claude and notifying only when
  there were some, a screenshot-only question, an empty question, the 12,000-character limit, Claude
  Desktop not installed, a missing screenshot, and a link or clipboard that fails (logged, no
  notification). With "Send in Claude" on: sending (pasting first when there's a screenshot) with
  nothing more said, `ask()` returning while sending carries on, the right notification when Claude
  never showed the question or the screenshot was pasted but not sent, a helper that couldn't run
  (logged, then the notification), never sending a screenshot on its own, and sending nothing (with
  a "check your question" notification) when Claude's box already had other text.
- `sendInClaude.test.ts`: The PowerShell helper's script, without running it: the question key
  (whitespace evened out, 60 characters), evening out Unicode spaces and fingerprinting the whole
  question (any extra text changes the hash), a question full of PowerShell code carried only as
  base64, no key pressed before Claude's box has been found to hold exactly the question, Ctrl+V
  only with a screenshot, the process name (another for tests, but nothing that could break out of
  its quotes), and reading the outcome from the last line printed.

**The draft, screenshots and the rest**

- `notesStore.test.ts`: Saving the draft, reloading, overtaken writes, damaged files, attachments.
- `screenshotFiles.test.ts`: Screenshot names, never overwriting, finding the newest, the
  inside-the-folder check.
- `screenshotStack.test.ts`: Stacking screenshots into one image for the clipboard: the width
  they're scaled to (the narrowest, capped), the order and the grey band between them (checked pixel
  by pixel), a single image left as it is, and refusing different widths, padded rows or an empty
  list.
- `format.test.ts`: Chip labels, and "how long ago" (`timeAgo`).
- `tenants.test.ts`: The default tenant (`desktop-wizard`) is there; every tenant folder has a
  valid `tenant.json` named after its folder, a logo, and an `icon.png`, if it has one, that
  Windows can use (a square PNG at least 256 pixels across); unknown or repeated actions are
  refused; the Mail icon needs the `google` settings, and Google sign-in counts as set up only with
  a client ID; Google's apps work without them; opening on the apps page needs the `ask` action;
  updates come from a GitHub repository, from GitHub itself by default; and a dev run can use its
  own Google client, or a test server on this PC only.
- `platform.test.ts`: The operating systems: `darwin` taken as macOS and anything else as
  Windows, every feature kept on Windows, things named as each system names them, what a Mac can't
  do yet, and each system's paste shortcut.
- `autoStart.test.ts`: Start with Windows: on when the app's entry is there and Windows has no
  record of it being switched off, off when it's switched off in Windows' own Startup apps, and off
  without the entry.
- `trayIcon.test.ts`: The tray circle.
- `updates.test.ts`: Check for updates, with a fake GitHub: reading versions (with or without a `v`)
  and comparing them part by part; finding the installer, GitHub's SHA-256 and the signature in a
  release, ignoring drafts, pre-releases, odd tags and files not downloaded from the repository,
  following a renamed repository to its release files (but nowhere else), and taking a release
  without a digest; checking a signature (not another file, version or key) and agreeing with
  `scripts/release-signing.mjs`; saving the installer in an emptied folder by its own name only,
  only an `.exe`, and deleting what was saved if the download fails part way; and the `Updater`: up
  to date when the latest release is this version or there are none, downloading a newer one with
  progress, checking it, running the installer silently as an update and quitting, stopping at
  downloading in a development run, never running a download that isn't the release's file (wrong
  SHA-256 or too short) or isn't signed with the release key (no signature, another key, an older
  installer passed off as newer, a garbled signature), saying why it couldn't check (GitHub busy,
  offline), and doing one check at a time.
- `mac.test.ts`: The Mac's side of updating and uninstalling: the release's Mac zip and its
  signature as the update (never the Windows installer or the disk image), "not attached yet"
  while there's only the Windows installer, a download kept only if it's a zip, the `.app` the
  running copy is in (and none it can replace), starting the install script with the paths as
  arguments, changing nothing where it can't replace the app, and uninstalling by moving the app
  to the Bin.
- `publishRelease.test.ts`: `npm run release`, with a fake GitHub: creating the release on `main`,
  tagged with the version, with both files attached, using the notes given, leaving files already
  there or replacing one that isn't this build's, publishing a draft, stopping with what GitHub
  said (never showing the token), and naming files as GitHub does; what it releases (only a
  signature the release key made for this version and installer); and the Mac build, signed here
  once GitHub Actions has attached it.
- `debugging.test.ts`: The switches an installed copy refuses to start with (Chromium's remote
  debugging, Node's inspector), and letting everything else through.
- `uninstall.test.ts`: Finding the uninstaller next to the app, turning off Start with Windows
  before starting it and then quitting, doing nothing in a dev run or without an uninstaller, and
  staying open when it couldn't start.
- `diagnostics.test.ts`: The problem log: describing errors with their status, request ID and
  body, appending lines to the file and creating its folder, and starting a new file once the log
  gets large.
- `codeGuide.test.ts`: The code shown in the walkthrough pages matches the source (runs
  `npm run docs:check`).
