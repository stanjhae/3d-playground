import { flattenOutline } from './bezier.ts'
import { expandPieces } from './mirror.ts'
import { type CanonicalPattern, PATTERN_LIMITS, type PatternSeam, type PatternSeamSide } from './pattern-document.ts'
import { placementFor } from './place.ts'
import { runLength, seamOnEdge } from './outline-edit.ts'
import { GEOMETRY_LIMITS } from './validate-geometry.ts'

/**
 * Pattern build, step 2: seams drawn by hand. Pick one edge (or a run of
 * edges side by side on one piece), then the edge or edges it is sewn to.
 * Those may run on across pieces, a chain, so a collar or a waistband is
 * sewn along the back and both fronts in one seam. Where one side is
 * longer on purpose, ease gathers it in.
 */

/** An edge on the sheet: the one after outline point `index` on the piece as drawn (a mirror's own). */
export type EdgePick = { pieceId: string; index: number }

function outlines(pattern: CanonicalPattern) {
  return new Map(expandPieces({ pattern }).map((piece) => [piece.id, piece.outline]))
}

/**
 * Picks as seam sides: edges picked one after another along the same
 * piece's outline (either way round) join into one run.
 */
export function sidesFromPicks({ pattern, picks }: { pattern: CanonicalPattern; picks: readonly EdgePick[] }): PatternSeamSide[] {
  const byPiece = outlines(pattern)
  const runs: { pieceId: string; start: number; end: number }[] = []

  for (const pick of picks) {
    const outline = byPiece.get(pick.pieceId)

    if (!outline) {
      continue
    }

    const n = outline.length
    const last = runs[runs.length - 1]

    if (last && last.pieceId === pick.pieceId && pick.index === last.end % n) {
      last.end = (pick.index + 1) % n
    } else if (last && last.pieceId === pick.pieceId && (pick.index + 1) % n === last.start) {
      last.start = pick.index
    } else {
      runs.push({ pieceId: pick.pieceId, start: pick.index, end: (pick.index + 1) % n })
    }
  }

  return runs.map(({ pieceId, start, end }) => {
    const outline = byPiece.get(pieceId)!
    return { piece: pieceId, from: outline[start]!.id, to: outline[end]!.id }
  })
}

/** A side's length along its curve, millimetres. */
export function sideLength({ pattern, side }: { pattern: CanonicalPattern; side: PatternSeamSide }) {
  const outline = outlines(pattern).get(side.piece)
  return outline ? runLength({ outline, from: side.from, to: side.to }) : 0
}

export type SeamMeasure = { firstMm: number; secondMm: number; differenceMm: number; toleranceMm: number }

/**
 * Both sides' lengths (the second added up along its chain), how far
 * apart they are, and how much a plain seam lets go unremarked.
 */
export function measureSeam({ pattern, first, second }: { pattern: CanonicalPattern; first: readonly PatternSeamSide[]; second: readonly PatternSeamSide[] }): SeamMeasure {
  const total = (sides: readonly PatternSeamSide[]) => sides.reduce((sum, side) => sum + sideLength({ pattern, side }), 0)
  const firstMm = total(first)
  const secondMm = total(second)
  const longer = Math.max(firstMm, secondMm)
  return {
    firstMm: Math.round(firstMm),
    secondMm: Math.round(secondMm),
    differenceMm: Math.round(Math.abs(firstMm - secondMm)),
    toleranceMm: Math.round(Math.max(GEOMETRY_LIMITS.sewMm, longer * GEOMETRY_LIMITS.sewFraction)),
  }
}

/** The ease to offer for a seam: the difference, when it is more than a plain seam takes. */
export function suggestedEase(measure: SeamMeasure) {
  return measure.differenceMm > measure.toleranceMm ? Math.min(PATTERN_LIMITS.easeMm.max, measure.differenceMm) : 0
}

/** Where a side's two ends start the drape, metres. */
function sideEnds(pattern: CanonicalPattern, side: PatternSeamSide) {
  const piece = expandPieces({ pattern }).find((entry) => entry.id === side.piece)

  if (!piece) {
    return null
  }

  const flat = flattenOutline({ outline: piece.outline })
  const place = placementFor({ place: piece.place, outline: flat.points })
  const at = (id: string) => place(flat.points[flat.corners[piece.outline.findIndex((point) => point.id === id)]!]!)
  return { from: at(side.from), to: at(side.to) }
}

