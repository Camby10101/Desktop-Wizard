# Part 4 — Following it end to end

Knowing each function is half the picture. These walkthroughs follow real moments through the code,
naming each function in the order it runs.

## 26. Starting the app

1. Windows runs `Desktop Wizard.exe` at sign-in (Start with Windows). Electron runs the built
   `index.ts`: no debugging switches (`debugSwitches()`), and no other copy running
   (`requestSingleInstanceLock()`), so `start()` runs once Electron is ready.
2. `TenantSchema.parse()` checks `tenant.json`; `NotesStore.load()` reads `notes.json` (an unsent
   question survives a restart); `SettingsService.init()` reads `preferences.json` and applies dark or
   light mode before any window shows.
3. The bubble and panel windows are created, hidden, and start loading `index.html?view=bubble` and
   `?view=panel`. Each page's `useAssistState()` subscribes to announcements, then asks
   `getState()`.
4. The parts are made and wired (section 14). `google.init()` reads the saved Google sign-in from
   `google.bin`, in the background; if there is one, the account's new state, `signed-in`, reaches
   `Mail.accountChanged()`, which starts checking the inbox, its first check swapping the refresh
   token for an access token. `registerIpc()` starts answering.
5. Once both pages are ready, `bubble.start()` finds her saved screen and corner (bottom-right of the
   main screen the first time), places her window with `restPosition()`, shows it, and schedules her
   first activity, 5 to 12 seconds away.
6. Her page is told `bubbleArrive`, and she plays `appear`: white motes drift down and she forms out
   of them. For ten minutes, `frontCheck` makes sure no other window is covering her.

## 27. Asking Claude, with a screenshot

1. You click her, then the camera icon: `invokeAction('screenshot')` runs the `screenshot` action,
   which calls `BubbleController.whileHidden()`. Mode `capturing`: both windows hide, Windows gets
   150 ms to repaint, `ScreenshotService.capture()` saves the PNG, and the panel comes back with a
   "Screenshot saved" message.
2. **Attach screenshot** calls `notes.attachLatestScreenshot()`: the newest screenshot not yet
   attached becomes a chip under the text box, saved in `notes.json` with the text.
3. You type. Each key press sends `notes.setText()`, and `NotesStore` writes half a second after you
   stop.
4. Enter: `claudeDesktop.ask(text)`. `ipc.ts` checks the length; `ClaudeDesktop.ask()` checks Claude
   Desktop is installed, copies the screenshot to the clipboard (`ScreenshotService.forClipboard()`),
   and opens `claude://claude.ai/new?q=…`. It answers `{ ok: true }`; the panel closes and the draft
   is cleared.
5. Claude Desktop opens a new chat with the question typed in. In the background, `sendInClaude()`
   waits until Claude's focused text box holds exactly the question, presses Ctrl+V (the screenshot
   goes in) and Enter. Claude answers, in your own account.
6. If it couldn't (Send automatically off, or Claude's box had other text in it), nothing is pressed,
   and a Windows notification says what's left: press Ctrl+V, or Enter. Clicking it opens the panel.

Had Claude Desktop not been installed, `ask()` would have answered `not-installed` before touching
the clipboard: the draft stays, a message says so, and a line above the text box offers its
download page.

## 28. An idle moment

It's a Wednesday, just after noon. She's been standing alone for 40 seconds, 60 DIPs from her
bottom-right corner, and her last habit was a wave.

1. The timer set by `scheduleActivity()` fires: `doActivity()` asks `nextActivity()`.
2. She's been alone over 30 seconds (`fidgetAfter`), and the first roll is under 0.6, so it's a habit
   or a performance rather than a stroll.
3. The options: 38 habits (all but the two timed ones out of their hours, and the wave, done last),
   each weighing 1, with the vision at 0.2; and what `Performances.available(true)` offers: `watch`,
   `peek`, `portal`, the six tricks, `familiar` and `battle`. The weights add up to about 41.
4. The second roll lands in `peek`'s stretch. `doActivity()` calls `prepare('peek')`.
5. `WindowTricks.peek()` asks the shell probe for the windows, keeps the usable ones on her screen,
   and `peekEdge()` finds a browser window whose right edge is 150 DIPs to her left, coming down over
   the taskbar. `peekSteps()` makes the timetable.
