# Desktop Wizard

A desktop companion for Windows and macOS: a small pixel-art wizard who stands on the taskbar (or
above the Dock) near the bottom-right corner of the screen and opens a panel when clicked. Ask
Claude a question, read your Gmail, open Google's apps, take screenshots, or just watch her get on
with her day. Anyone can use it: sign in with your own Google account and your own Claude account.

**Building it:** there's no published installer for this edition yet. Build one with
`npm run dist` (see [Getting started](#getting-started)), after giving it a Google client ID
([docs/GOOGLE_SETUP.md](docs/GOOGLE_SETUP.md)). Check for updates appears in Settings once the
edition has a release repository and key ([docs/RELEASING.md](docs/RELEASING.md)).

**The Morse Micro edition.** Desktop Wizard started as Morse Micro's desktop assistant, with
JumpCloud sign-in, the JumpCloud apps list, Jira and the IT service desk. That edition is kept,
unchanged, on the [`morse-micro`](https://github.com/Camby10101/Desktop-Wizard/tree/morse-micro)
branch (version 2.7.0 and its installer). This edition has its own app ID
(`com.desktopwizard.app`) and install folder, so it installs beside a Morse Micro copy rather than
over it; they share the data folder `%APPDATA%\Desktop Wizard`, so only one runs at a time.

- [docs/GOOGLE_SETUP.md](docs/GOOGLE_SETUP.md): setting up Google sign-in (a Google Cloud project
  and an OAuth client), and who can sign in.
- [docs/CLAUDE_DESKTOP_SETUP.md](docs/CLAUDE_DESKTOP_SETUP.md): what a PC needs so questions open
  in Claude Desktop.
- [docs/how-it-works.pdf](docs/how-it-works.pdf): new to the code? A guided tour of every part, with
  code examples, diagrams, walkthroughs of real moments, security, the tests and releasing.
- [docs/code-guide/CODE_GUIDE.md](docs/code-guide/CODE_GUIDE.md): how the code fits together, with
  the code of every function shown and explained.
- [docs/CUSTOMIZING.md](docs/CUSTOMIZING.md): adding to the character (a habit, a toy, a
  performance, a colour), and where every part of her is.
- [docs/MAC.md](docs/MAC.md): running on macOS: how Windows and Mac share one codebase, what works
  on a Mac so far, and what's still to do.
- [docs/RELEASING.md](docs/RELEASING.md): publishing a new version (built, signed with the release
  key and attached to a GitHub release), which copies then update to from Settings; keeping
  releases safe.
- [docs/PLAN.md](docs/PLAN.md): the original plan, architecture, milestones and decisions (written
  for the Morse Micro edition).

## Features

- **The character** (the "bubble"): a small figure standing on the taskbar, always on top, hidden
  from the taskbar and Alt+Tab. She stands breathing and blinking, and strolls left and right near
  her corner now and then. Click her to open or close the panel (she stops where she is); Esc or
  clicking elsewhere also closes it. She's anime-style pixel art, an original design drawn in code:
  an elf mage with long pointed ears, long silver-white hair, amber eyes, a wide-brimmed
  hat with a gold moon and stars, a long robe in purple (or a colour you pick) with silver trim and
  gold embroidery, and laced boots, seen from the front, diagonally or side on. Once she's been
  left alone a while she does things of her own now and then: hops, waves, stretches and yawns,
  sips her tea, has a vision (a light shines down from the top of the screen and a gacha-style hero, one of six
  at random, comes down it to hover over her head, with a burst of sparkles and five stars, waving,
  while she gazes up at it), curtsies, gazes into a
  crystal ball, reads her spellbook, casts a little spell of sparkles, levitates over a glowing
  magic circle, sits on the taskbar, twirls, has a little magic butterfly land on her finger, dozes
  off and wakes with a start, glances about, juggles three glowing orbs, blows magic bubbles
  through a wand ring, watches a will-o'-wisp go round her and waves it goodbye, sneezes a burst of
  sparkles, dances a little jig, or has fireflies gather round her (one resting in her cupped
  hands) and drift away; or a little owl flies in, lands on her hand, hoots and flies off. Now and
  then she summons a toy in a sparkle and plays with it
  for a few seconds: spins a glowing yo-yo down and up and round in a loop, sets a top spinning on
  her palm, springs a deck of cards from hand to hand, throws a paper plane that loops round her
  and back, bounces a ball on the taskbar and tosses it up high, or flies a kite on a string,
  swooping high beside her. When the app starts she forms out of white motes, and when it's
  closed (Close, or Quit in the tray) she dissolves into them before it quits. If her wandering or
  her habits are a distraction, **Stand still** and **No idle animations** in Settings turn them
  off. While a full-screen app (a presentation, a video, a game) is in front on her screen, she
  steps out of the way, and comes back once it's gone (**Hide in full-screen apps**, on to start
  with).
- **Drag it anywhere**, even onto another monitor: it dangles from the pointer. Let go and it drops
  onto that screen's taskbar, and from then on lives near the nearer bottom corner, walking back
  if it was dropped far away (and shrinking if she's too big for that screen). The panel opens
  toward the middle of the screen. It remembers the corner next time. **Throw her**: let go while
  the pointer's moving and she flies on, tumbling, bouncing off the sides and top of the screen
  (you can catch her in mid-air). Land her hard, from a throw or dropped from high up, and she
  thumps down on her bottom with her hat over her eyes and stars going round her head, then gets
  back up. Throws fall a little faster than drops, and lose most of their speed off the screen's
  edges.
- **Pet her**: double-click her for hearts and a happy wiggle (the first click opens or closes the
  panel as usual; the second only pets her).
- **Left to herself**, besides her habits she now and then: peeks round the edge of a window that
  comes down to the taskbar near her (hidden behind it); or has a visit from her familiar, a little
  black cat that wanders, follows her and joins in. Rarely, she vanishes and opens a swirling portal
  on top of a window, waving through it for a few seconds (it goes along with the window if it's
  dragged, and drops her if it's minimised or closed; click her in it and she goes straight back
  home), does tricks with the taskbar's icons (carrying one about, juggling three, swapping two and
  swapping them back, sitting on one, sneezing one flying, a wand tap), or watches the pointer for
  ten seconds. Just as rarely, three little monsters (a slime, a mushroom brute and a flying imp)
  come along the taskbar from the far side of the screen and attack her (a spat glob, a shockwave of
  rock spikes, a ball of fire); she blocks each blow with a magic shield, knocks each one tumbling
  back off the screen with a bolt, and hops for joy. The
  tricks are pretend: copies of the icons, cut from a screenshot that never leaves the PC, are drawn
  over the taskbar; nothing on it really moves. She yawns late at night (10pm to 6am), and throws
  confetti on Friday evenings (4pm to 8pm). With nobody at the PC for five minutes (no mouse or
  keyboard), she sits down and snoozes until someone is, then wakes and gets up (not while the
  screen saver's on). She wanders a little less far from her corner than she used to.
- **The pointer**: zip it past her and she may jump; wiggle it near her and she may pounce at it
  (not every time, and not again for a while).
- **News**: when new mail arrives in your Gmail inbox, she hops up holding a scroll, and the Mail
  icon gets a dot.
- **Ask Claude**: type a question in the box beside the bubble (a speech bubble pointing at her
  mouth) and press Enter (or **Ask in Claude**). The Claude Desktop app opens a new chat and the
  question is sent there, with any attached screenshots pasted in, and Claude answers. It's your own Claude account, so it counts
  against your own usage limit. (Turn off **Send in Claude automatically** in Settings to only
  fill the question in and send it yourself.) Shift+Enter adds a line; an unsent question is
  saved automatically. If Claude Desktop isn't installed, the panel says so, with a Download
  button.
- **Mail**: sign in with Google once (in your browser) and the panel shows your Gmail inbox, the
  newest 25, unread ones in bold. Search all your mail, open an email to read it (as plain text;
  attachments are listed by name), **Ask Claude about it** (puts the email into the text box, for
  a summary or a reply), or **Open in Gmail**. It only ever reads: it can't send, change, delete
  or mark anything, and mail goes straight from Google to your PC. It checks for new mail every
  two minutes.
- **Google apps**: Gmail, Calendar, Drive, Docs, Sheets, Slides, Meet, Maps, YouTube and the rest,
  each opened in your browser (in the Google account you signed in with, if you have several).
  Star an app to keep it at the top; search when you're looking for one.
- **Action icons** above the bubble:
  - **Google apps** (a grid) swaps the text box for Google's apps; click it again or press Esc to
    go back.
  - **Mail** shows your inbox (above). A dot on it means new mail since you last looked.
  - **Screenshot** saves the screen the bubble is on to `Pictures\Desktop Wizard`.
  - **Settings**: **Light mode** (switches Desktop Wizard's colours; it starts dark), **Size**
    (makes the character smaller or bigger, from half her usual size to six times it, or as big as
    fits your screen; it's remembered), **Robe colour** (her robe and hat, the hat a darker shade
    of it, in her usual purple, one of the swatches, or any hue from the slider; her trim and
    patterns stay as they are), **Stand still** (she stays where she is instead of
    wandering about), **No idle animations** (she stops doing her habits on her own), **No hat**
    (she takes her hat off, in everything she does; all three are off to start with), **Hide in
    full-screen apps** (she steps aside while one is in front on her screen; on to start with),
    **Start with Windows** (on once installed; it shows whether Windows will really start her, even
    if it was switched off in Windows' own Startup apps), Send in Claude automatically, Open
    screenshots folder, Clear text box, **Check for updates** (downloads a newer release from
    GitHub, checks it's signed with the release key, and installs it; Desktop Wizard closes and
    starts again on the new version; only when the edition has a release repository), who you're
    signed in to Google as, with **Sign out of Google**, and **Uninstall Desktop Wizard**.
  - **Spells** (a wand) opens a menu of her eleven spells; the panel closes and she casts the one you
    pick. They're only pictures: clicks go straight through them, and clicking her stops a spell.
    - **Clones**: ten of her walk about the taskbar for thirty seconds, now and then waving.
    - **Teleport**: she vanishes into white motes and pops up elsewhere along the taskbar.
    - **Summon familiar**: her black cat appears beside her in a puff of smoke and wanders the
      taskbar for a minute, following her and joining in with what she does.
    - **Butterflies**: a swarm of little magic butterflies bursts out of her and flutters away.
    - **Starfall**: shooting stars streak across the screen for ten seconds.
    - **Fireworks**: rockets burst high over the screen, ending in a finale.
    - **Blizzard**: snow blows across the screen, frost creeps in and a drift piles up.
    - **Thunderstorm**: clouds roll in, rain pours and lightning strikes, once right beside her.
    - **Phoenix**: a bird of fire flies out of her, loops the loop and flies away.
    - **Vortex**: a portal swirls open mid-screen, pulls everything in and implodes.
    - **Explosion**: she chants for fifteen seconds under a rising pillar of magic circles, then it
      goes off in the middle of the screen.
  - **Screen saver** (a sunset): every screen fades to white as she vanishes, then a pixel-art
    scene fades in. On her screen, the sun sets over rolling hills, with clouds drifting, birds
    gliding by, fireflies over the grass, and every couple of minutes a dragon flying across the far
    sky; she stands on the nearest hill, her back to you, her long hair over her arms, watching it; on any other screens, shooting stars fall through the night sky. Move the mouse,
    click or press a key and it fades away, and she forms again on the taskbar.
  - **Close**: she dissolves into white motes, and the app quits.
- **Attach screenshot** adds the newest screenshot to your next question; click it again to add
  the one before, and so on (it says when there are no more).
- A tray icon (her hat) with Open and Quit.

## Getting started

**Run it from the code** (for development):

1. Install [Node.js](https://nodejs.org) 24.
2. Open a terminal in the `Desktop-Assist` folder and run `npm install` (first time only).
3. Run `npm run dev`. The character appears on the taskbar in the bottom-right corner of your
   screen.
4. Click the character, type a question and press Enter: Claude Desktop opens and sends it (Claude
   Desktop must be installed and signed in). For Mail, give the app a Google client ID first
   ([docs/GOOGLE_SETUP.md](docs/GOOGLE_SETUP.md)), then click the Mail icon and **Sign in with
   Google**.
5. To stop it, use the power icon above the character, Quit from the tray icon, or Ctrl+C in the
   terminal.

**Install it like a normal app:**

1. Run `npm run dist`. This builds `apps/desktop/dist/Desktop Wizard-Setup-<version>.exe` (the
   version in `apps/desktop/package.json`). For an edition with a release repository, its last
   step signs the installer for Check for updates (see [RELEASING.md](docs/RELEASING.md)).
2. Run that installer. It installs for your user only and starts the app straight away.
3. The installed app starts with Windows (turn this off in Settings). Find it again in the
   Start menu as **Desktop Wizard**.

Windows may warn about an unrecognised app because the installer isn't code-signed yet
(**More info → Run anyway**).

## Development

Requires Node 22.12 or later (Node 24 recommended). Keep the repo **outside OneDrive**:
OneDrive's sync locks break Electron builds.

```powershell
npm install
npm run dev         # run with hot reload
npm test            # unit tests (Vitest)
npm run lint
npm run typecheck
npm run dist        # installer (and its .sig for updates) → apps/desktop/dist/
npm run docs        # refresh the code shown in docs/code-guide after changing code
npm run docs:pdf    # rebuild docs/CODE_GUIDE.pdf from those pages
npm run docs:how    # rebuild docs/how-it-works.pdf from docs/how-it-works/
```

The first `npm run dev` downloads the Electron binary. Dev runs keep their data (including the
Google sign-in) in `%APPDATA%\Desktop Wizard (Dev)`, separate from an installed copy. "Start with
Windows" only works in the installed app.

For testing without real accounts, dev runs (never installed builds) read two environment
variables:

- `DESKTOP_ASSIST_DEV_CONFIG`: a JSON file whose `startPage`, `google` and `updates` settings
  replace tenant.json's (a development copy's own Google client, say), and whose
  `googleEndpoints` point Google's sign-in and Gmail at a test server on this PC.
- `DESKTOP_ASSIST_DEV_USER_DATA`: a separate data folder, so tests never touch your own dev
  sign-in or notes.

The `DESKTOP_ASSIST_*` names and the npm package names (`@desktop-assist/…`) are from the app's
first name, Desktop Assist; nobody using the app sees them.

To build another edition: `$env:TENANT = '<folder name>'; npm run dev` (see
[tenants/README.md](tenants/README.md)).

**Changing the icons:** `tenants/desktop-wizard/icon.png` is the app's icon (the `.exe`, the
installer, the Start menu: her face and hat) and `logo.png` the tray icon (her hat). Replace them
and restart.

## Layout

```
apps/desktop/
  src/main/       Electron main process: windows, the bubble state machine, handing questions to
                  Claude Desktop (claudeDesktop.ts, sendInClaude.ts), Google sign-in and Mail
                  (google/), draft, screenshots, settings, updates, uninstall, IPC
  src/preload/    the typed `window.assist` bridge
  src/renderer/   React views: the bubble, her clones, vision, spells' effects and battles, the
                  screen saver, and the panel (text box, Google apps, Mail, settings, spells)
  src/shared/     code both sides use: IPC contract, action registry, Google's apps, spells,
                  layout constants, types
  tests/          unit tests
tenants/          editions: name, accent colour, action icons, Google client, updates
```

All runtime libraries are bundled by electron-vite, so they live in `devDependencies` and the
installer ships no `node_modules`.
