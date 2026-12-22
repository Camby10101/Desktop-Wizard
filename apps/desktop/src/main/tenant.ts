import { z } from 'zod'
import { ACTION_IDS } from '@shared/actions'
import type { Branding, StartPage } from '@shared/types'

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

/**
 * What the panel opens on: the text box for asking Claude (`ask`), or the Google apps (`apps`).
 * The other one is behind its icon (`ask` or `apps` in `actions`).
 */
export const START_PAGES = ['ask', 'apps'] as const satisfies StartPage[]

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
