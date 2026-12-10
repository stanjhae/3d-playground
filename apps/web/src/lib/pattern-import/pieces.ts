import { flattenOutline, signedArea } from '../pattern/bezier.ts'
import { splitEdge } from '../pattern/outline-edit.ts'
import { PATTERN_FABRICS, PATTERN_LIMITS, type PatternFabric, type PatternPoint } from '../pattern/pattern-document.ts'
import type { Point2 } from '../pattern/triangulate.ts'
import { CORNER_DEGREES, cleanRing, fitOutline, turnDegrees } from './fit.ts'
import type { RawPiece, SeamHint } from './raw.ts'
import type { Subpath } from './svg-path.ts'

/**
 * A raw piece as pattern points: counter-clockwise, whole millimetres, a
 * frame of its own (the file's, for an AAMA block; else centred across
 * with its lowest point at 0), and each notch landed on an outline point.
 */
export type ImportedPiece = {
  key: string
  name: string
  outline: PatternPoint[]
  holes: PatternPoint[][]
  /** Outline points with a notch. */
  notchIds: string[]
  quantity: number
  material: PatternFabric | null
  mirrored: boolean
  seamHints: SeamHint[]
  /** Fitted exactly (our own export, or a file of whole Béziers), not approximated. */
  exact: boolean
  widthMm: number
  heightMm: number
  areaMm2: number
}

type Pair = [number, number]

const round = (value: number) => Math.round(value) + 0

/** Notches land on an outline point within this of the line's path, millimetres. */
const NOTCH_SNAP_MM = 1.5
/** A notch line's path is followed this far past its inner end: past the allowance to the sew line. */
const NOTCH_REACH_MM = 40

function distance(a: Point2, b: Point2) {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

function nearestOnSegment(p: Point2, a: Point2, b: Point2): { at: Point2; t: number; away: number } {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const len2 = ux * ux + uy * uy
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / len2)) : 0
  const at: Point2 = [a[0] + ux * t, a[1] + uy * t]
  return { at, t, away: distance(p, at) }
}

type RingEntry = { p: Point2; mark: boolean; smooth: boolean }

/**
 * Where a notch lands on the ring: an existing vertex on its path (or
 * nearest a point notch), else a new vertex where its path crosses the
 * ring. Returns the entry's index after any insert.
 */
function landNotch(ring: RingEntry[], notch: RawPiece['notches'][number]): number | null {
  if (notch.to && distance(notch.from, notch.to) > 1e-6) {
    const length = distance(notch.from, notch.to)
    const d: Point2 = [(notch.to[0] - notch.from[0]) / length, (notch.to[1] - notch.from[1]) / length]
    let best = -1
    let bestScore = Infinity

    ring.forEach((entry, index) => {
      const vx = entry.p[0] - notch.from[0]
      const vy = entry.p[1] - notch.from[1]
      const along = vx * d[0] + vy * d[1]
      const across = Math.abs(vx * d[1] - vy * d[0])

      if (across <= NOTCH_SNAP_MM && along >= -1 && along <= length + NOTCH_REACH_MM) {
        const score = Math.round(across * 10) * 1000 + along

        if (score < bestScore) {
          bestScore = score
          best = index
        }
      }
    })

    if (best >= 0) {
      return best
    }

    // Where the notch's path first crosses the ring.
    let hit: { index: number; at: Point2; along: number } | null = null

    ring.forEach((entry, index) => {
      const a = entry.p
      const b = ring[(index + 1) % ring.length]!.p
      const ex = b[0] - a[0]
      const ey = b[1] - a[1]
      const denominator = d[0] * ey - d[1] * ex

      if (Math.abs(denominator) < 1e-12) {
        return
      }

      const wx = a[0] - notch.from[0]
      const wy = a[1] - notch.from[1]
      const along = (wx * ey - wy * ex) / denominator
      const u = (wx * d[1] - wy * d[0]) / denominator

      if (u >= 0 && u <= 1 && along >= -length && along <= length + NOTCH_REACH_MM && (!hit || Math.abs(along) < Math.abs(hit.along))) {
        hit = { index, at: [notch.from[0] + d[0] * along, notch.from[1] + d[1] * along], along }
      }
    })

    if (!hit) {
      return null
    }

    const found = hit as { index: number; at: Point2 }
    ring.splice(found.index + 1, 0, { p: found.at, mark: true, smooth: false })
    return found.index + 1
  }

  let best = -1
  let bestAway = Infinity
  ring.forEach((entry, index) => {
    const away = distance(entry.p, notch.from)

    if (away < bestAway) {
      bestAway = away
      best = index
    }
  })

  if (best >= 0 && bestAway <= NOTCH_SNAP_MM) {
    return best
  }

  let onEdge: { index: number; at: Point2; away: number } | null = null

  ring.forEach((entry, index) => {
    const near = nearestOnSegment(notch.from, entry.p, ring[(index + 1) % ring.length]!.p)

    if (!onEdge || near.away < onEdge.away) {
      onEdge = { index, at: near.at, away: near.away }
    }
  })

  const edge = onEdge as { index: number; at: Point2; away: number } | null

  if (!edge || edge.away > 15) {
    return null
  }

  ring.splice(edge.index + 1, 0, { p: edge.at, mark: true, smooth: false })
  return edge.index + 1
}

