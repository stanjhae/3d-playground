import { flattenOutline } from './bezier.ts'
import { expandPieces } from './mirror.ts'
import type { CanonicalPattern, PatternAnchor, PatternPiece, PatternPlacement, PatternPoint } from './pattern-document.ts'
import { placementFor } from './place.ts'
import { patternTemplateFor } from './templates.ts'
import { type Point2, triangulatePiece } from './triangulate.ts'

/**
 * Pattern build, step 3: where on the body a piece starts its drape. A
 * zone is one of the body's existing anchors (`place.ts`) with the wrap
 * that suits it: flat in front of or behind the body, or rolled round an
 * arm or leg. The drape starts from the piece's placement, so a piece put
 * on the left arm is sewn and settled from there.
 */

export const BODY_ZONES = [
  { id: 'front', label: 'Front', anchor: 'front', wrap: 'plane' },
  { id: 'back', label: 'Back', anchor: 'back', wrap: 'plane' },
  { id: 'arm-left', label: 'Left arm', anchor: 'arm-left', wrap: 'cylinder' },
  { id: 'arm-right', label: 'Right arm', anchor: 'arm-right', wrap: 'cylinder' },
  { id: 'hips', label: 'Hips', anchor: 'hip-front', wrap: 'plane' },
  { id: 'leg-left', label: 'Left leg', anchor: 'leg-left', wrap: 'cylinder' },
  { id: 'leg-right', label: 'Right leg', anchor: 'leg-right', wrap: 'cylinder' },
] as const satisfies readonly { id: string; label: string; anchor: PatternAnchor; wrap: PatternPlacement['wrap'] }[]

export type BodyZone = (typeof BODY_ZONES)[number]['id']

/** How far a nudge may take a piece from its zone, millimetres, and how far off the body. */
export const PLACE_LIMITS = { offsetMm: 800, outMm: { min: -60, max: 400 } } as const

/** The zone a placement sits in, or null for one the build tools don't offer (a hood's side, the neck). */
export function zoneOf(place: PatternPlacement): BodyZone | null {
  if (place.anchor === 'hip-front' || place.anchor === 'hip-back') {
    return 'hips'
  }

  return BODY_ZONES.find((zone) => zone.anchor === place.anchor)?.id ?? null
}

