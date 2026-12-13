import { FIRST_CREATE_STEP } from '../lib/studio-mode'
import { Link, createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { RequireSession } from '../components/auth/RequireSession'
import { cn } from '../lib/cn'
import { getBoard } from '../lib/flp-api/public-read'
import { standingsFromBoard } from '../lib/studio-standing'
import { DeleteAccount } from '../components/studio/DeleteAccount'
import { DesignCard, type Standing } from '../components/studio/DesignCard'
import { thumbnailBackfill, whenIdle } from '../lib/thumbnail-backfill'
import { backfillDocument } from '../lib/design-thumbnail'
import { uploadDraftThumbnail } from '../lib/flp-api/thumbnail-client'
import { ImportPreview } from '../components/studio/ImportPreview'
import { PublicName } from '../components/studio/PublicName'
import { PublicProfile } from '../components/studio/PublicProfile'
import { useSessionStore, waitForSession } from '../lib/auth/session-store'
import { authConfigured, getSupabaseClient } from '../lib/auth/supabase-client'
import { createEmptyCanonicalDocument } from '../lib/canonical-document'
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
  untitledTitle,
  visibleDesigns,
  writeStudioView,
} from '../lib/my-studio-list'
import { failureSentence } from '../lib/flp-api/plain-messages'
import { clearLandingHandoff, consumeLandingHandoff, peekLandingHandoff } from '../lib/landing-handoff'
import type { CanonicalDocument } from '../lib/canonical-document'
import type { PendingAsset } from '../lib/legacy-import'
import { uploadPendingAssets } from '../lib/legacy-assets'
import { initialStudioDocument } from '../lib/studio-create'
import { EXAMPLE_DESIGN_TITLE, createExampleDocument } from '../lib/example-design'
import { getGarment, listRailGarments, printAreas } from '../lib/garments'
import { resolveTemplate, templateForGarment } from '../lib/template-manifest'
import { track } from '../lib/assumption-events'
import { PLANNED_GARMENTS, groupByCategory, inPickerOrder } from '../lib/landing-demo'
import { FLV_COPY } from '../lib/flv-copy'
import { buttonClass } from '../components/ui/Button'
import { ComingSoonBadge } from '../components/ui/ComingSoonBadge'
import { GarmentPicture, PlannedGlyph } from '../components/ui/GarmentGlyph'

import type { CanonicalPattern } from '../lib/pattern/pattern-document'

// Start from a sketch (the AI suggestion) loads only with `VITE_AI_ASSIST`; the literal env read drops its chunk otherwise.
const StartFromSketch = import.meta.env.VITE_AI_ASSIST === 'true' ? lazy(() => import('../components/pattern/StartFromSketch')) : null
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
// "Draw a garment" (beta) is off unless VITE_FLP_SKETCH=true; the flag is read inline so the build drops the chunk when it's off.
const DrawGarment = import.meta.env.VITE_FLP_SKETCH === 'true' ? lazy(() => import('../components/sketch/DrawGarment')) : null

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

    if (session.status !== 'signed-in') {
      throw redirect({ to: '/sign-in', search: { returnTo: location.href } })
    }
  },
  component: GuardedStudio,
})

function isOn(value: unknown) {
  return value === true || value === 'true' || value === 1 || value === '1'
}

// Only templates this app can open are offered (F07 #142).
const TEE = resolveTemplate(createEmptyCanonicalDocument().template)

/** "a coat", "an overall dress", "a pair of trousers". */
function withArticle({ noun }: { noun: string }) {
  if (/(trousers|shorts)$/.test(noun)) {
    return `a pair of ${noun}`
  }

  return `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`
}

type CreateSource = 'new' | 'landing' | 'sketch' | 'example' | 'copy'

/**
 * A design made from My Studio or Create, with the garment it starts on and
 * how it was made (docs/analytics.md): the Create picker is page state, not
 * a store action, so `garment_picked` never sees it.
 */
