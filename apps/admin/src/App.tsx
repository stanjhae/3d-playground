import type { Session } from '@supabase/supabase-js'
import { type FormEvent, useEffect, useRef, useState } from 'react'

import { CommentsPanel, DesignDetailPanel, FeedPanel, GlobalSearch, MatchupsPanel, SearchPanel, UserActivitySection } from './explore.tsx'
import { designFromHash, searchFromHash } from './explore-view.ts'
import { AiPanel, ActivityLogPanel, ModerationPanel, UserDetailPanel } from './insights.tsx'
import { LimitsPanelView } from './ops.tsx'
import { userFromHash } from './insights-view.ts'
import { DesignsPanel, FlagsPanelView, HealthPanelView, type Links, OverviewPanel, ReportsPanel, UsersPanel } from './panels.tsx'
import { adminGet, supabase } from './supabase.ts'
import { TestingKitPanel } from './testing-kit.tsx'
import { button, input } from './ui.tsx'
import { ValidationPanel } from './validation.tsx'

type Access = { state: 'checking' } | ({ state: 'admin'; email: string | null } & Links) | { state: 'refused'; message: string }

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'activity', label: 'Activity' },
  { id: 'validation', label: 'Validation' },
  { id: 'testing-kit', label: 'Testing kit' },
  { id: 'users', label: 'Users' },
  { id: 'designs', label: 'Designs' },
  { id: 'reports', label: 'Reports' },
  { id: 'comments', label: 'Comments' },
  { id: 'matchups', label: 'This or that' },
  { id: 'moderation', label: 'Holds and votes' },
  { id: 'ai', label: 'AI spend' },
  { id: 'limits', label: 'Abuse and limits' },
  { id: 'log', label: 'Activity log' },
  { id: 'health', label: 'Health' },
  { id: 'flags', label: 'Flags' },
] as const

type Tab = (typeof TABS)[number]['id'] | 'user' | 'design' | 'search'

/**
 * The tab in the URL hash, so a reload or a shared link keeps it.
 * `#user/<id>` is one account's page, under Users; `#design/<id or link>`
 * one design's, under Designs; `#search/<text>` the search's results.
 */
function tabFromHash(): Tab {
  const hash = window.location.hash
  if (userFromHash(hash)) return 'user'
  if (designFromHash(hash)) return 'design'
  if (searchFromHash(hash)) return 'search'
  const id = hash.slice(1)
  return TABS.some((tab) => tab.id === id) ? (id as Tab) : 'overview'
}

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!supabase) {
    return <Shell><p>Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to use the admin.</p></Shell>
  }

  if (session === undefined) {
    return <Shell><p className="text-neutral-500">Loading…</p></Shell>
  }

  return <Shell>{session ? <Gate key={session.user.id} /> : <SignIn />}</Shell>
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <header className="border-b border-neutral-200 px-4 py-4 print:hidden sm:px-6 dark:border-neutral-800">
        <h1 className="mx-auto max-w-7xl text-sm font-semibold tracking-wide">Fashion Leader Vote · Admin</h1>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  )
}

function SignIn() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function sendCode(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    // No account is created here: only existing accounts get a code.
    const { error } = await supabase!.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false } })
    setBusy(false)
    if (error) setMessage('Couldn’t send a code to that address.')
    else setSent(true)
  }

  async function verify(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    const { error } = await supabase!.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' })
    setBusy(false)
    if (error) setMessage('That code didn’t work. Check it, or send a new one.')
  }

  return (
    <section className="mx-auto max-w-sm space-y-4">
      <h2 className="text-xl font-semibold">Sign in</h2>
      {sent ? (
        <form className="space-y-3" onSubmit={verify}>
          <label className="block space-y-1 text-sm">
            <span>Code sent to {email}</span>
            <input className={input} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
          </label>
          <button className={button} disabled={busy || !code.trim()}>Sign in</button>
          <button type="button" className="ml-3 text-sm underline" onClick={() => { setSent(false); setCode('') }}>Use another email</button>
        </form>
      ) : (
        <form className="space-y-3" onSubmit={sendCode}>
          <label className="block space-y-1 text-sm">
            <span>Email</span>
            <input className={input} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <button className={button} disabled={busy || !email.trim()}>Send code</button>
        </form>
      )}
      {message && <p role="alert" className="text-sm text-red-600">{message}</p>}
    </section>
  )
}

