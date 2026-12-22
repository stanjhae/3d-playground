import { Link, createFileRoute } from '@tanstack/react-router'
import { Sparkles } from 'lucide-react'
import { Suspense, lazy, useEffect, useRef, useState } from 'react'

import { GownCredit } from '../components/editor/GownCredit'
import { buttonClass } from '../components/ui/Button'
import { ReportDesign } from '../components/share/ReportDesign'
import { ColourwayPicker } from '../components/share/ColourwayPicker'
import { ShareButtons } from '../components/share/ShareButtons'
import { RemixButton, RemixList, RemixOfCredit, useRemixInfo } from '../components/share/Remix'
import { ShareStage } from '../components/share/ShareStage'
import { track } from '../lib/assumption-events'
import { VoteButton } from '../components/share/VoteButton'
import { getGarment, sideViewAlt, sideViewLabel } from '../lib/garments'
import { HOUSE_COPY } from '../lib/house-copy'
import { pageTitle } from '../lib/page-title'
import { designShareText, shareCardUrl } from '../lib/share-links'
import { PUBLIC_PREVIEW_DISCLAIMER } from '../lib/og-card'
import { getPublicDesign } from '../lib/flp-api/public-read'
import type { PublicDesign } from '../lib/flp-api/publication'
import { STATIC_SHARE_ELEMENT_ID, takeEmbeddedPublicDesign } from '../lib/public-embed'
import { colourwayHasPicture, tilePicture } from '../lib/published-pictures'
import { heroPicture } from '../lib/share-hero'
import { creditLine } from '../lib/licence-credit'
import { useSessionStore } from '../lib/auth/session-store'

/**
 * Public, read-only page for a published design (P04 #182). No sign-in to
 * view. Shows only what the owner published: title, display name and the
 * views of the published version, and the version in 3D (`ShareStage`).
 * No editing, source or history. Voting
 * (V1) needs an account; signed out, the page offers sign-in.
 */

// This or that ("Put head to head…"), only in a build with it on.
// `MATCHUPS` (concept-flags.ts), written out: only the literal env read is folded at build time, so a
// build without the flag emits no matchup chunks at all (the all-JS budget).
const MatchupMaker = import.meta.env.VITE_FLP_MATCHUPS === 'true' ? lazy(() => import('../components/vote/MatchupMaker').then((module) => ({ default: module.MatchupMaker }))) : null

// Comments load only where the community is on, and after the views.
// `COMMUNITY` (community.ts), written out like `MatchupMaker` above: an
// imported flag is folded too late to drop the chunk from a build without it.
const Comments = import.meta.env.VITE_COMMUNITY === 'true' ? lazy(() => import('../components/share/Comments')) : null

export const Route = createFileRoute('/s/$slug')({
  component: SharedDesign,
})

type View = { kind: keyof PublicDesign['renders']; label: string; alt: string }

const VIEWS: View[] = [
  { kind: 'view_front', label: 'Front', alt: 'front view' },
  { kind: 'view_three_quarter', label: 'Three-quarter', alt: 'three-quarter view' },
  { kind: 'view_back', label: 'Back', alt: 'back view' },
]

/**
 * Named from the wearer's side: render `left` is the wearer's right (#179).
 * Captions and alt text say "side" on a garment without sleeves (`sideViewLabel`).
 */
const SLEEVE_VIEWS = [
  { kind: 'view_left', panel: 'left', alt: "wearer's right sleeve" },
  { kind: 'view_right', panel: 'right', alt: "wearer's left sleeve" },
] as const

/** On the figure, front and back, when it was published with one (published looks). */
const LOOK_VIEWS: View[] = [
  { kind: 'look_front', label: 'On the figure', alt: 'worn on the figure, front' },
  { kind: 'look_back', label: 'On the figure, back', alt: 'worn on the figure, back' },
]

/** Must match `SLEEVE_GRID_CLASS` in `flp-api/share-page.ts`: the on-figure pair. */
const SLEEVE_GRID_CLASS = 'grid grid-cols-2 gap-3 sm:mx-auto sm:w-2/3 sm:gap-4'
/** Must match `SLEEVE_DETAIL_GRID_CLASS` there: the sleeve close-ups, last and smaller. */
const SLEEVE_DETAIL_GRID_CLASS = 'grid grid-cols-3 gap-3 sm:grid-cols-4 sm:gap-4'

