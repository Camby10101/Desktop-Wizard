import { LoaderCircle, LogIn, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { GoogleState } from '@shared/types'
import { cn } from '../lib/cn'

// Pieces shared by the pages that replace the text box (the Google apps, Mail).

/** A page's title row: its icon and name, then tabs or buttons. */
export function PageHeader(props: { icon: LucideIcon; title: string; children?: ReactNode }) {
  const Icon = props.icon
  return (
    <div className="flex shrink-0 items-center gap-2 px-3.5 pt-3 pb-2">
      <Icon size={15} className="text-accent dark:text-accent-soft" aria-hidden />
      <h2 className="text-sm font-semibold">{props.title}</h2>
      <div className="ml-auto flex items-center gap-1">{props.children}</div>
    </div>
  )
}

/** A small round button with just an icon (Refresh, Back, Open in Gmail). */
export function IconButton(props: {
  icon: LucideIcon
  label: string
  onClick: () => void
  disabled?: boolean
  spinning?: boolean
}) {
  const Icon = props.icon
  return (
    <button
      type="button"
      onClick={props.onClick}
      title={props.label}
      aria-label={props.label}
      disabled={props.disabled}
      className="grid size-6 place-items-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-40 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
    >
      <Icon size={13} className={cn(props.spinning && 'animate-spin')} aria-hidden />
    </button>
  )
}

/** A line of grey text, with a spinner if it's waiting on something. */
export function Note(props: { spinner?: boolean; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start gap-2 px-3.5 pb-3 text-xs text-zinc-500">
      {props.spinner && <LoaderCircle size={14} className="shrink-0 animate-spin" aria-hidden />}
      <p className="flex-1">{props.children}</p>
      {props.action}
    </div>
  )
}

/** A small text button in the accent colour (Retry, Cancel). */
export function TextButton(props: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="shrink-0 rounded-md px-1.5 py-0.5 font-medium text-accent hover:bg-zinc-100 dark:text-accent-soft dark:hover:bg-zinc-800"
    >
      {props.children}
    </button>
  )
}

/**
 * Signing in with Google, in place of a page's content until someone is: the button that starts it
 * in the browser, waiting for the browser, or why it can't be done.
 */
export function GoogleSignIn(props: {
  state: GoogleState
  appName: string
  /** What signing in is for, e.g. "to see your Gmail inbox here". */
  purpose: string
}) {
  const { state } = props
  if (state.status === 'loading') return <Note spinner>Checking your Google sign-in…</Note>
  if (state.status === 'not-set-up') {
    return (
      <Note>
        Signing in with Google isn’t set up in this copy of {props.appName}: it needs a Google
        client ID in its settings (docs/GOOGLE_SETUP.md says how).
      </Note>
    )
  }
  if (state.status === 'signing-in') {
    return (
      <Note
        spinner
        action={
          <TextButton onClick={() => void window.assist.google.cancelSignIn()}>Cancel</TextButton>
        }
      >
        Finish signing in in your browser…
      </Note>
    )
  }
  const again = state.status === 'signed-in' && !state.canReadMail
  return (
    <div className="space-y-2 px-3.5 pb-3">
      <p className="text-xs text-zinc-500">
        {again
          ? `You didn’t let ${props.appName} read your email when you signed in. Sign in again and tick “Read your email” ${props.purpose}.`
          : state.status === 'signed-out' && state.message
            ? state.message
            : `Sign in with Google ${props.purpose}. ${props.appName} only ever reads your mail: it can’t send, change or delete anything.`}
      </p>
      <button
        type="button"
        onClick={() => void window.assist.google.signIn()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white"
      >
        <LogIn size={13} aria-hidden /> {again ? 'Sign in again' : 'Sign in with Google'}
      </button>
    </div>
  )
}