/** Pattern points straight from a path's own Béziers (an SVG of whole curves). */
function pointsFromCurves(sub: Subpath): Omit<PatternPoint, 'id'>[] {
  const ends = [sub.start, ...sub.segments.map((seg) => seg.to)]
  const closing = distance(ends[ends.length - 1]!, sub.start) < 0.05
  const count = closing ? ends.length - 1 : ends.length
  const points: { x: number; y: number; hi?: Pair; ho?: Pair }[] = ends.slice(0, count).map(([x, y]) => ({ x, y }))

  sub.segments.forEach((seg, k) => {
    if (!seg.c1 || !seg.c2) {
      return
    }

    const a = points[k]!
    const b = points[(k + 1) % count]!
    a.ho = [seg.c1[0] - a.x, seg.c1[1] - a.y]
    b.hi = [seg.c2[0] - b.x, seg.c2[1] - b.y]
  })

  return points
}

function roundPoint(point: Omit<PatternPoint, 'id'>, shift: Pair): Omit<PatternPoint, 'id'> {
  const out: Omit<PatternPoint, 'id'> = { x: round(point.x + shift[0]), y: round(point.y + shift[1]) }
  const handle = (h: Pair | undefined) => (h ? ([round(h[0]), round(h[1])] as Pair) : undefined)
  const hi = handle(point.hi)
  const ho = handle(point.ho)

  if (point.k) out.k = point.k
  if (hi && (hi[0] !== 0 || hi[1] !== 0)) out.hi = hi
  if (ho && (ho[0] !== 0 || ho[1] !== 0)) out.ho = ho

  // A smooth point keeps its handles in line.
  if (out.hi && out.ho && !out.k) {
    const cross = out.hi[0] * out.ho[1] - out.hi[1] * out.ho[0]

    if (out.hi[0] * out.ho[0] + out.hi[1] * out.ho[1] < 0 && Math.abs(cross) <= 0.03 * Math.hypot(...out.hi) * Math.hypot(...out.ho)) {
      out.k = 's'
    }
  }

  return out
}

/** Reversed: the same curve run the other way, handles swapped. */
function reversePoints<T extends Omit<PatternPoint, 'id'>>(points: readonly T[]): T[] {
  return [...points].reverse().map((point) => {
    const { hi, ho, ...rest } = point
    return { ...rest, ...(ho ? { hi: ho } : {}), ...(hi ? { ho: hi } : {}) } as T
  })
}

/** Points with no two in one place: a point a whole-mm round put on its neighbour goes. */
function dropRepeats(points: Omit<PatternPoint, 'id'>[]) {
  return points.filter((point, index) => {
    const next = points[(index + 1) % points.length]!
    return points.length <= 3 || index === points.length - 1 ? true : point.x !== next.x || point.y !== next.y
  })
}

