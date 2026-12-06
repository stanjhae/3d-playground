import { Link, useNavigate } from '@tanstack/react-router'
import { Check, Columns2, Search, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { cn } from '../../lib/cn'
import { acceptTerms } from '../../lib/flp-api/client'
import { createMatchup } from '../../lib/flp-api/matchups-client'
import type { BoardEntry } from '../../lib/flp-api/publication'
import { getBoard } from '../../lib/flp-api/public-read'
import { getGarment } from '../../lib/garments'
import { TERMS_VERSION } from '../../lib/terms'
import { buttonClass } from '../ui/Button'

/**
 * Making a this-or-that link (collaborator feedback, 5 Dec, point 11).
 * `useMakeMatchup` creates the matchup, has the browser draw its link
 * card, and opens the new page with the share buttons up front.
 * `MatchupMaker` is the picker: any two published designs, or one to face
 * a design already chosen (a share page's "Put head to head…").
 */

export type MatchupSource = 'compare' | 'share_page' | 'matchup'

/** One side, as the picker and Compare two know it. */
export type MatchupCandidate = { slug: string; title: string; image: string; garmentId?: string }

type MakeState = { status: 'idle' } | { status: 'busy' } | { status: 'terms' } | { status: 'failed'; message: string }

export function useMakeMatchup({ source }: { source: MatchupSource }) {
  const navigate = useNavigate()
  const [state, setState] = useState<MakeState>({ status: 'idle' })
  const pair = useRef<[MatchupCandidate, MatchupCandidate] | null>(null)

  async function make({ left, right }: { left: MatchupCandidate; right: MatchupCandidate }) {
    pair.current = [left, right]
    setState({ status: 'busy' })
    const result = await createMatchup({ left: left.slug, right: right.slug })

    if (!result.ok) {
      if (result.code === 'terms_required') {
        setState({ status: 'terms' })
      } else if (result.code !== 'account-changed') {
        setState({ status: 'failed', message: `The link wasn’t made. ${result.message}` })
      }

      return
    }

    void track({ name: 'matchup_created', properties: { source } })
    // The link card, drawn here from the two front views. A link shared
    // before it lands shows the first design's own picture instead.
    try {
      const { publishMatchupCard } = await import('../../lib/matchup-card-canvas')
      await publishMatchupCard({ slug: result.data.slug, left: left.image, right: right.image })
    } catch {
      // The page works without its card.
    }

    setState({ status: 'idle' })
    await navigate({ to: '/m/$slug', params: { slug: result.data.slug }, search: { made: true } })
  }

  async function acceptAndMake() {
    setState({ status: 'busy' })
    const accepted = await acceptTerms({ version: TERMS_VERSION })

    if (!accepted.ok) {
      setState({ status: 'failed', message: `The terms were not accepted. ${accepted.message}` })
      return
    }

    if (pair.current) {
      await make({ left: pair.current[0], right: pair.current[1] })
    }
  }

  return { state, make, acceptAndMake, reset: () => setState({ status: 'idle' }) }
}

/** The terms line and the error, under whichever control made the matchup. */
export function MakeMatchupStatus({ state, onAccept }: { state: MakeState; onAccept: () => void }) {
  return (
    <>
      {state.status === 'terms' ? (
        <div className="flex flex-wrap items-center gap-2 font-body text-xs text-flv-ink">
          <span>
            To make a link, accept the{' '}
            <Link to="/terms" className="underline" target="_blank">
              terms of use
            </Link>
            .
          </span>
          <button type="button" onClick={onAccept} className={buttonClass()}>
            Accept and make the link
          </button>
        </div>
      ) : null}
      <p role="status" className={state.status === 'failed' ? 'font-body text-xs text-flv-accent' : 'sr-only'}>
        {state.status === 'failed' ? state.message : state.status === 'busy' ? 'Making the link…' : ''}
      </p>
    </>
  )
}

function DesignChoice({
  design,
  selected,
  onToggle,
}: {
  design: BoardEntry
  selected: boolean
  onToggle: () => void
}) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        onClick={onToggle}
        className={cn(
          'flex w-full flex-col gap-1 rounded-xl border bg-white p-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-flv-ink',
          selected ? 'border-flv-accent ring-2 ring-flv-accent' : 'border-flv-line hover:border-flv-ink',
        )}
      >
        <span className="relative block">
          <img src={design.image} alt="" loading="lazy" className="aspect-[4/5] w-full rounded-lg bg-flv-soft object-contain" />
          {selected ? (
            <span className="absolute top-1 right-1 inline-flex size-7 items-center justify-center rounded-full bg-flv-accent text-white">
              <Check aria-hidden className="size-4" />
            </span>
          ) : null}
        </span>
        <span className="line-clamp-2 font-body text-sm text-flv-ink [overflow-wrap:anywhere]">{design.title}</span>
        <span className="font-body text-xs text-flv-muted">{getGarment({ garmentId: design.garmentId }).label}</span>
      </button>
    </li>
  )
}

