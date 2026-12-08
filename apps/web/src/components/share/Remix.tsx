import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { remixPublishedDesign } from '../../lib/flp-api/client'
import type { RemixInfo } from '../../lib/flp-api/contract'
import { failureSentence } from '../../lib/flp-api/plain-messages'
import { getRemixInfo } from '../../lib/flp-api/public-read'
import { REMIX_COPY, remixByline, remixCount, remixReturnPath } from '../../lib/remix-copy'
import { buttonClass } from '../ui/Button'

const secondaryClass = buttonClass({ variant: 'secondary' })

/**
 * What the share page says about remixing (`flp-api/remix.ts`), read apart
 * from the page's own payload. Null until it answers, and when it can't:
 * then the page simply shows no remix parts.
 */
export function useRemixInfo({ slug }: { slug: string }) {
  const [info, setInfo] = useState<RemixInfo | null>(null)

  useEffect(() => {
    let cancelled = false
    setInfo(null)

    void getRemixInfo({ slug }).then((result) => {
      if (!cancelled) {
        setInfo(result.ok ? result.data : null)
      }
    })

    return () => {
      cancelled = true
    }
  }, [slug])

  return info
}

/** `?remix=1`: the visitor pressed Remix signed out and is back from sign-in. */
function remixRequested() {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('remix') === '1'
}

/**
 * Remix: a copy of the published version this page shows, as a new private
 * draft in the visitor's studio. Signed out, it goes through sign-in and
 * comes back here to finish. Only shown where the designer allows it.
 */
export function RemixButton({ slug, seq, info }: { slug: string; seq: number; info: RemixInfo | null }) {
  const status = useSessionStore((state) => state.status)
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // One key per page: pressing again (or a retry) opens the same copy, not a second one.
  const mutationKey = useRef(crypto.randomUUID())
  const autoStarted = useRef(false)

  async function remix({ replace }: { replace: boolean }) {
    if (busy) {
      return
    }

    setBusy(true)
    setMessage(null)
    const result = await remixPublishedDesign({ slug, seq, mutationKey: mutationKey.current })

    if (!result.ok) {
      setBusy(false)

      if (result.code !== 'account-changed') {
        setMessage(failureSentence({ lead: 'Couldn’t make your copy', reason: result.message }))
      }

      return
    }

    await navigate({ to: '/create', search: { cloud: result.data.designId }, replace })
  }

  // Back from sign-in with `?remix=1`: finish the remix the visitor asked for.
  useEffect(() => {
    if (autoStarted.current || status !== 'signed-in' || !info?.allowRemix || !remixRequested()) {
      return
    }

    autoStarted.current = true
    void remix({ replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the session and the answer are both in
  }, [status, info?.allowRemix])

  if (!info?.allowRemix || (status !== 'signed-in' && status !== 'signed-out')) {
    return null
  }

  return (
    <div className="flex flex-col items-start gap-1 lg:items-end">
      {status === 'signed-in' ? (
        <button type="button" className={secondaryClass} disabled={busy} aria-describedby="remix-hint" onClick={() => void remix({ replace: false })}>
          {busy ? REMIX_COPY.busy : REMIX_COPY.button}
        </button>
      ) : (
        <Link to="/sign-in" search={{ returnTo: remixReturnPath({ slug }) }} className={secondaryClass} aria-describedby="remix-hint" onClick={() => void track({ name: 'sign_in_prompted', properties: { source: 'remix' } })}>
          {REMIX_COPY.signIn}
        </Link>
      )}
      <p id="remix-hint" className="sr-only">
        {REMIX_COPY.hint}
      </p>
      <p role="status" aria-live="polite" className={message ? 'max-w-xs font-body text-xs text-flv-accent lg:text-right' : 'sr-only'}>
        {message}
      </p>
    </div>
  )
}

/** "Remix of <original> by <designer>", on a published remix whose original is still public. */
export function RemixOfCredit({ info }: { info: RemixInfo | null }) {
  const from = info?.remixOf

  if (!from) {
    return null
  }

  return (
    <p className="font-body text-sm text-flv-muted" data-testid="remix-of">
      Remix of{' '}
      <Link to="/s/$slug" params={{ slug: from.slug }} className="underline hover:text-flv-accent">
        {from.title}
      </Link>
      {remixByline({ link: from })}
    </p>
  )
}

/** The design's published remixes, newest first, when it has any. */
export function RemixList({ info }: { info: RemixInfo | null }) {
  if (!info || info.count === 0) {
    return null
  }

  return (
    <section aria-labelledby="remixes-heading" className="flex flex-col gap-2">
      <h2 id="remixes-heading" className="font-display text-xl">
        {remixCount({ count: info.count })}
      </h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 font-body text-sm">
        {info.remixes.map((remix) => (
          <li key={remix.slug}>
            <Link to="/s/$slug" params={{ slug: remix.slug }} className="underline hover:text-flv-accent">
              {remix.title}
            </Link>
            <span className="text-flv-muted">{remixByline({ link: remix })}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
