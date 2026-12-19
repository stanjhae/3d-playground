import { type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react'

import { track } from '../../lib/assumption-events'
import type { CanonicalDocument } from '../../lib/canonical-document'
import { cn } from '../../lib/cn'
import { reportCaught } from '../../lib/error-reporter'
import { SKETCH_EXAMPLES, type SketchExample } from '../../lib/sketch/examples'
import { FIGURE, FIGURE_BUILDS, type FigureBuild } from '../../lib/sketch/figure'
import { type HistoryAction, type SketchHistory, sketchHistory, startHistory } from '../../lib/sketch/history'
import { FAMILY_LABELS, type Interpretation, interpretSketch } from '../../lib/sketch/interpret'
import { type Pt, pathData } from '../../lib/sketch/path'
import { STROKE_NOTE, type MethodEvent, type SketchMethod, availableMethods, methodAfter, methodInfo } from '../../lib/sketch/methods'
import { readingTone, settleSketch } from '../../lib/sketch/settle'
import { type Sketch, emptySketch, removeLoop, sketchHalves, toggleMirror } from '../../lib/sketch/sketch'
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
import { choiceClass, chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { PAPER_CAPTURE } from '../../lib/studio-flags'
import { retryableLazy } from '../../lib/retryable-lazy'
import { TopicFeedback } from '../feedback/TopicFeedback'
import { ToolSuspense } from '../ui/ToolBoundary'
import { MethodLoop } from './MethodLoop'
import { PatternPreview } from './PatternPreview'
import type { Traced } from './PhotoCapture'
import { type HandleName, type HandlePhase, type SketchTool, SketchSurface } from './SketchSurface'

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
/** Methods whose looping picture has been shown on this device: each plays once by itself, then from "?". */
const INTRO_KEY = 'flv-sketch-intro-seen'
/** The note that a stroke became points, said once on this device. */
const STROKE_NOTE_KEY = 'flv-sketch-stroke-note'

function stored(key: string) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null
  }
}

function store(key: string, value: string) {
  try {
    globalThis.localStorage?.setItem(key, value)
  } catch {
    // Private browsing: it lasts this visit.
  }
}

function storedBuild(): FigureBuild {
  return stored(FIGURE_KEY) === 'male' ? 'male' : 'female'
}

/**
 * What "Make it 3D" hands the host. `choice` is set only when the sketch
 * can't be this design's garment and the design has prints (the late-edit
 * guard): `keep` leaves this design and its prints as they are and opens
 * the sketch as a new design; `copy` opens a copy of this design, prints
 * and colour carried, on the sketched garment (`copyOf` is the document to
 * copy, `create-design.ts`).
 */
export type MadeSketch = {
  sketch: Sketch
  result: Extract<Interpretation, { ok: true }>
  choice?: 'keep' | 'copy'
  copyOf?: CanonicalDocument
}

/** The design being redrawn: its template, and the garment's name for the notice. */
export type SketchCurrent = { id: string; version: number; garment: string }

export type SketchEditorProps = {
  initial: Sketch
  /** The undo steps that led to `initial`, from an earlier visit (`onDraft`). */
  history?: SketchHistory
  current?: SketchCurrent
  /**
   * The design's own document, when redrawing one: how many prints, text
   * and graphics it has decides the late-edit guard, and "Work on a copy"
   * carries them. Left out, there is nothing to lose.
   */
  design?: CanonicalDocument | null
  /** Makes the garment; resolves to a message when it couldn't, null when it did. */
  onMake: (made: MadeSketch) => Promise<string | null>
  /** Each change, once settled, with its undo steps; never the drawing as it opened. */
  onDraft?: (sketch: Sketch, history: SketchHistory) => void
  /** What the host has to say about the last "Make it 3D". */
  notice?: string | null
  /**
   * `dialog`: the full-screen modal (`SketchStudio`), canvas beside the
   * panel on a wide screen. `panel`: inside a step or panel, always one
   * column, the canvas a fixed share of the screen. Same behaviour.
   */
  layout?: 'dialog' | 'panel'
  /** Labelled by the host's heading, when it has one. */
  labelledBy?: string
}

