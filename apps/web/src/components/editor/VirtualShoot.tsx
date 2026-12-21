import { Camera, Download, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { backgroundCss } from '../../lib/backgrounds'
import { track } from '../../lib/assumption-events'
import { useAvatarDisplay } from '../../lib/avatar-display'
import { getAvatarById } from '../../lib/avatars'
import { designSheetCanvas, downloadBlob } from '../../lib/design-export'
import { useEditorStore } from '../../lib/editor-store'
import { DrapeNotReady, requireDrape } from '../../lib/pattern-drape-status'
import { canvasBlob, drawContactSheet, loadBackdropPicture, releaseCanvas } from '../../lib/shoot/contact-sheet'
import { openShoot, waitForFigure } from '../../lib/shoot/render-shot'
import { runShots, type TakenShot } from '../../lib/shoot/run-shots'
import {
  DEFAULT_ANGLES,
  SHOOT_ANGLES,
  SHOOT_BACKDROPS,
  SHOOT_CAPTION,
  SHOOT_RATINGS,
  SHOT_SIZE,
  frontPrintSpot,
  type ShootAngleId,
  type ShootBackdropId,
  type ShootRating,
  shootBackdrop,
  shootFileName,
  shootTakenProperties,
  shotList,
} from '../../lib/shoot/shoot-presets'
import { announce } from '../../lib/studio-announcer'
import { chromeKickerClass, chromeMutedClass, chromeTextClass, railFrameClass } from '../../lib/studio-chrome'
import { isTryOn, isTryOnAvailable } from '../../lib/try-on'
import { buttonClass, chipClass } from '../ui/Button'
import { ConceptPreviewBadge } from '../ui/ConceptPreviewBadge'
import { RadioGroup } from '../ui/RadioGroup'
import { AVATAR_RAIL_ID } from './AvatarRail'
import { getStudioCanvas } from './PublishBar'

/**
 * The virtual model shoot (FLV2-09 pilot, `VITE_FLP_SHOOT`): on Preview,
 * pick a backdrop and the angles, take the shots, and see them as a contact
 * sheet beside the flat artwork, with one question: is it useful? The
 * answer (`shoot_rated`) is the pilot's measure. The figure is the design's
 * own, set in Avatar: the shoot changes nothing in the design. Nothing is
 * rendered until "Take shots"; the shots are kept only while the panel is open.
 */

type Shot = TakenShot

type ShootResult = {
  shots: Shot[]
  flats: { blob: Blob; url: string } | null
  takenAt: Date
}

function designTitle() {
  const state = useEditorStore.getState()
  return state.cloud?.title || state.title || ''
}

function nextFrame() {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
}

/** The design's flat sides, as Download image draws them "With the flat sides". */
async function flatArtwork() {
  // Already in the page with Download image: imported here, not at the top,
  // so the build doesn't split the panel shapes into a chunk of their own.
  const { sheetOverlays } = await import('../../lib/sheet-overlays')
  const state = useEditorStore.getState()
  const sheet = await designSheetCanvas({
    document: state.document,
    garmentId: state.garmentId,
    title: designTitle(),
    view: null,
    overlays: await sheetOverlays(),
  })

  if (!sheet) {
    return null
  }

  const blob = await canvasBlob({ canvas: sheet })
  releaseCanvas({ canvas: sheet })
  return blob ? { blob, url: URL.createObjectURL(blob) } : null
}

/** Lets go of a shoot's pictures: each object URL holds its PNG in memory until revoked. */
function release({ result }: { result: ShootResult | null }) {
  for (const shot of result?.shots ?? []) {
    URL.revokeObjectURL(shot.url)
  }

  if (result?.flats) {
    URL.revokeObjectURL(result.flats.url)
  }
}

/**
 * Brings the Avatar panel (`AvatarRail`, in the same column on Preview)
 * into view and puts focus on its current figure, so the figure for the
 * shoot is picked where it is saved.
 */
function goToAvatar() {
  const rail = document.getElementById(AVATAR_RAIL_ID)
  rail?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  ;(rail?.querySelector<HTMLElement>('button[aria-pressed="true"]') ?? rail?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true })
}

const SHOTS_FAILED = 'The shots could not be taken. Try again once the 3D view has loaded.'

