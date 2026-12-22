# Releasing a new version

Desktop Wizard updates itself from this repository's GitHub releases: **Settings → Check for
updates** asks GitHub for the repository's releases and, if the highest version among them is
newer than the copy that's running, downloads the installer attached to it, checks it's exactly the file on GitHub and that it's
signed with the release key, and runs it. The installer replaces Desktop Wizard silently and
starts it again; the user's data (preferences, the text box, sign-ins) is kept.

So a release is: a higher version number, the installer built from it and signed with the release
key, and a GitHub release with both files attached.

## Before this edition's first release: its own repository and key

The edition for anyone (`tenants/desktop-wizard`) has no `updates` in its `tenant.json` yet, so its
copies don't offer Check for updates. Set it up before releasing it:

- **Give it its own GitHub repository.** Copies of the Morse Micro edition (kept on the
  `morse-micro` branch) update from `Camby10101/Desktop-Wizard`'s releases and take the highest
  version there. A release of this edition in that repository would reach them: refused with a
  signature error if it's signed with another key (and then they'd never take a Morse Micro update
  numbered below it), or installed beside their copy if it's signed with theirs. `npm run release`
  publishes to the repository in `updates.repo` and tags its `main`, which must be this code, so
  push this edition to a new public repository (say `<you>/desktop-wizard`) and release from there.
- **Make it its own release key**, rather than reusing the Morse Micro edition's: point
  `DESKTOP_ASSIST_RELEASE_KEY` at a new file (say `%USERPROFILE%\.desktop-wizard\release-key.pem`)
  in the window you release from, and run `npm run release:key`.
- Put both in `tenants/desktop-wizard/tenant.json`:

  ```json
  "updates": { "repo": "<you>/desktop-wizard", "publicKey": "MCowBQYDK2VwAyEA…" }
  ```

## Names kept from the first version

The app was called Desktop Assist up to 1.0.0. A few names keep that, and shouldn't change:

- **The signature text.** What a release's signature signs starts `desktop-assist-update`
  (`signedText()` in `apps/desktop/src/main/updates.ts` and in `scripts/release-signing.mjs`); the
  app and the script must agree on it exactly.
- **The app ID and install folder:** `com.desktopwizard.app` and `desktop-wizard` for this edition
  (`appId` and `extraMetadata.name` in `apps/desktop/electron-builder.cjs`). They're how Windows
  knows the install: with others, a new version would install beside the old one instead of
  replacing it. (The Morse Micro edition's are `com.morsemicro.desktopassist` and
  `desktop-assist`, so the two editions install side by side.)
- The release key's usual place, `%USERPROFILE%\.desktop-assist\release-key.pem`, and the
  `DESKTOP_ASSIST_*` environment variables.
- The installer is named `Desktop Wizard-Setup-<version>.exe` (and its signature
  `Desktop Wizard-Setup-<version>.exe.sig`), after `productName` in `apps/desktop/package.json`.

## The release key

Copies of Desktop Wizard only install an update signed with the **release key**. The key has two
halves:

- The **public half** is in `tenant.json` (`updates.publicKey`), so it's inside every copy. It can
  only check signatures, so it doesn't need hiding.
- The **private half** signs releases. It's a file on the PC that builds them,
  `%USERPROFILE%\.desktop-assist\release-key.pem`, and it never goes on GitHub.

That's the point of it: someone who gets into the GitHub account can publish a release, but every
copy refuses to install it, because they don't have the private half.

- **Keep a copy of the file** somewhere safe that isn't GitHub, such as a password manager (the
  file's contents as a secure note). Anyone with the file can sign updates, so treat it like a
  password.
- **Building on another PC**: put the file in the same place there, or anywhere you like and name
  it in the `DESKTOP_ASSIST_RELEASE_KEY` environment variable.
- **Making the key** (once per edition): `npm run release:key` makes the file and prints its
  public half for `tenant.json`. It never replaces an existing key.
- **If the key is lost or leaks**: move the old file away, run `npm run release:key`, put the new
  public half in `tenant.json`, and release. Copies that know the old key can't take that release
  from Settings, so install it on them by hand once (or through device management); from then on they
  update with the new key as usual.

## 1. Set the version

In `apps/desktop/package.json`, raise `version`, for example from `2.0.0` to `2.0.1` (fixes),
`2.1.0` (new features) or `3.0.0` (big changes). Or from the repository's folder:

```powershell
npm version 2.0.1 --no-git-tag-version -w apps/desktop
```

The version is what Settings shows at the bottom, what the installer is named after, and what
the app compares with the releases on GitHub: a copy only updates to a **higher** version. The
release's tag is the version, `2.0.1` (copies also accept `v2.0.1`, but releases are tagged without the `v`). The order releases are published in doesn't matter, nor
which one GitHub marks as "latest": the highest version wins (copies before 2.3.0 go by GitHub's
"latest", so keep the newest version marked as the latest release).

