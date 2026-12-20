import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'

import { FIGURE, FIGURE_GUIDES, type FigureBuild, type FigureShape, figureShapes } from '../../lib/sketch/figure'
import type { PartLabel } from '../../lib/sketch/interpret'
import { type Pt, type SketchPoint, pathData, strokeToPoints } from '../../lib/sketch/path'
import { type RefusalMark, type Sketch, clampPoint, maxPoints } from '../../lib/sketch/sketch'

/**
 * The drawing surface: the figure to scale, guide lines at the shoulder,
 * underarm, waist, hip and knee, and the sketch over it. Draw a stroke
 * freehand (it becomes a few editable points) or place points one by one;
 * drag a point to move it, tap it twice to make it smooth or a corner.
 * By keyboard, each point is a stop: arrows move it (Shift for bigger
 * steps), S toggles smooth, Delete removes it.
 */
export type SketchTool = 'draw' | 'points' | 'edit'

/** A photo of a paper sketch under the figure, and the two handles that place it (`lib/sketch/underlay.ts`). */
export type SurfaceUnderlay = {
  href: string
  /** The picture's size, mm. */
  width: number
  height: number
  /** Its place on the surface: an SVG transform. */
  transform: string
  visible: boolean
  handles: { top: Pt; bottom: Pt }
  /** What the top handle marks: "Neck" or "Waist". */
  topLabel: string
}

export type HandleName = 'top' | 'bottom'
export type HandlePhase = 'start' | 'move' | 'end'

const H = FIGURE.height
const W = FIGURE.width
/** Sketch millimetres to SVG units: y runs down in SVG. */
const map = (x: number, y: number): Pt => [x, H - y]

/** Before anything is drawn: where each part of a top goes, in order. */
const STEPS: readonly { label: string; at: Pt }[] = [
  { label: '1 Neckline', at: [20, 1405] },
  { label: '2 Shoulder', at: [120, 1500] },
  { label: '3 Armhole or sleeve', at: [255, 1350] },
  { label: '4 Side seam', at: [240, 1060] },
  { label: '5 Hem', at: [90, 760] },
]

/** One of the body's shapes, `grow` mm larger all round (for the silhouette's outline). */
function FigureShapeView({ shape, grow = 0 }: { shape: FigureShape; grow?: number }) {
  if (shape.kind === 'ellipse') {
    const [cx, cy] = map(shape.cx, shape.cy)
    return <ellipse cx={cx} cy={cy} rx={shape.rx + grow} ry={shape.ry + grow} />
  }

  const { ax, ay, bx, by, r, sx } = shape

  if (ax === bx) {
    // Upright: a rounded box, wider by its squash.
    const top = map(0, Math.max(ay, by) + r)[1] - grow
    return (
      <rect x={ax - r * sx - grow} y={top} width={2 * (r * sx + grow)} height={Math.abs(by - ay) + 2 * (r + grow)} rx={r * sx + grow} ry={r + grow} />
    )
  }

  const [x1, y1] = map(ax, ay)
  const [x2, y2] = map(bx, by)
  return <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={2 * (r + grow)} strokeLinecap="round" stroke="currentColor" />
}

/** The silhouette's outline, mm: drawn as each shape grown by this, under the shapes themselves, so only the body's edge shows. */
const SILHOUETTE_EDGE = 5

/** Red for an outline that can't be sewn; slate for guidance, a next step rather than a mistake (`readingTone`). */
const TONE_COLOURS = { refuse: 'var(--color-flv-accent)', guide: '#4b5563' } as const
export type ProblemTone = keyof typeof TONE_COLOURS

/** A label on the canvas with a white halo, so it reads over lines and the figure. */
function HaloText({ x, y, children, size = 30, anchor = 'start', colour }: { x: number; y: number; children: string; size?: number; anchor?: 'start' | 'end'; colour: string }) {
  return (
    <text x={x} y={y} fontSize={size} fontWeight={600} textAnchor={anchor} className="font-body" fill={colour} stroke="#ffffff" strokeWidth={9} paintOrder="stroke">
      {children}
    </text>
  )
}

/**
 * Where a refusal is (client feedback, 11 Dec, clips 9 and 10): the stretch
 * of outline at fault highlighted and named, every crossing numbered, and a
 * dashed line to reach where there is one (the hem's least width, the waist).
 */
