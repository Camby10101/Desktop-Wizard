import type { CommandActionId } from './actions'
import type { Pose } from './character'
import type { CharacterSize, Corner, Point } from './geometry'
import type { Spell } from './spells'
import type { GoogleAppId } from './googleApps'
import type {
  ActionResult,
  AppState,
  AskResult,
  AttachResult,
  GoogleState,
  Habits,
  MailFeed,
  MailOpenResult,
  MailSearchResult,
  Mode,
  Notes,
  Settings,
  Theme,
  UninstallResult,
  UpdateState,
} from './types'

/** IPC channel names. The preload maps them onto `window.assist`; src/main/ipc.ts handles them. */
export const IPC = {
  getState: 'assist:get-state',
  bubbleClick: 'assist:bubble-click',
  bubbleDragStart: 'assist:bubble-drag-start',
  bubbleDragEnd: 'assist:bubble-drag-end',
  bubbleDragHold: 'assist:bubble-drag-hold',
  bubblePet: 'assist:bubble-pet',
  bubblePointerInside: 'assist:bubble-pointer-inside',
  trickReady: 'assist:trick-ready',
  collapse: 'assist:collapse',
  setInteractive: 'assist:set-interactive',
  invokeAction: 'assist:invoke-action',
  openExternal: 'assist:open-external',
  copyText: 'assist:copy-text',
  notesSetText: 'assist:notes-set-text',
  notesAttachLatest: 'assist:notes-attach-latest',
  notesRemoveAttachment: 'assist:notes-remove-attachment',
  notesClear: 'assist:notes-clear',
  screenshotThumbnail: 'assist:screenshot-thumbnail',
  screenshotOpen: 'assist:screenshot-open',
  screenshotsOpenFolder: 'assist:screenshots-open-folder',
  settingsGet: 'assist:settings-get',
  settingsSetAutoStart: 'assist:settings-set-auto-start',
  settingsSetAutoSend: 'assist:settings-set-auto-send',
  settingsSetHideInFullScreen: 'assist:settings-set-hide-in-full-screen',
  settingsSetFavoriteApp: 'assist:settings-set-favorite-app',
  settingsSetTheme: 'assist:settings-set-theme',
  settingsSetHabits: 'assist:settings-set-habits',
  settingsSetRobeColor: 'assist:settings-set-robe-color',
  characterSetSize: 'assist:character-set-size',
  characterCastSpell: 'assist:character-cast-spell',
  claudeDesktopAsk: 'assist:claude-desktop-ask',
  claudeDesktopInstalled: 'assist:claude-desktop-installed',
  appUninstall: 'assist:app-uninstall',
  appsOpen: 'assist:apps-open',
  googleGet: 'assist:google-get',
  googleSignIn: 'assist:google-sign-in',
  googleCancelSignIn: 'assist:google-cancel-sign-in',
  googleSignOut: 'assist:google-sign-out',
  mailGet: 'assist:mail-get',
  mailMarkSeen: 'assist:mail-mark-seen',
  mailSearch: 'assist:mail-search',
  mailOpen: 'assist:mail-open',
  mailOpenInGmail: 'assist:mail-open-in-gmail',
  updatesGet: 'assist:updates-get',
  updatesCheck: 'assist:updates-check',
  screensaverWake: 'assist:screensaver-wake',
  // main → renderer
  modeChanged: 'assist:mode-changed',
  poseChanged: 'assist:pose-changed',
  bubbleArrive: 'assist:bubble-arrive',
  screensaverEnd: 'assist:screensaver-end',
  robeColorChanged: 'assist:robe-color-changed',
  hatChanged: 'assist:hat-changed',
  gaze: 'assist:gaze',
  familiarSees: 'assist:familiar-sees',
  occlude: 'assist:occlude',
  trickPlan: 'assist:trick-plan',
  cornerChanged: 'assist:corner-changed',
  sizeChanged: 'assist:size-changed',
  clickThroughReset: 'assist:click-through-reset',
  googleState: 'assist:google-state',
  mailFeed: 'assist:mail-feed',
  updateState: 'assist:update-state',
} as const

