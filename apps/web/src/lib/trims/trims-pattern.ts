import type { CanonicalPattern, PatternButton, PatternPocket } from '../pattern/pattern-document.ts'
import { expandPieces } from '../pattern/mirror.ts'
import type { PatternTemplate } from '../pattern/templates.ts'
import { EYELET_MM, type GarmentTrims, sewnAllRound } from './garment-trims.ts'

/**
 * Trims anywhere on a garment's own pattern, for the pattern download
 * (SVG / DXF): each pocket and button moved from its panel point onto the
 * piece that prints there, in that piece's millimetres, so the exporter
 * draws pocket pieces and button marks as it does for Pattern mode's trims.
 * A panel point lands in the panel's print frame the way a drape prints
 * (`pattern-scene.ts`): the print's own part of the frame, else the whole.
 * The collar is left to the spec sheet: it's swept, not cut from a piece;
 * so is a woven label, which is bought in, and a zip or belt loops. A
 * drawstring's eyelets are marked where they're punched, as buttons are.
 */
export function patternWithGarmentTrims({ template, pattern, trims }: { template: PatternTemplate; pattern: CanonicalPattern; trims: GarmentTrims }): CanonicalPattern {
  const pieces = expandPieces({ pattern })

  function onPiece(panel: string, x: number, y: number) {
    const frame = template.frames[panel]

    if (!frame) {
      return null
    }

    const print = template.printFrames?.[panel] ?? { x: 0, y: 0, width: frame.width, height: frame.height }
    const at = [print.x + x * print.width, print.y + y * print.height] as const
    let best: { id: string; x: number; y: number; distance: number } | null = null

    for (const piece of pieces) {
      if (piece.panel !== panel) {
        continue
      }

      const px = at[0] - piece.panelOrigin[0]
      const py = at[1] - piece.panelOrigin[1]
      const xs = piece.outline.map((point) => point.x)
      const ys = piece.outline.map((point) => point.y)
      // Inside the piece's box is distance 0; otherwise how far outside it.
      const distance = Math.hypot(Math.max(Math.min(...xs) - px, 0, px - Math.max(...xs)), Math.max(Math.min(...ys) - py, 0, py - Math.max(...ys)))

      if (!best || distance < best.distance) {
        best = { id: piece.id, x: Math.round(px * 10) / 10, y: Math.round(py * 10) / 10, distance }
      }
    }

    return best
  }

  // A woven label or a patch is bought in, not cut from the pattern: the spec sheet lists it. A pleat is a sewing note there too.
  const pockets: PatternPocket[] = (trims.pockets ?? []).flatMap((pocket) => {
    const spot = sewnAllRound(pocket) ? null : onPiece(pocket.panel, pocket.x, pocket.y)
    return spot ? [{ id: pocket.id, piece: spot.id, x: spot.x, y: spot.y, w: pocket.w, h: pocket.h, ...(pocket.r ? { r: pocket.r } : {}), sewn: [...pocket.sewn], ...(pocket.flap ? { flap: { ...pocket.flap } } : {}) }] : []
  })
  // Rivets and snaps are hardware, set after sewing: the spec sheet lists them, not the pattern.
  const buttons: PatternButton[] = (trims.buttons ?? []).flatMap((button) => {
    const spot = button.style ? null : onPiece(button.panel, button.x, button.y)
    return spot ? [{ id: button.id, piece: spot.id, x: spot.x, y: spot.y, size: button.size }] : []
  })
  const frameWidth = (panel: string) => template.printFrames?.[panel]?.width ?? template.frames[panel]?.width ?? 1

  for (const drawstring of (trims.fittings ?? []).filter((fitting) => fitting.kind === 'drawstring')) {
    ;[-1, 1].forEach((side, k) => {
      // The eyelets are the gap apart in the piece's own millimetres.
      const spot = onPiece(drawstring.panel, drawstring.x + (side * drawstring.w) / 2 / frameWidth(drawstring.panel), drawstring.y)
      if (spot) buttons.push({ id: `${drawstring.id}-eyelet-${k + 1}`, piece: spot.id, x: spot.x, y: spot.y, size: EYELET_MM })
    })
  }

  if (pockets.length === 0 && buttons.length === 0) {
    return pattern
  }

  return { ...pattern, trims: { ...(pockets.length ? { pockets } : {}), ...(buttons.length ? { buttons } : {}) } }
}