function ViewTile({ view, src, title, lazy = false }: { view: View; src: string; title: string; lazy?: boolean }) {
  return (
    <li className="flex min-w-0 flex-col gap-2">
      <img
        src={src}
        // The figure and sleeves sit below the fold: lazy, so they never slow the front view.
        loading={lazy ? 'lazy' : undefined}
        alt={`${title}, ${view.alt}`}
        className="aspect-[4/5] w-full rounded-xl border border-flv-line bg-flv-paper object-contain"
      />
      <span className="font-body text-[11px] tracking-[0.08em] text-flv-muted uppercase sm:text-xs">{view.label}</span>
    </li>
  )
}

// Vote is this page's one primary action; the rest are house secondaries.
const linkClass = buttonClass({ variant: 'secondary' })

const FAILURES = {
  missing: {
    heading: 'This design is not available',
    detail: 'It may have been unpublished, or the link is wrong.',
  },
  outage: {
    heading: 'This design can’t load right now',
    detail: 'The problem is on our side, and it doesn’t mean the design was taken down. Try again in a moment.',
  },
  offline: {
    heading: 'This design can’t load right now',
    detail: 'It could not load. Check your connection and try again.',
  },
} as const

const FAILURE_BY_CODE = { not_found: 'missing', unavailable: 'outage', network: 'offline' } as const

type PageState =
  | { status: 'loading' }
  | { status: keyof typeof FAILURES }
  | { status: 'ready'; design: PublicDesign }

/** The acquisition moment: a visitor from a shared link starts their own (`make_your_own_clicked`). */
function MakeYourOwn() {
  const signedIn = useSessionStore((state) => state.status === 'signed-in')
  const className = buttonClass({ variant: 'primary' })
  const onClick = () => void track({ name: 'make_your_own_clicked', properties: { source: 'share_page' } })
  const label = (
    <>
      <Sparkles aria-hidden className="size-4" />
      Make your own
    </>
  )

  // A guest starts on the garment tiles, as an account does (beta audit, 22 Dec).
  return signedIn ? (
    <Link to="/create" search={{}} className={className} onClick={onClick}>
      {label}
    </Link>
  ) : (
    <Link to="/studio" search={{ new: true }} className={className} onClick={onClick}>
      {label}
    </Link>
  )
}

/**
 * Under the design: who made it and what it allows (FLV2-05, FLV2-11),
 * "By Ana · CC BY 4.0", a CC licence linked to its deed. A remix's
 * original is credited in the header already (`RemixOfCredit`).
 */
function LicenceCredit({ design }: { design: PublicDesign }) {
  const credit = creditLine({
    creator: design.displayName ?? (design.ownerHandle ? `@${design.ownerHandle}` : null),
    licence: design.licence,
  })

  return (
    <p className="font-body text-xs text-flv-muted" data-testid="licence-credit">
      {credit.by ? `${credit.by} · ` : null}
      {credit.deed ? (
        <a href={credit.deed} target="_blank" rel="license noreferrer" className="underline underline-offset-2 hover:text-flv-accent">
          {credit.label}
        </a>
      ) : (
        credit.label
      )}
    </p>
  )
}

