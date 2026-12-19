import { flattenOutline, outlineRun, polylineLength } from '../pattern/bezier.ts'
import { type DrawnPiece, expandPieces } from '../pattern/mirror.ts'
import { type CanonicalPattern, PATTERN_LIMITS, type PatternRole, type PatternSeam } from '../pattern/pattern-document.ts'
import { placementFor } from '../pattern/place.ts'
import type { Point2 } from '../pattern/triangulate.ts'
import { GEOMETRY_LIMITS } from '../pattern/validate-geometry.ts'
import type { Assembled } from './assemble.ts'
import { BODY_ROLES, type PieceRole } from './roles.ts'

/**
 * Seams suggested for an imported pattern. Each piece's outline is cut
 * into runs at its notches and sharp corners; two runs whose lengths
 * match (within what a plain seam allows, or a sleeve cap's ease) may be
 * sewn, if their pieces' roles say those edges can meet: never a hem, a
 * neckline left open, or a front's armhole to a back's. Among the pairs
 * that may, the best go first: our own exports' seam labels, then the
 * nearest lengths, ends that start nearest each other on the body (so a
 * left side goes to a left side), and the same notches along each.
 */

export type SeamSuggestion = { seam: PatternSeam; lengthsMm: [number, number]; label: string }

type Run = {
  piece: DrawnPiece
  role: PieceRole
  from: string
  to: string
  fromIndex: number
  toIndex: number
  lengthMm: number
  /** Outward along the chord's right-hand normal. */
  facing: 'up' | 'down' | 'side'
  /** That normal's upward part, −1 to 1. */
  rise: number
  /** Longest run on its piece that doesn't face down: a hood half's crown. */
  longest: boolean
  /** Near the middle of the piece across. */
  centred: boolean
  /** Bows away from its chord by more than 6% of it. */
  curved: boolean
  /** Runs across (or up to) the piece's middle line: a neckline does, a shoulder doesn't. */
  spansMiddle: boolean
  /** One end on the piece's middle line, as a V neckline's half is. */
  endsAtMiddle: boolean
  /** Its highest point is well below the piece's top, as a square neckline's foot is. */
  belowTop: boolean
  /** Its lowest point is down by the piece's bottom, as a side seam's is (an armhole's isn't). */
  reachesBottom: boolean
  /** How high on the piece its middle is, 0 at the bottom to 1 at the top. */
  height: number
  /** Which half of the piece across its middle is in, −1 left, 1 right. */
  across: -1 | 1
  notchesWithin: number
  /** Both ends on the body before the drape, metres. */
  ends: [readonly number[], readonly number[]]
}

/** A run shorter than this is a corner's step, not a seam. */
/** A turn up to this, between two edges that both run up a side, continues one seam. */
const KINK_DEGREES = 60
const MIN_RUN_MM = 15
/** Above this (degrees) an unnotched outline point turns sharply enough to end a run. */
const CORNER_DEGREES = 35

function turnAt(points: readonly Point2[], index: number) {
  const n = points.length
  const a = points[(index - 1 + n) % n]!
  const b = points[index]!
  const c = points[(index + 1) % n]!
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const vx = c[0] - b[0]
  const vy = c[1] - b[1]
  const lu = Math.hypot(ux, uy)
  const lv = Math.hypot(vx, vy)
  return lu && lv ? (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)))) * 180) / Math.PI : 0
}

function distanceToChord(p: Point2, a: Point2, b: Point2) {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const length = Math.hypot(ux, uy) || 1
  return Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux) / length
}

