# Editions

Each folder here is one edition of Desktop Wizard: its name, colour, icons, which action icons it
shows, its Google client and where it updates from. The build bundles exactly one, chosen with the
`TENANT` environment variable (default `desktop-wizard`, the edition for anyone):

```powershell
$env:TENANT = 'desktop-wizard'; npm run dev
```

(In the code an edition is still called a _tenant_, from when each was a business. The Morse
Micro edition, with JumpCloud, Jira and the IT service desk, is kept on the `morse-micro` branch.)

A folder contains:

- `tenant.json`: the settings below. Validated at startup and by `npm test`.
- `icon.png`: the app's icon: the `.exe`, the installer and uninstaller, and the Start menu
  shortcut. A square PNG, at least 256×256. Without it, `logo.png` is used.
- `logo.png` (or `logo.svg`): the tray icon (only a PNG can be). 512×512 with a transparent
  background is best; Windows shows it at 16 to 32 pixels, so keep it simple. Without one, the tray
  shows a circle in the accent colour.

## tenant.json

- `id`: the folder's name.
- `appName`: the name people see (window titles, the tray, Settings).
- `accentColor`: the panel's accent colour, and her robe and hat's unless someone picks another
  **Robe colour** in Settings (`#rrggbb`).
- `actions`: the icons above her, listed from her upward. Any of `ask`, `apps`, `mail`,
  `screenshot`, `settings` (the settings menu, which also has light or dark mode and her size),
  `spells` (a menu of her spells, listed below), `screensaver` and `close` (she dissolves into white
  motes, then the app quits). The edition for anyone has, from her upward: `apps`, `mail`,
  `screenshot`, `settings`, `spells`, `screensaver`, `close`.
- `startPage`: what the panel opens on: `ask` (the text box, for asking Claude; the default) or
  `apps` (the Google apps page). The other page is behind its icon: `apps` ("Google apps") when
  starting on the text box; `ask` when starting on the apps, which then needs that action.
- `google`: the Google Cloud OAuth client the app signs in with: `clientId`
  (`….apps.googleusercontent.com`) and `clientSecret` (a desktop client's isn't really secret; see
  the guide). Needed by the `mail` action. With an empty `clientId` the Mail page says signing in
  isn't set up yet, and the Google apps page opens apps without choosing an account. How to get
  them: [docs/GOOGLE_SETUP.md](../docs/GOOGLE_SETUP.md). To keep them out of git, put them instead
  in a `google.local.json` beside `tenant.json` (`{ "clientId": …, "clientSecret": … }`), which git
  ignores and the build reads in place of `google`. The edition for anyone does that, so its
  `tenant.json` has them empty.

`updates`: where **Check for updates** in Settings looks: `repo`, the public GitHub repository
whose releases carry the installer (`"Camby10101/Desktop-Wizard"`), and `publicKey`, the release
key's public half (from `npm run release:key`); only installers signed with its private half are
installed. Without `updates`, Settings doesn't offer updates. See
[docs/RELEASING.md](../docs/RELEASING.md).

Her spells, in the menu's order:

- Clones: ten of her walking about the taskbar for thirty seconds.
- Teleport: she vanishes and pops up elsewhere along the taskbar.
- Summon familiar: her black cat, wandering the taskbar beside her for a minute.
- Butterflies: a swarm of magic butterflies bursting out of her and fluttering away.
- Starfall: shooting stars across the screen.
- Fireworks: rockets bursting over the screen, then a finale.
- Blizzard: snow blowing across the screen, frost in the corners, a drift along the taskbar.
- Thunderstorm: clouds, rain and lightning, one bolt striking beside her.
- Phoenix: a bird of fire flying out of her, round a loop and away.
- Vortex: a portal in the middle of the screen pulling everything in, then imploding.
- Explosion: a long chant under a pillar of magic circles, then a bang in the middle of the screen.

Questions typed in the text box go to the Claude Desktop app, in each person's own Claude account;
see [docs/CLAUDE_DESKTOP_SETUP.md](../docs/CLAUDE_DESKTOP_SETUP.md).

## Making a new edition

Copy `desktop-wizard/` to a new folder, change `id` to the folder's name, and change what you like.
Build it with `$env:TENANT = '<folder>'; npm run dist`. Its own app icon and Google client are
enough to make it yours; note the app ID and install folder are the same for every edition
(`apps/desktop/electron-builder.cjs`), so two editions on one PC replace each other.