function trackCreated({ garment, source }: { garment: string; source: CreateSource }) {
  void track({ name: 'design_created', properties: { garment, source } })
}

/** A create refused at the design limit: a friction signal for the 20-design cap. */
function trackLimit({ source }: { source: CreateSource }) {
  void track({ name: 'design_limit_reached', properties: { source } })
}

/** Garments a new design can start from: every one with a template, in the picker's order. */
function designableGarments() {
  return inPickerOrder({ garments: listRailGarments().filter((garment) => templateForGarment({ garmentId: garment.id })) })
}

/** The radio an arrow key, Home or End moves to, or null for any other key. */
function nextRadio({ ids, current, key }: { ids: string[]; current: string; key: string }) {
  const at = Math.max(0, ids.indexOf(current))
  const step: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

  if (key === 'Home') {
    return ids[0] ?? null
  }

  if (key === 'End') {
    return ids.at(-1) ?? null
  }

  return key in step ? (ids[(at + step[key]! + ids.length) % ids.length] ?? null) : null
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
  const navigate = useNavigate()
  const search = Route.useSearch()
  const startNew = search.new === true
  const accountEpoch = useSessionStore((state) => state.accountEpoch)
  const ownerId = useSessionStore((state) => state.account?.userId ?? null)
  const accountEmail = useSessionStore((state) => state.account?.email ?? null)
  const [list, setList] = useState<ListState>({ status: 'loading' })
  const [creating, setCreating] = useState(false)
  // Every garment with a template can be designed; the tee stays the default.
  const [newGarment, setNewGarment] = useState<string>('tee')
  const newTemplate = templateForGarment({ garmentId: newGarment })
  const [createError, setCreateError] = useState<string | null>(null)
  const [listNotice, setListNotice] = useState('')
  const designsHeading = useRef<HTMLHeadingElement | null>(null)
  const [landing, setLanding] = useState(() => peekLandingHandoff())
  // A landing design is shown before and after conversion, then created
  // only when the person chooses (F06 #141).
  const conversion = useMemo(() => (landing ? initialStudioDocument({ handoff: landing }) : null), [landing])
  const [previewing, setPreviewing] = useState(false)
  // After a failed image upload: what is uploaded so far, what is left, and
  // the design without the failed images, if the person chooses that.
  const [uploadState, setUploadState] = useState<{
    partial: CanonicalDocument
    failed: Array<PendingAsset & { reason: string }>
    withoutFailed: CanonicalDocument
  } | null>(null)
  // One key per create attempt, reused on retry so it never duplicates.
  const createKey = useRef<string | null>(null)
  // The same for the example and for each copy: a retry after a lost
  // response returns the design already made. The server checks the content
  // with the key, so the content is kept with it.
  const exampleAttempt = useRef<{ key: string; content: CanonicalDocument } | null>(null)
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

  async function create({
    fromLanding = false,
    withoutFailed = false,
  }: { fromLanding?: boolean; withoutFailed?: boolean } = {}) {
    if (!TEE.ok) {
      return
    }

    createKey.current ??= crypto.randomUUID()
    setCreating(true)
    setCreateError(null)

    let document =
      fromLanding && conversion?.fromLanding
        ? conversion.document
        : newGarment !== 'tee' && newTemplate
          ? createEmptyCanonicalDocument({ templateId: newTemplate.id })
          : initialStudioDocument({ handoff: null }).document

    // Inline images from the landing design become real uploads first; the
    // server refuses a design that points at an image it never received.
    // A failure stops here so the person decides; a retry uploads only what
    // failed.
    if (fromLanding && withoutFailed && uploadState) {
      document = uploadState.withoutFailed
    } else if (fromLanding && conversion && conversion.pendingAssets.length > 0) {
      const uploads = await uploadPendingAssets({
        document: uploadState?.partial ?? document,
        pendingAssets: uploadState?.failed ?? conversion.pendingAssets,
      })

      if (uploads.failed.length > 0) {
        setUploadState({
          partial: uploads.partial,
          failed: uploads.failed,
          withoutFailed: uploads.document,
        })
        setCreating(false)
        return
      }

      document = uploads.document
    }

    const result = await createOwnedDesign({
      request: {
        mutationKey: createKey.current,
        title: fromLanding ? 'My first tee' : untitledTitle({ garmentId: newGarment }),
        content: document,
      },
    })

    setCreating(false)

    if (!result.ok) {
      if (result.code === 'quota_exceeded') {
        // Retrying cannot help; the message says what to delete.
        createKey.current = null
        setCreateError(result.message)
        trackLimit({ source: fromLanding ? 'landing' : 'new' })
      } else if (result.code !== 'account-changed') {
        setCreateError(
          `${failureSentence({ lead: 'Your design was not created', reason: result.message })} Nothing was saved to the cloud; try again.`,
        )
      }
      return
    }

    createKey.current = null
    trackCreated({ garment: documentGarment({ document }), source: fromLanding ? 'landing' : 'new' })

    if (landing) {
      consumeLandingHandoff()
    }

    // A design brought from the landing already has its garment and colour.
    const step = landing ? 'design' : FIRST_CREATE_STEP
    void navigate({ to: '/create', search: { cloud: result.data.designId, step } })
  }

  /**
   * A new design on the garment "Start from a sketch" picked, already in
   * Pattern mode with its pattern, opened on the step with the pattern
   * editor. False when it wasn't created; `createError` says why.
   */
  async function createFromSketch({ garmentId, pattern }: { garmentId: string; pattern: CanonicalPattern }) {
    const template = templateForGarment({ garmentId })

    if (!TEE.ok || !template) {
      return false
    }

    setCreating(true)
    setCreateError(null)
    const base = garmentId === 'tee' ? initialStudioDocument({ handoff: null }).document : createEmptyCanonicalDocument({ templateId: template.id })
    const result = await createOwnedDesign({
      request: { mutationKey: crypto.randomUUID(), title: untitledTitle({ garmentId }), content: { ...base, pattern } },
    })
    setCreating(false)

    if (!result.ok) {
      if (result.code === 'quota_exceeded') {
        trackLimit({ source: 'sketch' })
      }

      if (result.code !== 'account-changed') {
        setCreateError(
          result.code === 'quota_exceeded' ? result.message : failureSentence({ lead: 'Your design was not created', reason: result.message }),
        )
      }
      return false
    }

    trackCreated({ garment: garmentId, source: 'sketch' })
    void navigate({ to: '/create', search: { cloud: result.data.designId, step: 'select' } })
    return true
  }

  /** A private copy of the example, the person's own to change. */
  async function openExample() {
    setCreating(true)
    setCreateError(null)
    exampleAttempt.current ??= { key: crypto.randomUUID(), content: createExampleDocument() }
    const exampleContent = exampleAttempt.current.content
    const result = await createOwnedDesign({
      request: {
        mutationKey: exampleAttempt.current.key,
        title: EXAMPLE_DESIGN_TITLE,
        content: exampleAttempt.current.content,
      },
    })
    setCreating(false)

    // Done, or a refusal a retry cannot change: the next open is a new copy.
    if (result.ok || result.code === 'quota_exceeded') {
      exampleAttempt.current = null
    }

    if (!result.ok && result.code === 'quota_exceeded') {
      trackLimit({ source: 'example' })
    }

    if (result.ok) {
      trackCreated({ garment: documentGarment({ document: exampleContent }), source: 'example' })
      void navigate({ to: '/create', search: { cloud: result.data.designId, step: 'design' } })
    } else if (result.code !== 'account-changed') {
      setCreateError(result.code === 'quota_exceeded' ? result.message : failureSentence({ lead: 'The example could not open', reason: result.message }))
    }
  }

  /** A private copy of one design's latest version, added to the list. */
  async function duplicate(design: DesignSummary) {
    setCopying(design.id)
    setCreateError(null)
    let attempt = copyAttempts.current.get(design.id)

    if (!attempt) {
      const opened = await getOwnedDesign({ designId: design.id })

      if (!opened.ok || !opened.data.head) {
        setCopying(null)
        if (opened.ok || opened.code !== 'account-changed') {
          setCreateError(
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
        trackLimit({ source: 'copy' })
      }

      if (result.code !== 'account-changed') {
        setCreateError(
          result.code === 'quota_exceeded'
            ? result.message
            : `${failureSentence({ lead: `${design.title} was not copied`, reason: result.message })} Try again.`,
        )
      }
      return
    }

    trackCreated({ garment: documentGarment({ document: attempt.content }), source: 'copy' })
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

  /** The landing sketch is set aside: the usual garment choice comes back. */
  function startFresh() {
    clearLandingHandoff()
    setLanding(null)
    setPreviewing(false)
    setUploadState(null)
  }

  const startFreshButton = (
    <button
      type="button"
      className="min-h-9 font-body text-sm text-flv-muted underline underline-offset-2 hover:text-flv-ink disabled:opacity-50"
      disabled={creating}
      onClick={startFresh}
    >
      Start fresh instead
    </button>
  )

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
    return (
      <section className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-12">
        <header className="flex flex-col gap-2">
          <p className="font-body text-xs font-medium tracking-[0.08em] text-flv-accent uppercase">Create</p>
          <h1 tabIndex={-1} data-focus-target className="font-display text-4xl">
            Start a new design
          </h1>
          <p className="font-body text-sm text-flv-muted">
            Pick a garment. Your design saves privately to My Studio as you work, and you choose later whether to
            publish it.
          </p>
        </header>

        {conversion?.fromLanding ? (
          <div className="flv-panel flex flex-col items-start gap-3 p-4">
            <p className="font-body text-sm text-flv-ink">You started a sketch on the home page. Carry it on?</p>
            <button type="button" className={primaryButton} disabled={creating || !TEE.ok} onClick={() => setPreviewing(true)}>
              {creating ? 'Creating…' : 'Create from your home-page sketch'}
            </button>
            {startFreshButton}
          </div>
        ) : (
          <div
            role="radiogroup"
            aria-label="Garment"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
            onKeyDown={(event) => {
              // One tab stop; arrows move the choice, as radio buttons do.
              const ids = designableGarments().map((garment) => garment.id)
              const next = nextRadio({ ids, current: newGarment, key: event.key })

              if (next) {
                event.preventDefault()
                setNewGarment(next)
                event.currentTarget.querySelector<HTMLElement>(`[data-garment="${next}"]`)?.focus()
              }
            }}
          >
            {designableGarments().map((garment) => (
              <button
                key={garment.id}
                type="button"
                role="radio"
                data-garment={garment.id}
                aria-checked={newGarment === garment.id}
                tabIndex={newGarment === garment.id ? 0 : -1}
                aria-label={garment.label}
                aria-describedby={`garment-prints-${garment.id}`}
                onClick={() => setNewGarment(garment.id)}
                className={cn('flv-panel flex min-h-24 flex-col items-start justify-between gap-2 p-4 text-left transition-colors hover:border-flv-ink', {
                  'border-flv-accent ring-2 ring-flv-accent hover:border-flv-accent': newGarment === garment.id,
                })}
              >
                <span
                  className={cn('flex w-full justify-center rounded-xl bg-flv-soft py-3', {
                    'text-flv-accent': newGarment === garment.id,
                    'text-flv-ink': newGarment !== garment.id,
                  })}
                >
                  <GarmentPicture garmentId={garment.id} />
                </span>
                <span className="font-display text-lg text-flv-ink">{garment.label}</span>
                <span id={`garment-prints-${garment.id}`} className="font-body text-xs text-flv-muted">
                  Prints on: {printAreas({ garmentId: garment.id })}
                </span>
              </button>
            ))}
            {/* Planned pieces: shown so nobody wonders where they are, never pickable. */}
            {PLANNED_GARMENTS.map((piece) => (
              <button
                key={piece.id}
                type="button"
                role="radio"
                aria-checked="false"
                tabIndex={-1}
                disabled
                aria-label={`${piece.label}, coming soon`}
                data-planned-garment={piece.id}
                className="flv-panel flex min-h-24 flex-col items-start justify-between gap-2 border-dashed p-4 text-left"
              >
                <span className="flex w-full justify-center rounded-xl bg-flv-paper py-3 text-flv-line">
                  <PlannedGlyph id={piece.id} />
                </span>
                <span className="font-display text-lg text-flv-muted">{piece.label}</span>
                <ComingSoonBadge />
              </button>
            ))}
          </div>
        )}

        {previewing && landing && conversion?.fromLanding ? (
          <ImportPreview
            before={landing.document}
            after={conversion.document}
            notes={conversion.notes}
            imageCount={conversion.pendingAssets.length}
            uploadFailures={uploadState?.failed.map((each) => each.reason) ?? []}
            busy={creating}
            onCreate={() => void create({ fromLanding: true })}
            onCreateWithoutFailed={() => void create({ fromLanding: true, withoutFailed: true })}
            onStartEmpty={() => void create()}
          />
        ) : null}

        <div className="flex flex-wrap items-center gap-4">
          {conversion?.fromLanding ? null : (
            <button type="button" className={primaryButton} disabled={creating || !newTemplate} onClick={() => void create()}>
              {creating
                ? 'Creating…'
                : newGarment === 'tee'
                  ? 'Create a T-shirt'
                  : `Create ${withArticle({ noun: getGarment({ garmentId: newGarment }).label.toLowerCase() })}`}
            </button>
          )}
          <button
            type="button"
            className="min-h-9 font-body text-sm text-flv-muted underline underline-offset-2 hover:text-flv-ink disabled:opacity-50"
            disabled={creating || !TEE.ok}
            onClick={() => void openExample()}
          >
            Start from an example
          </button>
          {StartFromSketch ? (
            <Suspense fallback={null}>
              <StartFromSketch disabled={creating || !TEE.ok} onStart={createFromSketch} />
            </Suspense>
          ) : null}
          {DrawGarment ? <Suspense fallback={null}><DrawGarment disabled={creating || !TEE.ok} /></Suspense> : null}
        </div>

        <p role="status" aria-live="polite" className="font-body text-sm text-flv-accent empty:-mt-8">
          {createError}
        </p>

        {limitNote?.full && createError !== limitNote.text ? (
          <p data-design-limit="full" className="-mt-4 font-body text-sm font-medium text-flv-ink">
            {limitNote.text}
          </p>
        ) : null}

        <p className="font-body text-sm text-flv-muted">
          Want to keep working on something?{' '}
          <Link to="/studio" className="text-flv-ink underline underline-offset-2">
            Open a saved design in My Studio
          </Link>
        </p>
      </section>
    )
  }

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-12">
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
        <div className="flex w-full flex-col items-start gap-2 sm:w-auto sm:items-end">
          {/* One row: what to make, and the button that makes it (audit, 11 Dec: they were a ragged stack). */}
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {conversion?.fromLanding ? null : (
            <label className="flex items-center gap-2 font-body text-sm text-flv-muted">
              Garment
              <select
                value={newGarment}
                onChange={(event) => setNewGarment(event.target.value)}
                className="min-h-11 rounded-full border border-flv-line bg-flv-paper px-3 text-flv-ink"
              >
                {/* Under their categories, as the Create picker shows them (2 Dec audit). */}
                {groupByCategory({ garments: designableGarments() }).map(({ category, garments }) => (
                  <optgroup key={category.id} label={FLV_COPY[category.labelKey]}>
                    {garments.map((garment) => (
                      <option key={garment.id} value={garment.id}>
                        {garment.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className={primaryButton}
            disabled={creating || (conversion?.fromLanding ? !TEE.ok : !newTemplate)}
            onClick={() => (conversion?.fromLanding ? setPreviewing(true) : void create())}
          >
            {creating
              ? 'Creating…'
              : conversion?.fromLanding
                ? 'Create from your home-page sketch'
                : newGarment === 'tee'
                  ? 'Create a T-shirt'
                  : `Create ${withArticle({ noun: getGarment({ garmentId: newGarment }).label.toLowerCase() })}`}
          </button>
          </div>
          {conversion?.fromLanding ? startFreshButton : null}
          {/* The other ways to start, side by side. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:justify-end">
          <button
            type="button"
            className="min-h-9 pointer-coarse:min-h-11 font-body text-sm text-flv-muted underline underline-offset-2 hover:text-flv-ink disabled:opacity-50"
            disabled={creating || !TEE.ok}
            onClick={() => void openExample()}
          >
            Start from an example
          </button>
          {StartFromSketch ? (
            <Suspense fallback={null}>
              <StartFromSketch disabled={creating || !TEE.ok} onStart={createFromSketch} />
            </Suspense>
          ) : null}
          {DrawGarment ? <Suspense fallback={null}><DrawGarment disabled={creating || !TEE.ok} /></Suspense> : null}
          </div>
          {newTemplate ? (
            <p className="font-body text-xs text-flv-muted">Prints on: {printAreas({ garmentId: newGarment })}</p>
          ) : null}
        </div>
      </header>

      {previewing && landing && conversion?.fromLanding ? (
        <ImportPreview
          before={landing.document}
          after={conversion.document}
          notes={conversion.notes}
          imageCount={conversion.pendingAssets.length}
          uploadFailures={uploadState?.failed.map((each) => each.reason) ?? []}
          busy={creating}
          onCreate={() => void create({ fromLanding: true })}
          onCreateWithoutFailed={() => void create({ fromLanding: true, withoutFailed: true })}
          onStartEmpty={() => void create()}
        />
      ) : null}

      <p role="status" className="sr-only">
        {listNotice}
      </p>

      <p role="status" aria-live="polite" className="font-body text-sm text-flv-accent empty:-mt-8">
        {createError}
      </p>

      {/* Not twice: a refused create already says it, in the same words. */}
      {limitNote && createError !== limitNote.text ? (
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
            {newGarment === 'tee' ? 'Create a T-shirt' : `Create ${withArticle({ noun: getGarment({ garmentId: newGarment }).label.toLowerCase() })}`}{' '}
            to start, or open a finished example to see what you can do. Designs save privately as you work, and you
            publish one when you want votes.
          </p>
          <button
            type="button"
            className={primaryButton}
            disabled={creating || (conversion?.fromLanding ? !TEE.ok : !newTemplate)}
            onClick={() => (conversion?.fromLanding ? setPreviewing(true) : void create())}
          >
            {creating
              ? 'Creating…'
              : newGarment === 'tee'
                ? 'Create your first T-shirt'
                : `Create your first ${getGarment({ garmentId: newGarment }).label.toLowerCase()}`}
          </button>
          <button
            type="button"
            className="min-h-11 font-body text-sm text-flv-muted underline underline-offset-2 hover:text-flv-ink disabled:opacity-50"
            disabled={creating || !TEE.ok}
            onClick={() => void openExample()}
          >
            Open the example design
          </button>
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
          className={view.layout === 'list' ? 'flex flex-col gap-3' : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'}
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
      <ul aria-hidden className={list ? 'flex flex-col gap-3' : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'}>
        {Array.from({ length: list ? 4 : 6 }, (_, index) => (
          <li key={index} className={cn('flv-panel flex min-w-0 gap-3 p-4', list ? 'flex-row items-center' : 'flex-col')}>
            <div className={cn('aspect-[4/3] animate-pulse rounded-xl bg-flv-soft', list ? 'w-24 shrink-0 sm:w-32' : 'w-full')} />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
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
