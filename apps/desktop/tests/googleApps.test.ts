import { describe, expect, it } from 'vitest'
import {
  GOOGLE_APP_IDS,
  GOOGLE_APPS,
  MORE_GOOGLE_APPS,
  googleAppUrl,
  orderApps,
} from '@shared/googleApps'

describe('Google apps', () => {
  it('has one of each, all on Google’s own https sites', () => {
    expect(new Set(GOOGLE_APP_IDS).size).toBe(GOOGLE_APPS.length)
    for (const app of [...GOOGLE_APPS.map((a) => a.url), MORE_GOOGLE_APPS]) {
      const url = new URL(app)
      expect(url.protocol).toBe('https:')
      expect(url.hostname).toMatch(/(^|\.)(google|youtube)\.com$|^about\.google$/)
    }
  })

  it('opens in the signed-in account', () => {
    const gmail = GOOGLE_APPS.find((app) => app.id === 'gmail')!
    expect(googleAppUrl(gmail, null)).toBe(gmail.url)
    const url = new URL(googleAppUrl(gmail, 'ada+work@gmail.com'))
    expect(url.searchParams.get('authuser')).toBe('ada+work@gmail.com')
    expect(url.origin + url.pathname).toBe(new URL(gmail.url).origin + new URL(gmail.url).pathname)
  })

  it('puts favourites first, in the usual order, and skips stars for apps that are gone', () => {
    const ordered = orderApps(GOOGLE_APPS, ['maps', 'gone', 'calendar'])
    expect(ordered.slice(0, 2).map((app) => app.id)).toEqual(['calendar', 'maps'])
    expect(ordered).toHaveLength(GOOGLE_APPS.length)
    expect(ordered.slice(2).map((app) => app.id)).toEqual(
      GOOGLE_APP_IDS.filter((id) => id !== 'calendar' && id !== 'maps'),
    )
  })
})
