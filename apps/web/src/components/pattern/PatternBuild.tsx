import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'

import { cn } from '../../lib/cn'
import { CLOTH_COLLAR_LABELS, CLOTH_COLLAR_STYLES, addClothCollar, clothCollarIds, removePiece } from '../../lib/pattern/collar-cloth'
import { BODY_ZONES, type BodyZone, describePlacement, nudgePlacement, placeInZone, zoneOf } from '../../lib/pattern/body-zones'
import { type BuildTool, usePatternBuild } from '../../lib/pattern/build-store'
import { PEN_PAD_MM, type PenPoint, addPenPiece, checkPen, pullHandles, smoothPen } from '../../lib/pattern/freehand'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'
import { PATTERN_LIMITS } from '../../lib/pattern/pattern-document'
import { buildSeam, describeSeam, measureSeam, removeSeam, setSeamEase, sidesFromPicks, suggestedEase } from '../../lib/pattern/seam-build'
import { chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'

// Read here, not through studio-flags, so a build with it off leaves the readers out.
const PatternImport = import.meta.env.VITE_FLP_PATTERN_IMPORT === 'true' ? retryableLazy(() => import('./PatternImport')) : null

/**
 * Pattern build (2D-to-3D roadmap steps 2–4, behind
 * `VITE_FLP_PATTERN_BUILD`), loaded only when the flag is on: draw a new
 * piece with a pen, sew edges together (one to one, or one along a
 * chain, with ease), and place pieces on the body before the drape. Every
 * change goes through the editor's commit, so it is one undo step and is
 * refused, with the reason, if the pattern can't be sewn.
 */
export default function PatternBuild({
  pattern,
  onCommit,
  onRefuse,
  onAnnounce,
}: {
  pattern: CanonicalPattern
  onCommit: (pattern: CanonicalPattern, what: string) => boolean
  onRefuse: (message: string) => void
  onAnnounce: (message: string) => void
}) {
  const tool = usePatternBuild((state) => state.tool)
  const setTool = usePatternBuild((state) => state.setTool)
  const [importing, setImporting] = useState(false)
  const tools: { id: BuildTool; label: string }[] = [
    { id: 'draw', label: 'Draw a piece' },
    { id: 'sew', label: 'Sew edges' },
    { id: 'place', label: 'Place on body' },
  ]

  // Leaving the editor closes the tools, so the sheet's clicks are its own again.
  useEffect(() => () => usePatternBuild.getState().setTool(null), [])

  return (
    <fieldset className="flex min-w-0 flex-col gap-2 border border-flv-line px-3 py-2" data-testid="pattern-build">
      <legend className={chromeKickerClass()}>Build</legend>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Build tools">
        {tools.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={tool === entry.id}
            onClick={() => {
              setImporting(false)
              setTool(tool === entry.id ? null : entry.id)
              onAnnounce(tool === entry.id ? `${entry.label} closed` : `${entry.label} open`)
            }}
            className={cn('min-h-11 border px-3', tool === entry.id ? 'border-flv-ink bg-flv-ink text-flv-paper' : 'border-flv-line text-flv-ink hover:text-flv-accent', chromeTextClass())}
          >
            {entry.label}
          </button>
        ))}
        {PatternImport ? (
          <button
            type="button"
            aria-pressed={importing}
            onClick={() => {
              setImporting(!importing)
              setTool(null)
              onAnnounce(importing ? 'Import pattern closed' : 'Import pattern open')
            }}
            className={cn('min-h-11 border px-3', importing ? 'border-flv-ink bg-flv-ink text-flv-paper' : 'border-flv-line text-flv-ink hover:text-flv-accent', chromeTextClass())}
          >
            Import pattern
          </button>
        ) : null}
      </div>
      {PatternImport && importing ? (
        <ToolSuspense fallback={<p className={chromeMutedClass()}>Loading the pattern reader…</p>}>
          <PatternImport pattern={pattern} onCommit={onCommit} onAnnounce={onAnnounce} onClose={() => setImporting(false)} />
        </ToolSuspense>
      ) : null}
      {tool === 'draw' ? <DrawTools pattern={pattern} onCommit={onCommit} onRefuse={onRefuse} /> : null}
      {tool === 'sew' ? <SewTools pattern={pattern} onCommit={onCommit} onRefuse={onRefuse} /> : null}
      {tool === 'place' ? <PlaceTools pattern={pattern} onCommit={onCommit} onRefuse={onRefuse} onAnnounce={onAnnounce} /> : null}
      <CollarTools pattern={pattern} onCommit={onCommit} onRefuse={onRefuse} />
    </fieldset>
  )
}

/**
 * A collar as cloth: a band sewn round the neckline in one chained seam,
 * draped with the garment. It takes over from the swept collar trim.
 */
