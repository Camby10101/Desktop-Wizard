import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { ActionId } from '@shared/actions'
import { CLAUDE_DOWNLOAD_PAGE, addToDraft } from '@shared/claudeDesktop'
import { actionOffset, panelLayout } from '@shared/geometry'
import type { GoogleAppId } from '@shared/googleApps'
import type {
  AppState,
  AskResult,
  Attachment,
  GoogleState,
  MailFeed,
  StartPage,
  UninstallResult,
  UpdateState,
} from '@shared/types'
import { ActionStack } from '../components/ActionStack'
import { Banner, ChatBox } from '../components/ChatBox'
import { GoogleAppsPage } from '../components/GoogleAppsPage'
import { MailPage } from '../components/MailPage'
import { SettingsMenu } from '../components/SettingsMenu'
import { SpellsMenu } from '../components/SpellsMenu'
import { useAccentColor, useAssistState } from '../hooks/useAssistState'
import { useClickThrough } from '../hooks/useClickThrough'
import { useToast } from '../hooks/useToast'
import { cn } from '../lib/cn'

/** What to say when a question couldn't be handed to Claude Desktop. */
const ASK_ERRORS: Record<Exclude<Extract<AskResult, { ok: false }>['reason'], 'empty'>, string> = {
  'too-long': "That's too long to open in Claude. Shorten it, or paste it into Claude yourself.",
  'not-installed': "Claude Desktop isn't installed on this PC. Download it from claude.com.",
  'missing-screenshot': 'An attached screenshot is missing. Remove it and try again.',
  failed: "Couldn't open Claude Desktop. Try again.",
}

/** What to say when Settings → Uninstall couldn't start the uninstaller. */
const UNINSTALL_ERRORS: Record<Extract<UninstallResult, { ok: false }>['reason'], string> = {
  'not-installed': 'Only the installed app can be uninstalled from here.',
  missing: 'The uninstaller is missing. Uninstall from Windows Settings → Apps.',
  failed: "Couldn't start the uninstaller. Uninstall from Windows Settings → Apps.",
}

/** What the card shows: the text box (`ask`), or a page in its place while that page's icon is on. */
type View = StartPage | 'mail'

const NO_MAIL: MailFeed = { status: 'idle', messages: [], fresh: 0 }

/** Everything that appears around the bubble when it's clicked. */
export function PanelView() {
  useClickThrough()
  const state = useAssistState()
  useAccentColor(state?.branding.accentColor)
  return state ? <Panel state={state} /> : null
}