function runsOf({ piece, role, notched }: { piece: DrawnPiece; role: PieceRole; notched: ReadonlySet<string> }): Run[] {
  const flat = flattenOutline({ outline: piece.outline })
  const outline = piece.outline
  const turns = outline.map((_, index) => turnAt(flat.points, flat.corners[index]!))
  const corners = outline.flatMap((point, index) => (notched.has(point.id) || turns[index]! > CORNER_DEGREES ? [index] : []))
  // A side seam's gentle kink (a gown's waist) isn't a seam end: both edges either side run up the same side.
  const sideways = (from: number, to: number) => {
    const [a, b] = [flat.points[flat.corners[from]!]!, flat.points[flat.corners[to]!]!]
    const chord = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return Math.abs(b[0] - a[0]) / chord < 0.75
  }
  const breaks = corners.filter((index, k) => {
    const before = corners[(k - 1 + corners.length) % corners.length]!
    const after = corners[(k + 1) % corners.length]!
    return corners.length <= 3 || notched.has(outline[index]!.id) || turns[index]! > KINK_DEGREES || !sideways(before, index) || !sideways(index, after)
  })
  const xs = flat.points.map(([x]) => x)
  const ys = flat.points.map(([, y]) => y)
  const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
  const centreX = (box.minX + box.maxX) / 2
  const place = placementFor({ place: piece.place, outline: flat.points })
  const at = (index: number) => place(flat.points[flat.corners[index]!]!)

  if (breaks.length < 2) {
    return []
  }

  const runs = breaks.flatMap((fromIndex, k): Run[] => {
    const toIndex = breaks[(k + 1) % breaks.length]!
    const from = outline[fromIndex]!.id
    const to = outline[toIndex]!.id
    const run = outlineRun({ flat, outline, from, to })
    const lengthMm = polylineLength(run)

    if (lengthMm < MIN_RUN_MM) {
      return []
    }

    const a = run[0]!
    const b = run[run.length - 1]!
    const chord = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const normal: Point2 = [(b[1] - a[1]) / chord, -(b[0] - a[0]) / chord]
    const middle = run[Math.floor(run.length / 2)]!
    const mid: Point2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const sag = Math.max(...run.map((p) => distanceToChord(p, a, b)))
    const within = outline.filter((point, index) => notched.has(point.id) && index !== fromIndex && index !== toIndex && run.some((p) => p[0] === point.x && p[1] === point.y)).length

    return [
      {
        piece,
        role,
        from,
        to,
        fromIndex,
        toIndex,
        lengthMm,
        facing: normal[1] > 0.75 ? 'up' : normal[1] < -0.75 ? 'down' : 'side',
        rise: normal[1],
        longest: false,
        centred: Math.abs(mid[0] - (box.minX + box.maxX) / 2) < (box.maxX - box.minX) * 0.2,
        curved: sag > chord * 0.06,
        spansMiddle: Math.min(...run.map(([x]) => x)) <= centreX + 1 && Math.max(...run.map(([x]) => x)) >= centreX - 1,
        endsAtMiddle: [a, b].some(([x]) => Math.abs(x - centreX) <= Math.max(1, (box.maxX - box.minX) * 0.01)),
        belowTop: box.maxY - Math.max(...run.map(([, y]) => y)) > (box.maxY - box.minY) * 0.1,
        reachesBottom: Math.min(...run.map(([, y]) => y)) - box.minY < (box.maxY - box.minY) * 0.15,
        height: ((middle[1] + mid[1]) / 2 - box.minY) / (box.maxY - box.minY || 1),
        across: (middle[0] + mid[0]) / 2 < (box.minX + box.maxX) / 2 ? -1 : 1,
        notchesWithin: within,
        ends: [at(fromIndex), at(toIndex)],
      },
    ]
  })
  const longest = runs.filter((run) => run.facing !== 'down').sort((p, q) => q.lengthMm - p.lengthMm)[0]

  if (longest) {
    longest.longest = true
  }

  return runs
}

/** Where a run is on its piece as drawn, in place words: "top", "bottom", "left edge", "upper right edge"… */
function placeWords(run: Run) {
  if (run.facing === 'up') return 'top'
  if (run.facing === 'down') return 'bottom'
  const side = run.across < 0 ? 'left edge' : 'right edge'
  return run.reachesBottom ? side : `upper ${side}`
}

/**
 * What a run is, once its piece's role is known, as a pattern maker names
 * it: "hem", "neckline", "shoulder", "left side seam", "right armhole",
 * "cap", "underarm seam"… (left and right as drawn). A piece of no known
 * role keeps the place words ("upper right edge").
 */
function edgeWords(run: Run) {
  const side = run.across < 0 ? 'left' : 'right'

  if (isBody(run.role)) {
    if (isHem(run)) return 'hem'
    if (isNeck(run)) return isUpper(run.role) ? 'neckline' : 'waist'
    if (run.facing === 'up') return isUpper(run.role) ? `${side} shoulder` : 'top'
    if (run.facing === 'side') return run.reachesBottom || !isUpper(run.role) ? `${side} side seam` : `${side} armhole`
  }

  if (run.role === 'sleeve') {
    if (isHem(run)) return 'sleeve hem'
    if (run.facing === 'side' && run.height <= 0.5) return 'underarm seam'
    return run.across < 0 ? 'cap, left half' : 'cap, right half'
  }

  if (run.role === 'hood') {
    if (run.longest) return 'crown'
    if (run.facing === 'down') return 'neck edge'
    return 'face edge'
  }

  if (run.role === 'collar') {
    return run.facing === 'up' ? 'outer edge' : 'neck edge'
  }

  return placeWords(run)
}