function Gate() {
  const [access, setAccess] = useState<Access>({ state: 'checking' })

  useEffect(() => {
    adminGet<{ email: string | null } & Links>('/api/me').then((result) =>
      setAccess(result.ok ? { state: 'admin', ...result.body } : { state: 'refused', message: result.message }),
    )
  }, [])

  const [tab, setTab] = useState<Tab>(tabFromHash)
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const follow = () => {
      setTab(tabFromHash())
      setHash(window.location.hash)
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])

  // On a narrow screen the tab row scrolls: keep the current tab in view.
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tab, access.state])

  const signOut = () => supabase!.auth.signOut()

  if (access.state === 'checking') {
    return <p className="text-neutral-500">Checking access…</p>
  }

  if (access.state === 'refused') {
    return (
      <section className="space-y-3">
        <p role="alert">{access.message}</p>
        <button className={button} onClick={signOut}>Sign out</button>
      </section>
    )
  }

  const links: Links = { siteUrl: access.siteUrl, posthogUrl: access.posthogUrl }
  const userId = userFromHash(hash)
  const design = designFromHash(hash)
  const query = searchFromHash(hash)

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <GlobalSearch key={query ?? ''} initial={query ?? ''} />
        <p className="text-sm text-neutral-500">
          Signed in as {access.email} ·{' '}
          <button className="underline" onClick={signOut}>
            Sign out
          </button>
        </p>
      </div>
      {/* One row: it scrolls sideways on a narrow screen instead of wrapping into a block of links,
          with a thin scrollbar left visible so a mouse can reach the last tabs. */}
      <nav
        ref={nav}
        aria-label="Panels"
        className="sticky top-0 z-10 -mx-4 flex gap-1 overflow-x-auto border-b border-neutral-200 bg-neutral-50/95 px-4 backdrop-blur [scrollbar-width:thin] print:hidden sm:-mx-6 sm:px-6 dark:border-neutral-800 dark:bg-neutral-950/95"
      >
        {TABS.map((item) => {
          const current = tab === item.id || (tab === 'user' && item.id === 'users') || (tab === 'design' && item.id === 'designs')
          return (
          <a
            key={item.id}
            href={`#${item.id}`}
            aria-current={current ? 'page' : undefined}
            className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-[-2px] ${current ? 'border-neutral-900 font-medium dark:border-neutral-100' : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'}`}
          >
            {item.label}
          </a>
          )
        })}
      </nav>
      {tab === 'overview' && <OverviewPanel links={links} />}
      {tab === 'activity' && <FeedPanel />}
      {tab === 'search' && query && <SearchPanel key={query} query={query} />}
      {tab === 'design' && design && <DesignDetailPanel key={'id' in design ? design.id : design.slug} target={design} links={links} />}
      {tab === 'comments' && <CommentsPanel />}
      {tab === 'matchups' && <MatchupsPanel />}
      {tab === 'validation' && <ValidationPanel links={links} />}
      {tab === 'testing-kit' && <TestingKitPanel />}
      {tab === 'users' && <UsersPanel />}
      {tab === 'designs' && <DesignsPanel links={links} />}
      {tab === 'reports' && <ReportsPanel links={links} />}
      {tab === 'moderation' && <ModerationPanel links={links} />}
      {tab === 'ai' && <AiPanel />}
      {tab === 'limits' && <LimitsPanelView />}
      {tab === 'log' && <ActivityLogPanel />}
      {tab === 'user' && userId && (
        <div key={userId} className="space-y-8">
          <UserDetailPanel id={userId} links={links} />
          <UserActivitySection id={userId} />
        </div>
      )}
      {tab === 'health' && <HealthPanelView />}
      {tab === 'flags' && <FlagsPanelView />}
    </section>
  )
}
