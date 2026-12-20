import type { BodyMesh } from '../cloth/body-field.ts'
import { BODY_DEPTH, BODY_LANDMARKS } from '../cloth/colliders.ts'
import type { BuiltCloth } from './build-cloth.ts'
import { expandPieces } from './mirror.ts'
import type { CanonicalPattern } from './pattern-document.ts'

/** A front or back starts this far clear of the figure's chest, metres (`torsoWrap`'s own clearance, kept). */
const CLEARANCE = 0.025
/** Half the drape body's chest depth plus `torsoWrap`'s clearance: where a front starts on it. */
const STANDARD_FRONT = 0.17 * BODY_DEPTH.round.torso + 0.03

/** The height each anchor hangs from, on the base body. */
function anchorHeight(anchor: string) {
  if (anchor.startsWith('hip-') || anchor.startsWith('leg-')) {
    return BODY_LANDMARKS.hipY
  }

  return anchor === 'head' ? BODY_LANDMARKS.headY : BODY_LANDMARKS.shoulderY
}

/** Half the figure's depth over the chest, arms left out. */
function chestDepth({ positions, scale }: BodyMesh) {
  const [across, up] = scale
  let deep = 0

  for (let o = 0; o < positions.length; o += 3) {
    if (positions[o + 1]! > 1.0 * up && positions[o + 1]! < 1.38 * up && Math.abs(positions[o]!) < 0.15 * across) {
      deep = Math.max(deep, Math.abs(positions[o + 2]!))
    }
  }

  return deep
}

/**
 * A built cloth, its pieces moved from round the standard drape body to
 * round `body`. Only where they start: every rest length is the pattern's,
 * so the garment keeps its size, and that is what makes it loose on a slim
 * figure and close on a broad one. Pieces move whole (up to the figure's
 * shoulders or hips, sleeves and legs out to its own). A torso piece is
 * opened out across with the figure, or drawn in so a strap starts on a
 * narrow figure's shoulders, not past them; it stands off the chest as it
 * does off the standard body's. In place.
 */
export function startOnBody({ built, pattern, body }: { built: BuiltCloth; pattern: CanonicalPattern; body: BodyMesh }) {
  const [across, up] = body.scale
  const { positions, holdY } = built.input
  const anchors = new Map(expandPieces({ pattern }).map((piece) => [piece.id, piece.place.anchor as string]))
  const deep = Math.max(1, (chestDepth(body) + CLEARANCE) / STANDARD_FRONT)

  for (let v = 0; v < built.pieceOf.length; v += 1) {
    const anchor = anchors.get(built.pieceIds[built.pieceOf[v]!]!) ?? 'front'
    const o = v * 3
    const lift = anchorHeight(anchor) * (up - 1)
    positions[o + 1] = positions[o + 1]! + lift

    if (holdY && Number.isFinite(holdY[v]!)) {
      holdY[v] = holdY[v]! + lift
    }

    if (anchor.startsWith('arm-') || anchor.startsWith('leg-')) {
      const pivot = anchor.startsWith('arm-') ? BODY_LANDMARKS.shoulderX : BODY_LANDMARKS.legX
      positions[o] = positions[o]! + (anchor.endsWith('left') ? 1 : -1) * pivot * (across - 1)
    } else {
      positions[o] = positions[o]! * across
      positions[o + 2] = positions[o + 2]! * deep
    }
  }

  return built
}