function SharedDesign() {
  const { slug } = Route.useParams()
  const [state, setState] = useState<PageState>(() => {
    // The share page embeds the payload in the HTML, so the first render
    // already has the views and the browser fetches the front at once.
    const embedded = takeEmbeddedPublicDesign({ slug })
    return embedded ? { status: 'ready', design: embedded } : { status: 'loading' }
  })
  const [attempt, setAttempt] = useState(0)
  const heading = useRef<HTMLHeadingElement | null>(null)
  // The colourway the 3D view shows; null is the first, as the stills are.
  const [colourwayShown, setColourwayShown] = useState<string | null>(null)
  // Remixing: whether it's allowed, the credit and its remixes, read beside the page.
  const remixInfo = useRemixInfo({ slug })

  useEffect(() => {
    if (state.status === 'ready' && state.design.slug === slug) {
      return
    }

    let cancelled = false
    setState({ status: 'loading' })

    void getPublicDesign({ slug }).then((result) => {
      if (cancelled) {
        return
      }

      setState(result.ok ? { status: 'ready', design: result.data } : { status: FAILURE_BY_CODE[result.code] })
    })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch on a new slug or a retry, not on each state change
  }, [slug, attempt])

  // Try again goes away with the screen it was on: land on the new heading.
  useEffect(() => {
    if (attempt > 0 && state.status !== 'loading') {
      heading.current?.focus()
    }
  }, [attempt, state.status])

  // Named after the design, once it is known which one this is.
  const designTitle = state.status === 'ready' ? state.design.title : null
  const failureHeading = state.status === 'ready' || state.status === 'loading' ? null : FAILURES[state.status].heading

  useEffect(() => {
    if (designTitle || failureHeading) {
      document.title = pageTitle({ label: designTitle ?? failureHeading })
    }
  }, [designTitle, failureHeading])

  // The server's pre-rendered views cover the app until this page has
  // rendered (#182); take them away once there is something to show.
  useEffect(() => {
    if (state.status !== 'loading') {
      document.getElementById(STATIC_SHARE_ELEMENT_ID)?.remove()
    }
  }, [state.status])

  if (state.status === 'loading') {
    return (
      <p role="status" className="mx-auto max-w-4xl px-4 py-24 font-body text-sm text-flv-muted">
        Opening the design…
      </p>
    )
  }

  if (state.status !== 'ready') {
    const failure = FAILURES[state.status]

    return (
      <section className="mx-auto max-w-xl px-4 py-24">
        <h1 ref={heading} tabIndex={-1} data-focus-target className="font-display text-3xl">
          {failure.heading}
        </h1>
        <p className="mt-2 font-body text-sm text-flv-muted">{failure.detail}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          {state.status === 'missing' ? null : (
            <button type="button" className={linkClass} onClick={() => setAttempt((count) => count + 1)}>
              {HOUSE_COPY.tryAgain}
            </button>
          )}
          <MakeYourOwn />
          {/* A voter sent a dead link still has somewhere to go (MVP pass, 8 Dec). */}
          <Link to="/vote" className={linkClass}>
            See designs to vote on
          </Link>
        </div>
      </section>
    )
  }

  const { design } = state
  // The colourway the pictures show, when it has pictures of its own: the
  // lead tile (on the figure, else the front) and its back follow the swatch picked.
  const shownColourway = design.colourways?.find((entry) => entry.id === colourwayShown) ?? null
  const pictured = colourwayHasPicture({ renders: design.renders, colourways: design.colourways, shown: colourwayShown })
  // The garment leads, not the figure (beta audit, 10 Dec): its front view is the 3D view's poster.
  const hero = heroPicture({ renders: design.renders, colourways: design.colourways, shown: colourwayShown })
  const tile = (view: View): View & { src: string } => {
    const { src, follows } = tilePicture({
      renders: design.renders,
      colourways: design.colourways,
      shown: colourwayShown,
      kind: view.kind,
    })
    const name = follows ? shownColourway?.name : undefined
    return {
      ...view,
      label: name ? `${view.label} · ${name}` : view.label,
      alt: name ? `${view.alt}, ${name}` : view.alt,
      src: src!,
    }
  }
  const looks = LOOK_VIEWS.filter((view) => design.renders[view.kind]).map(tile)
  const sleeves = SLEEVE_VIEWS.flatMap((view) => {
    const src = design.renders[view.kind]
    const shown: View = {
      kind: view.kind,
      label: sideViewLabel({ panel: view.panel, garmentId: design.garmentId }),
      alt: sideViewAlt({ alt: view.alt, garmentId: design.garmentId }),
    }
    return src ? [{ view: shown, src }] : []
  })

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pt-6 pb-12 sm:gap-6 sm:pt-10">
      {/* Title and vote, the picture, then the share and remix buttons: the
          order a phone shows them in (beta pass, 2 Dec), and so the order
          they are read and tabbed in on every screen. Wider, a grid puts the
          buttons back beside the title, above the picture, without moving
          them in the source. */}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start lg:gap-x-8">
        <header className="flex flex-col gap-1 lg:col-start-1 lg:row-start-1">
          <p className="font-body text-xs tracking-[0.16em] text-flv-muted uppercase">
            {design.linkOnly ? 'Shared by link' : 'Shared design'}
          </p>
          <h1 ref={heading} tabIndex={-1} data-focus-target className="font-display text-4xl leading-tight [overflow-wrap:anywhere]">
            {design.title}
          </h1>
          <p className="font-body text-sm text-flv-muted">
            {design.displayName ? (
              <>
                By{' '}
                {design.ownerHandle ? (
                  // The designer's lookbook, while their profile is public.
                  <Link
                    to="/u/$handle"
                    params={{ handle: design.ownerHandle }}
                    className="text-flv-ink underline underline-offset-2 hover:text-flv-accent"
                  >
                    {design.displayName}
                  </Link>
                ) : (
                  design.displayName
                )}
                {' · '}
              </>
            ) : design.ownerHandle ? (
              <>
                By{' '}
                <Link to="/u/$handle" params={{ handle: design.ownerHandle }} className="text-flv-ink underline underline-offset-2 hover:text-flv-accent">
                  @{design.ownerHandle}
                </Link>
                {' · '}
              </>
            ) : (
              ''
            )}
            {/* No version number: `seq` counts every autosave ("version 6" on a new design), and publications keep no history to number them by. */}
            {getGarment({ garmentId: design.garmentId }).label} · published{' '}
            {new Date(design.publishedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}
          </p>
          <RemixOfCredit info={remixInfo} />
          <GownCredit garmentId={design.garmentId} />
          {/* Link-only: listed nowhere, so no vote to cast (Vote and Ranking would never show it). */}
          {design.linkOnly ? (
            <p className="mt-2 font-body text-sm text-flv-muted" data-testid="link-only-note">
              Only people with this link can see this design.
            </p>
          ) : (
            <div className="mt-2">
              <VoteButton slug={design.slug} explain />
            </div>
          )}
        </header>

        <div className="flex flex-col gap-6 lg:col-span-2 lg:row-start-2" data-testid="share-picture">
          {/* The design in 3D, over its front still; the views below stay the fallback. */}
          <ShareStage
            slug={design.slug}
            seq={design.seq}
            poster={hero}
            colourwayId={colourwayShown && colourwayShown !== design.colourways?.[0]?.id ? colourwayShown : null}
            colourwayPictured={pictured}
          />

          {design.colourways ? (
            <ColourwayPicker
              slug={design.slug}
              colourways={design.colourways}
              shown={colourwayShown ?? design.colourways[0]!.id}
              onShow={setColourwayShown}
            />
          ) : null}
          <LicenceCredit design={design} />
        </div>

        <div className="flex flex-col items-start gap-2 lg:col-start-2 lg:row-start-1 lg:items-end">
          <ShareButtons
            url={`${window.location.origin}/s/${design.slug}`}
            title={designShareText({ title: design.title, linkOnly: design.linkOnly })}
            // The card asks for votes: a link-only design has none, so it pins without a picture.
            image={design.linkOnly ? null : shareCardUrl({ origin: window.location.origin, slug: design.slug })}
            source="share_page"
            className="lg:items-end"
          >
            <MakeYourOwn />
          </ShareButtons>
          {/* Remix and This or that share one row, rather than a ragged stack of single buttons. */}
          {design.linkOnly ? null : (
            <div className="flex flex-wrap items-start gap-2 lg:justify-end">
              <RemixButton slug={design.slug} seq={design.seq} info={remixInfo} />
              {MatchupMaker ? (
                <Suspense fallback={null}>
                  <MatchupMaker
                    source="share_page"
                    fixed={{ slug: design.slug, title: design.title, image: design.renders.view_front!, garmentId: design.garmentId }}
                  />
                </Suspense>
              ) : null}
            </div>
          )}
        </div>
      </div>

      <ul className="grid grid-cols-3 gap-3 sm:gap-4">
        {VIEWS.map(tile).map((view) => (
          <ViewTile key={view.kind} view={view} src={view.src} title={design.title} />
        ))}
      </ul>

      {/* Published with a figure: on it, after the garment's own views (published looks; beta audit, 10 Dec). */}
      {looks.length > 0 ? (
        <ul className={SLEEVE_GRID_CLASS} data-testid="share-looks">
          {looks.map((view) => (
            <ViewTile key={view.kind} view={view} src={view.src} title={design.title} lazy />
          ))}
        </ul>
      ) : null}

      {/* Sleeve close-ups, last and smaller: crops of the sleeve, not the whole garment. Versions published before the sleeve views have none (#179). */}
      {sleeves.length > 0 ? (
        <ul className={SLEEVE_DETAIL_GRID_CLASS}>
          {sleeves.map(({ view, src }) => (
            <ViewTile key={view.kind} view={view} src={src} title={design.title} lazy />
          ))}
        </ul>
      ) : null}

      {design.linkOnly ? null : <RemixList info={remixInfo} />}

      {Comments && !design.linkOnly ? (
        <Suspense fallback={null}>
          <Comments slug={design.slug} />
        </Suspense>
      ) : null}

      <footer className="flex flex-wrap items-center justify-between gap-3 font-body text-xs text-flv-muted">
        <p>
          {PUBLIC_PREVIEW_DISCLAIMER} Shown on a fixed {getGarment({ garmentId: design.garmentId }).label.toLowerCase()} template.
        </p>
        <div className="flex flex-wrap items-start gap-4">
          <ReportDesign slug={slug} />
          <Link to="/privacy" className="inline-flex min-h-6 items-center underline hover:text-flv-accent">
            Privacy
          </Link>
        </div>
      </footer>
    </section>
  )
}
