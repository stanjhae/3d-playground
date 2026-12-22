import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { ShareButtons } from '../components/share/ShareButtons'
import { buttonClass, chipClass } from '../components/ui/Button'
import { FollowButton } from '../components/vote/FollowButton'
import { COMMUNITY } from '../lib/community'
import { getPublicProfile } from '../lib/flp-api/public-read'
import type { PublicProfile } from '../lib/flp-api/publication'
import { voteCountLabel } from '../lib/flp-api/votes'
import { getGarment } from '../lib/garments'
import { LOOKBOOK_ORDERS, type LookbookOrder, type ProfileDesign, orderLookbook } from '../lib/lookbook'
import { pageTitle } from '../lib/page-title'

/**
 * A designer's public profile: their live published designs and the votes
 * each has. It exists only while the designer has turned it on in My
 * Studio; otherwise the page reads as not available, like a missing one.
 */
export const Route = createFileRoute('/u/$handle')({
  component: ProfilePage,
})

/** The same published version's back view, from its front view's URL. */
function backViewOf({ image }: { image: string }) {
  const url = new URL(image, window.location.origin)
  url.searchParams.set('view', 'view_back')
  return `${url.pathname}${url.search}`
}

/**
 * One look: the front view, and the back on hover or focus. The back loads
 * only when first asked for, and is decorative (the title names the look).
 */
function Look({ design, eager }: { design: ProfileDesign; eager: boolean }) {
  const [peek, setPeek] = useState(false)
  const [backWanted, setBackWanted] = useState(false)
  const show = (on: boolean) => {
    setPeek(on)

    if (on) {
      setBackWanted(true)
    }
  }

  return (
    <li className="flex flex-col gap-2">
      <Link
        to="/s/$slug"
        params={{ slug: design.slug }}
        className="group flex flex-col gap-2"
        onPointerEnter={() => show(true)}
        // A page that opens under a resting pointer sends no enter, only moves.
        onPointerMove={() => {
          if (!peek) {
            show(true)
          }
        }}
        onPointerLeave={() => show(false)}
        onFocus={() => show(true)}
        onBlur={() => show(false)}
      >
        {/* 4:5, the published still's own shape, so it fills the card with no bars. */}
        <div className="relative aspect-[4/5] w-full overflow-hidden rounded-xl border border-flv-line bg-flv-paper">
          <img
            src={design.image}
            alt={`${design.title}, front view`}
            loading={eager ? 'eager' : 'lazy'}
            className="absolute inset-0 h-full w-full object-contain transition-transform duration-500 group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
          {backWanted ? (
            <img
              src={backViewOf({ image: design.image })}
              alt=""
              className={`absolute inset-0 h-full w-full bg-flv-paper object-contain transition-opacity duration-300 motion-reduce:transition-none ${peek ? 'opacity-100' : 'opacity-0'}`}
            />
          ) : null}
        </div>
        <h3 className="font-display text-xl leading-tight text-flv-ink [overflow-wrap:anywhere] group-hover:underline">
          {design.title}
        </h3>
      </Link>
      <p className="font-body text-xs text-flv-muted">
        {getGarment({ garmentId: design.garmentId }).label} · {voteCountLabel({ count: design.votes })}
      </p>
    </li>
  )
}

/** The designer's published designs as a lookbook: big pictures, two across on a phone. */
function Lookbook({ designs }: { designs: readonly ProfileDesign[] }) {
  const [order, setOrder] = useState<LookbookOrder>('newest')
  const shown = orderLookbook({ designs, order })

  return (
    <section aria-labelledby="lookbook-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="lookbook-heading" className="font-display text-2xl">
          Lookbook
        </h2>
        {designs.length > 1 ? (
          <div role="group" aria-label="Order the lookbook" className="flex flex-wrap gap-2">
            {LOOKBOOK_ORDERS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={order === option.id}
                className={chipClass({ selected: order === option.id })}
                onClick={() => setOrder(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <ul data-testid="lookbook" className="grid grid-cols-2 gap-x-2 gap-y-5 sm:gap-x-4 sm:gap-y-6 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {shown.map((design, index) => (
          <Look key={design.slug} design={design} eager={index < 4} />
        ))}
      </ul>
    </section>
  )
}

type PageState = { status: 'loading' } | { status: 'missing' | 'failed' } | { status: 'ready'; profile: PublicProfile }

function ProfilePage() {
  const { handle } = Route.useParams()
  const [state, setState] = useState<PageState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setState({ status: 'loading' })

    void getPublicProfile({ handle }).then((result) => {
      if (!cancelled) {
        setState(result.ok ? { status: 'ready', profile: result.data } : { status: result.code === 'not_found' ? 'missing' : 'failed' })
      }
    })

    return () => {
      cancelled = true
    }
  }, [handle, attempt])

  const name = state.status === 'ready' ? (state.profile.displayName ?? `@${state.profile.handle}`) : null

  useEffect(() => {
    document.title = pageTitle({ label: name ?? (state.status === 'loading' ? null : 'Profile') })
  }, [name, state.status])

  if (state.status === 'loading') {
    return (
      <p role="status" className="mx-auto max-w-4xl px-4 py-24 font-body text-sm text-flv-muted">
        Opening the profile…
      </p>
    )
  }

  if (state.status !== 'ready') {
    return (
      <section className="mx-auto max-w-xl px-4 py-24">
        <h1 className="font-display text-3xl">
          {state.status === 'missing' ? 'This profile is not available' : 'This profile can’t load right now'}
        </h1>
        <p className="mt-2 font-body text-sm text-flv-muted">
          {state.status === 'missing'
            ? 'The link may be wrong, or the designer has made their profile private.'
            : 'The problem is on our side. Try again in a moment.'}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {state.status === 'failed' ? (
            <button type="button" className={buttonClass({ variant: 'secondary' })} onClick={() => setAttempt((count) => count + 1)}>
              Try again
            </button>
          ) : null}
          <Link to="/ranking" className={buttonClass({ variant: 'secondary' })}>
            See the rankings
          </Link>
        </div>
      </section>
    )
  }

  const { profile } = state
  const total = profile.designs.reduce((sum, design) => sum + design.votes, 0)

  return (
    <section className="mx-auto flex w-full max-w-[96rem] flex-col gap-5 px-3 pt-5 pb-12 sm:gap-6 sm:px-6 sm:pt-10">
      {/* Who and Follow on the left; sharing beside them on a wide screen, under them on a phone (MVP pass, 8 Dec). */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between lg:gap-8">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-body text-xs tracking-[0.16em] text-flv-muted uppercase">Designer</p>
          <h1 className="font-display text-4xl [overflow-wrap:anywhere]">{name}</h1>
          <p className="font-body text-sm text-flv-muted">
            @{profile.handle} · {profile.designs.length} {profile.designs.length === 1 ? 'design' : 'designs'} published ·{' '}
            {voteCountLabel({ count: total })}
          </p>
          {COMMUNITY ? (
            <div className="mt-2">
              <FollowButton handle={profile.handle} />
            </div>
          ) : null}
        </div>
        <ShareButtons
          url={`${window.location.origin}/u/${profile.handle}`}
          title={`${name} on Fashion Leader Vote`}
          source="profile"
          compact
          lead={false}
          className="lg:items-end"
        />
      </header>

      {profile.designs.length === 0 ? (
        <p className="font-body text-sm text-flv-muted">Nothing published yet.</p>
      ) : (
        <Lookbook designs={profile.designs} />
      )}
    </section>
  )
}
