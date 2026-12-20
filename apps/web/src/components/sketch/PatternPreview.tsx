import { useMemo } from 'react'

import { flattenOutline } from '../../lib/pattern/bezier'
import { expandPieces } from '../../lib/pattern/mirror'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'

/**
 * The pattern a sketch makes, laid flat in a row: what will be cut and
 * sewn. Drawn to one scale, so a sleeve looks as big beside the body as
 * it is.
 */
export function PatternPreview({ pattern }: { pattern: CanonicalPattern }) {
  const layout = useMemo(() => {
    const gap = 60
    let x = 0
    let height = 0
    const pieces = expandPieces({ pattern }).map((piece) => {
      const points = flattenOutline({ outline: piece.outline, tolerance: 2 }).points
      const xs = points.map(([px]) => px)
      const ys = points.map(([, py]) => py)
      const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
      const left = x - box.minX
      x += box.maxX - box.minX + gap
      height = Math.max(height, box.maxY - box.minY)
      return { id: piece.id, label: piece.label, points, left, box }
    })
    return { pieces, width: Math.max(1, x - gap), height: Math.max(1, height) }
  }, [pattern])

  const labelRoom = 90

  return (
    <svg
      viewBox={`-20 -20 ${layout.width + 40} ${layout.height + labelRoom + 40}`}
      className="h-28 w-full"
      role="img"
      aria-label={`The pattern: ${layout.pieces.map((piece) => piece.label).join(', ')}`}
      data-testid="sketch-pattern-preview"
    >
      {layout.pieces.map((piece) => {
        const d = `${piece.points
          .map(([px, py], index) => `${index === 0 ? 'M' : 'L'} ${(piece.left + px).toFixed(0)} ${(layout.height - (py - piece.box.minY)).toFixed(0)}`)
          .join(' ')} Z`
        const centre = piece.left + (piece.box.minX + piece.box.maxX) / 2

        return (
          <g key={piece.id}>
            <path d={d} fill="#fdf1ee" stroke="#0b0d12" strokeWidth={6} strokeLinejoin="round" />
            <text x={centre} y={layout.height + labelRoom - 10} textAnchor="middle" fontSize={64} fill="var(--color-flv-muted)" className="font-body">
              {piece.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