function Panel({ state }: { state: AppState }) {
  const open = state.mode === 'expanded'
  const { branding } = state

  // The draft is edited here and mirrored to the main process, which saves it.
  const [draft, setDraft] = useState(state.notes.text)
  const [attachments, setAttachments] = useState(state.notes.attachments)
  const [settings, setSettings] = useState(state.settings)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [spellsOpen, setSpellsOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  // The card shows the tenant's start page (the text box or the Google apps) when the panel opens,
  // and another page while its icon is on.
  const { startPage } = branding
  const [view, setView] = useState<View>(startPage)
  const [google, setGoogle] = useState<GoogleState>({
    status: branding.google ? 'loading' : 'not-set-up',
  })
  const [mail, setMail] = useState<MailFeed>(NO_MAIL)
  const [update, setUpdate] = useState<UpdateState>({ status: 'idle' })
  /** Claude Desktop isn't installed, so questions can't be opened in it (checked on opening). */
  const [claudeMissing, setClaudeMissing] = useState(false)
  const [toast, showToast] = useToast()
  // Signing in to Google takes them to their browser, which closes the panel. Kept here, not in an
  // effect, so it's known before that closing reaches the page (main sends them in that order).
  const signingIn = useRef(false)

  useEffect(
    () =>
      window.assist.onModeChanged((mode) => {
        if (mode !== 'expanded') {
          setSettingsOpen(false)
          setSpellsOpen(false)
        }
        // The panel always reopens on the start page (but taking a screenshot isn't closing it),
        // except while signing in: main opens it again once that's done (index.ts), on the page
        // they signed in from, to show how it went.
        if (mode === 'collapsed' && !signingIn.current) setView(startPage)
      }),
    [startPage],
  )
  useEffect(() => {
    if (!branding.google) return
    const takeGoogle = (next: GoogleState) => {
      signingIn.current = next.status === 'signing-in'
      setGoogle(next)
    }
    const unsubscribe = [window.assist.onGoogleState(takeGoogle), window.assist.onMailFeed(setMail)]
    void window.assist.google.get().then(takeGoogle)
    void window.assist.mail.get().then(setMail)
    return () => unsubscribe.forEach((stop) => stop())
  }, [branding.google])
  // What's new in Mail has been seen once its page opens, and again as it closes (anything that
  // came in while it was open was seen too).
  const shown = state.mode === 'collapsed' ? null : view
  const lastShown = useRef(shown)
  useEffect(() => {
    const before = lastShown.current
    lastShown.current = shown
    if (before !== shown && (before === 'mail' || shown === 'mail')) {
      void window.assist.mail.markSeen()
    }
  }, [shown])
  useEffect(() => {
    if (!branding.updates) return
    const unsubscribe = window.assist.onUpdateState(setUpdate)
    void window.assist.updates.get().then(setUpdate)
    return unsubscribe
  }, [branding.updates])
  useEffect(() => {
    if (!open) return
    let alive = true
    void window.assist.claudeDesktop.isInstalled().then((installed) => {
      if (alive) setClaudeMissing(!installed)
    })
    return () => {
      alive = false
    }
  }, [open])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (settingsOpen) setSettingsOpen(false)
      else if (spellsOpen) setSpellsOpen(false)
      else if (view !== startPage) setView(startPage)
      else window.assist.collapse()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [settingsOpen, spellsOpen, view, startPage])

  const canSend = !asking && (draft.trim() !== '' || attachments.length > 0)

  async function runAction(id: ActionId) {
    // Any icon but the spells menu's own closes the spells menu (the settings menu's, below).
    if (id !== 'spells') setSpellsOpen(false)
    if (id === 'apps' || id === 'ask' || id === 'mail') {
      // Swaps the card to that page, or back again: the text box and the Google apps swap with
      // each other, Mail goes back to the start page.
      setSettingsOpen(false)
      const back: View = id === 'apps' ? 'ask' : id === 'ask' ? 'apps' : startPage
      setView(view === id ? back : id)
      return
    }
    if (id === 'spells') {
      setSettingsOpen(false)
      setSpellsOpen(!spellsOpen)
      return
    }
    if (id === 'settings') {
      setSettingsOpen(!settingsOpen)
      // Refresh: "Start with Windows" can also be changed in Windows Settings.
      if (!settingsOpen) setSettings(await window.assist.settings.get())
      return
    }
    setSettingsOpen(false)
    const result = await window.assist.invokeAction(id)
    if (result.message) showToast(result.message, result.ok ? 'info' : 'error')
  }

  function changeDraft(next: string) {
    setDraft(next)
    window.assist.notes.setText(next)
  }

  async function send() {
    if (!canSend) return
    setAsking(true)
    const result = await window.assist.claudeDesktop.ask(draft).finally(() => setAsking(false))
    if (result.ok) setClaudeMissing(false)
    else if (result.reason === 'not-installed') setClaudeMissing(true)
    if (result.ok) {
      // The panel has closed and Claude Desktop has opened with the question filled in.
      setDraft(result.notes.text)
      setAttachments(result.notes.attachments)
    } else if (result.reason !== 'empty') {
      showToast(ASK_ERRORS[result.reason], 'error')
    }
  }

  /** A question about an email, into the text box (after anything already there), to ask Claude. */
  function askAbout(question: string) {
    changeDraft(addToDraft(draft, question))
    setView('ask')
  }

  async function toggleFavorite(id: GoogleAppId, favorite: boolean) {
    setSettings(await window.assist.settings.setFavoriteApp(id, favorite))
  }

  async function attachLatest() {
    const result = await window.assist.notes.attachLatestScreenshot()
    if (result.ok) setAttachments(result.notes.attachments)
    else if (result.reason === 'no-screenshots') {
      showToast('No screenshots yet. Take one with the camera button.', 'error')
    } else showToast('No more screenshots to attach', 'error')
  }

  async function removeAttachment(attachment: Attachment) {
    const notes = await window.assist.notes.removeAttachment(attachment.id)
    setAttachments(notes.attachments)
  }

  async function openAttachment(attachment: Attachment) {
    const opened = await window.assist.screenshots.open(attachment.path)
    if (!opened) showToast("That screenshot can't be found", 'error')
  }

  async function signOutOfGoogle() {
    setSettingsOpen(false)
    await window.assist.google.signOut()
    showToast('Signed out of Google')
  }

  function signInToGoogle() {
    setSettingsOpen(false)
    setView('mail')
    void window.assist.google.signIn()
  }

  async function clearText() {
    const notes = await window.assist.notes.clear()
    setDraft(notes.text)
    setAttachments(notes.attachments)
    setSettingsOpen(false)
    showToast('Text box cleared')
  }

  async function uninstall() {
    setSettingsOpen(false)
    const result = await window.assist.uninstall()
    // On success the uninstaller has started and the app is quitting.
    if (!result.ok) showToast(UNINSTALL_ERRORS[result.reason], 'error')
  }

  async function toggleAutoSend() {
    setSettings(await window.assist.settings.setAutoSend(!settings.autoSend))
  }

  // Clicking anywhere else in the panel closes the settings menu, or the spells menu.
  function closeMenusOnOutsideClick(event: PointerEvent) {
    if (!(event.target instanceof Element)) return
    if (settingsOpen && !event.target.closest('[data-settings-menu], [data-action="settings"]')) {
      setSettingsOpen(false)
    }
    if (spellsOpen && !event.target.closest('[data-spells-menu], [data-action="spells"]')) {
      setSpellsOpen(false)
    }
  }

  async function toggleTheme() {
    setSettings(await window.assist.settings.setTheme(settings.theme === 'dark' ? 'light' : 'dark'))
  }

  const banner = claudeMissing ? (
    <Banner
      action={
        <button
          type="button"
          onClick={() => void window.assist.openExternal(CLAUDE_DOWNLOAD_PAGE)}
          className="shrink-0 rounded-md px-1.5 py-0.5 font-medium text-accent hover:bg-zinc-100 dark:text-accent-soft dark:hover:bg-zinc-800"
        >
          Download
        </button>
      }
    >
      Claude Desktop isn't installed on this PC, and {branding.appName} opens your questions in it.
    </Banner>
  ) : null

  // Everything sits further out the bigger she is (see panelLayout).
  const scale = state.size.scale
  const layout = panelLayout(scale)
  const settingsIndex = branding.actions.indexOf('settings')
  const spellsIndex = branding.actions.indexOf('spells')

  const page =
    view === 'apps' ? (
      <GoogleAppsPage
        open={open}
        google={google}
        favorites={settings.favoriteApps}
        onToggleFavorite={(id, favorite) => void toggleFavorite(id, favorite)}
      />
    ) : view === 'mail' ? (
      <MailPage
        open={open}
        google={google}
        feed={mail}
        appName={branding.appName}
        onAsk={askAbout}
      />
    ) : null

  return (
    <div
      className={cn('group relative h-full w-full', !open && 'pointer-events-none')}
      data-open={open ? '' : undefined}
      onPointerDown={closeMenusOnOutsideClick}
    >
      <ChatBox
        corner={state.corner}
        layout={layout}
        scale={scale}
        open={open}
        toast={toast}
        autoSend={settings.autoSend}
        page={page}
        banner={banner}
        canSend={canSend}
        draft={draft}
        attachments={attachments}
        onDraftChange={changeDraft}
        onSend={() => void send()}
        onAttachLatest={() => void attachLatest()}
        onOpenAttachment={(attachment) => void openAttachment(attachment)}
        onRemoveAttachment={(attachment) => void removeAttachment(attachment)}
      />
      <ActionStack
        corner={state.corner}
        layout={layout}
        actions={branding.actions}
        open={open}
        activeId={
          settingsOpen ? 'settings' : spellsOpen ? 'spells' : view !== startPage ? view : null
        }
        dotted={[
          ...(view !== 'ask' && (draft.trim() !== '' || attachments.length > 0)
            ? (['ask'] as const)
            : []),
          ...(view !== 'mail' && mail.fresh > 0 ? (['mail'] as const) : []),
        ]}
        onAction={(id) => void runAction(id)}
      />
      {open && settingsOpen && settingsIndex >= 0 && (
        <SettingsMenu
          corner={state.corner}
          layout={layout}
          offset={actionOffset(settingsIndex, scale)}
          settings={settings}
          size={state.size}
          branding={branding}
          version={state.version}
          google={google}
          onSignInToGoogle={signInToGoogle}
          onSignOutOfGoogle={() => void signOutOfGoogle()}
          update={update}
          onCheckForUpdates={() => void window.assist.updates.check().then(setUpdate)}
          onToggleTheme={() => void toggleTheme()}
          onSetSize={(next) => void window.assist.character.setSize(next)}
          onSetHabits={async (habits) =>
            setSettings(await window.assist.settings.setHabits(habits))
          }
          onSetRobeColor={async (color) =>
            setSettings(await window.assist.settings.setRobeColor(color))
          }
          onToggleAutoStart={async () =>
            setSettings(await window.assist.settings.setAutoStart(!settings.autoStart))
          }
          onToggleAutoSend={() => void toggleAutoSend()}
          onToggleHideInFullScreen={async () =>
            setSettings(
              await window.assist.settings.setHideInFullScreen(!settings.hideInFullScreen),
            )
          }
          onOpenScreenshotsFolder={() => void window.assist.screenshots.openFolder()}
          onClearText={() => void clearText()}
          onUninstall={() => void uninstall()}
        />
      )}
      {open && spellsOpen && spellsIndex >= 0 && (
        <SpellsMenu
          corner={state.corner}
          layout={layout}
          offset={actionOffset(spellsIndex, scale)}
          onCast={(spell) => {
            setSpellsOpen(false)
            void window.assist.character.castSpell(spell)
          }}
        />
      )}
    </div>
  )
}