Commit it (with the release's changes) and merge to `main` as usual.

## 2. Build and sign the installer

From `main`, with the version you set, on the PC with the release key:

```powershell
npm run dist
```

This builds `apps/desktop/dist/Desktop Wizard-Setup-2.0.1.exe` and signs it: next to it is
`Desktop Wizard-Setup-2.0.1.exe.sig`, the signature. The signing step first checks the key is the
one whose public half is in `tenant.json`.

If the key isn't on the PC, the build stops at signing and says so. The installer is still built,
but copies won't take it as an update until it's signed; put the key in place and run
`node scripts/release-signing.mjs sign`.

Last, it copies the installer and its signature into `installer/windows/` at the top of the repository
(`scripts/publish-installer.mjs`; an edition with no `updates` yet has no signature, so just the
installer), removing the previous version's, so the newest can be
downloaded from the repository's main page on GitHub: **commit `installer/`** with the release. GitHub
won't take a file over 100 MB, so the installer is built with only English for Chromium's own words
and the strongest compression (`electron-builder.cjs`), which keeps it at about 98 MB; if a later
version is over 100 MB, the script says so and copies nothing (run it again with
`node scripts/publish-installer.mjs` once it's smaller). Each version kept in the repository's
history makes a fresh clone that much bigger.

Install it once yourself to check it.

## 3. Publish the release on GitHub

Once the release is merged and pushed to `main` and `npm run dist` has built and signed it, from
`main`:

```powershell
npm run release
```

It checks the installer in `installer/windows/` is signed with the release key for this version, that this
is `main` with nothing uncommitted and the same as `main` on GitHub, then creates the GitHub release
tagged with the version (`2.0.1`, no `v`) on `main` (titled `Desktop Wizard <version>`, its notes written by GitHub from
the commits since the last release), attaches the installer and its signature, and checks both are
there, the way copies look for them. Run again, it finishes whatever's left: a release already
there is used (a draft or pre-release is published), a file already attached is left, and a wrong
one is replaced. `scripts/publish-release.mjs` does it.

- **It needs a GitHub token**, allowed to publish releases on the repository. Make a fine-grained
  token at https://github.com/settings/personal-access-tokens/new, for only
  the edition's repository (`updates.repo`), with **Contents: Read and write**, and give it to the one PowerShell
  window you release from (it isn't saved anywhere; close the window and it's gone):

  ```powershell
  $env:GITHUB_TOKEN = '<the token>'
  ```

  The script only ever sends it to GitHub, and never prints it. Without it, the script says how to
  make one and stops. Give the token a short expiry, and keep it like a password.

- `npm run release -- --dry-run` checks everything here and says what it would do, without asking
  GitHub to change anything (or needing the token).
- `npm run release -- --notes "What's new: …"` writes the release's notes yourself.

### The Mac build

Publishing the release starts the **Mac build** on GitHub Actions (`.github/workflows/mac.yml`): on
one of GitHub's Macs it runs `npm run dist:mac` for the release's tag and attaches
`Desktop.Wizard-<version>-mac.dmg` (to install from) and `Desktop.Wizard-<version>-mac.zip` (what Mac
copies update from) to the release. It takes about ten minutes; the repository's **Actions** tab
shows how it's going, and can run it again by hand (**Mac build → Run workflow**, with the
release's tag).

Mac copies only install an update whose zip has the release key's signature, and the key never
goes on GitHub, so the build can't sign it. **Once it has finished, run `npm run release` again**
(with the token): it finds the Mac zip on the release, signs it here with the release key, and
attaches `Desktop.Wizard-<version>-mac.zip.sig`. Run before the build has finished, it says so; if the
build was run again (a new zip), it signs the new one.

The Mac app is signed ad hoc, not by Apple (there's no Apple Developer ID), so macOS asks people to
allow it the first time they open it (System Settings → Privacy & Security → Open Anyway); updates
after that install themselves. See [MAC.md](MAC.md).

### Publishing by hand

The same, on GitHub's site, if the script can't be used:

1. On GitHub, open the repository's **Releases** and choose **Draft a new release**.
2. **Choose a tag**: type the version, e.g. `2.0.1` (no `v`), and choose **Create new tag on
   publish**, targeting `main`. The tag must be the version (with or without the `v`); a tag that
   isn't a version (`latest`, `beta`) is ignored by the app.
3. **Title**: e.g. `Desktop Wizard 2.0.1`, and a few lines on what's new.
4. **Attach both files**: drag `Desktop Wizard-Setup-2.0.1.exe` and
   `Desktop Wizard-Setup-2.0.1.exe.sig` into the box. GitHub renames them
   `Desktop.Wizard-Setup-2.0.1.exe` and `Desktop.Wizard-Setup-2.0.1.exe.sig`; that's fine (the app
   looks for an `.exe` with "Setup" in its name, and the file of the same name plus `.sig`).
5. Leave **Set as a pre-release** and **Save as draft** unticked (the app ignores both), and
   **Publish release**.

From then on, **Check for updates** on any older copy finds it. **Both files must be attached**:
a release with no installer can't be installed, and Check for updates on 2.3.0 and later says
"Version … is out, but its installer isn't attached yet" until it is (older copies just say
they're up to date).

## How the app checks

- It reads `https://api.github.com/repos/<updates.repo>/releases?per_page=30` (from
  `updates.repo` in `tenant.json`) and takes the highest version that isn't a draft or a
  pre-release and has its installer attached. The repository is public, so no sign-in or token is needed.
  GitHub allows each network address 60 such requests an hour, which the occasional click never
  comes near; if it's ever reached, the app says GitHub is busy.
- It only downloads from the repository's own release files
  (`https://github.com/<updates.repo>/releases/download/…`), or, for a copy that asked
  by an old name, from wherever the release's own page on GitHub says the repository now is.
- It checks the download's size and its SHA-256 against what GitHub reports for the attached file.
- It checks the `.sig` is the release key's signature of this version and the installer's
  SHA-256. Signing the version too means an old, genuine installer can't be passed off as a newer
  release. A release without a valid signature is never installed: the download is deleted and
  Settings says "Didn't install 2.0.1. It isn't signed with the release key…".
- The installer runs as electron-builder's own updater runs it: `--updated /S --force-run`
  (an update, silently, starting the app again afterwards). It waits for Desktop Wizard to close,
  which it does as soon as the installer has started.
- In a development run (`npm run dev`) it downloads and checks the installer but never runs it;
  the log says what an installed copy would have run.

## Keeping releases safe

The release key means a GitHub account that's been broken into can't push an update on its own.
The account still controls the code and the releases people download by hand, so also:

- **Turn on two-factor authentication** for every GitHub account that can publish releases on
  the repository (GitHub → Settings → Password and authentication).
- **Keep the list of people with write access short** (the repository's Settings →
  Collaborators). Anyone with write access can publish releases.
- **Consider keeping the repository in a GitHub organisation** rather than a personal account, so
  more than one person controls who has access. GitHub redirects the old address after a transfer,
  so existing copies keep finding releases; change `updates.repo` in the next release anyway.
- **Code signing** the installer with a certificate ([PLAN.md](PLAN.md) §8) would also stop Windows
  warning that it's from an unknown publisher.

### What's locked down in the .exe

Nothing to do when releasing; listed here so it isn't undone by accident. `electron-builder.cjs`
sets Electron's _fuses_, switches built into the `.exe`:

- It can't be run as plain Node (`ELECTRON_RUN_AS_NODE`), and ignores `NODE_OPTIONS` and Node's
  debugger switches (`--inspect`).
- It only loads `app.asar`, and checks it against a checksum stored in the `.exe`, so a changed
  copy of the app's code isn't run.
- Cookies are encrypted on disk with the Windows account's key.

And an installed copy refuses to start with Chromium's remote debugging switched on
(`--remote-debugging-port`, `--remote-debugging-pipe`); `src/main/debugging.ts` has the list. Both
together mean another program on the PC can't use Desktop Wizard to run its own code or to drive
the app's pages. Because of this, Playwright and debuggers can't attach to an installed copy: test
with `npm run dev` or the built `out/` folder, as the automated tests do.

## Troubleshooting

- **"Up to date" but there's a newer release**: check the release isn't a draft or pre-release, its
  tag is a version (`2.0.1`), and the `.exe` is attached. The copy compares versions, so check the
  release's version is higher than the one at the bottom of Settings.
- **"Didn't install … It isn't signed with the release key"**: the `.sig` isn't attached ("the
  release has no signature"), or it was made for another file, version or key ("its signature
  doesn't match"). Build and sign again on the PC with the release key, and attach both files from
  the same build.
- **"The download isn't the release's file"**: the download was cut short or changed on the way
  (some proxies do); try again. If it keeps happening, re-upload the installer to the release.
- **"Couldn't reach GitHub"**: the PC is offline, or a firewall blocks `api.github.com`,
  `github.com` or `objects.githubusercontent.com` (where GitHub serves release files from).
- The log (`%APPDATA%\Desktop Wizard\logs\desktop-wizard.log`) has the details of anything that
  failed.