function ProblemMark({ at, mark, tone }: { at: Pt; mark?: RefusalMark; tone: ProblemTone }) {
  const PROBLEM = TONE_COLOURS[tone]
  const [x, y] = map(...at)
  // Labels go to the outside of the figure, away from the centre line.
  const outward = at[0] < 0 ? -1 : 1
  const crossings = mark?.crossings ?? []

  return (
    <g aria-hidden="true" data-testid="sketch-problem" data-label={mark?.label ?? ''} data-tone={tone}>
      {mark?.ghost ? (
        <g data-testid="sketch-problem-ghost">
          <line
            x1={mark.ghost[0][0]}
            y1={H - mark.ghost[0][1]}
            x2={mark.ghost[1][0]}
            y2={H - mark.ghost[1][1]}
            stroke={PROBLEM}
            strokeOpacity={0.75}
            strokeWidth={5}
            strokeDasharray="16 12"
          />
          <circle cx={mark.ghost[1][0]} cy={H - mark.ghost[1][1]} r={10} fill="none" stroke={PROBLEM} strokeWidth={4} />
          <HaloText x={mark.ghost[1][0] + (mark.ghost[1][0] < 0 ? -20 : 20)} y={H - mark.ghost[1][1] + 44} size={26} anchor={mark.ghost[1][0] < 0 ? 'end' : 'start'} colour={PROBLEM}>
            Reach here
          </HaloText>
        </g>
      ) : null}
      {mark?.span && mark.span.length > 1 ? (
        <polyline
          points={mark.span.map(([px, py]) => `${px.toFixed(1)},${(H - py).toFixed(1)}`).join(' ')}
          fill="none"
          stroke={PROBLEM}
          strokeOpacity={0.3}
          strokeWidth={26}
          strokeLinecap="round"
          strokeLinejoin="round"
          data-testid="sketch-problem-span"
        />
      ) : null}
      {crossings.length > 0 ? (
        crossings.map(([cx, cy], index) => (
          <g key={`${cx},${cy}`} data-testid="sketch-problem-crossing">
            <circle cx={cx} cy={H - cy} r={30} fill="#ffffff" stroke={PROBLEM} strokeWidth={6} />
            <text x={cx} y={H - cy + 11} fontSize={32} fontWeight={700} textAnchor="middle" className="font-body" fill={PROBLEM}>
              {String(index + 1)}
            </text>
          </g>
        ))
      ) : (
        <>
          <circle cx={x} cy={y} r={30} fill="none" stroke={PROBLEM} strokeWidth={6} />
          <circle cx={x} cy={y} r={8} fill={PROBLEM} />
        </>
      )}
      {mark?.label ? (
        <g data-testid="sketch-problem-label">
          <HaloText x={x + outward * 44} y={y - 34} anchor={outward < 0 ? 'end' : 'start'} colour={PROBLEM}>
            {mark.label}
          </HaloText>
        </g>
      ) : null}
    </g>
  )
}

function describePoint(point: SketchPoint, index: number, count: number) {
  const across = point.x === 0 ? 'on the centre line' : `${(Math.abs(point.x) / 10).toFixed(1)} cm ${point.x > 0 ? 'right of' : 'left of'} centre`
  return `Point ${index + 1} of ${count}, ${across}, ${(point.y / 10).toFixed(1)} cm up, ${point.smooth ? 'smooth' : 'corner'}`
}

