import { useEffect, useState } from 'react'

import type { MethodGesture } from '../../lib/sketch/methods'

/**
 * A method's gesture as a short silent loop (client, 18 Dec: show, don't
 * explain): a stroke drawn and turning into points; a point dragged and the
 * line following it; a photo with its outline traced over it. Plain SVG
 * and CSS, about 2 s a loop, no animation library. With reduced motion
 * asked for, the last frame shows still: the points on the line.
 */

/** Half a tee, as drawn on the figure: neckline, shoulder, sleeve, side, hem. */
const HALF_TEE = 'M 60 14 Q 68 16 72 10 L 92 16 L 108 34 L 98 40 L 92 34 L 92 70 L 60 70'
const TEE_POINTS: readonly [number, number][] = [
  [60, 14],
  [72, 10],
  [92, 16],
  [108, 34],
  [98, 40],
  [92, 34],
  [92, 70],
  [60, 70],
]

function useReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)'
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true)

  useEffect(() => {
    const media = window.matchMedia?.(query)

    if (!media) {
      return
    }

    const update = () => setReduced(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  return reduced
}

// Each loop's default style is its last frame, so with no animation (reduced motion) it reads still.
const STYLES = `
@keyframes flv-loop-draw { 0% { stroke-dashoffset: 260 } 55%, 100% { stroke-dashoffset: 0 } }
@keyframes flv-loop-pop { 0%, 55% { opacity: 0; transform: scale(0.2) } 70%, 100% { opacity: 1; transform: scale(1) } }
@keyframes flv-loop-pen { 0% { offset-distance: 0% } 55%, 100% { offset-distance: 100% } }
@keyframes flv-loop-fade { 0%, 50% { opacity: 1 } 60%, 100% { opacity: 0 } }
.flv-loop-stroke { stroke-dasharray: 260; stroke-dashoffset: 0 }
.flv-loop-point { transform-box: fill-box; transform-origin: center }
.flv-loop-motion .flv-loop-stroke { animation: flv-loop-draw 2s ease-in-out infinite }
.flv-loop-motion .flv-loop-point { animation: flv-loop-pop 2s ease-out infinite }
.flv-loop-motion .flv-loop-pen { offset-path: path('${HALF_TEE}'); animation: flv-loop-pen 2s ease-in-out infinite, flv-loop-fade 2s linear infinite }
`

function Points({ only }: { only?: number }) {
  return (
    <>
      {TEE_POINTS.map(([x, y], index) =>
        only === undefined || only !== index ? (
          <rect key={index} className="flv-loop-point" x={x - 2.5} y={y - 2.5} width={5} height={5} fill="var(--color-flv-paper)" stroke="var(--color-flv-ink)" strokeWidth={1.2} />
        ) : null,
      )}
    </>
  )
}

/** Stroke: drawn along the outline in red, then points appear on it. */
function StrokeLoop({ motion }: { motion: boolean }) {
  return (
    <g>
      <path d={HALF_TEE} fill="none" stroke="var(--color-flv-accent)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="flv-loop-stroke" />
      <Points />
      {motion ? <circle r={3.5} className="flv-loop-pen" fill="var(--color-flv-ink)" /> : null}
    </g>
  )
}

/** Drag: the cuff's point moves out and back, and the line follows it (SMIL, only with motion). */
function DragLoop({ motion }: { motion: boolean }) {
  const away = 'M 60 14 Q 68 16 72 10 L 92 16 L 118 46 L 98 40 L 92 34 L 92 70 L 60 70'
  return (
    <g>
      <path d={HALF_TEE} fill="none" stroke="var(--color-flv-ink)" strokeWidth={2} strokeLinejoin="round">
        {motion ? <animate attributeName="d" values={`${HALF_TEE};${away};${away};${HALF_TEE}`} keyTimes="0;0.4;0.6;1" dur="2s" repeatCount="indefinite" /> : null}
      </path>
      <Points only={3} />
      <g>
        <rect x={105.5} y={31.5} width={5} height={5} fill="var(--color-flv-accent)" stroke="var(--color-flv-ink)" strokeWidth={1.2} />
        {/* A fingertip on the point. */}
        <circle cx={112} cy={40} r={6} fill="var(--color-flv-ink)" fillOpacity={0.18} />
        {motion ? (
          <animateTransform attributeName="transform" type="translate" values="0 0;10 12;10 12;0 0" keyTimes="0;0.4;0.6;1" dur="2s" repeatCount="indefinite" />
        ) : null}
      </g>
    </g>
  )
}

/** Trace: a photo of a garment, its outline traced over it, points on it. */
function TraceLoop() {
  return (
    <g>
      <rect x={44} y={4} width={80} height={72} fill="#f1ede4" stroke="#c9c3b6" strokeWidth={1} transform="rotate(-4 84 40)" />
      <path d={`${HALF_TEE}`} fill="#d8d2c4" stroke="none" transform="rotate(-4 84 40)" />
      <path d={HALF_TEE} fill="none" stroke="#e0141f" strokeWidth={2.2} strokeLinejoin="round" className="flv-loop-stroke" />
      <Points />
    </g>
  )
}

export function MethodLoop({ gesture, label }: { gesture: MethodGesture; label: string }) {
  const reduced = useReducedMotion()
  const motion = !reduced

  return (
    <svg
      viewBox="40 0 90 80"
      className={motion ? 'flv-loop-motion h-20 w-24 shrink-0' : 'h-20 w-24 shrink-0'}
      role="img"
      aria-label={label}
      data-testid="sketch-method-loop"
      data-gesture={gesture}
      data-motion={motion ? 'on' : 'off'}
    >
      <style>{STYLES}</style>
      <line x1={60} y1={0} x2={60} y2={80} stroke="#a3a9b3" strokeWidth={0.8} strokeDasharray="3 2" />
      {gesture === 'stroke' ? <StrokeLoop motion={motion} /> : gesture === 'drag' ? <DragLoop motion={motion} /> : <TraceLoop />}
    </svg>
  )
}