/**
 * The button that opens the picker, and the picker itself (a modal
 * dialog). With `fixed`, that design is one side and the picker asks for
 * the other.
 */
export function MatchupMaker({
  source,
  fixed = null,
  label,
  variant = 'secondary',
  onOpen,
}: {
  source: MatchupSource
  fixed?: MatchupCandidate | null
  label?: string
  variant?: 'primary' | 'secondary'
  /** Told when the picker opens (the matchup page counts its Make your own). */
  onOpen?: () => void
}) {
  const status = useSessionStore((state) => state.status)
  const [open, setOpen] = useState(false)
  const [designs, setDesigns] = useState<BoardEntry[] | 'loading' | 'failed'>('loading')
  const [chosen, setChosen] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const { state, make, acceptAndMake, reset } = useMakeMatchup({ source })
  const needed = fixed ? 1 : 2

  useEffect(() => {
    const node = dialog.current

    if (!node) {
      return
    }

    if (open && !node.open) {
      node.showModal()
    } else if (!open && node.open) {
      node.close()
    }
  }, [open])

  useEffect(() => {
    if (!open || designs !== 'loading') {
      return
    }

    let cancelled = false

    void getBoard().then((result) => {
      if (!cancelled) {
        setDesigns(result.ok ? result.data : 'failed')
      }
    })

    return () => {
      cancelled = true
    }
  }, [open, designs])

  const shown = useMemo(() => {
    if (!Array.isArray(designs)) {
      return []
    }

    const words = query.trim().toLowerCase()
    return designs.filter((design) => design.slug !== fixed?.slug && (!words || design.title.toLowerCase().includes(words)))
  }, [designs, query, fixed?.slug])

  function toggle({ slug }: { slug: string }) {
    reset()
    setChosen((current) =>
      current.includes(slug)
        ? current.filter((each) => each !== slug)
        : // Full: the newest choice replaces the oldest, so a tap always does something.
          [...current, slug].slice(-needed),
    )
  }

  function close() {
    setOpen(false)
    setChosen([])
    setQuery('')
    reset()
  }

  const byId = new Map((Array.isArray(designs) ? designs : []).map((design) => [design.slug, design]))
  const picks = chosen.flatMap((slug) => {
    const design = byId.get(slug)
    return design ? [{ slug: design.slug, title: design.title, image: design.image, garmentId: design.garmentId }] : []
  })
  const sides = fixed ? [fixed, ...picks] : picks
  const ready = sides.length === 2
  const heading = fixed ? 'Put it head to head' : 'Make a this-or-that link'
  const hint = fixed
    ? `Pick a design to face “${fixed.title}”. Anyone with the link picks one, then sees how everyone picked.`
    : 'Pick two designs. Anyone with the link picks one, then sees how everyone picked.'

  return (
    <>
      <button
        type="button"
        className={buttonClass({ variant })}
        onClick={() => {
          setOpen(true)
          onOpen?.()
        }}
        data-testid="matchup-maker-open"
      >
        <Columns2 aria-hidden className={cn('size-4', { 'text-flv-accent': variant === 'secondary' })} />
        {label ?? (fixed ? 'Put head to head…' : 'Make a this-or-that link…')}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto max-h-[92dvh] w-[min(100vw-1rem,52rem)] flex-col rounded-2xl border border-flv-line bg-white p-0 text-flv-ink shadow-[var(--shadow-flv)] backdrop:bg-black/40 open:flex"
        onCancel={(event) => {
          event.preventDefault()
          close()
        }}
      >
        {open ? (
          <>
            <header className="flex items-start gap-3 border-b border-flv-line p-4 sm:p-5">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <h2 id={titleId} className="font-display text-2xl">
                  {heading}
                </h2>
                <p className="font-body text-sm text-flv-muted">{hint}</p>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-flv-line hover:border-flv-ink"
              >
                <X aria-hidden className="size-4" />
              </button>
            </header>

            {status !== 'signed-in' ? (
              <div className="flex flex-col items-start gap-3 p-4 sm:p-5">
                <p className="font-body text-sm text-flv-muted">Making a link needs an account, so picks can be counted fairly.</p>
                <Link
                  to="/sign-in"
                  search={{ returnTo: typeof window === 'undefined' ? '/vote' : `${window.location.pathname}${window.location.search}` }}
                  className={buttonClass()}
                >
                  Sign in to make a link
                </Link>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-3 overflow-y-auto p-4 sm:p-5">
                  <label className="flex min-h-11 items-center gap-2 rounded-full border border-flv-line px-4 focus-within:border-flv-ink">
                    <Search aria-hidden className="size-4 text-flv-muted" />
                    <span className="sr-only">Find a design by title</span>
                    <input
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Find a design by title"
                      className="min-w-0 flex-1 bg-transparent font-body text-sm outline-none"
                    />
                  </label>
                  {designs === 'loading' ? (
                    <p role="status" className="font-body text-sm text-flv-muted">
                      Finding published designs…
                    </p>
                  ) : designs === 'failed' ? (
                    <p role="status" className="font-body text-sm text-flv-muted">
                      Published designs can’t load right now. Try again in a moment.
                    </p>
                  ) : shown.length === 0 ? (
                    <p role="status" className="font-body text-sm text-flv-muted">
                      {query ? 'No published design has that in its title.' : 'There aren’t enough published designs yet.'}
                    </p>
                  ) : (
                    <ul aria-label="Published designs" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {shown.map((design) => (
                        <DesignChoice
                          key={design.slug}
                          design={design}
                          selected={chosen.includes(design.slug)}
                          onToggle={() => toggle({ slug: design.slug })}
                        />
                      ))}
                    </ul>
                  )}
                </div>
                <footer className="flex flex-col gap-2 border-t border-flv-line p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="font-body text-sm text-flv-muted" aria-live="polite">
                      {ready
                        ? `“${sides[0]!.title}” or “${sides[1]!.title}”`
                        : needed - picks.length === 1
                          ? 'Pick one more design.'
                          : 'Pick two designs.'}
                    </p>
                    <button
                      type="button"
                      disabled={!ready || state.status === 'busy'}
                      onClick={() => void make({ left: sides[0]!, right: sides[1]! })}
                      className={buttonClass()}
                    >
                      {state.status === 'busy' ? 'Making the link…' : 'Make the link'}
                    </button>
                  </div>
                  <MakeMatchupStatus state={state} onAccept={() => void acceptAndMake()} />
                </footer>
              </>
            )}
          </>
        ) : null}
      </dialog>
    </>
  )
}

/**
 * Compare two's way in: the pair on screen as a link of its own, or any
 * two picked by hand.
 */
export function CompareMatchupActions({ left, right }: { left: MatchupCandidate; right: MatchupCandidate }) {
  const { state, make, acceptAndMake } = useMakeMatchup({ source: 'compare' })

  return (
    <div className="flex flex-col gap-2" data-testid="compare-matchup">
      <p className="font-body text-sm text-flv-muted">Want to know what your friends would pick?</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={state.status === 'busy'}
          onClick={() => void make({ left, right })}
          className={buttonClass({ variant: 'secondary' })}
        >
          <Columns2 aria-hidden className="size-4 text-flv-accent" />
          {state.status === 'busy' ? 'Making the link…' : 'Share this pair as a link'}
        </button>
        <MatchupMaker source="compare" label="Pick your own two…" />
      </div>
      <MakeMatchupStatus state={state} onAccept={() => void acceptAndMake()} />
    </div>
  )
}
