import { Link } from '@tanstack/react-router'
import { Copy, EyeOff, Globe, Link2, Lock, MoreHorizontal, Pencil, Shirt, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { cn } from '../../lib/cn'
import { clearRecovery, indexedDbRecoveryStorage } from '../../lib/cloud-recovery'
import { type DesignThumbnail, designThumbnail, keptThumbnail, thumbnailKey } from '../../lib/design-thumbnail'
import { onDraftThumbnailStored } from '../../lib/flp-api/thumbnail-client'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { LayerRowMenu } from '../editor/LayerRowMenu'
import { type DesignSummary, deleteDesign, unpublishDesign, updateDesign } from '../../lib/flp-api/client'
import { VoteTally } from '../share/VoteTally'
import { buttonClass } from '../ui/Button'
import { STUDIO_BACKDROP_CLASS } from '../../lib/presentation-backdrop'
import { failureSentence } from '../../lib/flp-api/plain-messages'
import { UNRANKED_RULE } from '../../lib/flp-api/votes'
import { type Standing, standingLine } from '../../lib/studio-standing'

/**
 * One owned design in My Studio: open, rename in place, duplicate, or delete
 * after a confirmation that names it (A06 #150, A07 #151, P3).
 */

export type { Standing }

const smallButton =
  'inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-full border border-flv-line bg-white px-3 font-body text-xs font-medium hover:border-flv-ink disabled:opacity-50'

export function DesignCard({
  design,
  ownerId,
  onRenamed,
  onDeleted,
  onDuplicate,
  duplicating = false,
  standing = null,
  onUnpublished,
  layout = 'grid',
}: {
  design: DesignSummary
  /** A card in the grid, or a row in the list: picture beside the rest. */
  layout?: 'grid' | 'list'
  /** Its place on the public board while published: why vote otherwise? */
  standing?: Standing | null
  /** Taken off the board from the card; the list shows it private again. */
  onUnpublished?: () => void
  ownerId: string
  onRenamed: (title: string) => void
  onDeleted: () => void
  onDuplicate: () => void
  /** A copy of this design is being made. */
  duplicating?: boolean
}) {
  const [mode, setMode] = useState<'view' | 'rename' | 'confirm-delete'>('view')
  const [title, setTitle] = useState(design.title)
  const [busy, setBusy] = useState(false)
  const [confirmUnpublish, setConfirmUnpublish] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const moreButton = useRef<HTMLButtonElement>(null)
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null)
  const previousMode = useRef(mode)
  const place = standingLine({ visibility: design.visibility, standing: standing ?? undefined })

  useEffect(() => {
    // The buttons come back with view mode: focus goes back to the menu's button.
    if (mode === 'view' && previousMode.current !== 'view') {
      moreButton.current?.focus()
    }

    previousMode.current = mode
  }, [mode])

  async function rename() {
    const next = title.trim()

    if (!next || next === design.title) {
      setMode('view')
      setTitle(design.title)
      return
    }

    setBusy(true)
    setError(null)
    const result = await updateDesign({ designId: design.id, request: { title: next } })
    setBusy(false)

    if (result.ok) {
      onRenamed(result.data.title)
      setMode('view')
    } else if (result.code !== 'account-changed') {
      setError(failureSentence({ lead: 'Not renamed', reason: result.message }))
    }
  }

  async function remove() {
    setBusy(true)
    setError(null)
    const result = await deleteDesign({ designId: design.id })
    setBusy(false)

    if (result.ok) {
      // Local recovery for a deleted design would only offer a dead end.
      void clearRecovery({ storage: indexedDbRecoveryStorage, ownerId, designId: design.id })
      // Closed now, not on the next render: the open dialog makes the page
      // inert, and the list moves focus as soon as it hears.
      flushSync(() => setMode('view'))
      onDeleted()
    } else if (result.code !== 'account-changed') {
      setMode('view')
      setError(failureSentence({ lead: 'Not deleted', reason: result.message }))
    }
  }

  async function unpublish() {
    setBusy(true)
    setError(null)
    const result = await unpublishDesign({ designId: design.id })
    setBusy(false)

    setConfirmUnpublish(false)

    if (result.ok) {
      onUnpublished?.()
    } else if (result.code !== 'account-changed') {
      setError(failureSentence({ lead: 'Still published', reason: result.message }))
    }
  }

  return (
    <div
      data-layout={layout}
      // Grid: the picture is the top of the card, to its edges (owner, 22 Dec: no card inside a card).
      className={`flv-panel flex min-h-20 min-w-0 ${layout === 'list' ? 'flex-row items-start gap-3 p-3 sm:p-4' : 'flex-col'}`}
    >
      {/* The picture opens the design too; the Edit button is its named twin. */}
      <Link
        to="/create"
        search={{ cloud: design.id, step: 'design' }}
        tabIndex={-1}
        aria-hidden
        className={layout === 'list' ? 'w-24 shrink-0 sm:w-32' : 'overflow-hidden rounded-t-[inherit] border-b border-flv-line'}
      >
        <CardThumbnail design={design} flush={layout !== 'list'} />
      </Link>
      <div className={`flex min-w-0 flex-1 flex-col gap-3 ${layout === 'list' ? '' : 'p-3'}`}>
      {mode === 'rename' ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void rename()
          }}
        >
          <label className="sr-only" htmlFor={`title-${design.id}`}>
            Design name
          </label>
          <input
            id={`title-${design.id}`}
            className="min-h-9 min-w-0 flex-1 rounded-lg border border-flv-line bg-white px-2 font-display text-lg"
            value={title}
            maxLength={80}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setTitle(design.title)
                setMode('view')
              }
            }}
          />
          <button type="submit" className={smallButton} disabled={busy || !title.trim()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            className={smallButton}
            onClick={() => {
              setTitle(design.title)
              setMode('view')
            }}
          >
            Cancel
          </button>
        </form>
      ) : (
        <Link
          id={`card-title-${design.id}`}
          to="/create"
          search={{ cloud: design.id, step: 'design' }}
          className="font-display text-lg [overflow-wrap:anywhere] hover:text-flv-accent"
        >
          {design.title}
        </Link>
      )}

      {mode === 'view' ? (
        // Editing and publishing are the card's main jobs, so they're buttons, not a title link to discover.
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/create"
            search={{ cloud: design.id, step: 'design' }}
            aria-describedby={`card-title-${design.id}`}
            className={buttonClass()}
          >
            Edit
          </Link>
          {design.visibility !== 'private' ? (
            <>
              {/* Where its votes come from: the public page, to check or share (MVP pass, 8 Dec). */}
              {design.publicationSlug ? (
                <Link
                  to="/s/$slug"
                  params={{ slug: design.publicationSlug }}
                  aria-describedby={`card-title-${design.id}`}
                  className={buttonClass({ variant: 'secondary' })}
                >
                  View page
                </Link>
              ) : null}
            </>
          ) : (
            <Link
              to="/create"
              search={{ cloud: design.id, step: 'share' }}
              aria-describedby={`card-title-${design.id}`}
              className={buttonClass({ variant: 'secondary' })}
            >
              Publish…
            </Link>
          )}
          {/*
            Everything else under one button (audit, 11 Dec): a card had up to
            six buttons in two rows, so a library read as a wall of "Rename
            Duplicate Delete" and published cards stood taller than drafts.
          */}
          <button
            ref={moreButton}
            type="button"
            className={`${buttonClass({ variant: 'quiet' })} ml-auto min-w-11 justify-center px-2`}
            aria-label={`More actions for ${design.title}`}
            aria-expanded={menuAnchor !== null}
            aria-controls={menuAnchor ? `card-menu-${design.id}` : undefined}
            disabled={busy || duplicating}
            onClick={(event) => {
              const anchor = event.currentTarget
              setMenuAnchor((open) => (open ? null : anchor))
            }}
          >
            {duplicating ? <span className="font-body text-xs">Copying…</span> : <MoreHorizontal aria-hidden className="size-5" />}
          </button>
          {menuAnchor ? (
            <LayerRowMenu
              id={`card-menu-${design.id}`}
              label={`Actions for ${design.title}`}
              anchor={menuAnchor}
              onClose={({ refocus }) => {
                setMenuAnchor(null)

                if (refocus) {
                  moreButton.current?.focus()
                }
              }}
              items={[
                {
                  label: `Rename ${design.title}`,
                  text: 'Rename',
                  icon: Pencil,
                  onSelect: () => {
                    setMenuAnchor(null)
                    setMode('rename')
                  },
                },
                {
                  label: `Duplicate ${design.title}`,
                  text: 'Duplicate',
                  icon: Copy,
                  onSelect: () => {
                    setMenuAnchor(null)
                    onDuplicate()
                  },
                },
                ...(design.visibility !== 'private'
                  ? [
                      {
                        label: `Unpublish ${design.title}`,
                        text: 'Unpublish',
                        icon: EyeOff,
                        onSelect: () => {
                          setMenuAnchor(null)
                          setConfirmUnpublish(true)
                        },
                      },
                    ]
                  : []),
                {
                  label: `Delete ${design.title}`,
                  text: 'Delete',
                  icon: Trash2,
                  danger: true,
                  onSelect: () => {
                    setMenuAnchor(null)
                    setMode('confirm-delete')
                  },
                },
              ]}
            />
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Private / Link only / Published as a chip (client mockup, 11 Dec), then when it was edited. */}
        <span className="flex flex-wrap items-center gap-2 font-body text-xs text-flv-muted">
          <span
            data-testid="design-visibility"
            className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium', {
              'border-flv-accent/30 bg-flv-soft text-flv-ink': design.visibility === 'published',
              'border-flv-line bg-white text-flv-ink': design.visibility !== 'published',
            })}
          >
            {design.visibility === 'published' ? (
              <Globe aria-hidden className="size-3.5 text-flv-accent" />
            ) : design.visibility === 'unlisted' ? (
              <Link2 aria-hidden className="size-3.5 text-flv-accent" />
            ) : (
              <Lock aria-hidden className="size-3.5" />
            )}
            {design.visibility === 'published' ? 'Published' : design.visibility === 'unlisted' ? 'Link only' : 'Private'}
          </span>
          <span>
            <span className="sr-only">· </span>
            edited {new Date(design.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
          </span>
        </span>
        {place && standing ? (
          <span className="flex flex-col gap-0.5 font-body text-xs">
            {/* Neutral, in words: "=5 on the board" in red read as an error (beta audit, 10 Dec). */}
            <span className="flex flex-wrap items-baseline gap-x-1 font-medium text-flv-ink" data-testid="studio-standing">
              <span>
                <span title={standing.rank === null ? UNRANKED_RULE : 'Its place in Ranking'}>{place}</span> ·
              </span>
              <VoteTally count={standing.votes} pending={standing.pending} />
            </span>
          </span>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="font-body text-xs text-flv-accent">
          {error}
        </p>
      ) : null}
      </div>

      <ConfirmDialog
        open={confirmUnpublish}
        title={`Unpublish “${design.title}”?`}
        confirmLabel="Yes, unpublish"
        busyLabel="Unpublishing…"
        cancelLabel="Keep it published"
        busy={busy}
        onConfirm={() => void unpublish()}
        onCancel={() => setConfirmUnpublish(false)}
      >
        <p>
          {design.visibility === 'unlisted'
            ? 'Its link stops working straight away. The design stays in My Studio.'
            : 'Its public link stops working straight away and it leaves Vote and Ranking. Its votes are kept if you publish it again. The design stays in My Studio.'}
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={mode === 'confirm-delete'}
        title={`Delete “${design.title}”?`}
        confirmLabel="Delete design"
        busyLabel="Deleting…"
        cancelLabel="Keep it"
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setMode('view')}
      >
        <p>
          This deletes the design and all of its history. It cannot be undone.
          {design.visibility !== 'private' ? ' Its link stops working straight away.' : ''}
        </p>
      </ConfirmDialog>
    </div>
  )
}