/** Prints, text and graphics on the design: what a new garment would lose. */
export function layerCount(design: CanonicalDocument | null | undefined) {
  return design ? Object.values(design.panels).reduce((sum, panel) => sum + panel.layers.length, 0) : 0
}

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
 * "Edit sketch" (in development, `SKETCH_STAGE`), the editor itself: the
 * methods first as a row of buttons, the drawing surface, what the sketch
 * reads as and "Make it 3D". Rendered by the full-screen dialog
 * (`SketchStudio`) and, as is, inside a step or panel (`layout="panel"`).
 */
export function SketchEditor({ initial, history: earlier, current, design, onMake, onDraft, notice, layout = 'dialog', labelledBy }: SketchEditorProps) {
  const ids = useId()
  const [history, dispatch] = useReducer(sketchHistory, earlier ?? startHistory(initial))
  const methods = useMemo(() => availableMethods({ capture: PAPER_CAPTURE }), [])
  // Opening a drawing that has points is editing them: Points. A blank one waits for a choice.
  const [method, setMethod] = useState<SketchMethod | null>(() => methodAfter({ method: null, event: { type: 'open', points: initial.points.length } }))
  const [build, setBuild] = useState<FigureBuild>(storedBuild)
  const tool: SketchTool = method ? methodInfo(method).tool : 'edit'
  const [selected, setSelected] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [photo, setPhoto] = useState<File | null>(null)
  const [underlay, setUnderlay] = useState<Underlay | null>(null)
  const [loop, setLoop] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [guard, setGuard] = useState(false)
  // Read on release (client, 18 Dec): while a finger is down the reading stays on the drawing as it was.
  const [frozen, setFrozen] = useState<Sketch | null>(null)
  const dragging = frozen !== null
  const handleDrag = useRef<{ sketch: Sketch; transform: Similarity } | null>(null)
  const sketch = history.present
  /** The drawing under the finger now, for the release (`onSettle`): set as it moves. */
  const latest = useRef(sketch)
  const settled = frozen ?? sketch

  useEffect(() => {
    latest.current = sketch
  }, [sketch])
  const currentId = current?.id
  const currentVersion = current?.version
  const reading = useMemo(
    () =>
      settled.points.length > 0
        ? interpretSketch({ sketch: settled, current: currentId && currentVersion ? { id: currentId, version: currentVersion } : undefined })
        : null,
    [settled, currentId, currentVersion],
  )
  const halves = useMemo(() => (sketch.points.length > 2 ? sketchHalves({ sketch }) : null), [sketch])
  const tone = reading && !reading.ok ? readingTone(reading.code) : null
  const layers = layerCount(design)

  const act = (action: HistoryAction) => {
    setFailure(null)
    setGuard(false)
    dispatch(action)
  }

  const after = (event: MethodEvent) => setMethod((now) => methodAfter({ method: now, event }))

  // Opening a drawing isn't a change to it: told from the first edit on, and
  // of each drawing once, whatever else renders the host again.
  const drafted = useRef(history)
  const draft = useRef(onDraft)

  useEffect(() => {
    draft.current = onDraft
  }, [onDraft])
  useEffect(() => {
    if (!dragging && history !== drafted.current) {
      drafted.current = history
      draft.current?.(history.present, history)
    }
  }, [dragging, history])

  // `sketch_refused` (docs/analytics.md): a refusal the person stopped to read, by its code only.
  const [refusals] = useState(() => createSketchRefusalReporter({ track: (event) => void track(event) }))
  const refusedCode = reading && !reading.ok ? reading.code : null
  // Told on every settled edit, so the settle wait starts again while drawing.
  useEffect(() => refusals.show(refusedCode), [refusals, refusedCode, settled])
  useEffect(() => () => refusals.close(), [refusals])

  // The traced picture is an object URL: let it go with the underlay.
  const underlayHref = underlay?.href
  useEffect(() => (underlayHref ? () => URL.revokeObjectURL(underlayHref) : undefined), [underlayHref])

  /** Puts right what is safe to (`settleSketch`), saying so once. */
  const settle = (next: Sketch, { loops }: { loops: boolean }) => {
    const result = loops ? settleSketch({ sketch: next }) : { sketch: next, fixed: [] }
    setNote(result.fixed.length > 0 ? result.fixed.join(' ') : null)
    return result.sketch
  }

  const onReplace = (next: Sketch, cause: 'stroke' | 'point' | 'edit') => {
    // A point being placed is a drawing in progress: nothing to put right yet.
    act({ type: 'replace', sketch: cause === 'point' ? next : settle(next, { loops: true }) })

    if (cause === 'stroke') {
      after({ type: 'stroke' })

      if (stored(STROKE_NOTE_KEY) !== '1') {
        store(STROKE_NOTE_KEY, '1')
        setNote(STROKE_NOTE)
      }
    }
  }

  const onSettle = () => {
    const fixed = settle(latest.current, { loops: true })

    if (fixed !== latest.current) {
      dispatch({ type: 'live', sketch: fixed })
    }

    dispatch({ type: 'settle' })
    setFrozen(null)
  }

  const traced = (result: Traced) => {
    setPhoto(null)
    const start: GarmentTop = looksLikeLegs(result.outline) ? 'waist' : 'neck'
    const anchors = outlineAnchors(result.outline)
    const handles = defaultHandles({ points: result.outline, start })
    act({ type: 'replace', sketch: placeOutline({ points: result.outline, transform: placement({ anchors, handles }) }) })
    setSelected(null)
    setUnderlay({ href: result.href, width: result.width, height: result.height, anchors, handles, start, visible: true })
    after({ type: 'trace' })
  }

  /** The handles moved: the photo and the sketch move with them, as one undo step per drag. */
  const moveHandles = (handles: Anchors, phase: HandlePhase) => {
    if (!underlay) {
      return
    }

    if (phase === 'start' || !handleDrag.current) {
      handleDrag.current = { sketch, transform: placement(underlay) }
      dispatch({ type: 'begin' })
      setFrozen(sketch)
      setFailure(null)
    }

    const base = handleDrag.current
    const next = placement({ anchors: underlay.anchors, handles })
    dispatch({ type: 'live', sketch: moveSketch({ sketch: base.sketch, delta: composeSimilarity(next, invertSimilarity(base.transform)) }) })
    setUnderlay({ ...underlay, handles })

    if (phase === 'end') {
      dispatch({ type: 'settle' })
      setFrozen(null)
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
    setUnderlay((now) => (now ? { ...now, handles, start } : now))
  }

  const newDesign = reading?.ok && current && (reading.template.id !== current.id || reading.template.version !== current.version)

  const make = async (choice?: MadeSketch['choice']) => {
    if (!reading?.ok || busy) {
      return
    }

    // Late edits never lose work: a sketch that leaves this design's garment, on a design with prints, asks first.
    if (newDesign && layers > 0 && !choice) {
      setGuard(true)
      return
    }

    setGuard(false)
    setBusy(true)
    setFailure(null)
    const message = await onMake({ sketch, result: reading, ...(choice ? { choice } : {}), ...(choice === 'copy' && design ? { copyOf: design } : {}) })
    setBusy(false)
    setFailure(message)
  }

  const chooseMethod = (next: SketchMethod) => {
    const seen = (stored(INTRO_KEY) ?? '').split(',').filter(Boolean)

    // Each method's picture plays once by itself, the first time it is chosen; "?" plays it again.
    if (!seen.includes(next)) {
      store(INTRO_KEY, [...seen, next].join(','))
      setLoop(true)
    } else if (next !== method) {
      setLoop(false)
    }

    setMethod(next)
    setSelected(null)
    setNote(null)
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

  const examples = (
    <div className="flex flex-col gap-2" aria-label="Examples" role="group" data-testid="sketch-examples">
      <p className={chromeKickerClass()}>Or start from an example</p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-3">
        {SKETCH_EXAMPLES.map((example) => (
          <button
            key={example.id}
            type="button"
            className="flex min-h-11 flex-col items-center gap-1 border border-flv-line bg-white p-1 font-body text-xs text-flv-ink hover:border-flv-ink"
            onClick={() => {
              act({ type: 'replace', sketch: structuredClone(example.sketch) })
              setSelected(null)
              setNote(null)
              after({ type: 'example' })
            }}
          >
            <ExampleThumb example={example} />
            {example.label}
          </button>
        ))}
      </div>
    </div>
  )

  /** Undo, Redo and Clear sit on the canvas, beside the figure. */
  const canvasButton =
    'inline-flex min-h-11 min-w-11 items-center justify-center border border-flv-line bg-white/95 px-3 font-body text-sm font-medium text-flv-ink shadow-sm hover:border-flv-ink disabled:opacity-40'

  const active = method ? methodInfo(method) : null
  const wide = layout === 'dialog'

  const methodButtons = (
    <div className="bg-flv-paper px-4 pt-3 pb-2" data-testid="sketch-methods">
      <div className="flex items-center gap-2">
        <div
          role="tablist"
          aria-label="How to make the outline"
          className="grid flex-1 gap-1.5"
          style={{ gridTemplateColumns: `repeat(${methods.length}, minmax(0, 1fr))` }}
          onKeyDown={(event: KeyboardEvent) => {
            const at = methods.findIndex((entry) => entry.id === method)
            const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0

            if (step !== 0) {
              event.preventDefault()
              const next = methods[(at + step + methods.length) % methods.length]!
              chooseMethod(next.id)
              document.getElementById(`${ids}-method-${next.id}`)?.focus()
            }
          }}
        >
          {methods.map((entry, index) => (
            <button
              key={entry.id}
              id={`${ids}-method-${entry.id}`}
              type="button"
              role="tab"
              aria-selected={method === entry.id}
              aria-controls={`${ids}-method-panel`}
              tabIndex={method === entry.id || (!method && index === 0) ? 0 : -1}
              className={cn(choiceClass({ selected: method === entry.id, padded: false }), 'px-1')}
              data-testid={`sketch-method-${entry.id}`}
              onClick={() => chooseMethod(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        {active ? (
          <button
            type="button"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-flv-line bg-white font-body text-base font-semibold text-flv-ink hover:border-flv-ink"
            aria-label={loop ? `Hide how ${active.label} works` : `Show how ${active.label} works`}
            aria-expanded={loop}
            data-testid="sketch-method-help"
            onClick={() => setLoop((shown) => !shown)}
          >
            ?
          </button>
        ) : null}
      </div>
    </div>
  )

  const methodInfoPanel = (
    <div className="border-b border-flv-line bg-flv-paper px-4 pb-3">
      <div id={`${ids}-method-panel`} role={active ? 'tabpanel' : undefined} aria-labelledby={active ? `${ids}-method-${active.id}` : undefined}>
        {active ? (
          <div className="flex items-center gap-3">
            {loop ? <MethodLoop gesture={active.gesture} label={`How ${active.label} works`} /> : null}
            <p className={chromeTextClass()} data-testid="sketch-method-sentence">
              {active.sentence}
            </p>
          </div>
        ) : (
          <p className={chromeTextClass()} data-testid="sketch-method-prompt">
            First, choose how you’d like to make the outline.
          </p>
        )}
        {note ? (
          <p role="status" className={cn('mt-2 border-l-2 border-flv-line pl-2', chromeMutedClass())} data-testid="sketch-note">
            {note}
          </p>
        ) : null}
      </div>
    </div>
  )

  const methodTools: ReactNode = active ? (
    <div className="flex flex-col gap-3" data-testid="sketch-method-tools">
      {active.id === 'paper' ? (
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
      {active.id === 'photo' ? photoInput('Upload a photo') : null}
      {(active.id === 'paper' || active.id === 'photo') && underlay ? underlayControls(underlay) : null}
      {active.id === 'digital' || active.id === 'points' ? mirrorSwitch : null}
    </div>
  ) : null

  const canvas = (
    <section
      className={cn(
        'relative min-h-0 bg-white',
        // Side gutters on a phone: the page scrolls past the drawing when a thumb lands beside it.
        wide ? 'h-[62svh] px-6 lg:h-auto lg:border-r lg:border-flv-line lg:px-0' : 'h-[clamp(18rem,calc(100svh-27rem),62svh)] px-6 lg:h-[26rem] lg:px-3',
      )}
      aria-label="Drawing"
    >
      <div className="relative h-full border-x border-flv-line/60 lg:border-x-0">
        <SketchSurface
          sketch={sketch}
          tool={tool}
          build={build}
          labels={reading?.ok && !dragging ? reading.labels : []}
          outline={halves?.ok ? halves.outline : null}
          problem={reading && !reading.ok && reading.at && !dragging ? { at: reading.at, mark: reading.mark, tone: tone ?? 'refuse' } : null}
          selected={selected}
          onSelect={setSelected}
          onBegin={() => {
            act({ type: 'begin' })
            setFrozen(sketch)
          }}
          onLive={(next) => {
            latest.current = next
            dispatch({ type: 'live', sketch: next })
          }}
          onReplace={onReplace}
          onSettle={onSettle}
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
        {method ? (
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
                setNote(null)
                after({ type: 'clear' })
              }}
            >
              Clear
            </button>
          </div>
        ) : null}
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
                store(FIGURE_KEY, entry.id)
              }}
            >
              {entry.label}
            </button>
          ))}
        </div>
        {!method ? (
          // The method comes first: until one is chosen the drawing takes no touches, and the page scrolls over it.
          <div className="absolute inset-0 flex items-center justify-center bg-white/70 p-6" data-testid="sketch-choose-first">
            <p className="max-w-xs bg-white p-3 text-center font-body text-sm text-flv-ink shadow-sm">Choose Draw{methods.length > 2 ? ', Paper, Points or Photo' : ' or Points'} above to start, or pick an example.</p>
          </div>
        ) : sketch.points.length === 0 && !photo ? (
          <p className="pointer-events-none absolute inset-x-8 bottom-3 mx-auto max-w-md bg-white/90 p-3 text-center font-body text-sm text-flv-ink shadow-sm">
            {tool === 'draw'
              ? sketch.mirror
                ? 'Draw the right half of the front in one stroke: from the middle of the neckline, out along the shoulder, round the armhole (or out along a sleeve and back), down the side and along the hem to the middle.'
                : 'Draw the whole outline of the front in one stroke, all the way round.'
              : tool === 'points'
                ? 'Tap to place points in order, from the middle of the neckline round to the middle of the hem.'
                : active?.sentence}
          </p>
        ) : null}
      </div>
    </section>
  )

  const readingPanel = (
    <section className="flex flex-col gap-2" aria-label="What we see" aria-live="polite" data-testid="sketch-reading">
      <p className={chromeKickerClass()}>What we see</p>
      {!reading ? (
        <p className={chromeMutedClass()}>Nothing yet. Make an outline on the figure, or start from an example.</p>
      ) : reading.ok ? (
        <>
          <p className={chromeTextClass()} data-testid="sketch-family">
            {FAMILY_LABELS[reading.family]}
          </p>
          <p className={chromeMutedClass()}>{reading.summary}</p>
          {reading.warnings.length > 0 ? (
            <ul className={cn('flex list-disc flex-col gap-1 pl-5', chromeMutedClass())} data-testid="sketch-warnings">
              {reading.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
          <PatternPreview pattern={reading.pattern} />
        </>
      ) : tone === 'guide' ? (
        <p className={chromeTextClass()} data-testid="sketch-guidance">
          {reading.mark?.label ? <strong className="font-medium">{reading.mark.label}: </strong> : null}
          {reading.message}
        </p>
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
  )

  const footer = (
    <footer className="flex flex-col gap-2 border-t border-flv-line pt-3">
      {newDesign && reading?.ok && !guard ? (
        <p className={chromeMutedClass()} data-testid="sketch-new-design">
          This sketch is {FAMILY_LABELS[reading.family].toLowerCase()}, which your {current?.garment} can’t become, so it opens as a new design. This one
          stays as it is.
        </p>
      ) : null}
      {guard && reading?.ok ? (
        <div role="group" aria-labelledby={`${ids}-guard`} className="flex flex-col gap-2 border border-flv-line bg-white p-3" data-testid="sketch-late-edit-guard">
          <p id={`${ids}-guard`} className={chromeTextClass()}>
            This sketch is {FAMILY_LABELS[reading.family].toLowerCase()}, which your {current?.garment} can’t become, and your design has{' '}
            {layers === 1 ? 'a print' : `${layers} prints`} on it. What should happen to {layers === 1 ? 'it' : 'them'}?
          </p>
          <button type="button" className={cn(quietButton, 'flex-col items-start py-2 text-left')} disabled={busy} onClick={() => void make('keep')}>
            Keep prints where they are
            <span className={chromeMutedClass()}>This design stays as it is; the sketch opens as a new design.</span>
          </button>
          <button type="button" className={cn(quietButton, 'flex-col items-start py-2 text-left')} disabled={busy} onClick={() => void make('copy')}>
            Work on a copy
            <span className={chromeMutedClass()}>A copy of this design, prints and colour included, on the new garment.</span>
          </button>
          <button type="button" className={cn(chromeMutedClass(), 'min-h-11 self-start underline underline-offset-2')} onClick={() => setGuard(false)}>
            Back to the sketch
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="flv-cta inline-flex min-h-11 items-center justify-center px-5 font-body text-sm font-medium disabled:opacity-40"
          disabled={!reading?.ok || busy || dragging}
          onClick={() => void make()}
        >
          {busy ? 'Making it 3D…' : 'Make it 3D'}
        </button>
      )}
      {notice && !failure && !guard ? (
        <p role="status" className={chromeTextClass()} data-testid="sketch-made">
          {notice}
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="font-body text-sm text-flv-accent">
          {failure}
        </p>
      ) : null}
    </footer>
  )

  return (
    <div
      className={cn(
        'flex flex-col outline-none',
        wide && 'lg:grid lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-[auto_auto_minmax(0,1fr)]',
      )}
      role="group"
      aria-labelledby={labelledBy}
      // Takes the focus of a touch on the drawing, so ⌘Z after it undoes the drawing.
      tabIndex={-1}
      data-testid="sketch-editor"
      data-layout={layout}
      data-method={method ?? ''}
      data-dragging={dragging ? 'true' : 'false'}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
          event.preventDefault()
          act({ type: event.shiftKey ? 'redo' : 'undo' })
        }

        // A key the drawing used (undo, an arrow, Delete) isn't the studio's too: it would change the design behind it.
        if (event.defaultPrevented) {
          event.stopPropagation()
        }
      }}
    >
      {/* The buttons stay in reach while the page scrolls on a phone; the sentence and its picture scroll away. */}
      <div className={cn('sticky top-0 z-10', wide && 'lg:static lg:col-span-2')}>{methodButtons}</div>
      <div className={cn(wide && 'lg:col-span-2')}>{methodInfoPanel}</div>
      {canvas}
      <aside className={cn('flex flex-col gap-4 p-4', wide && 'lg:min-h-0 lg:overflow-y-auto')} aria-label="Your sketch">
        {methodTools}
        {!method || sketch.points.length === 0 || method === 'digital' || method === 'points' ? examples : null}
        <p className={chromeMutedClass()}>With the keyboard: Tab to a point, arrows move it (Shift for 2 cm), S smooths it, Delete removes it.</p>
        {readingPanel}
        {footer}
        <TopicFeedback topic="draw-a-garment" />
      </aside>
    </div>
  )
}