/** The API the preload exposes to renderers as `window.assist`. */
export interface AssistApi {
  getState(): Promise<AppState>
  /** A click on the bubble; `pressedAt` is when the button went down (Date.now()). */
  bubbleClick(pressedAt?: number): void
  /** The bubble was pressed and moved: the main process makes it follow the mouse. */
  bubbleDragStart(): void
  /** Released: the character falls onto the taskbar of the display it's on. */
  bubbleDragEnd(): void
  /**
   * While she's carried: the mouse button is still down (every DRAG_CHECK.everyMs). Without word
   * for DRAG_CHECK.staleMs, the main process lets her go.
   */
  bubbleDragHold(): void
  /** Double-clicked: petted (the click before it opened or closed the panel as usual). */
  bubblePet(): void
  /** A trick's page is ready for its plan and icons (they come back through onTrickPlan). */
  trickReady(): void
  collapse(): void
  /** Tell the main process whether the pointer is over real UI (true) or a see-through area. */
  setInteractive(interactive: boolean): void
  invokeAction(id: CommandActionId): Promise<ActionResult>
  /** Opens a web (http/https) or email (mailto) link in the default app. */
  openExternal(url: string): Promise<void>
  copyText(text: string): Promise<void>
  notes: {
    setText(text: string): void
    /** Attaches the newest screenshot that isn't attached yet (each click goes one further back). */
    attachLatestScreenshot(): Promise<AttachResult>
    removeAttachment(id: string): Promise<Notes>
    /** Empties the text box and removes the attached screenshots (the files are kept). */
    clear(): Promise<Notes>
  }
  screenshots: {
    /** A small data-URL preview, or null if the file is missing. */
    thumbnail(path: string): Promise<string | null>
    open(path: string): Promise<boolean>
    openFolder(): Promise<void>
  }
  settings: {
    get(): Promise<Settings>
    setAutoStart(enabled: boolean): Promise<Settings>
    setAutoSend(autoSend: boolean): Promise<Settings>
    setHideInFullScreen(hide: boolean): Promise<Settings>
    /** Stars a Google app on the apps page (it moves to the top), or takes its star away. */
    setFavoriteApp(id: string, favorite: boolean): Promise<Settings>
    /** Light or dark mode for all of Desktop Wizard; saved. */
    setTheme(theme: Theme): Promise<Settings>
    /** Whether she stands still, and whether she does her idle animations; saved. */
    setHabits(habits: Partial<Habits>): Promise<Settings>
    /** Her robe's colour (`#rrggbb`), or null for the accent colour; saved, she changes at once. */
    setRobeColor(color: string | null): Promise<Settings>
  }
  character: {
    /** Makes her `scale` times her usual size (one of CHARACTER_SIZES); saved. */
    setSize(scale: number): Promise<CharacterSize>
    /** Casts one of her spells: the panel closes so it can be seen. */
    castSpell(spell: Spell): Promise<void>
  }
  claudeDesktop: {
    /**
     * Opens a new chat in Claude Desktop with the draft text filled in, and copies the attached
     * screenshots for the user to paste. Clears the draft and collapses the panel if it worked.
     */
    ask(text: string): Promise<AskResult>
    /** Whether Claude Desktop is installed on this PC (anything handles claude:// links). */
    isInstalled(): Promise<boolean>
  }
  /** The Google apps page. */
  apps: {
    /**
     * Opens one of Google's apps in the default browser, in the signed-in Google account if there
     * is one, and closes the panel.
     */
    open(id: GoogleAppId): Promise<void>
  }
  /** Signing in with Google (only when the tenant has a Google client ID). */
  google: {
    get(): Promise<GoogleState>
    /** Opens Google's sign-in page in the browser; progress arrives through onGoogleState. */
    signIn(): Promise<void>
    /** Stops waiting for a sign-in started in the browser. */
    cancelSignIn(): Promise<void>
    /** Forgets the sign-in, here and at Google. */
    signOut(): Promise<void>
  }
  /** The Gmail inbox, read-only (while signed in with Google). */
  mail: {
    /** The inbox as it stands; checked again first with `refresh`. */
    get(refresh?: boolean): Promise<MailFeed>
    /** The Mail page has been looked at: nothing in it is new any more. */
    markSeen(): Promise<MailFeed>
    /** Searches all the user's mail, as Gmail's search box does. */
    search(query: string): Promise<MailSearchResult>
    /** An email, as text. */
    open(id: string): Promise<MailOpenResult>
    /** Opens the email's conversation in Gmail, in the browser, and closes the panel. */
    openInGmail(threadId: string): Promise<boolean>
  }
  /** Settings → Check for updates (only when the tenant has `updates`). */
  updates: {
    get(): Promise<UpdateState>
    /**
     * Checks GitHub for a newer release and, if there is one, downloads and installs it (the app
     * then closes and starts again). Returns straight away; progress via onUpdateState.
     */
    check(): Promise<UpdateState>
  }
  /** Starts Desktop Wizard's uninstaller and quits (installed copies only). */
  uninstall(): Promise<UninstallResult>
  /**
   * Whether the mouse pointer is over her window now (it's showing, and the pointer's inside it):
   * her page checks its glow with it, as the page isn't always told when the pointer leaves.
   */
  bubblePointerInside(): Promise<boolean>
  screensaver: {
    /** The user's back (the mouse moved, a click, a key): the screen saver's pages. */
    wake(): void
  }
  /** The screen saver is ending: time for its scene to fade away (its pages). */
  onScreensaverEnd(callback: () => void): () => void
  /** Her robe's colour was changed in Settings (null: the accent colour again). */
  onRobeColorChanged(callback: (color: string | null) => void): () => void
  /** Settings → No hat was flipped (true: her hat's off): her windows. */
  onHatChanged(callback: (noHat: boolean) => void): () => void
  /** Which way she's to look at the pointer while she watches it (null: done watching). */
  onGaze(callback: (gaze: { x: number; y: number } | null) => void): () => void
  /**
   * Where she is (the middle of her, DIPs across the cat's window), what she's doing, and when the
   * cat goes: her familiar's page.
   */
  onFamiliarSees(callback: (seen: { x: number; pose: Pose; ends: number }) => void): () => void
  /** A trick's plan and its icons (JSON): the trick's page. */
  onTrickPlan(callback: (trick: string) => void): () => void
  /**
   * A window in front of her (its rect on the screen, DIPs) while she's behind it, peeking round
   * it: the part of her behind it is hidden. Null: nothing in front of her.
   */
  onOcclude(
    callback: (rect: { x: number; y: number; width: number; height: number } | null) => void,
  ): () => void
  onModeChanged(callback: (mode: Mode) => void): () => void
  /** The character's pose changed (walking, fidgeting, dangling...). */
  onPoseChanged(callback: (pose: Pose) => void): () => void
  /** Her window has just been shown as the app starts: time for her to appear (the bubble's page). */
  onArrive(callback: () => void): () => void
  onCornerChanged(callback: (corner: Corner) => void): () => void
  /** Her size changed, or the biggest she can be on her screen did. */
  onSizeChanged(callback: (size: CharacterSize) => void): () => void
  /** The panel was just shown with click-through reset; `pointer` is where the mouse is now. */
  onClickThroughReset(callback: (pointer: Point) => void): () => void
  onGoogleState(callback: (state: GoogleState) => void): () => void
  /** The inbox changed (checked in the background, or seen). */
  onMailFeed(callback: (feed: MailFeed) => void): () => void
  onUpdateState(callback: (state: UpdateState) => void): () => void
}