/**
 * The design's picture, loaded once the card is near the screen so a long
 * list does not open every design at once. Until a picture has loaded, the
 * card shows a soft pulsing placeholder rather than an empty box (the gown
 * card, beta audit 6 Dec), and a newer one replaces the last only once it
 * has loaded too. A flat still is replaced by a 3D one as soon as My Studio
 * has drawn it (`thumbnail-backfill.ts`).
 */
function CardThumbnail({ design, flush = false }: { design: DesignSummary; flush?: boolean }) {
  const frame = useRef<HTMLDivElement>(null)
  const key = thumbnailKey({ design })
  const [loaded, setLoaded] = useState<{ key: string; thumbnail: DesignThumbnail | null } | null>(null)
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set())
  // Bumped when this design's 3D still is stored, so the card loads it.
  const [stored, setStored] = useState(0)
  // While a new key loads (a save, or publishing and unpublishing), the last
  // picture stays rather than dropping back to the placeholder; the new one
  // replaces it when it's ready (tester pass 3).
  const thumbnail = keptThumbnail({ loaded, key })

  useEffect(
    () =>
      onDraftThumbnailStored(({ designId }) => {
        if (designId === design.id) {
          setStored((count) => count + 1)
        }
      }),
    [design.id],
  )

  useEffect(() => {
    const element = frame.current

    if (!element || design.headSeq === null) {
      return
    }

    let cancelled = false
    const start = () => {
      void designThumbnail({ design }).then((result) => {
        if (!cancelled) {
          setLoaded({ key, thumbnail: result })
        }
      })
    }

    // Already on screen: start now. An observer's first report waits for a
    // rendered frame, and a page drawn in the background (a hidden pane or
    // tab) may not get one, which left the placeholder up.
    const box = element.getBoundingClientRect()
    const onScreen = box.bottom > -200 && box.top < window.innerHeight + 200

    if (onScreen || typeof IntersectionObserver === 'undefined') {
      start()
      return () => {
        cancelled = true
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect()
          start()
        }
      },
      { rootMargin: '200px' },
    )
    observer.observe(element)

    return () => {
      cancelled = true
      observer.disconnect()
    }
    // A rename changes `design` but not `key`; the cached picture returns at
    // once. `stored`: a 3D still just landed, and the cache let it go.
  }, [design, key, stored])

  // A picture that won't load is swapped for the flat front as it loads
  // (`designThumbnail`); one that stops loading later (an expired link)
  // leaves the placeholder until the next load.
  const shown = thumbnail && !broken.has(thumbnail.src) ? thumbnail : null

  // A 3D still (published or the draft's own) has the studio's backdrop behind
  // the garment: the card's sides match it, so the still reads as the card.
  const studioStill = shown?.kind === 'render' || shown?.kind === 'draft'
  // Nothing saved yet means no picture is coming: a still shirt, not a pulse.
  const waiting = !shown && design.headSeq !== null

  return (
    <div
      ref={frame}
      aria-hidden
      data-thumbnail={shown?.kind ?? 'placeholder'}
      // Until a picture is ready (`designThumbnail` waits for it to load), a
      // soft pulse, not an empty box.
      className={`grid aspect-[4/3] grid-cols-1 grid-rows-1 place-items-center overflow-hidden text-flv-muted ${flush ? '' : 'rounded-xl'} ${
        studioStill ? STUDIO_BACKDROP_CLASS : `bg-flv-soft ${waiting ? 'animate-pulse' : ''}`
      }`}
    >
      {shown ? (
        <img
          src={shown.src}
          alt=""
          decoding="async"
          className={studioStill ? 'size-full object-contain' : 'h-[88%] w-auto object-contain'}
          onError={() => setBroken((current) => new Set(current).add(shown.src))}
        />
      ) : (
        <Shirt className="size-16 stroke-[1.1]" />
      )}
    </div>
  )
}