function CollarTools({
  pattern,
  onCommit,
  onRefuse,
}: {
  pattern: CanonicalPattern
  onCommit: (pattern: CanonicalPattern, what: string) => boolean
  onRefuse: (message: string) => void
}) {
  const current = clothCollarIds({ pattern })[0]
  const label = pattern.pieces.find((piece) => piece.id === current)?.label

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Cloth collar" data-testid="pattern-cloth-collar">
      <span className={chromeMutedClass()}>{label ? `${label} (cloth)` : 'Collar in cloth'}</span>
      {current ? (
        <button
          type="button"
          className={buttonClass}
          onClick={() => {
            const removed = removePiece({ pattern, pieceId: current })
            if (removed.ok) {
              onCommit(removed.pattern, `${label} removed`)
            } else {
              onRefuse(removed.message)
            }
          }}
        >
          Remove collar
        </button>
      ) : (
        CLOTH_COLLAR_STYLES.map((style) => (
          <button
            key={style}
            type="button"
            className={buttonClass}
            onClick={() => {
              const added = addClothCollar({ pattern, style })
              if (added.ok) {
                onCommit(added.pattern, `${CLOTH_COLLAR_LABELS[style]} sewn on`)
              } else {
                onRefuse(added.message)
              }
            }}
          >
            {CLOTH_COLLAR_LABELS[style]}
          </button>
        ))
      )}
    </div>
  )
}

const buttonClass = cn('min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent disabled:opacity-50', chromeTextClass())
const fieldClass = cn('min-h-11 border border-flv-line bg-flv-paper px-2 text-flv-ink', chromeTextClass())
const cm = (mm: number) => `${(mm / 10).toFixed(1)} cm`

type PadDrag = { index: number; part: 'new' | 'point' | 'hi' | 'ho'; pointerId: number }

/** Snap to 5 mm, so a drawn piece keeps tidy numbers. */
const snap = (value: number) => Math.round(value / 5) * 5

/**
 * The pen: click to lay a corner, drag to pull a curve, click the first
 * point to close. Closed, points and handles drag to reshape. By keyboard
 * a crosshair moves with the arrows and Enter lays a point there.
 */
