import { useEffect, useId, useMemo, useReducer, useRef, useState } from 'react'

import { track } from '../../lib/assumption-events'
import { cn } from '../../lib/cn'
import { reportCaught } from '../../lib/error-reporter'
import { SKETCH_EXAMPLES, type SketchExample } from '../../lib/sketch/examples'
import { FIGURE, FIGURE_BUILDS, type FigureBuild } from '../../lib/sketch/figure'
import { type HistoryAction, sketchHistory, startHistory } from '../../lib/sketch/history'
import { FAMILY_LABELS, type Interpretation, interpretSketch } from '../../lib/sketch/interpret'
import { type Pt, pathData } from '../../lib/sketch/path'
import { type SketchMethod, availableMethods, methodInfo } from '../../lib/sketch/methods'
import { type Sketch, emptySketch, removeLoop, sketchHalves, toggleMirror } from '../../lib/sketch/sketch'
import { SKETCH_STAGE } from '../../lib/sketch/stage'
import {
  type Anchors,
  type GarmentTop,
  type Similarity,
  TOP_AT,
  composeSimilarity,
  defaultHandles,
  invertSimilarity,
  looksLikeLegs,
  moveSketch,
  outlineAnchors,
  placeOutline,
  placement,
  svgTransform,
} from '../../lib/sketch/underlay'
import { createSketchRefusalReporter } from '../../lib/studio-analytics'
import { chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { PAPER_CAPTURE } from '../../lib/studio-flags'
import { TopicFeedback } from '../feedback/TopicFeedback'
import { PatternPreview } from './PatternPreview'
import type { Traced } from './PhotoCapture'
import { type HandleName, type HandlePhase, type SketchTool, SketchSurface } from './SketchSurface'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'

// Paper capture's code (the photo panel, the trace worker's client) loads only when a photo is picked.
// The flag (`PAPER_CAPTURE`, lib/studio-flags.ts) is written out here so the build drops the chunks when it's off.
const PhotoCapture = import.meta.env.VITE_FLP_PAPER_CAPTURE === 'true' ? retryableLazy(() => import('./PhotoCapture')) : null

/** A traced photo under the figure, and where its two handles are. */
type Underlay = { href: string; width: number; height: number; anchors: Anchors; handles: Anchors; start: GarmentTop; visible: boolean }

/** The hem handle stays at least this far below the top one, mm. */
const MIN_HANDLE_GAP = 150
/** A handle this close to the centre line snaps onto it, mm. */
const CENTRE_SNAP = 15

/** The figure last drawn on, kept on this device. */
const FIGURE_KEY = 'flv-sketch-figure'

function storedBuild(): FigureBuild {
  try {
    return globalThis.localStorage?.getItem(FIGURE_KEY) === 'male' ? 'male' : 'female'
  } catch {
    return 'female'
  }
}

export type MadeSketch = { sketch: Sketch; result: Extract<Interpretation, { ok: true }> }

const quietButton =
  'inline-flex min-h-11 items-center justify-center border border-flv-line bg-white px-3 font-body text-sm font-medium text-flv-ink hover:border-flv-ink disabled:opacity-40'

function downloadSheet(paper: 'a4' | 'letter') {
  if (import.meta.env.VITE_FLP_PAPER_CAPTURE === 'true') {
    void import('../../lib/capture/client').then((client) => client.downloadSheet(paper)).catch(reportCaught)
  }
}

function ExampleThumb({ example }: { example: SketchExample }) {
  const half = example.sketch.points
  const whole = [...half, ...half.slice(1, -1).reverse().map((point) => ({ ...point, x: -point.x }))]
  const top = Math.max(...half.map((point) => point.y))
  const bottom = Math.min(...half.map((point) => point.y))
  const span = Math.max(560, top - bottom)
  const d = pathData({ points: whole, closed: true, map: (x, y) => [x, FIGURE.height - y] })
  return (
    <svg viewBox={`${-span / 2 - 20} ${FIGURE.height - top - 20} ${span + 40} ${span + 40}`} className="size-12" aria-hidden="true">
      <path d={d} fill="#fdf1ee" stroke="#0b0d12" strokeWidth={14} strokeLinejoin="round" />
    </svg>
  )
}

/**
 * "Draw a garment" (in development, `SKETCH_STAGE`): the drawing surface beside what the sketch reads
 * as (the garment, what was changed to make it wearable, the pattern it
 * makes) and "Make it 3D". A full-screen modal: Escape or Close leaves,
 * and the drawing is kept for next time (`onDraft`).
 */
export default function SketchStudio({
  initial,
  current,
  onMake,
  onDraft,
  onClose,
}: {
  initial: Sketch
  /** The design being redrawn, if any: its template, and the garment's name for the notice. */
  current?: { id: string; version: number; garment: string }
  /** Makes the garment; resolves to a message when it couldn't, null when it did. */
  onMake: (made: MadeSketch) => Promise<string | null>
  onDraft?: (sketch: Sketch) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [history, dispatch] = useReducer(sketchHistory, initial, startHistory)
  const methods = useMemo(() => availableMethods({ capture: PAPER_CAPTURE }), [])
  const [method, setMethod] = useState<SketchMethod>('digital')
  const [build, setBuild] = useState<FigureBuild>(storedBuild)
  const tool: SketchTool = methodInfo(method).tool
  const [selected, setSelected] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [photo, setPhoto] = useState<File | null>(null)
  const [underlay, setUnderlay] = useState<Underlay | null>(null)
  const handleDrag = useRef<{ sketch: Sketch; transform: Similarity } | null>(null)
  const sketch = history.present
  const currentId = current?.id
  const currentVersion = current?.version
  const reading = useMemo(
    () =>
      sketch.points.length > 0
        ? interpretSketch({ sketch, current: currentId && currentVersion ? { id: currentId, version: currentVersion } : undefined })
        : null,
    [sketch, currentId, currentVersion],
  )
  const halves = useMemo(() => (sketch.points.length > 2 ? sketchHalves({ sketch }) : null), [sketch])
  const act = (action: HistoryAction) => {
    setFailure(null)
    dispatch(action)
  }

  useEffect(() => {
    const node = dialog.current

    if (node && !node.open) {
      node.showModal()
    }
  }, [])

  useEffect(() => {
    onDraft?.(sketch)
  }, [onDraft, sketch])

  // `sketch_refused` (docs/analytics.md): a refusal the person stopped to read, by its code only.
  const [refusals] = useState(() => createSketchRefusalReporter({ track: (event) => void track(event) }))
  const refusedCode = reading && !reading.ok ? reading.code : null
  // Told on every edit (`sketch` is new each time), so the settle wait starts again while drawing.
  useEffect(() => refusals.show(refusedCode), [refusals, refusedCode, sketch])
  useEffect(() => () => refusals.close(), [refusals])

  // The traced picture is an object URL: let it go with the underlay.
  const underlayHref = underlay?.href
  useEffect(() => (underlayHref ? () => URL.revokeObjectURL(underlayHref) : undefined), [underlayHref])

  const traced = (result: Traced) => {
    setPhoto(null)
    const start: GarmentTop = looksLikeLegs(result.outline) ? 'waist' : 'neck'
    const anchors = outlineAnchors(result.outline)
    const handles = defaultHandles({ points: result.outline, start })
    act({ type: 'replace', sketch: placeOutline({ points: result.outline, transform: placement({ anchors, handles }) }) })
    setSelected(null)
    setUnderlay({ href: result.href, width: result.width, height: result.height, anchors, handles, start, visible: true })
  }

  /** The handles moved: the photo and the sketch move with them, as one undo step per drag. */
  const moveHandles = (handles: Anchors, phase: HandlePhase) => {
    if (!underlay) {
      return
    }

    if (phase === 'start' || !handleDrag.current) {
      handleDrag.current = { sketch, transform: placement(underlay) }
      dispatch({ type: 'begin' })
      setFailure(null)
    }

    const base = handleDrag.current
    const next = placement({ anchors: underlay.anchors, handles })
    dispatch({ type: 'live', sketch: moveSketch({ sketch: base.sketch, delta: composeSimilarity(next, invertSimilarity(base.transform)) }) })
    setUnderlay({ ...underlay, handles })

    if (phase === 'end') {
      dispatch({ type: 'settle' })
      handleDrag.current = null
    }
  }

  const onHandle = (name: HandleName, at: Pt, phase: HandlePhase) => {
    if (!underlay) {
      return
    }

    const snapped: Pt = [Math.abs(at[0]) < CENTRE_SNAP ? 0 : Math.round(at[0]), Math.round(at[1])]
    const handles = { ...underlay.handles, [name]: snapped }

    if (handles.top[1] - handles.bottom[1] < MIN_HANDLE_GAP) {
      handles[name] = name === 'top' ? [snapped[0], handles.bottom[1] + MIN_HANDLE_GAP] : [snapped[0], handles.top[1] - MIN_HANDLE_GAP]
    }

    moveHandles(handles, phase)
  }

  /** "Starts at the neck / waist": the top handle to that place on the figure, the length kept. */
  const startAt = (start: GarmentTop) => {
    if (!underlay || underlay.start === start) {
      return
    }

    const [x, y] = TOP_AT[start]
    const length = underlay.handles.top[1] - underlay.handles.bottom[1]
    const handles: Anchors = { top: [x, y], bottom: [x + underlay.handles.bottom[0] - underlay.handles.top[0], y - length] }
    moveHandles(handles, 'start')
    moveHandles(handles, 'end')
    setUnderlay((current) => (current ? { ...current, handles, start } : current))
  }

  const newDesign = reading?.ok && current && (reading.template.id !== current.id || reading.template.version !== current.version)

  const make = async () => {
    if (!reading?.ok || busy) {
      return
    }

    setBusy(true)
    setFailure(null)
    const message = await onMake({ sketch, result: reading })
    setBusy(false)
    setFailure(message)
  }

  /** One method open at a time; choosing the open one again keeps it open. */
  const chooseMethod = (next: SketchMethod) => {
    setMethod(next)
    setSelected(null)
  }

  const photoInput = (label: string) => (
    <label className={cn(quietButton, 'cursor-pointer focus-within:border-flv-accent')}>
      {label}
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        data-testid="sketch-photo-input"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''

          if (file) {
            setFailure(null)
            setPhoto(file)
          }
        }}
      />
    </label>
  )

  const underlayControls = (shown: Underlay) => (
    <div className="flex flex-col gap-2" data-testid="sketch-underlay-controls">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="The drawing starts at" className="flex">
          {(
            [
              ['neck', 'Neck'],
              ['waist', 'Waist'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={shown.start === id}
              className={cn(quietButton, shown.start === id && 'border-flv-accent text-flv-accent')}
              onClick={() => startAt(id)}
            >
              Starts at the {label.toLowerCase()}
            </button>
          ))}
        </div>
        <button type="button" className={quietButton} onClick={() => setUnderlay({ ...shown, visible: !shown.visible })}>
          {shown.visible ? 'Hide photo' : 'Show photo'}
        </button>
        <button type="button" className={quietButton} onClick={() => setUnderlay(null)}>
          Remove photo
        </button>
      </div>
      <p className={chromeMutedClass()}>
        Drag the blue handles to line the drawing up on the figure: the top on the neck (or waist), the hem where it should fall. The outline’s points edit
        as usual.
      </p>
    </div>
  )

  const mirrorSwitch = (
    <label className={cn('flex min-h-11 items-center justify-between gap-3', chromeTextClass())}>
      <span className="flex flex-col">
        Mirror the right half
        <span className={chromeMutedClass()}>Off to draw each side differently.</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={sketch.mirror}
        onChange={() => {
          act({ type: 'replace', sketch: toggleMirror({ sketch }) })
          setSelected(null)
        }}
        className="size-5 accent-flv-accent"
      />
    </label>
  )

  /** Undo, Redo and Clear sit on the canvas, beside the figure. */
  const canvasButton =
    'inline-flex min-h-11 min-w-11 items-center justify-center border border-flv-line bg-white/95 px-3 font-body text-sm font-medium text-flv-ink shadow-sm hover:border-flv-ink disabled:opacity-40'

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      data-testid="sketch-studio"
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-flv-paper p-0 text-flv-ink backdrop:bg-black/40"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
          event.preventDefault()
          act({ type: event.shiftKey ? 'redo' : 'undo' })
        }
      }}
    >
      <div className="grid h-full grid-rows-[minmax(0,58fr)_minmax(0,42fr)] lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-1">
        <section className="relative min-h-0 border-b border-flv-line bg-white lg:border-r lg:border-b-0" aria-label="Drawing">
          <SketchSurface
            sketch={sketch}
            tool={tool}
            build={build}
            labels={reading?.ok ? reading.labels : []}
            outline={halves?.ok ? halves.outline : null}
            problem={reading && !reading.ok && reading.at ? { at: reading.at, mark: reading.mark } : null}
            selected={selected}
            onSelect={setSelected}
            onBegin={() => act({ type: 'begin' })}
            onLive={(next) => dispatch({ type: 'live', sketch: next })}
            onReplace={(next) => act({ type: 'replace', sketch: next })}
            onSettle={() => dispatch({ type: 'settle' })}
            underlay={
              underlay
                ? {
                    href: underlay.href,
                    width: underlay.width,
                    height: underlay.height,
                    transform: svgTransform(placement(underlay)),
                    visible: underlay.visible,
                    handles: underlay.handles,
                    topLabel: underlay.start === 'neck' ? 'Neck' : 'Waist',
                  }
                : null
            }
            onHandle={onHandle}
          />
          {PhotoCapture && photo ? (
            <ToolSuspense>
              <PhotoCapture file={photo} onTraced={traced} onCancel={() => setPhoto(null)} />
            </ToolSuspense>
          ) : null}
          <div role="toolbar" aria-label="Drawing history" className="absolute top-3 left-3 flex flex-col gap-2" data-testid="sketch-canvas-tools">
            <button type="button" className={canvasButton} disabled={history.past.length === 0} onClick={() => act({ type: 'undo' })}>
              Undo
            </button>
            <button type="button" className={canvasButton} disabled={history.future.length === 0} onClick={() => act({ type: 'redo' })}>
              Redo
            </button>
            <button
              type="button"
              className={canvasButton}
              disabled={sketch.points.length === 0}
              onClick={() => {
                act({ type: 'replace', sketch: emptySketch({ mirror: sketch.mirror }) })
                setSelected(null)
              }}
            >
              Clear
            </button>
          </div>
          <div role="radiogroup" aria-label="Figure" className="absolute top-3 right-3 flex" data-testid="sketch-figure-build">
            {FIGURE_BUILDS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="radio"
                aria-checked={build === entry.id}
                className={cn(
                  'inline-flex min-h-11 min-w-11 items-center justify-center border px-3 font-body text-sm font-medium shadow-sm -ml-px first:ml-0',
                  build === entry.id ? 'border-flv-ink bg-flv-ink text-white' : 'border-flv-line bg-white/95 text-flv-ink hover:border-flv-ink',
                )}
                onClick={() => {
                  setBuild(entry.id)

                  try {
                    localStorage.setItem(FIGURE_KEY, entry.id)
                  } catch {
                    // Private browsing: the choice lasts this visit.
                  }
                }}
              >
                {entry.label}
              </button>
            ))}
          </div>
          {sketch.points.length === 0 && !photo ? (
            <p className="pointer-events-none absolute inset-x-3 bottom-3 mx-auto max-w-md bg-white/90 p-3 text-center font-body text-sm text-flv-ink shadow-sm">
              {tool === 'draw'
                ? sketch.mirror
                  ? 'Draw the right half of the front in one stroke: from the middle of the neckline, out along the shoulder, round the armhole (or out along a sleeve and back), down the side and along the hem to the middle.'
                  : 'Draw the whole outline of the front in one stroke, all the way round.'
                : tool === 'points'
                  ? 'Tap to place points in order, from the middle of the neckline round to the middle of the hem.'
                  : methodInfo(method).guidance[0]}
            </p>
          ) : null}
        </section>

        <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4" aria-label="Your sketch">
          <header className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 id={titleId} className="font-display text-2xl leading-none uppercase">
                Draw a garment
              </h2>
              <p className="self-start border border-flv-line bg-flv-paper px-2 py-0.5 font-body text-xs font-medium text-flv-ink" data-testid="sketch-stage">
                {SKETCH_STAGE}
              </p>
              <p className={chromeMutedClass()}>Draw the front on the figure; we cut the pattern and sew it in 3D.</p>
            </div>
            <button type="button" className={quietButton} onClick={onClose}>
              Close
            </button>
          </header>

          <section className="flex flex-col" aria-label="How to make the outline" data-testid="sketch-methods">
            <p className={cn(chromeKickerClass(), 'pb-2')}>Choose how</p>
            {methods.map((entry, index) => {
              const open = method === entry.id
              const panelId = `${titleId}-${entry.id}`

              return (
                <div key={entry.id} className="border-t border-flv-line last:border-b" data-testid={`sketch-method-${entry.id}`}>
                  <h3>
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={panelId}
                      className={cn(
                        'flex min-h-11 w-full items-center gap-3 py-2 text-left font-body text-sm font-medium text-flv-ink',
                        open && 'text-flv-accent',
                      )}
                      onClick={() => chooseMethod(entry.id)}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-xs',
                          open ? 'border-flv-accent bg-flv-accent text-white' : 'border-flv-line',
                        )}
                      >
                        {index + 1}
                      </span>
                      <span className="flex-1">{entry.label}</span>
                      <span aria-hidden="true" className="text-flv-muted">
                        {open ? '−' : '+'}
                      </span>
                    </button>
                  </h3>
                  {open ? (
                    <div id={panelId} className="flex flex-col gap-3 pb-4" data-testid="sketch-method-panel">
                      <div className={cn('flex flex-col gap-1', chromeMutedClass())}>
                        <p>{entry.guidance[0]}</p>
                        <p>{entry.guidance[1]}</p>
                      </div>
                      {entry.id === 'digital' ? (
                        <div className="flex flex-col gap-2" aria-label="Examples" role="group">
                          <p className={chromeKickerClass()}>Start from an example</p>
                          <div className="grid grid-cols-4 gap-2">
                            {SKETCH_EXAMPLES.map((example) => (
                              <button
                                key={example.id}
                                type="button"
                                className="flex min-h-11 flex-col items-center gap-1 border border-flv-line bg-white p-1 font-body text-xs text-flv-ink hover:border-flv-ink"
                                onClick={() => {
                                  act({ type: 'replace', sketch: structuredClone(example.sketch) })
                                  setSelected(null)
                                }}
                              >
                                <ExampleThumb example={example} />
                                {example.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      {entry.id === 'paper' ? (
                        <div className="flex flex-col gap-2" data-testid="sketch-from-paper">
                          <div role="group" aria-label="Sketch sheet" className="grid grid-cols-2 gap-2">
                            <button type="button" className={quietButton} onClick={() => downloadSheet('a4')}>
                              Sheet (A4)
                            </button>
                            <button type="button" className={quietButton} onClick={() => downloadSheet('letter')}>
                              Sheet (US Letter)
                            </button>
                          </div>
                          {photoInput('Upload your drawing')}
                        </div>
                      ) : null}
                      {entry.id === 'photo' ? photoInput('Upload a photo') : null}
                      {(entry.id === 'paper' || entry.id === 'photo') && underlay ? underlayControls(underlay) : null}
                      {entry.id === 'digital' || entry.id === 'points' ? mirrorSwitch : null}
                    </div>
                  ) : null}
                </div>
              )
            })}
            <p className={cn('pt-3', chromeMutedClass())}>
              With the keyboard: Tab to a point, arrows move it (Shift for 2 cm), S smooths it, Delete removes it.
            </p>
          </section>

          <section className="flex flex-col gap-2" aria-label="What we see" aria-live="polite" data-testid="sketch-reading">
            <p className={chromeKickerClass()}>What we see</p>
            {!reading ? (
              <p className={chromeMutedClass()}>Nothing yet. Draw on the figure, or start from an example.</p>
            ) : reading.ok ? (
              <>
                <p className={chromeTextClass()} data-testid="sketch-family">
                  {FAMILY_LABELS[reading.family]}
                </p>
                <p className={chromeMutedClass()}>{reading.summary}</p>
                {reading.warnings.length > 0 ? (
                  <ul className="flex list-disc flex-col gap-1 pl-5 font-body text-xs text-flv-flare-ink" data-testid="sketch-warnings">
                    {reading.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                ) : null}
                <PatternPreview pattern={reading.pattern} />
              </>
            ) : (
              <>
                <p className="font-body text-sm text-flv-accent" data-testid="sketch-refusal">
                  {reading.mark?.label ? <strong className="font-medium">{reading.mark.label}: </strong> : null}
                  {reading.message}
                </p>
                {reading.mark?.crossings?.length ? (
                  <ul className="flex flex-col gap-2" aria-label="Loops" data-testid="sketch-loops">
                    {reading.mark.crossings.map((at, index, all) => (
                      <li key={`${at[0]},${at[1]}`}>
                        <button
                          type="button"
                          className={quietButton}
                          onClick={() => {
                            const fixed = removeLoop({ sketch, at })

                            if (fixed) {
                              act({ type: 'replace', sketch: fixed })
                              setSelected(null)
                            }
                          }}
                        >
                          {all.length > 1 ? `${index + 1} · Remove the loop` : 'Remove the loop'}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </section>

          <footer className="mt-auto flex flex-col gap-2 border-t border-flv-line pt-3">
            {newDesign && reading?.ok ? (
              <p className={chromeMutedClass()} data-testid="sketch-new-design">
                This sketch is {FAMILY_LABELS[reading.family].toLowerCase()}, which your {current?.garment} can’t become, so it opens as a new design. This one
                stays as it is.
              </p>
            ) : null}
            <button
              type="button"
              className="flv-cta inline-flex min-h-11 items-center justify-center px-5 font-body text-sm font-medium disabled:opacity-40"
              disabled={!reading?.ok || busy}
              onClick={() => void make()}
            >
              {busy ? 'Making it 3D…' : 'Make it 3D'}
            </button>
            {failure ? (
              <p role="alert" className="font-body text-sm text-flv-accent">
                {failure}
              </p>
            ) : null}
          </footer>
          <TopicFeedback topic="draw-a-garment" />
        </aside>
      </div>
    </dialog>
  )
}