const isBody = (role: PieceRole) => BODY_ROLES.includes(role)
/**
 * A body's neckline or waist (or half of one): along its top, up to or
 * across the middle. A front's or back's neckline also curves, reaches the
 * middle line (a V) or dips below the top (a square neck): a front cut down
 * its middle (the zip jacket's) has a straight shoulder across its own middle.
 */
const isNeck = (run: Run) =>
  isBody(run.role) && run.rise > 0.3 && run.centred && run.spansMiddle && run.height > 0.7 && (!isUpper(run.role) || run.curved || run.endsAtMiddle || run.belowTop)
const isUpper = (role: PieceRole) => role === 'front' || role === 'back'
const isHem = (run: Run) => run.facing === 'down' && run.role !== 'hood'

/** Whether two runs' pieces and places let them be sewn, and if so whether it's a sleeve cap (eased). */
function allowed(a: Run, b: Run): 'sew' | 'ease' | 'ring' | null {
  const same = a.piece.id === b.piece.id

  if (same && (a.fromIndex === b.toIndex || a.toIndex === b.fromIndex)) {
    return null
  }

  const pair = [a.role, b.role].sort().join('+')

  if (isBody(a.role) && isBody(b.role)) {
    // A bodice's bottom to a skirt's or trousers' waist, front to front and back to back.
    if (isUpper(a.role) !== isUpper(b.role)) {
      const [upper, lower] = isUpper(a.role) ? [a, b] : [b, a]
      return upper.facing === 'down' && isNeck(lower) && (upper.role === 'front') === (lower.role === 'lower-front') ? 'sew' : null
    }

    if (same || isHem(a) || isHem(b) || isNeck(a) || isNeck(b)) return null
    // A front meets a back at its sides (down to the hem) and shoulders (along the top), never round an armhole.
    const frontToBack = (run: Run) => (run.facing === 'side' && run.reachesBottom) || run.facing === 'up'
    if (a.role !== b.role && (!frontToBack(a) || !frontToBack(b))) return null
    return 'sew'
  }

  if (a.role === 'sleeve' && b.role === 'sleeve') {
    // Only a sleeve's own underarm: its two sides.
    return same && a.facing === 'side' && b.facing === 'side' && a.across !== b.across && !isHem(a) && !isHem(b) ? 'sew' : null
  }

  if (pair === 'back+sleeve' || pair === 'front+sleeve') {
    const [sleeve, body] = a.role === 'sleeve' ? [a, b] : [b, a]
    return sleeve.height > 0.5 && !isHem(sleeve) && body.height > 0.55 && !isHem(body) && !isNeck(body) && body.facing !== 'up' ? 'ease' : null
  }

  if (a.role === 'hood' && b.role === 'hood') {
    // Two halves meet along the crown, their longest edge; the face and the neck stay apart.
    return !same && a.longest && b.longest ? 'sew' : null
  }

  if (pair === 'front+hood' || pair === 'back+hood') {
    const [hood, body] = a.role === 'hood' ? [a, b] : [b, a]
    return hood.facing === 'down' && isNeck(body) ? 'sew' : null
  }

  if (a.role === 'collar' || b.role === 'collar') {
    const [collar, other] = a.role === 'collar' ? [a, b] : [b, a]

    // A cuff closed into a ring: its own two ends, where our own export's labels say so (a waistband's half has two such ends too).
    if (same) {
      return a.facing === 'side' && b.facing === 'side' && a.across !== b.across ? 'ring' : null
    }

    // A band's top sewn to a body's hem or a sleeve's end (a bomber's waistband, a rib cuff), which may be gathered into it.
    if (collar.facing === 'up' && isHem(other) && (isBody(other.role) || other.role === 'sleeve')) {
      return 'ease'
    }

    // A band's foot is a free edge: two bands (a waistband's front and back, two cuffs) meet only at their ends.
    if (other.role === 'collar' && (isHem(collar) || isHem(other))) {
      return null
    }

    return (isNeck(other) || other.role === 'collar') && collar.facing !== 'up' ? 'sew' : null
  }

  if (a.role === 'other' || b.role === 'other') {
    return same || isHem(a) || isHem(b) ? null : 'sew'
  }

  return null
}

function gap(p: readonly number[], q: readonly number[]) {
  return Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!)
}

