// Puts the Windows installer just built (apps/desktop/dist) in installer/windows/ at the top of the
// repository, with its signature, so the newest one can be downloaded straight from the
// repository's main page on GitHub. An edition that doesn't update from GitHub (no `updates` in
// its tenant.json) has no signature, so only its installer is copied. Anything older there is removed: only the latest version is
// kept. Run by `npm run dist` after signing; commit installer/ with the release. (The Mac app is
// too big for a file in the repository: it's on each release instead, see docs/MAC.md.)
//
// GitHub refuses any file over 100 MB, so this stops (and copies nothing) if the installer is
// that big.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const app = join(root, 'apps', 'desktop')
const { version } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
const name = `Desktop Wizard-Setup-${version}.exe`
const built = join(app, 'dist', name)
const target = join(root, 'installer', 'windows')
const tenantName = process.env.TENANT ?? 'desktop-wizard'
const tenant = JSON.parse(readFileSync(join(root, 'tenants', tenantName, 'tenant.json'), 'utf8'))
// What's copied: the installer, and its signature if the edition is signed (release-signing.mjs).
const names = tenant.updates ? [name, `${name}.sig`] : [name]

/** GitHub's limit for a file pushed to a repository. */
const GITHUB_LIMIT = 100 * 1024 * 1024

for (const file of names.map((n) => join(app, 'dist', n))) {
  if (!existsSync(file)) {
    console.error(`${file} isn't there: run npm run dist first.`)
    process.exit(1)
  }
}
const size = statSync(built).size
if (size >= GITHUB_LIMIT) {
  console.error(
    `${name} is ${(size / 1024 / 1024).toFixed(1)} MB: GitHub won't take a file over 100 MB, ` +
      'so it has not been copied to installer/windows/.',
  )
  process.exit(1)
}

mkdirSync(target, { recursive: true })
for (const old of readdirSync(target)) {
  if (!names.includes(old)) rmSync(join(target, old))
}
for (const n of names) copyFileSync(join(app, 'dist', n), join(target, n))
console.log(
  `Copied ${name} (${(size / 1024 / 1024).toFixed(1)} MB)` +
    `${tenant.updates ? ' and its signature' : ''} to installer/windows/`,
)
