import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { brandingOf, DevOverrideSchema, hasGoogle, TenantSchema } from '../src/main/tenant'

const tenantsDir = resolve(__dirname, '../../../tenants')
const tenantIds = readdirSync(tenantsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

describe('tenants', () => {
  it('has the default tenant, which the build uses unless TENANT names another', () => {
    expect(tenantIds).toContain('desktop-wizard')
  })

  describe.each(tenantIds)('%s', (id) => {
    const dir = join(tenantsDir, id)

    it('has a valid tenant.json named after its folder', () => {
      const tenant = TenantSchema.parse(JSON.parse(readFileSync(join(dir, 'tenant.json'), 'utf8')))
      expect(tenant.id).toBe(id)
    })

    it('has a logo (logo.png or logo.svg)', () => {
      expect(existsSync(join(dir, 'logo.png')) || existsSync(join(dir, 'logo.svg'))).toBe(true)
    })

    it('has an app icon, if any, that Windows can use: a square PNG at least 256 pixels', () => {
      const path = join(dir, 'icon.png')
      if (!existsSync(path)) return
      const png = readFileSync(path)
      expect(png.subarray(1, 4).toString()).toBe('PNG')
      const width = png.readUInt32BE(16)
      const height = png.readUInt32BE(20)
      expect(width).toBe(height)
      expect(width).toBeGreaterThanOrEqual(256)
    })
  })

  const base = { id: 'x', appName: 'X', accentColor: '#000000' }

  it('rejects unknown or repeated actions', () => {
    expect(TenantSchema.safeParse({ ...base, actions: ['teleport'] }).success).toBe(false)
    expect(TenantSchema.safeParse({ ...base, actions: ['close', 'close'] }).success).toBe(false)
    expect(TenantSchema.safeParse({ ...base, actions: ['close'] }).success).toBe(true)
    // The service desk, Jira and the built-in chat are gone.
    for (const gone of ['servicedesk', 'jira']) {
      expect(TenantSchema.safeParse({ ...base, actions: [gone] }).success).toBe(false)
    }
  })

  it('needs the Google settings for the Mail icon, and is only set up with a client ID', () => {
    const mail = { ...base, actions: ['mail', 'close'] }
    expect(TenantSchema.safeParse(mail).success).toBe(false)
    const empty = TenantSchema.parse({ ...mail, google: { clientId: '' } })
    expect(hasGoogle(empty)).toBe(false)
    expect(brandingOf(empty).google).toBe(false)
    const set = TenantSchema.parse({
      ...mail,
      google: { clientId: '123-abc.apps.googleusercontent.com', clientSecret: 'GOCSPX-x' },
    })
    expect(hasGoogle(set)).toBe(true)
    expect(brandingOf(set).google).toBe(true)
  })

  it('opens Google apps without Google settings (in the browser’s own account)', () => {
    expect(TenantSchema.safeParse({ ...base, actions: ['apps', 'close'] }).success).toBe(true)
  })

  it('can open on the apps page, with an icon to reach the text box', () => {
    const tenant = { ...base, startPage: 'apps' }
    expect(TenantSchema.parse({ ...tenant, actions: ['ask', 'close'] }).startPage).toBe('apps')
    // No way to reach the text box:
    expect(TenantSchema.safeParse({ ...tenant, actions: ['close'] }).success).toBe(false)
    expect(TenantSchema.parse({ ...base, actions: ['close'] }).startPage).toBe('ask')
  })

  it('can offer updates from a GitHub repository, from GitHub itself by default', () => {
    const tenant = { ...base, actions: ['close'] }
    const publicKey = 'MCowBQYDK2VwAyEAVVUDKeMaBj3X+A0BV4uKVrM4XFieyOYA1DTzGw+2VcY='
    const updates = { repo: 'someone/desktop-wizard', publicKey }
    const parsed = TenantSchema.parse({ ...tenant, updates })
    expect(parsed.updates).toEqual({
      repo: 'someone/desktop-wizard',
      api: 'https://api.github.com',
      downloads: 'https://github.com',
      publicKey,
    })
    expect(brandingOf(parsed).updates).toBe(true)
    expect(brandingOf(TenantSchema.parse(tenant)).updates).toBe(false)
    const parses = (value: object) => TenantSchema.safeParse({ ...tenant, updates: value }).success
    expect(parses({ ...updates, repo: 'not a repo' })).toBe(false)
    // Updates are only taken signed with the release key, so its public half is required.
    expect(parses({ repo: 'someone/desktop-wizard' })).toBe(false)
    expect(parses({ ...updates, publicKey: 'not a key' })).toBe(false)
    expect(DevOverrideSchema.parse({ updates: { api: 'http://127.0.0.1:1' } }).updates).toEqual({
      api: 'http://127.0.0.1:1',
    })
  })

  it('lets a dev run use its own Google client, or a test server on this PC only', () => {
    const override = DevOverrideSchema.parse({
      google: { clientId: 'dev.apps.googleusercontent.com' },
      googleEndpoints: { token: 'http://127.0.0.1:9000/token' },
    })
    expect(override.google).toEqual({ clientId: 'dev.apps.googleusercontent.com' })
    expect(override.googleEndpoints).toEqual({ token: 'http://127.0.0.1:9000/token' })
    expect(
      DevOverrideSchema.safeParse({ googleEndpoints: { token: 'http://example.com/token' } })
        .success,
    ).toBe(false)
  })
})