function boxOf(outline: readonly PatternPoint[]) {
  const points = flattenOutline({ outline }).points
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

/**
 * A fresh placement in a zone: the piece's top at the shoulder (front,
 * back, arms) or the hip (hips, legs), centred, a little off the body so
 * the drape starts clear of it.
 */
export function zonePlacement({ zone, outline }: { zone: BodyZone; outline: readonly PatternPoint[] }): PatternPlacement {
  const entry = BODY_ZONES.find((candidate) => candidate.id === zone)!
  const box = boxOf(outline)
  // `+ 0` keeps a stored −0 out of the pattern.
  const centre = -Math.round((box.minX + box.maxX) / 2) + 0
  const top = -Math.round(box.maxY) + 0

  switch (entry.wrap) {
    case 'plane':
      // Like the templates' bodice (100 mm) and skirt (110 mm), a touch further.
      return { anchor: entry.anchor, wrap: 'plane', offset: [centre, top, 120], rot: 0 }
    default:
      // Arms run down from the shoulder (like the sleeves); legs up from the hip.
      return { anchor: entry.anchor, wrap: 'cylinder', offset: [0, entry.anchor.startsWith('arm-') ? 30 : top, 12], rot: 0 }
  }
}

/**
 * The print panel a piece in this zone takes: the panel of a piece already
 * there, else the first piece's. Every document panel stays valid this way.
 */
export function zonePanel({ pattern, zone }: { pattern: CanonicalPattern; zone: BodyZone }): string {
  const there = pattern.pieces.find((piece) => zoneOf(piece.place) === zone)
  return (there ?? pattern.pieces[0]!).panel
}

/**
 * Where a piece's (0, 0) sits in its panel's print frame so the piece is
 * centred in it: the print shows on it as on its neighbours.
 */
export function centredPanelOrigin({ pattern, panel, outline }: { pattern: CanonicalPattern; panel: string; outline: readonly PatternPoint[] }): [number, number] {
  const frame = patternTemplateFor({ templateId: pattern.basis.templateId, templateVersion: pattern.basis.templateVersion })?.frames[panel]
  const box = boxOf(outline)

  if (!frame) {
    return [Math.round(-box.minX), Math.round(-box.minY)]
  }

  return [Math.round(frame.width / 2 - (box.minX + box.maxX) / 2), Math.round(frame.height / 2 - (box.minY + box.maxY) / 2)]
}

function outlineOf(pattern: CanonicalPattern, pieceId: string) {
  return expandPieces({ pattern }).find((piece) => piece.id === pieceId)?.outline
}

/**
 * The piece moved to a zone: a fresh placement there, and the zone's print
 * panel (re-centred) when it changes. A mirror moves on its own, since
 * each side has its own place.
 */
export function placeInZone({ pattern, pieceId, zone }: { pattern: CanonicalPattern; pieceId: string; zone: BodyZone }): CanonicalPattern {
  const outline = outlineOf(pattern, pieceId)

  if (!outline) {
    return pattern
  }

  const panel = zonePanel({ pattern: { ...pattern, pieces: pattern.pieces.filter((piece) => piece.id !== pieceId) }, zone })
  const pieces = pattern.pieces.map((piece): PatternPiece => {
    if (piece.id !== pieceId) {
      return piece
    }

    const moved = { ...piece, place: zonePlacement({ zone, outline }) }
    return panel === piece.panel ? moved : { ...moved, panel, panelOrigin: centredPanelOrigin({ pattern, panel, outline }) }
  })

  return { ...pattern, pieces }
}

/**
 * A nudge in 3D: `dx` across, `dy` up, `dz` out from the body (all
 * millimetres) and `drot` degrees about the zone's facing. Whole numbers,
 * within `PLACE_LIMITS`; the turn wraps round.
 */
export function nudgePlacement({
  pattern,
  pieceId,
  dx = 0,
  dy = 0,
  dz = 0,
  drot = 0,
}: {
  pattern: CanonicalPattern
  pieceId: string
  dx?: number
  dy?: number
  dz?: number
  drot?: number
}): CanonicalPattern {
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(value)))
  const { offsetMm, outMm } = PLACE_LIMITS
  const pieces = pattern.pieces.map((piece): PatternPiece => {
    if (piece.id !== pieceId) {
      return piece
    }

    const [x, y, z] = piece.place.offset
    let rot = Math.round(piece.place.rot + drot)

    while (rot > 180) rot -= 360
    while (rot < -180) rot += 360

    // The stored range is −180…180; both ends are the same turn.
    return {
      ...piece,
      place: {
        ...piece.place,
        offset: [clamp(x + dx, -offsetMm, offsetMm), clamp(y + dy, -offsetMm * 2, offsetMm), clamp(z + dz, outMm.min, outMm.max)],
        rot,
      },
    }
  })

  return { ...pattern, pieces }
}

/** Plain words for a placement, for the placing tools and screen readers. */
export function describePlacement(place: PatternPlacement) {
  const zone = BODY_ZONES.find((entry) => entry.id === zoneOf(place))
  const [x, y, z] = place.offset
  const cm = (mm: number) => `${mm > 0 ? '+' : ''}${(mm / 10).toFixed(1)}`
  return `${zone?.label ?? place.anchor}, ${cm(x)} across, ${cm(y)} up, ${cm(z)} out (cm), turned ${place.rot}°`
}

/**
 * The piece as it starts its drape: flat, placed, coarsely meshed. The 3D
 * stage shows it while the piece is being placed, so a nudge is seen
 * where it lands. Metres, in the body's frame.
 */
export function startMesh({ pattern, pieceId, spacing = 40 }: { pattern: CanonicalPattern; pieceId: string; spacing?: number }) {
  const piece = expandPieces({ pattern }).find((entry) => entry.id === pieceId)

  if (!piece) {
    return null
  }

  const flat = flattenOutline({ outline: piece.outline }).points
  const mesh = triangulatePiece({ outline: flat, spacing })
  const place = placementFor({ place: piece.place, outline: flat })
  const positions = new Float32Array(mesh.points.length * 3)

  mesh.points.forEach((point: Point2, index: number) => {
    const [x, y, z] = place(point)
    positions[index * 3] = x
    positions[index * 3 + 1] = y
    positions[index * 3 + 2] = z
  })

  return { positions, indices: Uint32Array.from(mesh.triangles) }
}