function gap(p: readonly number[], q: readonly number[]) {
  return Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!)
}

/**
 * The chain in the order that sews cleanly: as picked, or reversed when
 * that starts the seam's ends nearer each other on the body (`a.from`
 * meets the chain's last end and `a.to` its first).
 */
export function orderChain({ pattern, first, chain }: { pattern: CanonicalPattern; first: PatternSeamSide; chain: readonly PatternSeamSide[] }): PatternSeamSide[] {
  if (chain.length < 2) {
    return [...chain]
  }

  const a = sideEnds(pattern, first)
  const cost = (order: readonly PatternSeamSide[]) => {
    const head = sideEnds(pattern, order[0]!)
    const tail = sideEnds(pattern, order[order.length - 1]!)
    return a && head && tail ? gap(a.from, tail.to) + gap(a.to, head.from) : 0
  }
  const reversed = [...chain].reverse()
  return cost(reversed) < cost(chain) ? reversed : [...chain]
}

/** The first free `seamN` id. */
function freshSeamId(pattern: CanonicalPattern) {
  const taken = new Set(pattern.seams.map((seam) => seam.id))

  for (let n = 1; ; n += 1) {
    if (!taken.has(`seam${n}`)) {
      return `seam${n}`
    }
  }
}

export type SeamBuild = { ok: true; pattern: CanonicalPattern; seamId: string } | { ok: false; message: string }

/**
 * A new seam from two sets of picked edges. The first set must be one run
 * on one piece; the second may chain on across pieces. `easeMm` above 0
 * makes it an ease seam that gathers the longer side. Whether the result
 * can be sewn (lengths, overlaps) is the editor's usual check.
 */
export function buildSeam({
  pattern,
  first,
  second,
  easeMm = 0,
}: {
  pattern: CanonicalPattern
  first: readonly EdgePick[]
  second: readonly EdgePick[]
  easeMm?: number
}): SeamBuild {
  if (first.length === 0 || second.length === 0) {
    return { ok: false, message: 'Pick an edge, then the edge it’s sewn to.' }
  }

  if (pattern.seams.length >= PATTERN_LIMITS.seams) {
    return { ok: false, message: `A pattern can have ${PATTERN_LIMITS.seams} seams at most.` }
  }

  const seen = new Set<string>()
  const byPiece = outlines(pattern)

  for (const pick of [...first, ...second]) {
    const key = `${pick.pieceId}:${pick.index}`
    const outline = byPiece.get(pick.pieceId)

    if (!outline || pick.index < 0 || pick.index >= outline.length) {
      return { ok: false, message: 'That edge isn’t on the pattern any more.' }
    }

    if (seen.has(key)) {
      return { ok: false, message: 'An edge can’t be sewn to itself.' }
    }

    seen.add(key)

    if (seamOnEdge({ pattern, pieceId: pick.pieceId, outline, index: pick.index })) {
      return { ok: false, message: 'That edge is sewn already. Remove its seam first.' }
    }
  }

  const firstSides = sidesFromPicks({ pattern, picks: first })
  const secondSides = sidesFromPicks({ pattern, picks: second })

  if (firstSides.length !== 1) {
    return { ok: false, message: 'The first side must be one run of edges on one piece.' }
  }

  if (secondSides.length > 1 + PATTERN_LIMITS.chainSides) {
    return { ok: false, message: `One edge can be sewn along ${1 + PATTERN_LIMITS.chainSides} edges at most.` }
  }

  const ease = Math.round(easeMm)

  if (ease < 0 || ease > PATTERN_LIMITS.easeMm.max) {
    return { ok: false, message: `Ease runs from 0 to ${PATTERN_LIMITS.easeMm.max / 10} cm.` }
  }

  const a = firstSides[0]!
  const [b, ...chain] = orderChain({ pattern, first: a, chain: secondSides })
  const seamId = freshSeamId(pattern)
  const seam: PatternSeam = { id: seamId, a, b: b!, kind: ease > 0 ? 'ease' : 'sew', ...(chain.length > 0 ? { chain } : {}), ...(ease > 0 ? { ease } : {}) }
  const sewn = { ...pattern, seams: [...pattern.seams, seam] }
  return { ok: true, pattern: chain.length > 0 ? sewn : snapLoosePiece({ pattern: sewn, seam }), seamId }
}

