import { flattenOutline } from '../pattern/bezier.ts'
import type { Point2 } from '../pattern/triangulate.ts'
import type { ImportedPiece } from './pieces.ts'
import type { ImportedPattern } from './read-pattern.ts'

/**
 * What each imported piece is on the body. The importer suggests one from
 * the piece's name, size and shape; the designer confirms or changes it
 * before anything is sewn. A role decides where the piece starts its
 * drape, which print panel it takes, and which of its edges may be sewn.
 */
export const PIECE_ROLES = ['front', 'back', 'sleeve', 'lower-front', 'lower-back', 'hood', 'collar', 'other', 'skip'] as const
export type PieceRole = (typeof PIECE_ROLES)[number]

export const ROLE_LABELS: Record<PieceRole, string> = {
  front: 'Front',
  back: 'Back',
  sleeve: 'Sleeve',
  'lower-front': 'Skirt or trousers, front',
  'lower-back': 'Skirt or trousers, back',
  hood: 'Hood',
  collar: 'Collar or band',
  other: 'Other',
  skip: 'Leave it out',
}

/** Roles that cover the body (the torso or the hips and legs). */
export const BODY_ROLES: readonly PieceRole[] = ['front', 'back', 'lower-front', 'lower-back']

const NAME_RULES: { role: PieceRole; test: RegExp }[] = [
  { role: 'lower-front', test: /\b(skirt|trouser|pant|short|jean|culotte|leg)s?\b.*\b(front|vorder|devant|delantero)|\b(front|vorder|devant)\b.*\b(skirt|trouser|pant|short|jean|leg)s?\b/i },
  { role: 'lower-back', test: /\b(skirt|trouser|pant|short|jean|culotte|leg)s?\b.*\b(back|rück|ruck|dos|trasero)|\b(back|rück|dos)\b.*\b(skirt|trouser|pant|short|jean|leg)s?\b/i },
  { role: 'sleeve', test: /\b(sleeve|ärmel|armel|manche|manga|arm)\b/i },
  { role: 'hood', test: /\b(hood|kapuze|capuche|capucha)\b/i },
  // A front yoke is the front's own cloth over the chest (a trucker's), not a band.
  { role: 'front', test: /\bfront\b.*\byoke\b|\byoke\b.*\bfront\b/i },
  { role: 'collar', test: /\b(collar|kragen|col|cuello|band|neckband|waistband|bund|cuff|yoke|facing)\b/i },
  { role: 'front', test: /\b(front|vorder\w*|devant|delantero|bodice front)\b/i },
  { role: 'back', test: /\b(back|rück\w*|ruck\w*|dos|espalda|trasero)\b/i },
]

export function roleFromName(name: string): PieceRole | null {
  return NAME_RULES.find((rule) => rule.test.test(name))?.role ?? null
}

type Measure = { key: string; area: number; width: number; height: number; topDip: number; bottomRise: number; symmetric: boolean }

/** The outline's lowest y on a vertical line at `x`, and its highest. */
function columnAt(points: readonly Point2[], x: number) {
  const ys: number[] = []

  for (let i = 0; i < points.length; i += 1) {
    const [x0, y0] = points[i]!
    const [x1, y1] = points[(i + 1) % points.length]!

    if ((x0 <= x && x1 >= x) || (x1 <= x && x0 >= x)) {
      ys.push(x1 === x0 ? Math.max(y0, y1) : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0))
    }
  }

  return ys.length ? { low: Math.min(...ys), high: Math.max(...ys) } : null
}

function measure(piece: ImportedPiece): Measure {
  const points = flattenOutline({ outline: piece.outline }).points
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const centre = (minX + maxX) / 2
  const column = columnAt(points, centre)
  const height = maxY - minY
  // Left–right symmetry: the width at a few heights, either side of the centre, alike.
  const symmetric = [0.2, 0.5, 0.8].every((f) => {
    const y = minY + height * f
    const left = points.filter(([, py]) => Math.abs(py - y) < height * 0.05).map(([px]) => centre - px)
    const right = points.filter(([, py]) => Math.abs(py - y) < height * 0.05).map(([px]) => px - centre)
    return left.length === 0 || Math.abs(Math.max(...left) - Math.max(...right)) < (maxX - minX) * 0.06
  })

  return {
    key: piece.key,
    area: piece.areaMm2,
    width: maxX - minX,
    height,
    topDip: column ? maxY - column.high : 0,
    bottomRise: column ? column.low - minY : 0,
    symmetric,
  }
}

/**
 * A role for every piece: its name when that says (in English, German,
 * French or Spanish), else its shape. The two biggest are the body (the
 * one with the deeper neckline the front; tall ones split up the middle
 * from the hem are trousers), a mirrored pair or a domed piece about half
 * their size a sleeve, a long thin strip a collar or band.
 */
export function suggestRoles(imported: ImportedPattern): Record<string, PieceRole> {
  const roles: Record<string, PieceRole> = {}
  const measures = new Map(imported.pieces.map((piece) => [piece.key, measure(piece)]))
  const mirrorOf = imported.mirrors
  const bySize = [...imported.pieces].sort((a, b) => b.areaMm2 - a.areaMm2)
  const biggest = bySize[0]?.areaMm2 ?? 0

  for (const piece of imported.pieces) {
    const named = roleFromName(piece.name)

    if (named) {
      roles[piece.key] = named
    }
  }

  // A mirror takes its source's role.
  for (const [mirror, source] of Object.entries(mirrorOf)) {
    if (roles[source] && !roles[mirror]) roles[mirror] = roles[source]
    if (roles[mirror] && !roles[source]) roles[source] = roles[mirror]
  }

  const unnamed = bySize.filter((piece) => !roles[piece.key])
  const hasRole = (role: PieceRole) => Object.values(roles).includes(role)

  for (const piece of unnamed) {
    const m = measures.get(piece.key)!
    const thin = Math.max(m.width, m.height) > 4 * Math.min(m.width, m.height)
    const paired = mirrorOf[piece.key] ?? Object.entries(mirrorOf).find(([, source]) => source === piece.key)?.[0]

    if (thin) {
      roles[piece.key] = 'collar'
    } else if (piece.areaMm2 >= biggest * 0.6 && !paired) {
      // A body piece: trousers rise from the hem up the middle; the front's neckline dips deeper.
      const lower = m.bottomRise > m.height * 0.25 || m.height > 900
      const others = unnamed.filter((other) => other !== piece && other.areaMm2 >= biggest * 0.6 && !mirrorOf[other.key])
      const deeper = others.every((other) => measures.get(other.key)!.topDip <= m.topDip)
      const front = lower ? 'lower-front' : 'front'
      const back = lower ? 'lower-back' : 'back'
      roles[piece.key] = !hasRole(front) && (deeper || hasRole(back)) ? front : !hasRole(back) ? back : front
    } else if (paired || (m.symmetric && m.height > m.width * 0.8 && piece.areaMm2 >= biggest * 0.2)) {
      roles[piece.key] = 'sleeve'
    } else {
      roles[piece.key] = 'other'
    }

    if (paired && roles[paired] === undefined) {
      roles[paired] = roles[piece.key]!
    }
  }

  return roles
}
