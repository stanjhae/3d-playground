import type { Session } from '@supabase/supabase-js'
import { create } from 'zustand'

import type { BrowserSupabase } from './supabase-client'

/**
 * One place for the signed-in account (A03 #147): initial load, refresh,
 * expiry and sign-out all flow through `applySession`.
 *
 * `accountEpoch` changes whenever the account changes (sign-in, sign-out,
 * switch, expiry). Async work captures `accountGuard()` before it starts
 * and drops its result if the guard no longer holds, so a response for
 * account A never lands in account B's studio. Code that holds private
 * state registers `onAccountChange` to clear it.
 */

export type SessionStatus = 'loading' | 'signed-out' | 'signed-in' | 'unavailable'

export type SessionAccount = {
  userId: string
  email: string | null
}

type SessionState = {
  status: SessionStatus
  account: SessionAccount | null
  accessToken: string | null
  accountEpoch: number
  /** The last session ended without the person signing out. */
  sessionExpired: boolean
}

export const useSessionStore = create<SessionState>(() => ({
  status: 'loading',
  account: null,
  accessToken: null,
  accountEpoch: 0,
  sessionExpired: false,
}))

let signingOutByChoice = false

type AccountChangeListener = (next: SessionAccount | null) => void

const accountChangeListeners = new Set<AccountChangeListener>()

export function onAccountChange(listener: AccountChangeListener) {
  accountChangeListeners.add(listener)
  return () => {
    accountChangeListeners.delete(listener)
  }
}

export function applySession({ session }: { session: Session | null }) {
  const previous = useSessionStore.getState()
  const account: SessionAccount | null = session
    ? { userId: session.user.id, email: session.user.email ?? null }
    : null
  const changed =
    previous.status === 'loading' ||
    previous.account?.userId !== account?.userId

  useSessionStore.setState({
    status: account ? 'signed-in' : 'signed-out',
    account,
    accessToken: session?.access_token ?? null,
    accountEpoch: changed ? previous.accountEpoch + 1 : previous.accountEpoch,
    sessionExpired: account
      ? false
      : previous.account
        ? !signingOutByChoice
        : previous.sessionExpired,
  })

  if (changed) {
    for (const listener of accountChangeListeners) {
      listener(account)
    }
  }
}

export function markAuthUnavailable() {
  useSessionStore.setState({
    status: 'unavailable',
    account: null,
    accessToken: null,
  })
}

/** True while the account that started some async work is still current. */
export function accountGuard() {
  const { accountEpoch, account } = useSessionStore.getState()
  const userId = account?.userId ?? null

  return () => {
    const current = useSessionStore.getState()
    return (
      current.accountEpoch === accountEpoch &&
      (current.account?.userId ?? null) === userId
    )
  }
}

let started: Promise<void> | null = null

/** Loads the stored session once and follows refresh/expiry/sign-out. */
export function startSession({ client }: { client: BrowserSupabase | null }) {
  if (!client) {
    markAuthUnavailable()
    return Promise.resolve()
  }

  started ??= (async () => {
    client.auth.onAuthStateChange((_event, session) => {
      applySession({ session })
    })

    const { data, error } = await client.auth.getSession()
    applySession({ session: error ? null : data.session })
  })()

  return started
}

/**
 * Resolves once the initial session is known (for route guards). An expired
 * session refreshes over the network first, which can be slow; the route's
 * pending screen says so rather than treating the wait as signed out.
 */
export async function waitForSession({
  client,
}: {
  client: BrowserSupabase | null
}) {
  await startSession({ client })
  return useSessionStore.getState()
}

/** `expired`: the server ended the session; the person didn't choose this. */
export async function signOut({ client, expired = false }: { client: BrowserSupabase | null; expired?: boolean }) {
  signingOutByChoice = !expired

  try {
    if (client) {
      await client.auth.signOut({ scope: 'local' })
    }

    applySession({ session: null })
  } finally {
    signingOutByChoice = false
  }
}
