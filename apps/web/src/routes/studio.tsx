import { Link, createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'

import { RequireSession } from '../components/auth/RequireSession'
import { cn } from '../lib/cn'
import { getBoard } from '../lib/flp-api/public-read'
import { standingsFromBoard } from '../lib/studio-standing'
import { DeleteAccount } from '../components/studio/DeleteAccount'
import { DesignCard, type Standing } from '../components/studio/DesignCard'
import { thumbnailBackfill, whenIdle } from '../lib/thumbnail-backfill'
import { backfillDocument } from '../lib/design-thumbnail'
import { uploadDraftThumbnail } from '../lib/flp-api/thumbnail-client'
import { PublicName } from '../components/studio/PublicName'
import { PublicProfile } from '../components/studio/PublicProfile'
import { useSessionStore, waitForSession } from '../lib/auth/session-store'
import { authConfigured, getSupabaseClient } from '../lib/auth/supabase-client'
import {
  type DesignSummary,
  createOwnedDesign,
  getOwnedDesign,
  listOwnedDesigns,
} from '../lib/flp-api/client'
import { LayoutGrid, List } from 'lucide-react'
import {
  STUDIO_SORTS,
  STUDIO_STATUSES,
  type StudioSort,
  type StudioView,
  copyTitle,
  designLimitNote,
  documentGarment,
  emptyListMessage,
  garmentsInList,
  readStudioView,
  visibleDesigns,
  writeStudioView,
} from '../lib/my-studio-list'
import { failureSentence } from '../lib/flp-api/plain-messages'
import { clearLandingHandoff } from '../lib/landing-handoff'
import type { CanonicalDocument } from '../lib/canonical-document'
import { getGarment, listRailGarments, printAreas } from '../lib/garments'
import { templateForGarment } from '../lib/template-manifest'
import { track } from '../lib/assumption-events'
import { inPickerOrder } from '../lib/landing-demo'
import { buttonClass } from '../components/ui/Button'
import { GarmentPicture } from '../components/ui/GarmentGlyph'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import type { GarmentId } from '../lib/design-schema'

// Its own chunk, loaded once a card asks for a 3D still; a failed load leaves the cards flat.
const ThumbnailBackfill = lazy(() => import('../components/studio/ThumbnailBackfill').catch(() => ({ default: () => <></> })))

/** Mounted from the first card that asks for a 3D still (`thumbnail-backfill.ts`) until My Studio closes. */
function Backfill() {
  const [started, setStarted] = useState(() => thumbnailBackfill.size() > 0)

  useEffect(() => thumbnailBackfill.subscribe(() => setStarted(true)), [])

  return started ? (
    <Suspense fallback={null}>
      <ThumbnailBackfill queue={thumbnailBackfill} whenIdle={whenIdle} prepare={backfillDocument} upload={uploadDraftThumbnail} />
    </Suspense>
  ) : null
}

export const Route = createFileRoute('/studio')({
  // `?new=1` is where Create lands: the start of a new design, not the library.
  validateSearch: (search: Record<string, unknown>): { new?: true; saved?: true } => ({
    ...(isOn(search.new) ? { new: true as const } : {}),
    // Arriving from "Save privately": say where the design went.
    ...(isOn(search.saved) ? { saved: true as const } : {}),
  }),
  beforeLoad: async ({ location }) => {
    if (!authConfigured()) {
      return
    }

    const session = await waitForSession({ client: getSupabaseClient() })

    // Create's page (the garment tiles) is open to a guest: they design
    // first and are asked to sign up when there is something to keep.
    if (session.status !== 'signed-in' && !isOn((location.search as { new?: unknown }).new)) {
      throw redirect({ to: '/sign-in', search: { returnTo: location.href } })
    }
  },
  component: GuardedStudio,
})

function isOn(value: unknown) {
  return value === true || value === 'true' || value === 1 || value === '1'
}

/** Garments a new design can start from: every one with a template, in the picker's order. */
function designableGarments() {
  return inPickerOrder({ garments: listRailGarments().filter((garment) => templateForGarment({ garmentId: garment.id })) })
}

function sortStorage() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

// The one button style (components/ui/Button.tsx): the primary call to action.
const primaryButton = buttonClass()

function GuardedStudio() {
  if (!authConfigured()) {
    return (
      <section className="mx-auto max-w-xl px-4 py-24 font-body text-sm text-flv-muted">
        Cloud designs are not available in this environment.
      </section>
    )
  }

  return <StudioOrTiles />
}

/** Signed out, `?new=1` is the garment tiles alone; everything else of My Studio needs the account. */
function StudioOrTiles() {
  const search = Route.useSearch()
  const status = useSessionStore((state) => state.status)

  if (search.new === true && status === 'signed-out') {
    return <NewDesign limitNote={null} guest />
  }

  return (
    <RequireSession>
      <MyStudio />
    </RequireSession>
  )
}

type ListState =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; designs: DesignSummary[] }