function boxOf(points: readonly Point2[]) {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

/** A piece id from its name: `Right sleeve` is `rightSleeve`, unique among `taken`. */
export function pieceKey(name: string, taken: ReadonlySet<string>) {
  const words = name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const base = (words.map((word, index) => (index === 0 ? word.toLowerCase() : word[0]!.toUpperCase() + word.slice(1).toLowerCase())).join('') || 'piece').slice(0, PATTERN_LIMITS.idLength - 3)
  const start = /^[0-9]/.test(base) ? `p${base}` : base

  for (let n = 1; ; n += 1) {
    const key = n === 1 ? start : `${start}${n}`

    if (!taken.has(key)) {
      return key
    }
  }
}

export function fabricFrom(material: string | null): PatternFabric | null {
  const word = material?.toLowerCase() ?? ''
  return PATTERN_FABRICS.find((fabric) => word.includes(fabric)) ?? null
}

export type PieceResult = { ok: true; piece: ImportedPiece } | { ok: false; message: string }

/** One raw piece fitted. `taken` holds the keys already used. */
export function fitPiece({ raw, taken }: { raw: RawPiece; taken: ReadonlySet<string> }): PieceResult {
  const name = raw.name.trim().slice(0, PATTERN_LIMITS.labelLength) || 'Piece'
  let points: Omit<PatternPoint, 'id'>[]
  let notchAt: number[] = []
  let exact = true
  let ringForBox: Point2[]

  const curves = 'curves' in raw.outline ? raw.outline.curves : null
  // A balance notch marks a place along a seam, not a seam's end: it adds no point.
  const endNotches = raw.notches.filter((notch) => !notch.balance)

  if (curves && curves.segments.length <= PATTERN_LIMITS.pointsPerPiece) {
    points = pointsFromCurves(curves)
    let flat = flattenOutline({ outline: points.map((point, index) => ({ ...point, id: `q${index}` })) }).points

    if (signedArea(flat) < 0) {
      points = reversePoints(points)
      flat = [...flat].reverse()
    }

    ringForBox = flat
  } else {
    const source = curves ? flattenCurves(curves) : (raw.outline as { ring: Point2[] }).ring
    const given = 'ring' in raw.outline ? raw.outline : { ring: source }
    let ring: RingEntry[] = cleanRing(given.ring).map((p, index) => ({
      p,
      mark: given.breaks?.includes(index) ?? false,
      smooth: given.smooth?.includes(index) ?? false,
    }))

    if (ring.length < 3) {
      return { ok: false, message: `${name} has too few points to be a piece.` }
    }

    // A path starts on one of its points: at a corner there, keep it first, so
    // a piece comes back in the file's own order (our exports start at the hem's
    // left end, which a notch no longer marks).
    if (!given.breaks && turnDegrees(ring[ring.length - 1]!.p, ring[0]!.p, ring[1]!.p) > CORNER_DEGREES) {
      ring[0]!.mark = true
    }

    if (signedArea(ring.map((entry) => entry.p)) < 0) {
      ring = ring.reverse()
    }

    const landed = endNotches.map((notch) => {
      const index = landNotch(ring, notch)
      return index === null ? null : ring[index]!
    })

    for (const entry of landed) {
      if (entry) {
        entry.mark = true
      }
    }

    const breaks = ring.flatMap((entry, index) => (entry.mark ? [index] : []))
    const fitted = fitOutline(
      ring.map((entry) => entry.p),
      { breaks, smooth: ring.flatMap((entry, index) => (entry.smooth ? [index] : [])), maxPoints: PATTERN_LIMITS.pointsPerPiece },
    )
    points = fitted.outline
    exact = fitted.exact
    notchAt = landed.flatMap((entry) => (entry ? [fitted.from.indexOf(ring.indexOf(entry))] : [])).filter((index) => index >= 0)
    ringForBox = ring.map((entry) => entry.p)
  }

  // The frame: the file's own (an AAMA block, if it fits the limits), else centred across, lowest point at 0.
  const box = boxOf(ringForBox)
  const limit = PATTERN_LIMITS.coordinate
  const keep = raw.ownFrame && box.minX >= -limit && box.maxX <= limit && box.minY >= -limit && box.maxY <= limit
  const shift: Pair = keep ? [0, 0] : [-round((box.minX + box.maxX) / 2), -round(box.minY)]

  if (box.maxX - box.minX > limit || box.maxY - box.minY > limit) {
    return { ok: false, message: `${name} is over ${limit / 1000} m across: check the file's units.` }
  }

  let rounded = points.map((point) => roundPoint(point, shift))

  // Notches on a file of whole curves land on its points (or split an edge).
  if (curves && curves.segments.length <= PATTERN_LIMITS.pointsPerPiece) {
    const result = landCurveNotches({ points: rounded, notches: endNotches.map((notch) => notchPoint(notch, shift)) })
    rounded = result.points
    notchAt = result.notchAt
  }

  const kept = dropRepeats(rounded)

  if (kept.length !== rounded.length) {
    const remap = rounded.map((point) => kept.indexOf(point))
    notchAt = notchAt.map((index) => remap[index]!).filter((index) => index >= 0)
    rounded = kept
  }

  if (rounded.length < 3) {
    return { ok: false, message: `${name} is too small to be a piece.` }
  }

  const outline: PatternPoint[] = rounded.map((point, index) => ({ id: `p${index + 1}`, ...point }))
  const holes = raw.holes.flatMap((hole, h) => {
    let ring = cleanRing(hole).map(([x, y]): Point2 => [x + shift[0], y + shift[1]])

    if (ring.length < 3) {
      return []
    }

    // Holes run clockwise.
    if (signedArea(ring) > 0) {
      ring = ring.reverse()
    }

    const fitted = fitOutline(ring, { maxPoints: PATTERN_LIMITS.pointsPerHole.max })
    const ringPoints = dropRepeats(fitted.outline.map((point) => roundPoint(point, [0, 0])))
    return ringPoints.length >= PATTERN_LIMITS.pointsPerHole.min ? [ringPoints.map((point, index): PatternPoint => ({ id: `h${h + 1}p${index + 1}`, ...point }))] : []
  })
  const flat = flattenOutline({ outline }).points
  const finalBox = boxOf(flat)

  return {
    ok: true,
    piece: {
      key: pieceKey(name, taken),
      name,
      outline,
      holes: holes.slice(0, PATTERN_LIMITS.holesPerPiece),
      notchIds: [...new Set(notchAt.map((index) => outline[index]?.id).filter((id): id is string => Boolean(id)))],
      quantity: raw.quantity,
      material: fabricFrom(raw.material),
      mirrored: raw.mirrored,
      seamHints: raw.seamHints.map((hint) => ({ ...hint, at: hint.at ? [hint.at[0] + shift[0], hint.at[1] + shift[1]] : null })),
      exact,
      widthMm: round(finalBox.maxX - finalBox.minX),
      heightMm: round(finalBox.maxY - finalBox.minY),
      areaMm2: round(Math.abs(signedArea(flat))),
    },
  }
}

function flattenCurves(sub: Subpath): Point2[] {
  const out: Point2[] = [sub.start]
  let from = sub.start

  for (const seg of sub.segments) {
    if (seg.c1 && seg.c2) {
      const c1 = seg.c1
      const c2 = seg.c2
      // Evenly in t, as our own flattening does, so a later exact fit can find the curve.
      const steps = 12

      for (let k = 1; k <= steps; k += 1) {
        const t = k / steps
        const u = 1 - t
        out.push([u * u * u * from[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * seg.to[0], u * u * u * from[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * seg.to[1]])
      }
    } else {
      out.push(seg.to)
    }

    from = seg.to
  }

  return out
}

function notchPoint(notch: RawPiece['notches'][number], shift: Pair) {
  const move = (p: Point2): Point2 => [p[0] + shift[0], p[1] + shift[1]]
  return { from: move(notch.from), ...(notch.to ? { to: move(notch.to) } : {}) }
}

/**
 * Notches on an outline of whole curves: each lands on the point nearest
 * its path, or splits the edge it crosses (the curve keeps its shape).
 */
function landCurveNotches({ points, notches }: { points: Omit<PatternPoint, 'id'>[]; notches: RawPiece['notches'] }) {
  let outline: PatternPoint[] = points.map((point, index) => ({ id: `q${index}`, ...point }))
  const marked = new Set<string>()
  let fresh = 0

  for (const notch of notches) {
    const flat = flattenOutline({ outline, tolerance: 0.2 })
    const ring: RingEntry[] = flat.points.map((p) => ({ p, mark: false, smooth: false }))
    const cornerOf = new Map(flat.corners.map((ringIndex, outlineIndex) => [ringIndex, outlineIndex]))
    const before = ring.length
    const index = landNotch(ring, notch)

    if (index === null) {
      continue
    }

    if (ring.length === before && cornerOf.has(index)) {
      marked.add(outline[cornerOf.get(index)!]!.id)
      continue
    }

    // Between corners: find the edge and how far along it the notch is.
    const at = ring[index]!.p
    const edge = flat.corners.findLastIndex((corner) => corner <= (ring.length === before ? index : index - 1))
    const edgeIndex = edge < 0 ? outline.length - 1 : edge
    const a = outline[edgeIndex]!
    const b = outline[(edgeIndex + 1) % outline.length]!
    const t = nearestT(a, b, at)
    const id = `n${(fresh += 1)}`
    outline = splitEdge({ outline, index: edgeIndex, t, id })
    marked.add(id)
  }

  return { points: outline.map(({ id: _id, ...rest }) => rest), notchAt: outline.flatMap((point, index) => (marked.has(point.id) ? [index] : [])) }
}

function nearestT(a: PatternPoint, b: PatternPoint, p: Point2) {
  const p0: Point2 = [a.x, a.y]
  const p1: Point2 = [a.x + (a.ho?.[0] ?? 0), a.y + (a.ho?.[1] ?? 0)]
  const p2: Point2 = [b.x + (b.hi?.[0] ?? 0), b.y + (b.hi?.[1] ?? 0)]
  const p3: Point2 = [b.x, b.y]
  let best = 0.5
  let bestAway = Infinity

  for (let k = 1; k < 200; k += 1) {
    const t = k / 200
    const u = 1 - t
    const q: Point2 = [
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]
    const away = distance(q, p)

    if (away < bestAway) {
      bestAway = away
      best = t
    }
  }

  return best
}