export default function VirtualShoot() {
  const avatarId = useEditorStore((state) => state.avatarId)
  const wearable = useEditorStore(isTryOnAvailable)
  const ghost = useAvatarDisplay((state) => state.display === 'ghost')
  // The design's own background first (client clip 14, 11 Dec): one list for the stage and the shoot.
  // It follows the Background picker, and a cloud design loading after the page
  // opens, until a backdrop is picked here (review of #556).
  const background = useEditorStore((state) => state.background)
  const [ownBackdrop, setBackdropId] = useState<ShootBackdropId | null>(null)
  const backdropId: ShootBackdropId = ownBackdrop ?? background
  const [picked, setPicked] = useState<ShootAngleId[]>([...DEFAULT_ANGLES])
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<ShootResult | null>(null)
  /** Why the last shoot took nothing, in words for the person. */
  const [failed, setFailed] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [rating, setRating] = useState<ShootRating | null>(null)
  const angles = shotList({ picked })
  const busy = progress !== null
  const figure = getAvatarById({ avatarId }) ?? null
  // The shoot under way, stopped if the panel closes before it ends.
  const running = useRef<AbortController | null>(null)

  // A new shoot, or the panel closing, lets go of the last one's pictures.
  useEffect(() => () => release({ result }), [result])
  useEffect(() => () => running.current?.abort(), [])

  async function takeShots() {
    if (busy || angles.length === 0) {
      return
    }

    const controller = new AbortController()
    const { signal } = controller
    running.current = controller
    const backdrop = shootBackdrop({ id: backdropId })
    setFailed(null)
    setProgress({ done: 0, total: angles.length })

    // Each await below may outlast the panel: once it's closed, nothing more is drawn, kept, counted or said.
    try {
      // Never shoot a pattern mid-drape, or before the figure stands dressed on the stage.
      await requireDrape()

      if (signal.aborted) {
        return
      }

      if (isTryOn(useEditorStore.getState())) {
        await waitForFigure({ canvas: getStudioCanvas() })
        // The garment settles onto a figure over a few frames.
        await new Promise((resolve) => setTimeout(resolve, 250))
      }

      await nextFrame()

      if (signal.aborted) {
        return
      }

      const shoot = await openShoot({ canvas: getStudioCanvas(), print: frontPrintSpot({ layers: useEditorStore.getState().document.layers }) })
      // Forest and Beach: their picture, loaded once for every shot.
      const picture = await loadBackdropPicture({ backdrop })

      if (signal.aborted) {
        return
      }

      const shots = shoot
        ? await runShots({
            angles,
            take: (angle) => shoot.take({ angle, backdrop, picture }),
            encode: async (canvas) => {
              const blob = await canvasBlob({ canvas })
              releaseCanvas({ canvas })
              return blob
            },
            nextFrame,
            onProgress: setProgress,
            signal,
            size: SHOT_SIZE,
          })
        : []

      if (!shots) {
        return
      }

      if (shots.length === 0) {
        setFailed(SHOTS_FAILED)
        announce({ message: SHOTS_FAILED })
        return
      }

      const flats = await flatArtwork()

      if (signal.aborted) {
        release({ result: { shots, flats, takenAt: new Date() } })
        return
      }

      setResult({ shots, flats, takenAt: new Date() })
      setRating(null)
      setSheetOpen(true)
      announce({ message: `${shots.length} shots taken.` })
      const state = useEditorStore.getState()
      void track({
        name: 'shoot_taken',
        properties: shootTakenProperties({ shots: shots.length, backdrop: backdrop.id, figure: isTryOn(state) ? state.avatarId : null }),
      })
    } catch (error) {
      if (!(error instanceof DrapeNotReady)) {
        throw error
      }

      if (!signal.aborted) {
        setFailed(error.message)
        announce({ message: error.message })
      }
    } finally {
      if (running.current === controller) {
        running.current = null
      }

      if (!signal.aborted) {
        setProgress(null)
      }
    }
  }

  return (
    <section aria-labelledby="virtual-shoot-title" className={railFrameClass()} data-claim="concept" data-testid="virtual-shoot">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="virtual-shoot-title" className={chromeKickerClass()}>
          Virtual shoot
        </h2>
        <ConceptPreviewBadge />
      </div>
      <p className={chromeMutedClass()}>
        Your design on a figure, from a few angles, to set beside the flat artwork. {SHOOT_CAPTION}.
      </p>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className={chromeTextClass()}>Shots use the figure set in Avatar.</p>
        <button type="button" className="min-h-11 font-body text-sm text-flv-accent underline underline-offset-2" onClick={goToAvatar}>
          Go to Avatar
        </button>
      </div>
      <p className={chromeMutedClass()} data-testid="virtual-shoot-figure">
        {!wearable
          ? 'This garment is shot on its own.'
          : !figure
            ? 'No figure is set, so the garment is shot on its own.'
            : ghost
              ? `${figure.label}, but Mannequin is set to Ghost, so the figure is left out of the shots.`
              : `Figure: ${figure.label}.`}
      </p>

      <p id="virtual-shoot-backdrop" className={chromeTextClass()}>
        Backdrop
      </p>
      <RadioGroup className="flex flex-wrap gap-2" aria-labelledby="virtual-shoot-backdrop">
        {SHOOT_BACKDROPS.map((backdrop) => (
          <button
            key={backdrop.id}
            type="button"
            role="radio"
            aria-checked={backdropId === backdrop.id}
            disabled={busy}
            onClick={() => setBackdropId(backdrop.id)}
            className={chipClass({ selected: backdropId === backdrop.id })}
          >
            <span
              aria-hidden
              className="mr-2 inline-block size-4 rounded-full border border-flv-line"
              // Its own sweep, small: a swatch says more than a name.
              style={{ background: backgroundCss({ id: backdrop.id }) }}
            />
            {backdrop.label}
          </button>
        ))}
      </RadioGroup>

      <fieldset className="flex flex-col gap-2">
        <legend className={chromeTextClass()}>Angles</legend>
        <div className="flex flex-wrap gap-x-4">
          {SHOOT_ANGLES.map((angle) => (
            <label key={angle.id} className="inline-flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={picked.includes(angle.id)}
                disabled={busy}
                onChange={() =>
                  setPicked((current) => (current.includes(angle.id) ? current.filter((id) => id !== angle.id) : [...current, angle.id]))
                }
                className="accent-[var(--color-flv-accent)]"
              />
              <span className={chromeTextClass()}>{angle.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={buttonClass({ variant: 'secondary' })} disabled={busy || angles.length === 0} onClick={() => void takeShots()}>
          <Camera aria-hidden className="size-4" />
          {progress ? `Taking shot ${progress.done + 1} of ${progress.total}…` : 'Take shots'}
        </button>
        {result && !busy ? (
          <button type="button" className={buttonClass({ variant: 'secondary' })} onClick={() => setSheetOpen(true)}>
            View contact sheet
          </button>
        ) : null}
      </div>
      <p className={chromeMutedClass()} aria-live="polite">
        {failed
          ? failed
          : angles.length === 0
            ? 'Pick at least one angle.'
            : `${angles.length} ${angles.length === 1 ? 'shot' : 'shots'}, each ${SHOT_SIZE.width} × ${SHOT_SIZE.height} pixels.`}
      </p>

      {result ? (
        <ContactSheet result={result} open={sheetOpen} rating={rating} onRate={setRating} onClose={() => setSheetOpen(false)} />
      ) : null}
    </section>
  )
}

/** The one question the pilot asks (`shoot_rated`): one tap, three answers, once per shoot. */
function ShootQuestion({ rating, onRate }: { rating: ShootRating | null; onRate: (rating: ShootRating) => void }) {
  const confirmation = useRef<HTMLParagraphElement>(null)
  // Only straight after a tap: reopening the sheet keeps focus where the dialog puts it.
  const justRated = useRef(false)

  useEffect(() => {
    if (rating && justRated.current) {
      justRated.current = false
      // The buttons just went away: focus moves to what replaced them, not to the page.
      confirmation.current?.focus()
    }
  }, [rating])

  if (rating) {
    return (
      <p ref={confirmation} tabIndex={-1} role="status" className={`${chromeTextClass()} outline-none`} data-testid="shoot-rated">
        Thanks, noted: “{SHOOT_RATINGS.find((option) => option.id === rating)?.label}”.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2" role="group" aria-labelledby="shoot-question">
      <p id="shoot-question" className={chromeTextClass()}>
        How useful are these shots, set beside the artwork?
      </p>
      <div className="flex flex-wrap gap-2">
        {SHOOT_RATINGS.map((option) => (
          <button
            key={option.id}
            type="button"
            className={chipClass()}
            onClick={() => {
              justRated.current = true
              onRate(option.id)
              announce({ message: 'Thanks, noted.' })
              void track({ name: 'shoot_rated', properties: { rating: option.id } })
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * The contact sheet, in a dialog wide enough to compare: the shots on the
 * left, each downloadable; the flat artwork on the right; the question
 * under them. "Download all" saves one tall PNG of the lot.
 */
function ContactSheet({
  result,
  open,
  rating,
  onRate,
  onClose,
}: {
  result: ShootResult
  open: boolean
  rating: ShootRating | null
  onRate: (rating: ShootRating) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const title = designTitle()

  useEffect(() => {
    const node = dialog.current

    if (open && node && !node.open) {
      node.showModal()
    } else if (!open && node?.open) {
      node.close()
    }
  }, [open])

  async function downloadAll() {
    setSaving(true)

    try {
      const sheet = await drawContactSheet({
        title,
        date: result.takenAt.toLocaleDateString(undefined, { dateStyle: 'medium' }),
        shots: result.shots,
        flats: result.flats?.blob ?? null,
      })
      const blob = sheet ? await canvasBlob({ canvas: sheet }) : null

      if (sheet) {
        releaseCanvas({ canvas: sheet })
      }

      if (blob) {
        downloadBlob({ blob, fileName: shootFileName({ title, part: 'contact-sheet', date: result.takenAt }) })
      }

      announce({ message: blob ? 'Contact sheet downloaded.' : 'The contact sheet could not be made.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="contact-sheet-title"
      data-testid="shoot-contact-sheet"
      className="m-auto max-h-[92vh] w-[min(76rem,calc(100vw-2rem))] max-w-none overflow-y-auto rounded-2xl border border-flv-line bg-white p-5 text-flv-ink shadow-[var(--shadow-flv)] backdrop:bg-black/40"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      {open ? (
        <div className="flex flex-col gap-4" data-claim="concept">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="contact-sheet-title" className="font-display text-2xl">
              Contact sheet
            </h2>
            <ConceptPreviewBadge />
            <div className="ml-auto flex items-center gap-2">
              <button type="button" className={buttonClass({ variant: 'secondary' })} disabled={saving} onClick={() => void downloadAll()}>
                <Download aria-hidden className="size-4" />
                {saving ? 'Preparing…' : 'Download all'}
              </button>
              <button
                type="button"
                aria-label="Close contact sheet"
                onClick={onClose}
                className="inline-flex size-11 items-center justify-center rounded-full text-flv-muted hover:bg-flv-soft hover:text-flv-ink"
              >
                <X aria-hidden className="size-5" />
              </button>
            </div>
          </div>
          <p className={chromeMutedClass()}>{SHOOT_CAPTION}. Set beside the flat artwork to judge the print, its colour and where it sits.</p>
          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(14rem,20rem)]">
            <ul aria-label="Shots" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              {result.shots.map((shot) => (
                <li key={shot.id} className="flex flex-col gap-1.5">
                  <img src={shot.url} alt={`${shot.label} shot of the design`} width={shot.width} height={shot.height} className="h-auto w-full rounded-lg border border-flv-line" />
                  <div className="flex items-center justify-between gap-2">
                    <span className={chromeTextClass()}>{shot.label}</span>
                    <button
                      type="button"
                      aria-label={`Download ${shot.label} shot`}
                      onClick={() => {
                        downloadBlob({ blob: shot.blob, fileName: shootFileName({ title, part: shot.id, date: result.takenAt }) })
                      }}
                      className="inline-flex size-11 items-center justify-center rounded-full text-flv-muted hover:bg-flv-soft hover:text-flv-ink"
                    >
                      <Download aria-hidden className="size-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-3">
              <p className={chromeKickerClass()}>The artwork, flat</p>
              {result.flats ? (
                <img src={result.flats.url} alt="The design's flat sides" className="h-auto w-full rounded-lg border border-flv-line" />
              ) : (
                <p className={chromeMutedClass()}>The flat sides could not be drawn.</p>
              )}
              <ShootQuestion rating={rating} onRate={onRate} />
            </div>
          </div>
        </div>
      ) : null}
    </dialog>
  )
}