/** Our own exports label both sides of a seam alike, with its length and the piece across. */
function hintsAgree(a: Run, b: Run, assembled: Assembled) {
  const hintsOf = (run: Run) => (assembled.pieces[run.piece.id]?.seamHints ?? []).filter((hint) => hint.lengthMm !== null && Math.abs(hint.lengthMm - run.lengthMm) <= 0.6)
  const aHints = hintsOf(a)
  const bHints = hintsOf(b)
  const names = (run: Run) => [run.piece.label, assembled.pieces[run.piece.id]?.name]
  // A label on more than two pieces is a seam chained over several: without the pieces named, it can't say which two meet.
  const carriers = (label: string) => Object.values(assembled.pieces).filter((piece) => piece?.seamHints.some((hint) => hint.label === label)).length
  // Each side names the other (a run over several pieces, a chained seam, names them all, so no one piece agrees).
  return aHints.some((ha) => bHints.some((hb) => ha.label === hb.label && (Boolean(ha.joins && hb.joins) || carriers(ha.label) <= 2) && (!ha.joins || names(b).includes(ha.joins)) && (!hb.joins || names(a).includes(hb.joins))))
}

/** Whether the run carries a seam label of our own export at its length (it is that seam's, so pairs only as it says). */
function labelledElsewhere(run: Run, assembled: Assembled) {
  return (assembled.pieces[run.piece.id]?.seamHints ?? []).some((hint) => hint.lengthMm !== null && Math.abs(hint.lengthMm - run.lengthMm) <= 0.6)
}

/**
 * Whether our own export labels two of a piece's edges as one seam (a cuff
 * closed into a ring): the same label twice on it, at the run's length.
 * A waistband's half carries two labels there, one for each side seam.
 */
function closesOnItself(run: Run, assembled: Assembled) {
  const counts = new Map<string, number>()

  for (const hint of assembled.pieces[run.piece.id]?.seamHints ?? []) {
    if (hint.lengthMm !== null && Math.abs(hint.lengthMm - run.lengthMm) <= 0.6) {
      counts.set(hint.label, (counts.get(hint.label) ?? 0) + 1)
    }
  }

  return [...counts.values()].some((count) => count >= 2)
}

export function suggestSeams({ assembled }: { assembled: Assembled }): SeamSuggestion[] {
  const { pattern, roles } = assembled
  const drawn = expandPieces({ pattern })
  const sourceOf = new Map(pattern.pieces.map((piece) => [piece.id, piece.mirrorOf ?? piece.id]))
  const runs = drawn.flatMap((piece) => runsOf({ piece, role: roles[piece.id] ?? 'other', notched: new Set(assembled.notches[piece.id] ?? assembled.notches[sourceOf.get(piece.id)!] ?? []) }))
  // `gathered`: a band's millimetres of ease, past what a plain eased seam takes (our own exports say so).
  const candidates: { a: Run; b: Run; kind: 'sew' | 'ease'; score: number; gathered: number }[] = []

  for (let i = 0; i < runs.length; i += 1) {
    for (let j = 0; j < runs.length; j += 1) {
      if (i === j) continue

      const a = runs[i]!
      const b = runs[j]!
      // Each unordered pair once, the lower piece index as `a` (a sleeve's underarm: its earlier run).
      const order = drawn.indexOf(a.piece) - drawn.indexOf(b.piece) || i - j

      if (order > 0) continue

      const allowedAs = allowed(a, b)

      if (!allowedAs) continue

      const hinted = hintsAgree(a, b, assembled)

      if (allowedAs === 'ring' && !closesOnItself(a, assembled)) continue

      const kind = allowedAs === 'ring' ? 'sew' : allowedAs

      const longer = Math.max(a.lengthMm, b.lengthMm)
      const difference = Math.abs(a.lengthMm - b.lengthMm)
      const tolerance = Math.max(GEOMETRY_LIMITS.sewMm, longer * GEOMETRY_LIMITS.sewFraction)
      const limit = kind === 'ease' ? longer * GEOMETRY_LIMITS.easeFraction : tolerance

      if (difference > limit && !hinted) continue
      // Our own export labels every seam it sews: an edge labelled for another seam is not this one.
      if (!hinted && labelledElsewhere(a, assembled) && labelledElsewhere(b, assembled)) continue

      // `a.from` meets `b.to`: how far apart those ends start on the body.
      const apart = gap(a.ends[0], b.ends[1]) + gap(a.ends[1], b.ends[0])
      const notchMatch = a.notchesWithin === b.notchesWithin ? 0 : 0.5
      const score = difference / tolerance + apart * 2 + notchMatch - (hinted ? 10 : 0)
      candidates.push({ a, b, kind, score, gathered: kind === 'ease' && difference > limit ? Math.round(difference) : 0 })
    }
  }

  candidates.sort((p, q) => p.score - q.score || p.a.piece.id.localeCompare(q.a.piece.id) || p.a.fromIndex - q.a.fromIndex)
  const used = new Set<string>()
  const key = (run: Run) => `${run.piece.id}:${run.fromIndex}`
  const out: SeamSuggestion[] = []

  for (const { a, b, kind, gathered } of candidates) {
    if (used.has(key(a)) || used.has(key(b)) || out.length >= PATTERN_LIMITS.seams) {
      continue
    }

    used.add(key(a))
    used.add(key(b))
    const seam: PatternSeam = { id: `seam${out.length + 1}`, kind, a: { piece: a.piece.id, from: a.from, to: a.to }, b: { piece: b.piece.id, from: b.from, to: b.to }, ...(gathered > 0 ? { ease: gathered } : {}) }
    out.push({ seam, lengthsMm: [Math.round(a.lengthMm), Math.round(b.lengthMm)], label: a.piece.id === b.piece.id ? `${a.piece.label}, closed` : `${a.piece.label} (${edgeWords(a)}) to ${b.piece.label} (${edgeWords(b)})` })
  }

  return out
}

