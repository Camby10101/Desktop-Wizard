import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

// TENANT picks which tenants/<id> folder (branding + enabled actions) is bundled into the build.
const tenant = process.env.TENANT ?? 'desktop-wizard'

const tenantDir = resolve(__dirname, '../../tenants', tenant)

const alias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@tenant': tenantDir,
}

/**
 * The edition's Google OAuth client from tenants/<TENANT>/google.local.json, which git ignores, so
 * a public repository needn't hold its secret (docs/GOOGLE_SETUP.md). It takes the place of
 * tenant.json's `google`. null without the file.
 */
function localGoogleClient(): unknown {
  const file = resolve(tenantDir, 'google.local.json')
  if (!existsSync(file)) return null
  const client: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (typeof (client as { clientId?: unknown } | null)?.clientId !== 'string') {
    throw new Error(`${file} needs a "clientId" (see docs/GOOGLE_SETUP.md).`)
  }
  return client
}

// Everything is bundled: runtime libraries live in devDependencies, so the installer ships no
// node_modules (electron-vite only externalizes `dependencies`).
export default defineConfig({
  main: {
    resolve: { alias },
    define: { __LOCAL_GOOGLE_CLIENT__: JSON.stringify(localGoogleClient()) },
  },
  preload: { resolve: { alias } },
  renderer: {
    resolve: { alias },
    plugins: [react(), tailwindcss()],
    build: { minify: true }, // electron-vite leaves it off by default
  },
})