function rotated([x, y]: readonly [number, number], degrees: number): [number, number] {
  const r = (degrees * Math.PI) / 180
  return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)]
}

/**
 * A piece sewn for the first time (a new one from the pen) slides flat in
 * its zone so its side's middle starts on its partner's, when both lie in
 * the same plane: the drape then only has to close the seam, not drag the
 * piece across the body. Pieces that were sewn already never move.
 */
export function snapLoosePiece({ pattern, seam }: { pattern: CanonicalPattern; seam: PatternSeam }): CanonicalPattern {
  const sewnBefore = (pieceId: string) =>
    pattern.seams.some((other) => other.id !== seam.id && [other.a, other.b, ...(other.chain ?? [])].some((side) => side.piece === pieceId))
  const [loose, fixed] = !sewnBefore(seam.a.piece) ? [seam.a, seam.b] : !sewnBefore(seam.b.piece) ? [seam.b, seam.a] : [null, null]

  if (!loose || !fixed || loose.piece === fixed.piece) {
    return pattern
  }

  const drawn = expandPieces({ pattern })
  const looseDrawn = drawn.find((piece) => piece.id === loose.piece)
  const fixedDrawn = drawn.find((piece) => piece.id === fixed.piece)

  if (!looseDrawn || !fixedDrawn || looseDrawn.place.wrap !== 'plane' || fixedDrawn.place.wrap !== 'plane' || looseDrawn.place.anchor !== fixedDrawn.place.anchor) {
    return pattern
  }

  const middle = (piece: typeof looseDrawn, side: PatternSeamSide): [number, number] => {
    const at = (id: string) => piece.outline.find((point) => point.id === id)!
    const from = at(side.from)
    const to = at(side.to)
    return rotated([(from.x + to.x) / 2, (from.y + to.y) / 2], piece.place.rot)
  }
  const target = middle(fixedDrawn, fixed)
  const own = middle(looseDrawn, loose)
  const [fx, fy] = fixedDrawn.place.offset
  const [, , lz] = looseDrawn.place.offset
  const offset: [number, number, number] = [Math.round(fx + target[0] - own[0]), Math.round(fy + target[1] - own[1]), lz]

  return { ...pattern, pieces: pattern.pieces.map((piece) => (piece.id === loose.piece ? { ...piece, place: { ...piece.place, offset } } : piece)) }
}

/** The pattern without a seam: its edges fall open (a hem, a neckline), nothing else changes. */
export function removeSeam({ pattern, seamId }: { pattern: CanonicalPattern; seamId: string }): CanonicalPattern {
  return pattern.seams.some((seam) => seam.id === seamId) ? { ...pattern, seams: pattern.seams.filter((seam) => seam.id !== seamId) } : pattern
}

/** The seam with a new ease (0 makes it a plain seam). */
export function setSeamEase({ pattern, seamId, easeMm }: { pattern: CanonicalPattern; seamId: string; easeMm: number }): CanonicalPattern {
  const ease = Math.max(0, Math.min(PATTERN_LIMITS.easeMm.max, Math.round(easeMm)))
  return {
    ...pattern,
    seams: pattern.seams.map((seam) => {
      if (seam.id !== seamId) {
        return seam
      }

      const { ease: _old, ...rest } = seam
      return ease > 0 ? { ...rest, kind: 'ease', ease } : { ...rest, kind: _old !== undefined ? 'sew' : rest.kind }
    }),
  }
}

/** Plain words for a seam, for the seam list and screen readers. */
export function describeSeam({ pattern, seam }: { pattern: CanonicalPattern; seam: PatternSeam }) {
  const labelOf = (id: string) => pattern.pieces.find((piece) => piece.id === id)?.label ?? id
  const others = [seam.b, ...(seam.chain ?? [])].map((side) => labelOf(side.piece))
  const measure = measureSeam({ pattern, first: [seam.a], second: [seam.b, ...(seam.chain ?? [])] })
  const ease = seam.ease ? `, ${(seam.ease / 10).toFixed(1)} cm ease` : ''
  return `${labelOf(seam.a.piece)} (${(measure.firstMm / 10).toFixed(1)} cm) to ${others.join(' then ')} (${(measure.secondMm / 10).toFixed(1)} cm)${ease}`
}