type PointRoles = Partial<Record<PatternRole, string[]>>

/**
 * Each drawn piece's edges named as the garment families name theirs, from
 * its runs: a skirt's or trousers' waist (one edge, so the drape holds it
 * up as a waistband), hems, a body's neckline and side seams with their
 * armhole ends, a sleeve's cuff, a hood's crown. Grading and the cloth
 * collar read them too. Says when a lower piece's waist isn't one edge.
 */
export function pointRoles({ assembled }: { assembled: Assembled }): { roles: Record<string, PointRoles>; notes: string[] } {
  const { pattern } = assembled
  const drawn = expandPieces({ pattern })
  const out: Record<string, PointRoles> = {}
  const notes: string[] = []

  for (const piece of pattern.pieces) {
    const shape = drawn.find((entry) => entry.id === piece.id)

    if (!piece.outline || !shape) continue

    const role = assembled.roles[piece.id] ?? 'other'
    const runs = runsOf({ piece: shape, role, notched: new Set(assembled.notches[piece.id] ?? []) })
    const n = piece.outline.length
    const along = (run: Run) => {
      const ids: string[] = []
      for (let i = run.fromIndex; ; i = (i + 1) % n) {
        ids.push(piece.outline![i]!.id)
        if (i === run.toIndex) break
      }
      return ids
    }
    const union = (list: readonly Run[]) => [...new Set(list.flatMap(along))]
    const roles: PointRoles = {}
    const hems = runs.filter((run) => run.facing === 'down' && run.reachesBottom)

    if (role === 'lower-front' || role === 'lower-back') {
      const waist = runs.filter(isNeck)

      if (waist.length === 1 && (waist[0]!.fromIndex + 1) % n === waist[0]!.toIndex) {
        roles.waist = [waist[0]!.from, waist[0]!.to]
      } else {
        notes.push(`${piece.label}’s waist isn’t one edge, so nothing holds it up as it drapes: sew it to a bodice, or redraw the waist as one curve.`)
      }
    }

    if (role === 'front' || role === 'back' || role === 'lower-front' || role === 'lower-back') {
      if (hems.length) roles.hem = union(hems)
    }

    if (role === 'front' || role === 'back') {
      const neck = runs.filter(isNeck)
      const sides = runs.filter((run) => run.facing === 'side' && run.reachesBottom)
      if (neck.length) roles.neck = union(neck)
      if (sides.length) {
        roles.side = union(sides)
        // The armhole starts where each side seam ends at the top.
        roles.armhole = sides.map((run) => (run.ends[0][1] > run.ends[1][1] ? run.from : run.to))
      }
    }

    if (role === 'sleeve') {
      const cuff = runs.filter(isHem)
      if (cuff.length) roles.cuff = union(cuff)
    }

    if (role === 'hood') {
      const crown = runs.find((run) => run.longest)
      if (crown) roles.hood = along(crown)
    }

    for (const key of Object.keys(roles) as PatternRole[]) {
      roles[key] = roles[key]!.slice(0, PATTERN_LIMITS.roleIds)
    }

    if (Object.keys(roles).length) out[piece.id] = roles
  }

  return { roles: out, notes }
}

/** The imported pattern with these seams, and its edges named (`pointRoles`). */
export function withSeams({ assembled, seams }: { assembled: Assembled; seams: readonly PatternSeam[] }): CanonicalPattern {
  const { roles } = pointRoles({ assembled })
  return {
    ...assembled.pattern,
    pieces: assembled.pattern.pieces.map((piece) => (roles[piece.id] ? { ...piece, roles: roles[piece.id] } : piece)),
    seams: seams.map((seam, index) => ({ ...seam, id: `seam${index + 1}` })),
  }
}