export function SketchSurface({
  sketch,
  tool,
  build = 'female',
  labels,
  outline,
  problem,
  selected,
  onSelect,
  onBegin,
  onLive,
  onReplace,
  onSettle,
  underlay,
  onHandle,
}: {
  sketch: Sketch
  tool: SketchTool
  /** The figure drawn under the sketch. */
  build?: FigureBuild
  /** Parts of the outline as read, labelled on the right half. */
  labels: PartLabel[]
  /** The whole outline, when it reads as one, to shade. */
  outline: Pt[] | null
  /** Where a refusal (or guidance) points, what it marks there, and in which tone. */
  problem: { at: Pt; mark?: RefusalMark; tone?: ProblemTone } | null
  selected: number | null
  onSelect: (index: number | null) => void
  /** Before a drag: the sketch as it was, for undo. */
  onBegin: () => void
  /** During a drag: the sketch now, not yet its own undo step. */
  onLive: (sketch: Sketch) => void
  /**
   * One whole change, its own undo step: a freehand stroke lifted
   * (`stroke`), a point placed (`point`), or a point edited (`edit`).
   */
  onReplace: (sketch: Sketch, cause: 'stroke' | 'point' | 'edit') => void
  /** A drag ended. */
  onSettle: () => void
  underlay?: SurfaceUnderlay | null
  /** A handle dragged (or moved by keyboard) to `at`, sketch mm. */
  onHandle?: (name: HandleName, at: Pt, phase: HandlePhase) => void
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [stroke, setStroke] = useState<Pt[] | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const [handle, setHandle] = useState<HandleName | null>(null)
  const lastTap = useRef<{ index: number; at: number } | null>(null)
  // Millimetres per screen pixel, so a point's finger target stays 44 px across on a phone.
  const [mmPerPx, setMmPerPx] = useState(2)
  const { mirror, points } = sketch
  const shapes = useMemo(() => figureShapes(build), [build])

  useEffect(() => {
    const node = svg.current

    if (!node || typeof ResizeObserver === 'undefined') {
      return
    }

    const measure = () => {
      const { width, height } = node.getBoundingClientRect()

      if (width > 0 && height > 0) {
        setMmPerPx(Math.max(W / width, H / height))
      }
    }

    const observer = new ResizeObserver(measure)
    observer.observe(node)
    measure()
    return () => observer.disconnect()
  }, [])

  const toSketch = (event: PointerEvent): SketchPoint => {
    const node = svg.current!
    const matrix = node.getScreenCTM()

    if (!matrix) {
      return { x: 0, y: 0 }
    }

    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return { x: at.x, y: H - at.y }
  }

  const toggleSmooth = (index: number) =>
    points.map((entry, at) => (at === index ? clampPoint({ point: { ...entry, smooth: !entry.smooth }, mirror }) : entry))

  const movePoint = (index: number, to: SketchPoint) =>
    points.map((point, at) => (at === index ? clampPoint({ point: { ...to, smooth: point.smooth }, mirror }) : point))

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) {
      return
    }

    const target = (event.target as Element).closest('[data-sketch-point]')
    svg.current!.setPointerCapture(event.pointerId)
    const handleTarget = (event.target as Element).closest('[data-capture-handle]')

    if (handleTarget && onHandle) {
      const name = handleTarget.getAttribute('data-capture-handle') as HandleName
      const at = toSketch(event)
      setHandle(name)
      onHandle(name, [at.x, at.y], 'start')
      return
    }

    if (target) {
      const index = Number(target.getAttribute('data-sketch-point'))
      const now = event.timeStamp
      const tap = lastTap.current
      lastTap.current = { index, at: now }

      // A second tap on the same point: smooth it, or make it a corner.
      if (tap && tap.index === index && now - tap.at < 350) {
        lastTap.current = null
        onReplace({ ...sketch, points: toggleSmooth(index) }, 'edit')
        return
      }

      onSelect(index)
      onBegin()
      setDragging(index)
      return
    }

    // Editing a traced outline: the empty canvas only lets go of the point.
    if (tool === 'edit') {
      onSelect(null)
      return
    }

    const at = toSketch(event)

    if (tool === 'points') {
      if (points.length >= maxPoints({ mirror })) {
        return
      }

      onReplace({ ...sketch, points: [...points, clampPoint({ point: at, mirror })] }, 'point')
      onSelect(points.length)
      return
    }

    onSelect(null)
    setStroke([[at.x, at.y]])
  }

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (handle && onHandle) {
      const at = toSketch(event)
      onHandle(handle, [at.x, at.y], 'move')
    } else if (dragging !== null) {
      onLive({ ...sketch, points: movePoint(dragging, toSketch(event)) })
    } else if (stroke) {
      const at = toSketch(event)
      setStroke([...stroke, [at.x, at.y]])
    }
  }

  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    if (handle && onHandle) {
      const at = toSketch(event)
      onHandle(handle, [at.x, at.y], 'end')
      setHandle(null)
      return
    }

    if (stroke && stroke.length > 2) {
      const drawn = strokeToPoints({ samples: stroke, closed: !mirror, maxPoints: maxPoints({ mirror }) })
      onReplace({ ...sketch, points: drawn.map((point) => clampPoint({ point, mirror })) }, 'stroke')
    }

    if (dragging !== null) {
      onSettle()
    }

    setStroke(null)
    setDragging(null)
  }

  const onPointKey = (event: KeyboardEvent, index: number) => {
    const point = points[index]!
    const step = event.shiftKey ? 20 : 5
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
    const move = moves[event.key]

    if (move) {
      event.preventDefault()
      onReplace({ ...sketch, points: movePoint(index, { x: point.x + move[0], y: point.y + move[1] }) }, 'edit')
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      onReplace({ ...sketch, points: points.filter((_, at) => at !== index) }, 'edit')
      onSelect(points.length > 1 ? Math.max(0, index - 1) : null)
    } else if (event.key === 's' || event.key === 'S') {
      event.preventDefault()
      onReplace({ ...sketch, points: toggleSmooth(index) }, 'edit')
    }
  }

  const onHandleKey = (event: KeyboardEvent, name: HandleName) => {
    const step = event.shiftKey ? 20 : 5
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
    const move = moves[event.key]

    if (move && underlay && onHandle) {
      event.preventDefault()
      const [x, y] = underlay.handles[name]
      const to: Pt = [x + move[0], y + move[1]]
      onHandle(name, [x, y], 'start')
      onHandle(name, to, 'end')
    }
  }

  const mirrored = mirror && points.length > 1 ? points.map((point) => ({ ...point, x: -point.x })) : null
  const shade = outline ? `${outline.map(([x, y], index) => `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${(H - y).toFixed(1)}`).join(' ')} Z` : ''

  return (
    <svg
      ref={svg}
      viewBox={`${-W / 2} 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid meet"
      // Paper in both themes, so the figure, the ink and a photo under them read the same.
      data-light-surface
      className="h-full w-full touch-none bg-white select-none"
      style={{ cursor: tool === 'draw' ? 'crosshair' : tool === 'points' ? 'copy' : 'default' }}
      role="group"
      aria-label={`Drawing surface: ${mirror ? 'draw the right half of the garment; the left half mirrors it' : 'draw the whole outline'}. ${points.length} points.`}
      data-testid="sketch-surface"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {/* The body as one silhouette: every shape grown a little in the edge colour, then the shapes on top. */}
      <g aria-hidden="true" data-testid="sketch-figure" data-build={build}>
        <g className="text-[#9ba1ab]" fill="#9ba1ab">
          {shapes.map((shape) => (
            <FigureShapeView key={shape.name} shape={shape} grow={SILHOUETTE_EDGE} />
          ))}
        </g>
        <g className="text-[#e9ebef]" fill="#e9ebef">
          {shapes.map((shape) => (
            <FigureShapeView key={shape.name} shape={shape} />
          ))}
        </g>
      </g>
      <g aria-hidden="true" className="font-body" fontSize={30}>
        <line x1={0} y1={0} x2={0} y2={H} stroke="#a3a9b3" strokeWidth={2} strokeDasharray="12 10" />
        {FIGURE_GUIDES.map((guide) => (
          <g key={guide.id} data-testid={`sketch-level-${guide.id}`}>
            <line x1={-W / 2} x2={W / 2} y1={H - guide.y} y2={H - guide.y} stroke="#8a909b" strokeWidth={2} strokeDasharray="10 8" />
            {/* On the right edge: the left is where Undo, Redo and Clear sit. */}
            <text
              x={W / 2 - 14}
              y={H - guide.y - 10}
              textAnchor="end"
              fill="#3d434e"
              fontWeight={500}
              stroke="#ffffff"
              strokeWidth={8}
              paintOrder="stroke"
            >
              {guide.label}
            </text>
          </g>
        ))}
      </g>
      {underlay?.visible ? (
        <image
          href={underlay.href}
          x={0}
          y={0}
          width={underlay.width}
          height={underlay.height}
          preserveAspectRatio="none"
          transform={underlay.transform}
          opacity={0.6}
          style={{ mixBlendMode: 'multiply' }}
          aria-hidden="true"
          data-testid="sketch-underlay"
        />
      ) : null}
      {points.length === 0 && !stroke && !underlay ? (
        <g aria-hidden="true" className="font-body" fontSize={30} fill="var(--color-flv-muted)">
          {STEPS.map((step) => (
            <text key={step.label} x={step.at[0]} y={H - step.at[1]}>
              {step.label}
            </text>
          ))}
        </g>
      ) : null}
      {shade ? <path d={shade} fill="rgba(224, 20, 31, 0.07)" stroke="none" aria-hidden="true" /> : null}
      {mirrored ? (
        <path d={pathData({ points: mirrored, closed: false, map })} fill="none" stroke="var(--color-flv-ink)" strokeOpacity={0.35} strokeWidth={4} strokeDasharray="14 10" aria-hidden="true" />
      ) : null}
      {points.length > 1 ? (
        <path d={pathData({ points, closed: !mirror, map })} fill="none" stroke="var(--color-flv-ink)" strokeWidth={6} strokeLinejoin="round" aria-hidden="true" data-testid="sketch-path" />
      ) : null}
      {stroke ? (
        <polyline points={stroke.map(([x, y]) => `${x.toFixed(1)},${(H - y).toFixed(1)}`).join(' ')} fill="none" stroke="var(--color-flv-accent)" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
      ) : null}
      {labels.map((label) => (
        <text
          key={label.part}
          x={label.at[0] + 26}
          y={H - label.at[1]}
          fontSize={28}
          className="font-body"
          fill="var(--color-flv-flare-ink)"
          stroke="var(--color-flv-paper)"
          strokeWidth={8}
          paintOrder="stroke"
          aria-hidden="true"
        >
          {label.part}
        </text>
      ))}
      {problem ? <ProblemMark at={problem.at} mark={problem.mark} tone={problem.tone ?? 'refuse'} /> : null}
      {points.map((point, index) => {
        const [x, y] = map(point.x, point.y)
        const active = selected === index
        // At least 12 and 9 screen px, so a point is visible on a phone.
        const size = Math.max(active ? 22 : 16, (active ? 12 : 9) * mmPerPx)

        return (
          <g
            key={index}
            data-sketch-point={index}
            role="button"
            tabIndex={0}
            aria-label={describePoint(point, index, points.length)}
            aria-pressed={active}
            aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown S Delete"
            className="cursor-grab outline-none focus-visible:[&>*]:stroke-flv-accent"
            onFocus={() => onSelect(index)}
            onKeyDown={(event) => onPointKey(event, index)}
          >
            {/* A larger, invisible target for fingers. */}
            <circle cx={x} cy={y} r={Math.max(44, 22 * mmPerPx)} fill="transparent" />
            {point.smooth ? (
              <circle cx={x} cy={y} r={size} fill={active ? 'var(--color-flv-accent)' : 'var(--color-flv-paper)'} stroke="var(--color-flv-ink)" strokeWidth={5} />
            ) : (
              <rect x={x - size} y={y - size} width={size * 2} height={size * 2} fill={active ? 'var(--color-flv-accent)' : 'var(--color-flv-paper)'} stroke="var(--color-flv-ink)" strokeWidth={5} />
            )}
          </g>
        )
      })}
      {underlay && onHandle
        ? (['top', 'bottom'] as const).map((name) => {
            const [x, y] = map(...underlay.handles[name])
            const label = name === 'top' ? underlay.topLabel : 'Hem'
            const size = Math.max(20, 11 * mmPerPx)

            return (
              <g
                key={name}
                data-capture-handle={name}
                role="button"
                tabIndex={0}
                aria-label={`${label} handle, ${(underlay.handles[name][1] / 10).toFixed(1)} cm up: drag it, or use the arrow keys, to line the photo up`}
                aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
                className="cursor-grab outline-none focus-visible:[&>circle]:stroke-flv-ink"
                onKeyDown={(event) => onHandleKey(event, name)}
                data-testid={`capture-handle-${name}`}
              >
                <circle cx={x} cy={y} r={Math.max(44, 22 * mmPerPx)} fill="transparent" />
                <line x1={x - size * 1.8} x2={x + size * 1.8} y1={y} y2={y} stroke="#1f6feb" strokeWidth={5} />
                <circle cx={x} cy={y} r={size} fill="#ffffff" stroke="#1f6feb" strokeWidth={6} />
                <text
                  x={x + size * 2.2}
                  y={y + 10}
                  fontSize={30}
                  className="font-body"
                  fill="#1f6feb"
                  stroke="var(--color-flv-paper)"
                  strokeWidth={8}
                  paintOrder="stroke"
                  aria-hidden="true"
                >
                  {label}
                </text>
              </g>
            )
          })
        : null}
    </svg>
  )
}