6. `perform()` plays it: she walks to just outside the edge (`walk-left`), slips behind it (her page
   is sent the window's rectangle and clips her), peeks out and waves, comes out, and walks back.
7. `endPerformance(true)`: she stands where she ended, and `scheduleActivity(false)` waits 8 to 20
   seconds for the next thing.

Had no window been near her, `peekEdge()` would have returned `null`, `prepare()` would have got no
performance, and she'd simply have waited for the next turn.

## 29. Throwing her

1. You press on her and move: past 5 pixels, her page calls `bubbleDragStart()`. Mode `dragging`, pose
   `dragged` (she dangles). The ticker moves her window with the pointer 60 times a second and keeps
   the last 20 positions; her page says `bubbleDragHold()` every 250 ms.
2. You flick the mouse up and to the right and let go: `bubbleDragEnd()`. `releaseVelocity()` looks at
   the last 100 ms: 1,900 DIPs a second, well over 350, so `fling()`.
3. Mode `returning`, pose `flung` (she tumbles). Each frame, `flightStep()` adds gravity, moves her, and
   bounces her off the right edge of the screen with 35% of her speed.
4. She comes down onto the taskbar at 1,450 DIPs a second: `landed`. Her new corner is the nearer
   bottom one (`nearestCorner()`), her inset is remembered, and the anchor saved to
   `preferences.json`.
5. `land(1450)`: that's over 1,300, a hard landing, so she plays `splat` for 3.2 seconds: on her
   bottom, hat over her eyes, stars going round.
6. She gets up. She landed 400 DIPs from her corner, further than her 180-DIP zone, so she walks back.

## 30. A taskbar trick: the swap

1. `nextActivity()` picks `swap` (a fifth as likely as a habit, so this is a rare moment).
   `prepare('swap')` calls `TaskbarTricks.prepare()`.
2. The shell probe answers `taskbar` with 35 buttons across two screens. `appButtons()` keeps the 9
   app buttons on her screen's taskbar; the trick takes two neighbours near her.
3. `desktopCapturer` takes a screenshot of her screen. The two icons are cut out of it, and so is a
   strip of plain taskbar beside each, to cover the real icon while its copy is "out".
4. A `TrickPlan` is made, and a `trick` window opens over the bottom of the screen, told the moment the
   trick starts. Its page asks for the plan (`trickReady`); the main process sends the plan and the
   icons to that page only.
5. Both sides now run `trickFrame(plan, t)`: the controller moves her, and `TrickView` draws the
   icons. She walks between the two icons; waves her wand while they arc past each other, swapping
   places; looks guilty, a bead of sweat on her brow; waves again, and they swap back.
6. `trickFrame` says `done`: the window closes, the real icons (which never moved) show again, and she
   walks home.

## 31. Signing in to Google

1. You open the panel, click the Mail icon, and then **Sign in with Google** (Settings has the same
   button). `window.assist.google.signIn()` reaches `GoogleAccount.signIn()`, and the request
   answers at once: signing in happens in the browser and can take minutes.
2. `listenForRedirect()` starts its one-shot server on `127.0.0.1`, on a port the system picks
   (say 50123).
3. `signIn()` makes a PKCE verifier and a state, and builds Google's sign-in address: the client
   ID, the redirect `http://127.0.0.1:50123`, the four scopes, the verifier's SHA-256 (S256) and
   the state. The state `signing-in` is broadcast, and the Mail page says "Finish signing in in your
   browser…", with Cancel. `shell.openExternal()` opens the address in your default browser.
4. In the browser you choose your Google account and allow Desktop Wizard to read your email.
5. Google sends the browser back to `http://127.0.0.1:50123/?state=…&code=…`. The listener answers
   with a page saying you're signed in and can close the tab, and stops listening.
6. The state is the one `signIn()` made, so it carries on: `requestTokens()` sends the code and the
   verifier to Google's token endpoint, and gets back an access token, a refresh token, an ID token
   and the scopes you allowed.
7. `userFrom()` reads your address and name from the ID token, having checked it's Google's and
   for this app. The refresh token, who it's for and the scopes are saved, encrypted, in
   `google.bin`; the access token stays in memory.
8. `signed-in` is broadcast. `Mail.accountChanged()` starts checking the inbox, and because a
   sign-in in the browser has just finished, `bubble.expand()` brings the panel back. The browser
   took the focus when it came to the front, and the panel closed, but it doesn't reopen on its
   start page this time: `PanelView` knew a sign-in was under way, so it kept the Mail page, which
   now shows your inbox (or why it couldn't sign in).

Had you unticked reading your email on Google's page, you'd still be signed in, with `canReadMail`
false: no inbox checks start, and the Mail page asks you to sign in again and tick it. Had you
closed the browser instead, five minutes later the listener would have given up, and the page
would say signing in took too long.

## 32. New mail arrives

1. Two minutes after the last check, `Mail`'s timer fires: `refresh(true)` runs `check()`.
2. It asks Gmail for two lists at once, and both ask `accessToken()` for a token. The one in memory
   is about to run out, so the first starts `refresh()`, which gets a new one from Google with the
   refresh token, and the second waits for the same refresh.
3. Gmail answers: the newest 25 in the inbox, and the inbox's unread ones. One ID at the top is
   new, so only that email is fetched (`format=metadata`: who it's from, its subject and date).
4. It's unread and came in after you last looked at the Mail page (`seenUntil`, from `mail.json`),
   so it's fresh; it wasn't fresh at the last check, so `onNews()` calls `bubble.react('scroll')`:
   she hops up holding a scroll.
5. `onFeed` broadcasts the list (`assist:mail-feed`) with `fresh: 1`: the Mail icon gets a dot.
6. You open the panel and click Mail. The page shows, so `markSeen()` moves `seenUntil` up to now
   and saves it: `fresh` goes to 0, and the dot goes.
7. You click the email. `mail.open(id)` fetches it whole (`format=full`), takes its plain-text
   part (or its HTML, turned into text), and the page shows it. In Gmail it's still unread: the app
   can only read. **Ask Claude about it** puts it into the text box as a question, and **Open in
   Gmail** opens its conversation in the browser.

## 33. Nobody at the PC: snoozing, and the screen saver

1. You go to a meeting. Every second, `watchIdle()` asks `powerMonitor.getSystemIdleTime()`. At five
   minutes, with the panel closed, she plays `settle` and sits down, then holds `snooze`, z's floating
   up. Nothing else of hers is scheduled meanwhile (`scheduleActivity()` checks `snoozing`).
2. If her cat was visiting, `stepCat()` sees `snooze` among the restful poses and curls up beside her.
3. You come back and move the mouse: the idle time drops below 1.5 seconds, and she plays `rouse`:
   blinks, gets up, smiles, and carries on.

The screen saver is different: you start it from its icon.

1. The `screensaver` action closes the panel and calls `ScreenSaver.start()`, which opens a window over
   every screen and calls `BubbleController.sleep()`: she dissolves into motes and her window hides.
2. Each page fades to white over 1.5 seconds, then into its scene: on her screen she stands on a hill,
   her back to you, watching the sun set; on the others, stars fall.
3. Someone knocks the desk, and the mouse twitches 12 DIPs: `pointerWaker()` says that isn't far
   enough, and the sunset carries on. You come back and move the mouse: once it's more than 30 DIPs
   from where it came to rest, the page calls `screensaver.wake()`, `wakeFrom()` checks the message
   came from one of its own windows, every page fades away, the windows close 0.8 seconds later,
   and `BubbleController.wake()` brings her back. While she's asleep, `watchIdle()` leaves her
   alone, so she never snoozes behind the screen saver.

## 34. Checking for updates

This needs an edition with `updates` in its `tenant.json` (the general edition has none yet, so
its Settings doesn't offer it).

1. Settings → **Check for updates**: `updates.check()` → `Updater.checkAndInstall()`. The menu row
   follows along through `assist:update-state` ("Checking…", "Downloading 42%").
2. GitHub's API lists the releases of the repository in `updates.repo`. `newestRelease()` skips
   drafts and pre-releases and takes the highest version with an installer attached: 2.4.1.
   `isNewer('2.4.1', '2.4.0')` is true.
3. The installer downloads to `%TEMP%\Desktop Wizard update`, hashed as it arrives. Its size matches
   GitHub's, its SHA-256 matches GitHub's, and `isSigned()` checks the `.sig` file against the public
   key in `tenant.json`: valid.
4. The installer starts on its own with `--updated /S --force-run`; a notification says "Updating to
   2.4.1"; the app quits. The installer waits for it to close, replaces it, and starts the new version,
   which reads the same `%APPDATA%\Desktop Wizard` folder: the settings, the Google sign-in and the
   draft are all still there.
