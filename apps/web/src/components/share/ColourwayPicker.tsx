import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import { useSessionStore } from '../../lib/auth/session-store'
import { acceptTerms } from '../../lib/flp-api/client'
import { getColourwayPicks, pickColourway, unpickColourway } from '../../lib/flp-api/colourway-picks-client'
import { type ColourwayPickView, pickCountLabel } from '../../lib/flp-api/colourway-picks'
import type { PublicColourway } from '../../lib/flp-api/publication'
import { TERMS_VERSION } from '../../lib/terms'
import { buttonClass } from '../ui/Button'

/**
 * The design's colourways on its share page (2 Dec): a swatch for each,
 * which turns the 3D view to it, and a favourite pick for a signed-in
 * account, with the picks per colourway under each swatch, as the vote
 * count is public. The main vote is separate and unchanged.
 */
export function ColourwayPicker({
  slug,
  colourways,
  shown,
  onShow,
}: {
  slug: string
  colourways: PublicColourway[]
  /** The colourway shown: an id, the first one's included. */
  shown: string
  onShow: (colourwayId: string) => void
}) {
  const status = useSessionStore((state) => state.status)
  const accountEpoch = useSessionStore((state) => state.accountEpoch)
  const [view, setView] = useState<ColourwayPickView | null>(null)
  const [pending, setPending] = useState(false)
  const [needsTerms, setNeedsTerms] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pendingRef = useRef(false)

  // Re-read when the account changes: the pick belongs to one account.
  useEffect(() => {
    if (status === 'loading') {
      return
    }

    let cancelled = false

    void getColourwayPicks({ slug }).then((result) => {
      if (!cancelled) {
        setView(result.ok ? result.data : null)
      }
    })

    return () => {
      cancelled = true
    }
  }, [slug, status, accountEpoch])

  const shownName = colourways.find((entry) => entry.id === shown)?.name ?? colourways[0]!.name
  const picked = view?.pick === shown

  async function togglePick() {
    if (pendingRef.current) {
      return
    }

    pendingRef.current = true
    setPending(true)
    setError(null)
    const result = picked ? await unpickColourway({ slug }) : await pickColourway({ slug, colourwayId: shown })
    pendingRef.current = false
    setPending(false)

    if (result.ok) {
      setView(result.data)
    } else if (result.code === 'terms_required') {
      setNeedsTerms(true)
    } else if (result.code !== 'account-changed') {
      setError(`Your pick was not saved. ${result.message}`)
    }
  }

  async function acceptAndPick() {
    pendingRef.current = true
    setPending(true)
    const accepted = await acceptTerms({ version: TERMS_VERSION })
    pendingRef.current = false
    setPending(false)

    if (accepted.ok) {
      setNeedsTerms(false)
      await togglePick()
    } else if (accepted.code !== 'account-changed') {
      setError(`The terms were not accepted. ${accepted.message}`)
    }
  }

  return (
    <section aria-labelledby="colourways-heading" className="flex flex-col gap-3" data-testid="share-colourways">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="colourways-heading" className="font-body text-xs tracking-[0.16em] text-flv-muted uppercase">
          Colourways
        </h2>
        {view ? (
          <p className="font-body text-xs text-flv-muted" data-testid="colourway-total">
            {view.total > 0 ? `${pickCountLabel({ count: view.total })} for a favourite` : 'No favourite picked yet'}
          </p>
        ) : null}
      </div>
      <div role="radiogroup" aria-label="Colourway shown" className="flex flex-wrap gap-3">
        {colourways.map((colourway) => {
          const checked = colourway.id === shown
          const count = view?.counts[colourway.id]

          return (
            <button
              key={colourway.id}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => onShow(colourway.id)}
              className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 py-1.5 font-body text-sm ${
                checked ? 'border-flv-ink text-flv-ink' : 'border-flv-line text-flv-muted hover:text-flv-ink'
              }`}
            >
              <span aria-hidden className="size-6 shrink-0 rounded-full border border-black/15" style={{ backgroundColor: colourway.cloth }} />
              <span className="flex flex-col items-start leading-tight">
                <span>{colourway.name}</span>
                {count !== undefined ? (
                  <span className="text-xs text-flv-muted" data-testid="colourway-count">
                    {pickCountLabel({ count })}
                    {view?.pick === colourway.id ? ' · yours' : ''}
                  </span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>

      {status === 'signed-out' ? (
        <p className="font-body text-xs text-flv-muted">
          <Link to="/sign-in" search={{ returnTo: `/s/${slug}` }} className="text-flv-ink underline underline-offset-2 hover:text-flv-accent">
            Sign in
          </Link>{' '}
          to pick your favourite colourway.
        </p>
      ) : null}

      {status === 'signed-in' && view?.own ? (
        <p className="font-body text-xs text-flv-muted">Voters’ favourite colourways of your design are counted under each one.</p>
      ) : null}

      {status === 'signed-in' && view && !view.own ? (
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            aria-pressed={picked}
            disabled={pending}
            onClick={() => void togglePick()}
            className={buttonClass({ variant: 'secondary' })}
          >
            {picked ? `${shownName} is your favourite` : `Pick ${shownName} as my favourite`}
          </button>
          {needsTerms ? (
            <div className="flex flex-wrap items-center gap-2 font-body text-xs text-flv-ink">
              <span>
                To pick, accept the{' '}
                <Link to="/terms" className="underline" target="_blank">
                  terms of use
                </Link>
                .
              </span>
              <button type="button" disabled={pending} onClick={() => void acceptAndPick()} className={buttonClass()}>
                Accept and pick
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      <p role="status" className={error ? 'font-body text-xs text-flv-accent' : 'sr-only'}>
        {error ?? ''}
      </p>
    </section>
  )
}
