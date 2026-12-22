// The Google apps page: Google's apps, each opened in the browser. With a Google account signed in
// (for Mail), each opens in that account (`authuser`), which matters when the browser is signed in
// to several. Shared by the page (which shows them) and the main process (which opens them).

export interface GoogleApp {
  id: string
  name: string
  /** Its address on the web. */
  url: string
}

/** In the order the page shows them, before the starred ones are put first. */
export const GOOGLE_APPS = [
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com/mail/' },
  { id: 'calendar', name: 'Calendar', url: 'https://calendar.google.com/calendar/' },
  { id: 'drive', name: 'Drive', url: 'https://drive.google.com/' },
  { id: 'docs', name: 'Docs', url: 'https://docs.google.com/document/' },
  { id: 'sheets', name: 'Sheets', url: 'https://docs.google.com/spreadsheets/' },
  { id: 'slides', name: 'Slides', url: 'https://docs.google.com/presentation/' },
  { id: 'forms', name: 'Forms', url: 'https://docs.google.com/forms/' },
  { id: 'meet', name: 'Meet', url: 'https://meet.google.com/' },
  { id: 'chat', name: 'Chat', url: 'https://chat.google.com/' },
  { id: 'keep', name: 'Keep', url: 'https://keep.google.com/' },
  { id: 'photos', name: 'Photos', url: 'https://photos.google.com/' },
  { id: 'contacts', name: 'Contacts', url: 'https://contacts.google.com/' },
  { id: 'maps', name: 'Maps', url: 'https://www.google.com/maps/' },
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/' },
  { id: 'news', name: 'News', url: 'https://news.google.com/' },
  { id: 'translate', name: 'Translate', url: 'https://translate.google.com/' },
  { id: 'search', name: 'Search', url: 'https://www.google.com/' },
] as const satisfies readonly GoogleApp[]

export type GoogleAppId = (typeof GOOGLE_APPS)[number]['id']

export const GOOGLE_APP_IDS = GOOGLE_APPS.map((app) => app.id) as [GoogleAppId, ...GoogleAppId[]]

/** All of Google's apps and services, for "More from Google". */
export const MORE_GOOGLE_APPS = 'https://about.google/products/'

/** The app's address, in the signed-in account if there is one. */
export function googleAppUrl(app: GoogleApp, email: string | null): string {
  if (!email) return app.url
  const url = new URL(app.url)
  url.searchParams.set('authuser', email)
  return url.href
}

/**
 * The apps in the order the page shows them: the starred ones first, then the rest, each keeping
 * the order they came in.
 */
export function orderApps<T extends { id: string }>(apps: readonly T[], favorites: string[]): T[] {
  const starred = new Set(favorites)
  return [
    ...apps.filter((app) => starred.has(app.id)),
    ...apps.filter((app) => !starred.has(app.id)),
  ]
}