function DrawTools({
  pattern,
  onCommit,
  onRefuse,
}: {
  pattern: CanonicalPattern
  onCommit: (pattern: CanonicalPattern, what: string) => boolean
  onRefuse: (message: string) => void
}) {
  const [points, setPoints] = useState<PenPoint[]>([])
  const [closed, setClosed] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const [cursor, setCursor] = useState<[number, number]>([PEN_PAD_MM.width / 2, PEN_PAD_MM.height / 2])
  const [zone, setZone] = useState<BodyZone>('front')
  const [said, setSaid] = useState('')
  const drag = useRef<PadDrag | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const check = useMemo(() => (closed ? checkPen(points) : null), [closed, points])
  const { width, height } = PEN_PAD_MM
  const full = points.length >= PATTERN_LIMITS.pointsPerPiece

  /** Pad millimetres (y up) for a pointer. */
  function padPoint(event: { clientX: number; clientY: number }): [number, number] | null {
    const matrix = svgRef.current?.getScreenCTM()

    if (!matrix) {
      return null
    }

    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return [Math.max(0, Math.min(width, at.x)), Math.max(0, Math.min(height, height - at.y))]
  }

  function addAt([x, y]: [number, number]) {
    if (full) {
      setSaid(`A piece can have ${PATTERN_LIMITS.pointsPerPiece} points at most.`)
      return null
    }

    const next = [...points, { x: snap(x), y: snap(y) }]
    setPoints(next)
    setSelected(next.length - 1)
    setSaid(`Point ${next.length} at ${cm(snap(x))} across, ${cm(snap(y))} up`)
    return next.length - 1
  }

  function close() {
    if (points.length < 3) {
      setSaid('Lay at least three points first.')
      return
    }

    setClosed(true)
    setSelected(null)
    setSaid('Outline closed. Drag a point or a handle to reshape it.')
  }

  function onPadDown(event: PointerEvent<SVGSVGElement>) {
    if (!event.isPrimary || closed) {
      if (closed) {
        setSelected(null)
      }

      return
    }

    const at = padPoint(event)

    if (!at) {
      return
    }

    event.preventDefault()
    const index = addAt(at)

    if (index !== null) {
      svgRef.current?.setPointerCapture?.(event.pointerId)
      drag.current = { index, part: 'new', pointerId: event.pointerId }
    }
  }

  function onPointDown(event: PointerEvent<SVGElement>, index: number, part: PadDrag['part']) {
    if (!event.isPrimary) {
      return
    }

    event.stopPropagation()
    event.preventDefault()

    // Back to the first point: the outline closes.
    if (!closed && index === 0 && part === 'point' && points.length >= 3) {
      close()
      return
    }

    svgRef.current?.setPointerCapture?.(event.pointerId)
    setSelected(index)
    drag.current = { index, part, pointerId: event.pointerId }
  }

  function onPadMove(event: PointerEvent<SVGSVGElement>) {
    const current = drag.current

    if (!current || current.pointerId !== event.pointerId) {
      return
    }

    const at = padPoint(event)

    if (!at) {
      return
    }

    setPoints((list) =>
      list.map((point, index) => {
        if (index !== current.index) {
          return point
        }

        if (current.part === 'new') {
          return pullHandles(point, at)
        }

        if (current.part === 'point') {
          return { ...point, x: snap(at[0]), y: snap(at[1]) }
        }

        // A handle: a smooth point's other handle stays in line.
        const handle: [number, number] = [Math.round(at[0] - point.x), Math.round(at[1] - point.y)]
        const other = current.part === 'hi' ? 'ho' : 'hi'
        const mirrored: [number, number] | undefined = point.smooth ? [-handle[0], -handle[1]] : point[other]
        return { ...point, [current.part]: handle, ...(mirrored ? { [other]: mirrored } : {}) }
      }),
    )
  }

  function onPadUp() {
    drag.current = null
  }

  function nudgePoint(index: number, dx: number, dy: number) {
    setPoints((list) => list.map((point, at) => (at === index ? { ...point, x: snap(Math.max(0, Math.min(width, point.x + dx))), y: snap(Math.max(0, Math.min(height, point.y + dy))) } : point)))
  }

  function removeAt(index: number) {
    if (closed && points.length <= 3) {
      setSaid('A piece needs at least three points.')
      return
    }

    setPoints((list) => list.filter((_, at) => at !== index))
    setSelected(null)
    setSaid(`Point ${index + 1} removed`)
  }

  function toggleSmooth(index: number) {
    const point = points[index]!

    if (point.smooth) {
      setPoints((list) => list.map((entry, at) => (at === index ? { x: entry.x, y: entry.y } : entry)))
      setSaid(`Point ${index + 1} is a corner`)
    } else {
      const smooth = smoothPen(points, { keep: points.map((_, at) => at).filter((at) => at !== index) })
      setPoints(smooth)
      setSaid(`Point ${index + 1} is smooth`)
    }
  }

  function onPadKey(event: KeyboardEvent<SVGSVGElement>) {
    const step = event.shiftKey ? 50 : 10
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }

    if (moves[event.key] && !closed) {
      event.preventDefault()
      event.stopPropagation()
      const [dx, dy] = moves[event.key]!
      setCursor(([x, y]) => [Math.max(0, Math.min(width, x + dx)), Math.max(0, Math.min(height, y + dy))])
      return
    }

    if ((event.key === 'Enter' || event.key === ' ') && !closed && event.target === event.currentTarget) {
      event.preventDefault()
      event.stopPropagation()
      const first = points[0]

      // At the first point again, Enter closes.
      if (first && points.length >= 3 && Math.hypot(first.x - cursor[0], first.y - cursor[1]) < 15) {
        close()
      } else {
        addAt(cursor)
      }
    }
  }

  function onPointKey(event: KeyboardEvent<SVGElement>, index: number) {
    if (!closed) {
      return
    }

    const step = event.shiftKey ? 25 : 5
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }

    if (moves[event.key]) {
      event.preventDefault()
      event.stopPropagation()
      nudgePoint(index, ...moves[event.key]!)
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      removeAt(index)
    } else if (event.key === 's' || event.key === 'S') {
      event.preventDefault()
      event.stopPropagation()
      toggleSmooth(index)
    }
  }

  function addPiece() {
    const added = addPenPiece({ pattern, points, zone })

    if (!added.ok) {
      onRefuse(added.messages[0]!)
      return
    }

    const label = added.pattern.pieces.at(-1)!.label

    if (onCommit(added.pattern, `Added ${label}, drawn with the pen`)) {
      setPoints([])
      setClosed(false)
      setSelected(null)
      setSaid(`${label} added. Sew it on with Sew edges.`)
      usePatternBuild.getState().setPlacing(added.pieceId)
    }
  }

  const toPad = (x: number, y: number) => `${x} ${height - y}`
  const path = (() => {
    if (points.length === 0) {
      return ''
    }

    const parts = [`M${toPad(points[0]!.x, points[0]!.y)}`]
    const edges = closed ? points.length : points.length - 1

    for (let i = 0; i < edges; i += 1) {
      const a = points[i]!
      const b = points[(i + 1) % points.length]!

      if (a.ho || b.hi) {
        const c1 = toPad(a.x + (a.ho?.[0] ?? 0), a.y + (a.ho?.[1] ?? 0))
        const c2 = toPad(b.x + (b.hi?.[0] ?? 0), b.y + (b.hi?.[1] ?? 0))
        parts.push(`C${c1} ${c2} ${toPad(b.x, b.y)}`)
      } else {
        parts.push(`L${toPad(b.x, b.y)}`)
      }
    }

    return parts.join(' ') + (closed ? ' Z' : '')
  })()
  const grid = []

  for (let mm = 100; mm < width; mm += 100) {
    grid.push(<line key={`x${mm}`} x1={mm} y1={0} x2={mm} y2={height} stroke="currentColor" strokeOpacity={0.12} strokeWidth={1} vectorEffect="non-scaling-stroke" />)
    grid.push(<line key={`y${mm}`} x1={0} y1={mm} x2={width} y2={mm} stroke="currentColor" strokeOpacity={0.12} strokeWidth={1} vectorEffect="non-scaling-stroke" />)
  }

  const shownHandles = selected !== null && points[selected] ? [selected] : []

  return (
    <div className="flex flex-col gap-2" data-testid="pattern-pen">
      <p className={chromeMutedClass()} id="pattern-pen-help">
        {closed
          ? 'Drag a point or its handles to reshape. Focused, a point moves with the arrows; S makes it smooth or a corner; Delete removes it.'
          : 'Click to lay a corner; drag to pull a curve. Click the first point to close. By keyboard: arrows move the crosshair, Enter lays a point.'}
      </p>
      <svg
        ref={svgRef}
        viewBox={`-20 -20 ${width + 40} ${height + 40}`}
        role="application"
        tabIndex={0}
        aria-label={`Pen pad, ${width / 10} by ${height / 10} cm, ${points.length} points${closed ? ', closed' : ''}`}
        aria-describedby="pattern-pen-help"
        className="aspect-square w-full touch-none select-none border border-flv-line bg-flv-paper text-flv-ink outline-none focus-visible:ring-2 focus-visible:ring-flv-accent"
        data-closed={closed}
        data-points={points.length}
        onPointerDown={onPadDown}
        onPointerMove={onPadMove}
        onPointerUp={onPadUp}
        onPointerCancel={onPadUp}
        onKeyDown={onPadKey}
      >
        <rect x={0} y={0} width={width} height={height} fill="transparent" />
        {grid}
        {path ? <path d={path} fill={closed ? 'currentColor' : 'none'} fillOpacity={0.08} stroke="currentColor" strokeWidth={2.5} vectorEffect="non-scaling-stroke" pointerEvents="none" /> : null}
        {shownHandles.flatMap((index) => {
          const point = points[index]!
          return (['hi', 'ho'] as const)
            .filter((part) => point[part])
            .map((part) => {
              const hx = point.x + point[part]![0]
              const hy = point.y + point[part]![1]
              return (
                <g key={`${index}-${part}`}>
                  <line x1={point.x} y1={height - point.y} x2={hx} y2={height - hy} stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                  <rect
                    x={hx - 14}
                    y={height - hy - 14}
                    width={28}
                    height={28}
                    fill="white"
                    stroke="currentColor"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                    className="cursor-move"
                    data-pen-handle={`${index}:${part}`}
                    onPointerDown={(event) => onPointDown(event, index, part)}
                  />
                </g>
              )
            })
        })}
        {points.map((point, index) => {
          const isSelected = selected === index
          const isFirst = index === 0 && !closed && points.length >= 3

          return (
            <g key={index}>
              {/* A wide, invisible ring makes the point easy to grab by touch. */}
              <circle
                cx={point.x}
                cy={height - point.y}
                r={34}
                fill="transparent"
                className={isFirst ? 'cursor-pointer' : 'cursor-move'}
                onPointerDown={(event) => onPointDown(event, index, 'point')}
              />
              <circle
                cx={point.x}
                cy={height - point.y}
                r={isFirst ? 20 : 14}
                fill={isSelected ? 'currentColor' : 'white'}
                stroke={isFirst ? '#c2410c' : 'currentColor'}
                strokeWidth={isFirst ? 4 : 2.5}
                vectorEffect="non-scaling-stroke"
                tabIndex={closed ? 0 : -1}
                role="button"
                aria-label={`Point ${index + 1}, ${cm(point.x)} across, ${cm(point.y)} up${point.smooth ? ', smooth' : ''}`}
                aria-pressed={isSelected}
                className="outline-none focus-visible:stroke-flv-accent"
                data-pen-point={index}
                pointerEvents="none"
                onFocus={() => setSelected(index)}
                onKeyDown={(event) => onPointKey(event, index)}
              />
            </g>
          )
        })}
        {!closed ? (
          <g pointerEvents="none" data-pen-cursor>
            <line x1={cursor[0] - 18} y1={height - cursor[1]} x2={cursor[0] + 18} y2={height - cursor[1]} stroke="#c2410c" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            <line x1={cursor[0]} y1={height - cursor[1] - 18} x2={cursor[0]} y2={height - cursor[1] + 18} stroke="#c2410c" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </g>
        ) : null}
        {check && !check.ok && check.crossing ? (
          <circle cx={check.crossing[0]} cy={height - check.crossing[1]} r={26} fill="none" stroke="#dc2626" strokeWidth={3} vectorEffect="non-scaling-stroke" pointerEvents="none" data-pen-crossing />
        ) : null}
      </svg>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      <div className="flex flex-wrap gap-2">
        {!closed ? (
          <>
            <button type="button" className={buttonClass} disabled={points.length < 3} onClick={close}>
              Close outline
            </button>
            <button type="button" className={buttonClass} disabled={points.length === 0} onClick={() => removeAt(points.length - 1)}>
              Undo point
            </button>
          </>
        ) : (
          <>
            <button type="button" className={buttonClass} onClick={() => setPoints(smoothPen(points))}>
              Smooth curves
            </button>
            {selected !== null && points[selected] ? (
              <button type="button" className={buttonClass} onClick={() => toggleSmooth(selected)}>
                {points[selected]!.smooth ? 'Make corner' : 'Make smooth'}
              </button>
            ) : null}
          </>
        )}
        <button
          type="button"
          className={buttonClass}
          disabled={points.length === 0}
          onClick={() => {
            setPoints([])
            setClosed(false)
            setSelected(null)
            setSaid('Pen pad cleared')
          }}
        >
          Start over
        </button>
      </div>
      {check && !check.ok ? (
        <ul role="alert" className={cn('flex flex-col gap-1 border border-flv-accent px-3 py-2 text-flv-accent', chromeTextClass())} data-testid="pattern-pen-issues">
          {check.messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}
      {closed ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className={chromeMutedClass()}>Starts on</span>
            <select name="pen-zone" value={zone} onChange={(event) => setZone(event.target.value as BodyZone)} className={fieldClass}>
              {BODY_ZONES.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className={buttonClass} disabled={!check?.ok} onClick={addPiece}>
            Add piece
          </button>
        </div>
      ) : null}
    </div>
  )
}

/**
 * Sewing two edges: pick the first side on the sheet, then the edge or
 * edges it's sewn to (keep picking to chain on). Both lengths show as
 * they're picked; ease takes up a longer side.
 */
function SewTools({
  pattern,
  onCommit,
  onRefuse,
}: {
  pattern: CanonicalPattern
  onCommit: (pattern: CanonicalPattern, what: string) => boolean
  onRefuse: (message: string) => void
}) {
  const first = usePatternBuild((state) => state.first)
  const second = usePatternBuild((state) => state.second)
  const slot = usePatternBuild((state) => state.slot)
  const setSlot = usePatternBuild((state) => state.setSlot)
  const clearPicks = usePatternBuild((state) => state.clearPicks)
  const firstSides = useMemo(() => sidesFromPicks({ pattern, picks: first }), [first, pattern])
  const secondSides = useMemo(() => sidesFromPicks({ pattern, picks: second }), [pattern, second])
  const measure = measureSeam({ pattern, first: firstSides, second: secondSides })
  const suggestion = suggestedEase(measure)
  const picksKey = JSON.stringify([first, second])
  // The ease offered follows the picks until it's typed in.
  const [ease, setEase] = useState<{ key: string; mm: number } | null>(null)
  const easeMm = ease?.key === picksKey ? ease.mm : suggestion
  const labelOf = (id: string) => pattern.pieces.find((piece) => piece.id === id)?.label ?? id
  const sideWords = (sides: typeof firstSides) => (sides.length === 0 ? 'nothing yet' : sides.map((side) => labelOf(side.piece)).join(', then '))
  const ready = first.length > 0 && second.length > 0

  function sew() {
    const built = buildSeam({ pattern, first, second, easeMm })

    if (!built.ok) {
      onRefuse(built.message)
      return
    }

    const chained = secondSides.length > 1 ? ` along ${secondSides.length} edges` : ''
    const gathered = easeMm > 0 ? `, ${cm(easeMm)} eased in` : ''

    if (onCommit(built.pattern, `Sewed ${labelOf(firstSides[0]?.piece ?? '')} to ${sideWords(secondSides)}${chained}${gathered}`)) {
      clearPicks()
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid="pattern-sew">
      <p className={chromeMutedClass()}>
        Pick an edge on the pieces above, then the edge it’s sewn to. Keep picking to sew one edge along several (a collar round a neckline). Focused, an edge picks with Enter.
      </p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Picking for">
        {(['first', 'second'] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            role="radio"
            aria-checked={slot === entry}
            onClick={() => setSlot(entry)}
            className={cn('min-h-11 border px-3', slot === entry ? 'border-flv-ink bg-flv-ink text-flv-paper' : 'border-flv-line text-flv-ink', chromeTextClass())}
          >
            {entry === 'first' ? 'First side' : 'Sewn to'}
          </button>
        ))}
      </div>
      <dl className={cn('grid grid-cols-[auto_1fr] gap-x-3 gap-y-1', chromeTextClass())} data-testid="pattern-sew-lengths" data-first={measure.firstMm} data-second={measure.secondMm}>
        <dt className={chromeMutedClass()}>First side</dt>
        <dd>
          {sideWords(firstSides)}
          {first.length > 0 ? `, ${cm(measure.firstMm)}` : ''}
        </dd>
        <dt className={chromeMutedClass()}>Sewn to</dt>
        <dd>
          {sideWords(secondSides)}
          {second.length > 0 ? `, ${cm(measure.secondMm)}` : ''}
        </dd>
        {ready ? (
          <>
            <dt className={chromeMutedClass()}>Difference</dt>
            <dd data-testid="pattern-sew-difference">
              {measure.differenceMm <= measure.toleranceMm ? 'They match.' : `${cm(measure.differenceMm)}; the longer side is gathered by its ease.`}
            </dd>
          </>
        ) : null}
      </dl>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className={chromeMutedClass()}>Ease, mm</span>
          <input
            type="number"
            name="seam-ease"
            min={0}
            max={PATTERN_LIMITS.easeMm.max}
            step={5}
            value={easeMm}
            onChange={(event) => setEase({ key: picksKey, mm: Math.max(0, Math.min(PATTERN_LIMITS.easeMm.max, Number.parseInt(event.target.value, 10) || 0)) })}
            className={cn(fieldClass, 'w-24')}
          />
        </label>
        <button type="button" className={buttonClass} disabled={!ready} onClick={() => setEase({ key: picksKey, mm: suggestion })}>
          Use the difference
        </button>
        <button type="button" className={buttonClass} disabled={!ready} onClick={sew}>
          Sew
        </button>
        <button type="button" className={buttonClass} disabled={first.length + second.length === 0} onClick={clearPicks}>
          Clear picks
        </button>
      </div>
      <SeamList pattern={pattern} onCommit={onCommit} />
    </div>
  )
}

/** Every seam, with its lengths: remove one, or change an eased one's ease. */
function SeamList({ pattern, onCommit }: { pattern: CanonicalPattern; onCommit: (pattern: CanonicalPattern, what: string) => boolean }) {
  return (
    <details className="flex flex-col gap-1" data-testid="pattern-seams">
      <summary className={cn('min-h-11 cursor-pointer py-2', chromeTextClass())}>Seams ({pattern.seams.length})</summary>
      <ul className="flex flex-col gap-1">
        {pattern.seams.map((seam) => (
          <li key={seam.id} className={cn('flex flex-wrap items-center justify-between gap-2', chromeTextClass())} data-seam-row={seam.id}>
            <span>{describeSeam({ pattern, seam })}</span>
            <span className="flex items-center gap-2">
              {seam.ease !== undefined ? (
                <label className="flex items-center gap-1">
                  <span className="sr-only">Ease for seam {seam.id}, mm</span>
                  <input
                    type="number"
                    min={0}
                    max={PATTERN_LIMITS.easeMm.max}
                    step={5}
                    defaultValue={seam.ease}
                    onBlur={(event) => {
                      const mm = Number.parseInt(event.target.value, 10) || 0

                      if (mm !== seam.ease) {
                        onCommit(setSeamEase({ pattern, seamId: seam.id, easeMm: mm }), `Ease on seam ${seam.id} set to ${cm(mm)}`)
                      }
                    }}
                    className={cn(fieldClass, 'w-20')}
                  />
                </label>
              ) : null}
              <button type="button" className={buttonClass} aria-label={`Remove seam ${seam.id}`} onClick={() => onCommit(removeSeam({ pattern, seamId: seam.id }), `Removed seam ${seam.id}`)}>
                Remove
              </button>
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** How long nudges wait to settle before they're committed (and re-drape). */
const NUDGE_SETTLE_MS = 600

/**
 * Placing a piece: drag its chip onto a body zone (or pick a zone), then
 * turn and nudge it in 3D. The 3D stage shows where it starts while the
 * tools are open; the drape starts there.
 */
function PlaceTools({
  pattern,
  onCommit,
  onRefuse,
  onAnnounce,
}: {
  pattern: CanonicalPattern
  onCommit: (pattern: CanonicalPattern, what: string) => boolean
  onRefuse: (message: string) => void
  onAnnounce: (message: string) => void
}) {
  const placing = usePatternBuild((state) => state.placing)
  const pending = usePatternBuild((state) => state.pending)
  const setPlacing = usePatternBuild((state) => state.setPlacing)
  const setPending = usePatternBuild((state) => state.setPending)
  const pieceId = placing && pattern.pieces.some((piece) => piece.id === placing) ? placing : pattern.pieces.at(-1)!.id
  const shown = pending ?? pattern
  const piece = shown.pieces.find((entry) => entry.id === pieceId)!
  const zone = zoneOf(piece.place)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [chip, setChip] = useState<{ x: number; y: number; over: BodyZone | null } | null>(null)
  // The editor's commit is a new function each render; settling nudges use the latest.
  const commitRef = useRef(onCommit)

  useEffect(() => {
    commitRef.current = onCommit
  }, [onCommit])

  // Unsettled nudges are committed when the tools close.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current)
        const left = usePatternBuild.getState().pending

        if (left) {
          commitRef.current(left, 'Moved a piece on the body')
          usePatternBuild.getState().setPending(null)
        }
      }
    },
    [],
  )

  function moveTo(next: BodyZone) {
    const label = BODY_ZONES.find((entry) => entry.id === next)!.label
    setPending(null)

    if (onCommit(placeInZone({ pattern, pieceId, zone: next }), `${piece.label} placed on the ${label.toLowerCase()}`)) {
      onAnnounce(`${piece.label} placed on the ${label.toLowerCase()}`)
    }
  }

  function nudge(change: { dx?: number; dy?: number; dz?: number; drot?: number }) {
    const next = nudgePlacement({ pattern: usePatternBuild.getState().pending ?? pattern, pieceId, ...change })
    setPending(next)

    if (timer.current) {
      clearTimeout(timer.current)
    }

    timer.current = setTimeout(() => {
      timer.current = null
      const settled = usePatternBuild.getState().pending

      if (settled) {
        commitRef.current(settled, `Moved ${piece.label}: ${describePlacement(settled.pieces.find((entry) => entry.id === pieceId)!.place)}`)
        setPending(null)
      }
    }, NUDGE_SETTLE_MS)
  }

  function onNudgeKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 50 : 10
    const keys: Record<string, Parameters<typeof nudge>[0]> = {
      ArrowLeft: { dx: -step },
      ArrowRight: { dx: step },
      ArrowUp: { dy: step },
      ArrowDown: { dy: -step },
      PageUp: { dz: step },
      PageDown: { dz: -step },
      '[': { drot: event.shiftKey ? -15 : -5 },
      ']': { drot: event.shiftKey ? 15 : 5 },
    }
    const change = keys[event.key]

    if (change) {
      event.preventDefault()
      event.stopPropagation()
      nudge(change)
    }
  }

  function zoneAt(x: number, y: number): BodyZone | null {
    const element = document.elementFromPoint(x, y)?.closest<SVGElement>('[data-zone]')
    return (element?.dataset.zone as BodyZone | undefined) ?? null
  }

  const nudges: { label: string; change: Parameters<typeof nudge>[0]; text: string }[] = [
    { label: 'Move left', change: { dx: -10 }, text: '←' },
    { label: 'Move right', change: { dx: 10 }, text: '→' },
    { label: 'Move up', change: { dy: 10 }, text: '↑' },
    { label: 'Move down', change: { dy: -10 }, text: '↓' },
    { label: 'Move out from the body', change: { dz: 10 }, text: 'Out' },
    { label: 'Move in towards the body', change: { dz: -10 }, text: 'In' },
    { label: 'Turn anticlockwise', change: { drot: 5 }, text: '↺' },
    { label: 'Turn clockwise', change: { drot: -5 }, text: '↻' },
  ]

  return (
    <div className="flex flex-col gap-2" data-testid="pattern-place">
      <label className="flex flex-col gap-1">
        <span className={chromeMutedClass()}>Piece</span>
        <select name="place-piece" value={pieceId} onChange={(event) => setPlacing(event.target.value)} className={fieldClass}>
          {pattern.pieces.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={cn(buttonClass, 'self-start')}
        onClick={() => {
          const removed = removePiece({ pattern, pieceId })
          if (!removed.ok) {
            onRefuse(removed.message)
          } else if (onCommit(removed.pattern, `${piece.label} removed`)) {
            setPlacing(null)
          }
        }}
      >
        Remove {piece.label}
      </button>
      <p className={chromeMutedClass()} data-testid="pattern-place-now">
        {describePlacement(piece.place)}
      </p>
      <div className="flex flex-wrap items-start gap-3">
        <button
          type="button"
          className={cn(buttonClass, 'touch-none cursor-grab')}
          aria-label={`${piece.label}: drag onto the body, or pick a zone`}
          data-testid="pattern-place-chip"
          onPointerDown={(event) => {
            if (!event.isPrimary) {
              return
            }

            ;(event.target as Element).setPointerCapture?.(event.pointerId)
            setChip({ x: event.clientX, y: event.clientY, over: null })
          }}
          onPointerMove={(event) => {
            if (chip) {
              setChip({ x: event.clientX, y: event.clientY, over: zoneAt(event.clientX, event.clientY) })
            }
          }}
          onPointerUp={(event) => {
            const over = chip ? zoneAt(event.clientX, event.clientY) : null
            setChip(null)

            if (over) {
              moveTo(over)
            }
          }}
          onPointerCancel={() => setChip(null)}
        >
          {piece.label}
        </button>
        <BodyMap current={zone} over={chip?.over ?? null} onPick={moveTo} />
      </div>
      {chip ? (
        <span
          className={cn('pointer-events-none fixed z-[200] border border-flv-ink bg-flv-paper px-2 py-1 shadow', chromeTextClass())}
          style={{ left: chip.x + 12, top: chip.y + 12 }}
          aria-hidden
        >
          {piece.label}
        </span>
      ) : null}
      <div
        className="flex flex-wrap gap-2"
        role="group"
        tabIndex={0}
        aria-label={`Turn and nudge ${piece.label}: arrows move it 1 cm (5 with Shift), Page Up and Page Down move it out and in, [ and ] turn it.`}
        onKeyDown={onNudgeKey}
        data-testid="pattern-place-nudge"
      >
        {nudges.map((entry) => (
          <button key={entry.label} type="button" aria-label={entry.label} title={entry.label} className={cn(buttonClass, 'min-w-11', entry.text.length === 1 ? 'text-lg' : '')} onClick={() => nudge(entry.change)}>
            {entry.text}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * The body from the front, its zones as buttons. The wearer's left arm is
 * on the viewer's right, as when facing someone.
 */
function BodyMap({ current, over, onPick }: { current: BodyZone | null; over: BodyZone | null; onPick: (zone: BodyZone) => void }) {
  // Boxes in a 200 × 300 figure: x, y, width, height.
  const shapes: Record<BodyZone, [number, number, number, number]> = {
    front: [70, 50, 60, 75],
    back: [70, 128, 60, 22],
    'arm-right': [32, 52, 34, 90],
    'arm-left': [134, 52, 34, 90],
    hips: [66, 153, 68, 35],
    'leg-right': [66, 192, 32, 100],
    'leg-left': [102, 192, 32, 100],
  }

  return (
    <svg viewBox="0 0 200 300" className="h-56 w-auto text-flv-ink sm:h-64" role="group" aria-label="Body zones, seen from the front">
      <circle cx={100} cy={26} r={18} fill="none" stroke="currentColor" strokeOpacity={0.4} />
      {BODY_ZONES.map((entry) => {
        const [x, y, w, h] = shapes[entry.id]
        const active = current === entry.id
        const hovered = over === entry.id
        // The arms and legs are too narrow for their name on one line.
        const words = w < 50 ? entry.label.split(' ') : [entry.label]

        return (
          <g
            key={entry.id}
            role="button"
            tabIndex={0}
            aria-label={entry.label}
            aria-pressed={active}
            data-zone={entry.id}
            className="cursor-pointer outline-none focus-visible:[&>rect]:stroke-flv-accent"
            onClick={() => onPick(entry.id)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
                onPick(entry.id)
              }
            }}
          >
            <rect x={x} y={y} width={w} height={h} rx={8} fill="currentColor" fillOpacity={active ? 0.35 : hovered ? 0.25 : 0.08} stroke="currentColor" strokeWidth={active ? 2.5 : 1} />
            {/* Its whole name, a word a line in the narrow limbs, so what shows is what a reader says (WCAG 2.5.3; it showed "L arm"). */}
            <text x={x + w / 2} y={y + h / 2 + 4 - ((words.length - 1) * 14) / 2} textAnchor="middle" fontSize={12} fill="currentColor" pointerEvents="none">
              {words.map((word, index) => (
                <tspan key={word} x={x + w / 2} dy={index === 0 ? 0 : 14}>
                  {/* A space between the words, so the text reads "Left arm", not "Leftarm". */}
                  {index === 0 ? word : ` ${word}`}
                </tspan>
              ))}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
