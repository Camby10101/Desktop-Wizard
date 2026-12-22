import {
  Download,
  Eraser,
  FolderOpen,
  LoaderCircle,
  LogIn,
  LogOut,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { UI, type CharacterSize, type Corner, type PanelLayout } from '@shared/geometry'
import { OS_FEATURES } from '@shared/platform'
import type { Branding, GoogleState, Habits, Settings, UpdateState } from '@shared/types'
import { useFitInWindow } from '../hooks/useFitInWindow'
import { anchored } from '../lib/anchor'
import { cn } from '../lib/cn'
import { RobeColorControl } from './RobeColorControl'
import { SizeControl } from './SizeControl'

const CONFIRM_MS = 3000

/** The menu that opens beside the gear icon, on the side facing the middle of the screen. */
export function SettingsMenu(props: {
  corner: Corner
  /** Where things sit for her size: the menu goes beside the stack. */
  layout: PanelLayout
  /** Distance from the bubble's edge of the window to the gear, so the menu lines up with it. */
  offset: number
  settings: Settings
  /** Her size, and the biggest she can be. */
  size: CharacterSize
  branding: Branding
  version: string
  /** The Google account: who's signed in, if anyone. */
  google: GoogleState
  onSignInToGoogle: () => void
  onSignOutOfGoogle: () => void
  /** Check for updates, as it stands. */
  update: UpdateState
  onCheckForUpdates: () => void
  onToggleTheme: () => void
  onSetSize: (scale: number) => void
  onSetHabits: (habits: Partial<Habits>) => void
  onSetRobeColor: (color: string | null) => void
  onToggleAutoStart: () => void
  onToggleAutoSend: () => void
  onToggleHideInFullScreen: () => void
  onOpenScreenshotsFolder: () => void
  onClearText: () => void
  onUninstall: () => void
}) {
  // "Clear text box" needs a second click within a few seconds.
  const [confirmingClear, setConfirmingClear] = useState(false)
  useEffect(() => {
    if (!confirmingClear) return
    const timer = setTimeout(() => setConfirmingClear(false), CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [confirmingClear])
  // So does "Uninstall".
  const [confirmingUninstall, setConfirmingUninstall] = useState(false)
  useEffect(() => {
    if (!confirmingUninstall) return
    const timer = setTimeout(() => setConfirmingUninstall(false), CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [confirmingUninstall])

  const { settings, branding } = props
  // What works on this OS, and what things are called there.
  const features = OS_FEATURES[settings.os]
  // Beside the gear, but never past the top of the window: it's a long menu.
  const menu = useRef<HTMLDivElement>(null)
  const fit = useFitInWindow(menu, props.offset)
  const { google } = props

  return (
    <div
      ref={menu}
      data-hit
      data-settings-menu
      role="menu"
      aria-label="Settings"
      className={cn(
        'absolute rounded-xl border p-1.5 shadow-xl',
        'border-black/10 bg-white text-zinc-800 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100',
      )}
      style={{
        ...anchored(props.corner, props.layout.settingsX, fit.offset),
        width: UI.settingsMenuWidth,
        maxHeight: fit.maxHeight,
        overflowY: 'auto',
      }}
    >
      <ToggleRow
        label="Light mode"
        hint={settings.theme === 'light' ? 'Light windows' : 'Dark windows'}
        on={settings.theme === 'light'}
        onToggle={props.onToggleTheme}
      />

      <SizeControl size={props.size} onSetSize={props.onSetSize} />

      <RobeColorControl
        color={settings.robeColor}
        defaultColor={branding.accentColor}
        onSetColor={props.onSetRobeColor}
      />

      <ToggleRow
        label="Stand still"
        hint={settings.standStill ? 'She stays where she is' : 'She wanders about'}
        on={settings.standStill}
        onToggle={() => props.onSetHabits({ standStill: !settings.standStill })}
      />
      <ToggleRow
        label="No idle animations"
        hint={settings.noIdles ? 'She just stands' : 'She keeps herself busy'}
        on={settings.noIdles}
        onToggle={() => props.onSetHabits({ noIdles: !settings.noIdles })}
      />
      <ToggleRow
        label="No hat"
        hint={settings.noHat ? 'Her hat’s off' : 'She wears her hat'}
        on={settings.noHat}
        onToggle={() => props.onSetHabits({ noHat: !settings.noHat })}
      />
      {features.shellProbe && (
        <ToggleRow
          label="Hide in full-screen apps"
          hint={
            settings.hideInFullScreen
              ? 'She steps aside for presentations, videos and games'
              : 'She stays on top of everything'
          }
          on={settings.hideInFullScreen}
          onToggle={props.onToggleHideInFullScreen}
        />
      )}

      <div className="my-1 border-t border-black/10 dark:border-white/10" />

      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={settings.autoStart}
        disabled={!settings.autoStartAvailable}
        onClick={props.onToggleAutoStart}
        className={cn(
          'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-sm',
          settings.autoStartAvailable
            ? 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
            : 'cursor-default opacity-60',
        )}
      >
        <span>
          {features.startAtLogin}
          {!settings.autoStartAvailable && (
            <span className="block text-[11px] text-zinc-500">Only in the installed app</span>
          )}
        </span>
        <Switch on={settings.autoStart} />
      </button>

      {features.sendInClaude && (
        <ToggleRow
          label="Send in Claude automatically"
          hint={settings.autoSend ? 'Questions are sent for you' : 'You press Enter in Claude'}
          on={settings.autoSend}
          onToggle={props.onToggleAutoSend}
        />
      )}

      <MenuItem icon={FolderOpen} onClick={props.onOpenScreenshotsFolder}>
        Open screenshots folder
      </MenuItem>

      <MenuItem
        icon={Eraser}
        danger={confirmingClear}
        onClick={() => {
          if (!confirmingClear) return setConfirmingClear(true)
          setConfirmingClear(false)
          props.onClearText()
        }}
      >
        {confirmingClear ? 'Click again to clear the text' : 'Clear text box'}
      </MenuItem>

      {google.status === 'signed-in' && (
        <div className="mt-1 border-t border-black/10 pt-1 dark:border-white/10">
          <p className="truncate px-2.5 pt-1 text-[11px] text-zinc-500" title={google.user.email}>
            Signed in to Google as {google.user.email}
          </p>
          <MenuItem icon={LogOut} onClick={props.onSignOutOfGoogle}>
            Sign out of Google
          </MenuItem>
        </div>
      )}
      {google.status === 'signed-out' && (
        <div className="mt-1 border-t border-black/10 pt-1 dark:border-white/10">
          <MenuItem icon={LogIn} onClick={props.onSignInToGoogle}>
            <span className="min-w-0">
              Sign in with Google
              <span className="block text-[11px] text-zinc-500">To read your Gmail here</span>
            </span>
          </MenuItem>
        </div>
      )}

      {branding.updates && (
        <UpdateItem
          state={props.update}
          version={props.version}
          onCheck={props.onCheckForUpdates}
        />
      )}

      <div className="mt-1 border-t border-black/10 pt-1 dark:border-white/10">
        <MenuItem
          icon={Trash2}
          danger={confirmingUninstall}
          disabled={!settings.canUninstall}
          onClick={() => {
            if (!confirmingUninstall) return setConfirmingUninstall(true)
            setConfirmingUninstall(false)
            props.onUninstall()
          }}
        >
          {confirmingUninstall ? 'Click again to uninstall' : `Uninstall ${branding.appName}`}
          {!settings.canUninstall && (
            <span className="block text-[11px] text-zinc-500">Only in the installed app</span>
          )}
        </MenuItem>
      </div>

      <div className="mt-1 border-t border-black/10 px-2.5 pt-1.5 pb-0.5 text-[11px] text-zinc-500 dark:border-white/10">
        {branding.appName} {props.version}
      </div>
    </div>
  )
}

/** Check for updates, showing how it's going: checking, downloading, installing, or the answer. */
function UpdateItem(props: { state: UpdateState; version: string; onCheck: () => void }) {
  const { state } = props
  const busy = ['checking', 'downloading', 'installing'].includes(state.status)
  const [label, note] =
    state.status === 'checking'
      ? ['Checking for updates…', `Version ${props.version}`]
      : state.status === 'downloading'
        ? [`Downloading ${state.version}… ${state.percent}%`, 'It installs itself when done']
        : state.status === 'installing'
          ? [`Installing ${state.version}…`, 'Desktop Wizard will close and start again']
          : state.status === 'downloaded'
            ? [`Downloaded ${state.version}`, 'Not installed: this is a development run']
            : state.status === 'up-to-date'
              ? ['Check for updates', `Up to date: version ${state.version}`]
              : state.status === 'error'
                ? ['Check for updates', state.message]
                : ['Check for updates', `Version ${props.version}`]
  return (
    <MenuItem
      icon={busy ? LoaderCircle : Download}
      spin={busy}
      disabled={busy}
      onClick={props.onCheck}
    >
      <span className="min-w-0">
        {label}
        <span
          className={cn(
            'block text-[11px]',
            state.status === 'error' ? 'text-red-600 dark:text-red-400' : 'text-zinc-500',
          )}
        >
          {note}
        </span>
      </span>
    </MenuItem>
  )
}

function MenuItem(props: {
  icon: LucideIcon
  danger?: boolean
  disabled?: boolean
  /** Spins the icon (something's under way). */
  spin?: boolean
  onClick: () => void
  children: ReactNode
}) {
  const Icon = props.icon
  return (
    <button
      type="button"
      role="menuitem"
      disabled={props.disabled}
      onClick={props.onClick}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm',
        props.danger
          ? 'bg-red-600 text-white'
          : props.disabled
            ? 'cursor-default opacity-60'
            : 'hover:bg-zinc-100 dark:hover:bg-zinc-800',
      )}
    >
      <Icon size={16} className={cn('shrink-0', props.spin && 'animate-spin')} aria-hidden />
      {props.children}
    </button>
  )
}

/** A setting that's on or off: its name, a line saying what it does now, and its switch. */
function ToggleRow(props: { label: string; hint: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={props.on}
      onClick={props.onToggle}
      className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"
    >
      <span>
        {props.label}
        <span className="block text-[11px] text-zinc-500">{props.hint}</span>
      </span>
      <Switch on={props.on} />
    </button>
  )
}

function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors',
        on ? 'bg-accent' : 'bg-zinc-300 dark:bg-zinc-600',
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform',
          on ? 'translate-x-4.5' : 'translate-x-0.5',
        )}
      />
    </span>
  )
}