function MyStudio() {
  const search = Route.useSearch()
  const startNew = search.new === true
  const accountEpoch = useSessionStore((state) => state.accountEpoch)
  const ownerId = useSessionStore((state) => state.account?.userId ?? null)
  const accountEmail = useSessionStore((state) => state.account?.email ?? null)
  const [list, setList] = useState<ListState>({ status: 'loading' })
  const [copyError, setCopyError] = useState<string | null>(null)
  const [listNotice, setListNotice] = useState('')
  const designsHeading = useRef<HTMLHeadingElement | null>(null)
  // One key per copy, reused on retry so a lost response never makes two. The
  // server checks the content with the key, so the content is kept with it.
  const copyAttempts = useRef(new Map<string, { key: string; content: CanonicalDocument }>())
  const [copying, setCopying] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  // Sort, filters and grid or list, remembered in this browser.
  const [view, setView] = useState<StudioView>(() => readStudioView({ storage: sortStorage() }))
  const changeView = (patch: Partial<StudioView>) => {
    setView((current) => {
      const next = { ...current, ...patch }
      writeStudioView({ storage: sortStorage(), view: next })
      return next
    })
  }

  const load = useCallback(async () => {
    setList({ status: 'loading' })
    const result = await listOwnedDesigns()

    if (result.ok) {
      setList({ status: 'ready', designs: result.data.designs })
    } else if (result.code !== 'account-changed') {
      setList({ status: 'failed', message: result.message })
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, accountEpoch])

  // How each published design is doing: its place in Ranking, if it has one, and its votes.
  const [standings, setStandings] = useState<Map<string, Standing>>(new Map())
  const anyPublished = list.status === 'ready' && list.designs.some((design) => design.publicationSlug)

  useEffect(() => {
    if (!anyPublished) {
      return
    }

    let cancelled = false

    void getBoard().then((result) => {
      if (!cancelled && result.ok) {
        // Ranked by Ranking's own rule: no place before a counted vote or matchup.
        setStandings(standingsFromBoard({ board: result.data }))
      }
    })

    return () => {
      cancelled = true
    }
  }, [anyPublished])

  /** A private copy of one design's latest version, added to the list. */
  async function duplicate(design: DesignSummary) {
    setCopying(design.id)
    setCopyError(null)
    let attempt = copyAttempts.current.get(design.id)

    if (!attempt) {
      const opened = await getOwnedDesign({ designId: design.id })

      if (!opened.ok || !opened.data.head) {
        setCopying(null)
        if (opened.ok || opened.code !== 'account-changed') {
          setCopyError(
            failureSentence({ lead: `${design.title} was not copied`, reason: opened.ok ? 'It has nothing saved yet.' : opened.message }),
          )
        }
        return
      }

      attempt = { key: crypto.randomUUID(), content: opened.data.head.content }
      copyAttempts.current.set(design.id, attempt)
    }

    const title = copyTitle({ title: design.title, garmentId: documentGarment({ document: attempt.content }) })
    const result = await createOwnedDesign({ request: { mutationKey: attempt.key, title, content: attempt.content } })
    setCopying(null)

    if (result.ok || result.code === 'quota_exceeded') {
      copyAttempts.current.delete(design.id)
    }

    if (!result.ok) {
      if (result.code === 'quota_exceeded') {
        // A create refused at the design limit: a friction signal for the 20-design cap.
        void track({ name: 'design_limit_reached', properties: { source: 'copy' } })
      }

      if (result.code !== 'account-changed') {
        setCopyError(
          result.code === 'quota_exceeded'
            ? result.message
            : `${failureSentence({ lead: `${design.title} was not copied`, reason: result.message })} Try again.`,
        )
      }
      return
    }

    void track({ name: 'design_created', properties: { garment: documentGarment({ document: attempt.content }), source: 'copy' } })
    const copy: DesignSummary = {
      id: result.data.designId,
      title,
      visibility: 'private',
      headSeq: result.data.seq,
      updatedAt: result.data.createdAt,
      createdAt: result.data.createdAt,
      template: { id: attempt.content.template.id, version: attempt.content.template.version },
    }
    setList((current) =>
      current.status === 'ready' && !current.designs.some((each) => each.id === copy.id)
        ? { status: 'ready', designs: [copy, ...current.designs] }
        : current,
    )
    setListNotice(`Copied as ${title}.`)
  }

  const shown =
    list.status === 'ready'
      ? visibleDesigns({ designs: list.designs, query, sort: view.sort, garment: view.garment, status: view.status })
      : []
  const garmentChoices = list.status === 'ready' ? garmentsInList({ designs: list.designs }) : []

  // A remembered garment that's no longer in the list still shows as chosen.
  if (view.garment !== 'all' && !garmentChoices.some((each) => each.id === view.garment)) {
    garmentChoices.push({ id: view.garment, label: getGarment({ garmentId: view.garment }).label })
  }

  const filtered = query.trim() !== '' || view.garment !== 'all' || view.status !== 'all'
  const limitNote = list.status === 'ready' ? designLimitNote({ count: list.designs.length }) : null

  // Create: choosing what to make, apart from the library of what's made.
  if (startNew) {
    return <NewDesign limitNote={limitNote?.full ? limitNote.text : null} />
  }

  return (
    <section className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-3 pt-5 pb-12 sm:gap-8 sm:px-6 sm:pt-10">
      <Backfill />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <p className="font-body text-xs font-medium tracking-[0.08em] text-flv-accent uppercase">My Studio</p>
          <h1 ref={designsHeading} tabIndex={-1} data-focus-target className="font-display text-4xl">
            Your designs
          </h1>
          <p className="font-body text-sm text-flv-muted">
            Private to you until you publish. Designs save to your account as you work.
          </p>
          {search.saved ? (
            <p role="status" className="font-body text-sm font-medium text-flv-ink">
              Saved. Only you can see it; publish it from its card when you're ready.
            </p>
          ) : null}
        </div>
        <Link to="/studio" search={{ new: true }} className={primaryButton}>
          Create a design
        </Link>
      </header>

      <p role="status" className="sr-only">
        {listNotice}
      </p>

      <p role="status" aria-live="polite" className="font-body text-sm text-flv-accent empty:-mt-8">
        {copyError}
      </p>

      {/* Not twice: a refused create already says it, in the same words. */}
      {limitNote && copyError !== limitNote.text ? (
        <p
          data-design-limit={limitNote.full ? 'full' : 'near'}
          className={cn('-mt-4 font-body text-sm', limitNote.full ? 'font-medium text-flv-ink' : 'text-flv-muted')}
        >
          {limitNote.text}
        </p>
      ) : null}

      {list.status === 'loading' ? (
        <CardSkeletons layout={view.layout} />
      ) : list.status === 'failed' ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="font-body text-sm text-flv-accent">
            {failureSentence({ lead: 'Your designs could not load', reason: list.message })}
          </p>
          <button type="button" className={primaryButton} onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : list.designs.length === 0 ? (
        <div className="flv-panel flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="font-display text-2xl text-flv-ink">No designs yet.</h2>
          <p className="max-w-md font-body text-sm text-flv-muted">
            Press Create a design and pick a garment. Designs save privately as you work, and you publish one when you
            want votes.
          </p>
        </div>
      ) : (
        <>
        {list.designs.length > 1 || filtered ? (
        <div role="search" aria-label="Find a design" className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-1">
            <label htmlFor="studio-search" className="font-body text-xs text-flv-muted">
              Search by name
            </label>
            <input
              id="studio-search"
              type="search"
              value={query}
              maxLength={80}
              onChange={(event) => setQuery(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-flv-line bg-white px-3 font-body text-base text-flv-ink sm:text-sm"
            />
          </div>
          {garmentChoices.length > 1 || view.garment !== 'all' ? (
            <div className="flex min-w-0 flex-[1_1_9rem] flex-col gap-1 sm:flex-none">
              <label htmlFor="studio-garment" className="font-body text-xs text-flv-muted">
                Clothing
              </label>
              <select
                id="studio-garment"
                value={view.garment}
                onChange={(event) => changeView({ garment: event.target.value })}
                className="min-h-11 rounded-lg border border-flv-line bg-white px-3 font-body text-base text-flv-ink sm:text-sm"
              >
                <option value="all">All clothing</option>
                {garmentChoices.map((each) => (
                  <option key={each.id} value={each.id}>
                    {each.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="flex min-w-0 flex-[1_1_9rem] flex-col gap-1 sm:flex-none">
            <label htmlFor="studio-sort" className="font-body text-xs text-flv-muted">
              Sort by
            </label>
            <select
              id="studio-sort"
              value={view.sort}
              onChange={(event) => changeView({ sort: event.target.value as StudioSort })}
              className="min-h-11 rounded-lg border border-flv-line bg-white px-3 font-body text-base text-flv-ink sm:text-sm"
            >
              {STUDIO_SORTS.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <div role="group" aria-label="Show" className="flex rounded-full border border-flv-line bg-white p-0.5">
              {STUDIO_STATUSES.map((each) => (
                <button
                  key={each.id}
                  type="button"
                  aria-pressed={view.status === each.id}
                  onClick={() => changeView({ status: each.id })}
                  className={cn('min-h-10 rounded-full px-4 font-body text-sm text-flv-muted hover:text-flv-ink', {
                    'bg-flv-ink text-white hover:text-white': view.status === each.id,
                  })}
                >
                  {each.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <p aria-live="polite" className="font-body text-xs text-flv-muted">
                {filtered
                  ? `${shown.length} of ${list.designs.length} designs`
                  : `${list.designs.length} ${list.designs.length === 1 ? 'design' : 'designs'}`}
              </p>
              <div role="group" aria-label="Layout" className="flex rounded-full border border-flv-line bg-white p-0.5">
                {(
                  [
                    { id: 'grid', label: 'Grid', Icon: LayoutGrid },
                    { id: 'list', label: 'List', Icon: List },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={view.layout === id}
                    aria-label={label}
                    title={label}
                    onClick={() => changeView({ layout: id })}
                    className={cn('grid size-10 place-items-center rounded-full text-flv-muted hover:text-flv-ink', {
                      'bg-flv-soft text-flv-ink': view.layout === id,
                    })}
                  >
                    <Icon aria-hidden className="size-4" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
        ) : null}
        {shown.length === 0 ? (
          (() => {
            const empty = emptyListMessage({
              query,
              garmentLabel: view.garment === 'all' ? null : getGarment({ garmentId: view.garment }).label,
              status: view.status,
            })

            return (
              <div className="flv-panel flex flex-col items-center gap-3 p-8 text-center font-body text-sm text-flv-muted">
                <p className="[overflow-wrap:anywhere]">{empty.text}</p>
                <button
                  type="button"
                  className="min-h-9 underline underline-offset-2 hover:text-flv-ink"
                  onClick={() => {
                    setQuery('')
                    changeView({ garment: 'all', status: 'all' })
                  }}
                >
                  {empty.clear}
                </button>
              </div>
            )
          })()
        ) : (
        <ul
          data-layout={view.layout}
          className={view.layout === 'list' ? 'flex flex-col gap-3' : 'grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4'}
        >
          {shown.map((design) => (
            <li key={design.id} className="min-w-0">
              <DesignCard
                layout={view.layout}
                design={design}
                standing={design.publicationSlug ? (standings.get(design.publicationSlug) ?? null) : null}
                onUnpublished={() => {
                  setListNotice(`Unpublished ${design.title}. Its public link has stopped working.`)
                  setList((current) =>
                    current.status === 'ready'
                      ? {
                          status: 'ready',
                          designs: current.designs.map((each) =>
                            each.id === design.id ? { ...each, visibility: 'private', publicationSlug: null } : each,
                          ),
                        }
                      : current,
                  )
                }}
                ownerId={ownerId ?? ''}
                duplicating={copying === design.id}
                onDuplicate={() => void duplicate(design)}
                onRenamed={(title) => {
                  setListNotice(`Renamed to ${title}.`)
                  setList((current) =>
                    current.status === 'ready'
                      ? {
                          status: 'ready',
                          designs: current.designs.map((each) =>
                            each.id === design.id ? { ...each, title } : each,
                          ),
                        }
                      : current,
                  )
                }}
                onDeleted={() => {
                  setListNotice(`Deleted ${design.title}.`)
                  setList((current) =>
                    current.status === 'ready'
                      ? { status: 'ready', designs: current.designs.filter((each) => each.id !== design.id) }
                      : current,
                  )
                  // The card and everything in it are gone.
                  designsHeading.current?.focus()
                }}
              />
            </li>
          ))}
        </ul>
        )}
        </>
      )}

      {/* Account settings, apart from the designs: names, profile, deletion. */}
      <section id="account" aria-labelledby="account-heading" className="mt-8 flex scroll-mt-24 flex-col gap-6 border-t-2 border-flv-ink pt-8">
        <div className="flex flex-col gap-1">
          <h2 id="account-heading" className="font-display text-3xl leading-none uppercase">
            Account
          </h2>
          <p className="font-body text-sm text-flv-muted">How you appear on designs you publish, and your account.</p>
          {accountEmail ? (
            <p className="font-body text-sm text-flv-muted">
              Signed in as <span className="text-flv-ink [overflow-wrap:anywhere]">{accountEmail}</span>
            </p>
          ) : null}
        </div>
        <PublicName />
        <PublicProfile />
        {/* The list shows at most 100, so a full list doesn't give a count. */}
        <DeleteAccount
          designCount={list.status === 'ready' && list.designs.length < 100 ? list.designs.length : null}
        />
      </section>
    </section>
  )
}

// It reaches the editor store, which My Studio doesn't need: loaded with the tiles, not with the page.
const loadDesignStart = () => import('../lib/design-start')
// A guest's start (`guest-start.ts`): loaded with the tiles too.
const loadGuestStart = () => import('../lib/guest-start')

/**
 * Create: the garments, and nothing else (client review, 17 Dec). A tap
 * opens the studio on a draft of that garment; the account gets a design on
 * its first real change (`design-start.ts`).
 */
function NewDesign({ limitNote, guest = false }: { limitNote: string | null; guest?: boolean }) {
  const navigate = useNavigate()
  // A guest's one design, kept on this device: offered back, and never replaced unasked.
  const [kept, setKept] = useState(false)
  const [replacing, setReplacing] = useState<GarmentId | null>(null)

  // Ready by the time a tile is tapped.
  useEffect(() => void loadDesignStart().catch(() => {}), [])

  useEffect(() => {
    if (!guest) {
      return
    }

    let gone = false
    void loadGuestStart()
      .then(({ guestDraftHasWork }) => guestDraftHasWork())
      .then((has) => {
        if (!gone) {
          setKept(has)
        }
      })
      .catch(() => {})

    return () => {
      gone = true
    }
  }, [guest])

  function start({ garmentId }: { garmentId: GarmentId }) {
    // A tile is a blank garment: a home-page sketch still waiting would otherwise open on it.
    clearLandingHandoff()

    if (guest) {
      void loadGuestStart().then(({ startGuestDesign }) => startGuestDesign({ garmentId, navigate }))
      return
    }

    void loadDesignStart().then(({ startDesignFromGarment }) => startDesignFromGarment({ garmentId, navigate }))
  }

  return (
    <section className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-3 pt-5 pb-12 sm:gap-6 sm:px-6 sm:pt-10">
      <h1 tabIndex={-1} data-focus-target className="font-display text-3xl sm:text-4xl">
        Pick a garment
      </h1>
      {/* Only at the 20-design cap, where a draft couldn't be saved. */}
      {limitNote ? (
        <p data-design-limit="full" className="font-body text-sm font-medium text-flv-ink">
          {limitNote}
        </p>
      ) : null}
      {kept ? (
        <div data-guest-draft className="flv-panel flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="font-body text-sm text-flv-ink">You have a design saved on this device.</p>
          <Link to="/create" search={{ step: 'design' }} className={primaryButton}>
            Continue your design
          </Link>
        </div>
      ) : null}
      <ul aria-label="Garments" className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5">
        {designableGarments().map((garment) => (
          <li key={garment.id} className="flex min-w-0">
            <button
              type="button"
              data-garment-tile={garment.id}
              onClick={() => (kept ? setReplacing(garment.id) : start({ garmentId: garment.id }))}
              className="flv-panel flex min-h-24 w-full flex-col items-start text-left transition-colors hover:border-flv-ink"
            >
              {/* The picture is the top of the card: no box inside a box inside the card (owner, 22 Dec). */}
              <span className="flex w-full justify-center overflow-hidden rounded-t-[inherit] border-b border-flv-line bg-[linear-gradient(180deg,#efefef,#e1e1e0)] text-neutral-800">
                <GarmentPicture garmentId={garment.id} size="lg" className="rounded-none" />
              </span>
              <span className="px-2.5 pt-2 font-display text-base text-flv-ink sm:px-3 sm:text-lg">{garment.label}</span>
              <span className="px-2.5 pb-2.5 font-body text-xs text-flv-muted sm:px-3">
                Prints on: {printAreas({ garmentId: garment.id })}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={replacing !== null}
        title="Start a new design?"
        confirmLabel="Start a new one"
        cancelLabel="Keep my design"
        onConfirm={() => {
          const garmentId = replacing
          setReplacing(null)

          if (garmentId) {
            start({ garmentId })
          }
        }}
        onCancel={() => setReplacing(null)}
      >
        <p>
          Without an account this device keeps one design, and a new one replaces it. Sign up from the studio (Save &amp; exit)
          to keep every design.
        </p>
      </ConfirmDialog>
    </section>
  )
}

/**
 * Grey cards in the shape of the real ones while the list loads, so the
 * page doesn't jump when they arrive. Screen readers hear one line instead.
 */
function CardSkeletons({ layout }: { layout: 'grid' | 'list' }) {
  const list = layout === 'list'

  return (
    <div data-testid="studio-skeletons">
      <p role="status" className="sr-only">
        Loading your designs…
      </p>
      <ul aria-hidden className={list ? 'flex flex-col gap-3' : 'grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4'}>
        {Array.from({ length: list ? 4 : 6 }, (_, index) => (
          <li key={index} className={cn('flv-panel flex min-w-0', list ? 'flex-row items-center gap-3 p-3 sm:p-4' : 'flex-col overflow-hidden')}>
            <div className={cn('aspect-[4/3] animate-pulse bg-flv-soft', list ? 'w-24 shrink-0 rounded-xl sm:w-32' : 'w-full')} />
            <div className={cn('flex min-w-0 flex-1 flex-col gap-3', { 'p-3': !list })}>
              <div className="h-5 w-2/3 animate-pulse rounded bg-flv-soft" />
              <div className="flex gap-2">
                <div className="h-11 w-16 animate-pulse rounded-full bg-flv-soft" />
                <div className="h-11 w-24 animate-pulse rounded-full bg-flv-soft" />
              </div>
              <div className="h-3 w-1/2 animate-pulse rounded bg-flv-soft" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
