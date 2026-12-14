import { type Capsule, DRAPE_SHAPE, type DrapeShape } from '../cloth/colliders.ts'
import { type ClothInput, DEFAULT_CLOTH_THICKNESS } from '../cloth/solver.ts'
import { type FlatOutline, flattenOutline, polylineLength, signedArea } from './bezier.ts'
import { expandPieces } from './mirror.ts'
import type { CanonicalPattern, PatternFabric } from './pattern-document.ts'
import { type Placement, placementFor } from './place.ts'
import { type Point2, triangulatePiece } from './triangulate.ts'

/**
 * Turns a pattern into a cloth the solver can drape: each piece is
 * meshed, placed around the body, and each seam becomes stitches between
 * matching samples on its two sides.
 */

/**
 * Stretch and bend compliance per fabric (lower is stiffer). Stretch below
 * 1e-7 goes unstable with one pass per substep, and bending must stay at
 * least ten times softer than stretch or the two fight where cloth curves
 * over the body and it never settles (spike S1 and the template drapes).
 *
 * `massScale` (default 1) scales the particle mass of a piece. With one
 * fabric throughout, a scale acts like the same scale on both compliances
 * (XPBD weighs a correction by inverse mass against compliance), so it is
 * folded into the values below; it also decides which side gives at a
 * seam between two fabrics. Pieces at 1 leave the solver's input as it
 * was, so the first six fabrics drape exactly as before.
 */
export type ClothFabric = { stretch: number; bend: number; massScale?: number }

export const FABRICS: Record<PatternFabric, ClothFabric> = {
  jersey: { stretch: 2e-6, bend: 4e-5 },
  woven: { stretch: 1e-6, bend: 2e-5 },
  fleece: { stretch: 1.5e-6, bend: 2e-5 },
  denim: { stretch: 6e-7, bend: 1.2e-5 },
  satin: { stretch: 1e-6, bend: 6e-5 },
  firm: { stretch: 5e-7, bend: 1e-5 },
  // Fabric drives the drape (B3). Chiffon: light, the softest bend, so it
  // falls in fine folds (effective bend 1e-4 at half mass, past satin).
  // Canvas: the stiffest of all, and heavy. Linen: crisp, between denim
  // and woven. Wool: a medium hand, a little heavier than woven.
  linen: { stretch: 7e-7, bend: 1.4e-5 },
  chiffon: { stretch: 1.5e-6, bend: 2e-4, massScale: 0.5 },
  canvas: { stretch: 4e-7, bend: 5e-6, massScale: 1.25 },
  wool: { stretch: 1.2e-6, bend: 2.5e-5, massScale: 1.2 },
  // M6. Velvet: heavy and fluid, it pools in deep, rounded folds. Corduroy:
  // heavy, with a firm hand across its wales. Tweed: the heaviest wool, and
  // stiff. Organza: nearly as light as chiffon but crisp, so it stands away from
  // the body in broad folds (effective bend 1.2e-5, near linen). Crêpe: a
  // soft, slightly weighty fall, between satin and chiffon.
  velvet: { stretch: 1.2e-6, bend: 4e-5, massScale: 1.4 },
  corduroy: { stretch: 7e-7, bend: 1.2e-5, massScale: 1.25 },
  tweed: { stretch: 8e-7, bend: 1.1e-5, massScale: 1.35 },
  organza: { stretch: 6e-7, bend: 2.2e-5, massScale: 0.55 },
  crepe: { stretch: 1.4e-6, bend: 9e-5, massScale: 0.8 },
}

/**
 * How far apart two layers of each fabric rest, millimetres: about twice
 * the cloth's own thickness, since cloth-to-cloth contact is between
 * particles and triangles a mesh-spacing across. Light fabrics fold
 * closest; a fleece or tweed keeps its loft.
 */
export const FABRIC_THICKNESS_MM: Record<PatternFabric, number> = {
  jersey: 2,
  woven: 2,
  fleece: 4,
  denim: 3,
  satin: 1.5,
  firm: 3,
  linen: 2,
  chiffon: 1.5,
  canvas: 3,
  wool: 3,
  velvet: 3.5,
  corduroy: 3.5,
  tweed: 4,
  organza: 1.5,
  crepe: 1.8,
}

export const DEFAULT_SPACING_MM = 25

export type ClothPiece = {
  id: string
  /** The flattened outline, millimetres, counter-clockwise. */
  flat: FlatOutline
  /** Outline point ids, in order (`flat.corners` gives their indices). */
  pointIds: readonly string[]
  place: Placement
  stretchCompliance: number
  bendCompliance: number
  /** Scale on the piece's particle mass (1 when unset). */
  massScale?: number
  /** Metres kept clear of the body beyond the cloth's thickness (outer layers). */
  layerOffset?: number
  /** A waistband: the outline run from the first of these points to the second can't drop. */
  waistband?: readonly [string, string]
  /** Cut-outs, flattened, each clockwise: free edges inside the outline. */
  holes?: readonly FlatOutline[]
  /** Fabric thickness for cloth-to-cloth contact, metres (`DEFAULT_CLOTH_THICKNESS` when unset). */
  thickness?: number
}

/** How far a waistband may sag below where it was placed. */
export const WAISTBAND_SLACK_M = 0.015

/** How far an outer layer sits off an inner one (a jacket over trousers). */
export const LAYER_OFFSET_M = 0.008

export type SeamSide = { piece: string; from: string; to: string }

/**
 * Both sides run counter-clockwise on their piece, so `a.from` meets `b.to`.
 * `chain` continues `b` (one edge sewn along several); `ease` says the
 * longer side is gathered on purpose (`PatternSeam`).
 */
export type ClothSeam = { id: string; a: SeamSide; b: SeamSide; chain?: readonly SeamSide[]; ease?: number }

/**
 * How far into the cloth an eased edge gathers, in mesh spacings: links
 * this close to it may shorten freely (they only resist stretch), so the
 * extra length bunches into folds instead of stretching the other side.
 */
export const GATHER_DEPTH_SPACINGS = 2

/** Sides of a chained seam's run (`b`, then the chain), each with its key. */
function runSides(seam: ClothSeam): { key: string; side: SeamSide }[] {
  return [{ key: `${seam.id}:b`, side: seam.b }, ...(seam.chain ?? []).map((side, index) => ({ key: `${seam.id}:c${index}`, side }))]
}

/**
 * Splits `total` samples over parts by length (largest remainder), at least
 * one each, so a chain's stitches spread evenly along its whole run.
 */
export function shareSamples(lengths: readonly number[], total: number): number[] {
  const sum = lengths.reduce((acc, length) => acc + length, 0) || 1
  const exact = lengths.map((length) => (total * length) / sum)
  const counts = exact.map((value) => Math.max(1, Math.floor(value)))
  let left = total - counts.reduce((acc, count) => acc + count, 0)
  const byRest = exact.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((p, q) => q.rest - p.rest || p.index - q.index)

  for (let k = 0; left > 0; k = (k + 1) % byRest.length, left -= 1) {
    counts[byRest[k]!.index] = counts[byRest[k]!.index]! + 1
  }

  // Raised to one, a short part takes its sample from the longest.
  while (left < 0) {
    const longest = counts.indexOf(Math.max(...counts))
    counts[longest] = counts[longest]! - 1
    left += 1
  }

  return counts
}

function distanceToRun(p: Point2, run: readonly Point2[]) {
  let best = Infinity

  for (let i = 1; i < run.length; i += 1) {
    const a = run[i - 1]!
    const b = run[i]!
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t))
  }

  return best
}

export type BuiltCloth = {
  input: ClothInput
  /** Per particle: which piece (index into `pieceIds`), and its flat position in millimetres. */
  pieceOf: Uint16Array
  flat: Float64Array
  triangles: Uint32Array
  pieceIds: string[]
}

/** `count + 1` points evenly spaced along a polyline, ends included. */
function sampleRun(points: readonly Point2[], count: number): Point2[] {
  const total = polylineLength(points)
  const out: Point2[] = [points[0]!]
  let segment = 1
  let walked = 0

  for (let k = 1; k < count; k += 1) {
    const target = (total * k) / count

    while (segment < points.length - 1) {
      const len = Math.hypot(points[segment]![0] - points[segment - 1]![0], points[segment]![1] - points[segment - 1]![1])

      if (walked + len >= target) {
        break
      }

      walked += len
      segment += 1
    }

    const a = points[segment - 1]!
    const b = points[segment]!
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const t = len > 0 ? Math.min(1, (target - walked) / len) : 0
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }

  out.push(points[points.length - 1]!)
  return out
}

/**
 * A hole's ring for the mesh: each corner-to-corner part sampled at about
 * `spacing` on its own, like a free edge of the outline.
 */
function holeRing(flat: FlatOutline, spacing: number): Point2[] {
  const ring: Point2[] = []
  const count = flat.corners.length

  for (let c = 0; c < count; c += 1) {
    const part = between(flat, c, (c + 1) % count)
    const samples = sampleRun(part, Math.max(1, Math.round(polylineLength(part) / spacing)))
    ring.push(...samples.slice(0, -1))
  }

  return ring
}

/** The flattened outline from corner `start` to corner `end`, counter-clockwise, ends included. */
function between(flat: FlatOutline, start: number, end: number): Point2[] {
  const first = flat.corners[start]!
  const last = flat.corners[end]!
  const out: Point2[] = []

  for (let i = first; ; i = (i + 1) % flat.points.length) {
    out.push(flat.points[i]!)

    if (i === last && out.length > 1) {
      break
    }
  }

  return out
}

/**
 * How much stiffer a seam is to bend than the cloth either side: the two
 * seam allowances lie under it, stitched through. At 4 the boxy tee's side
 * seam bends no more sharply than the cloth beside it (its normals 8.7°
 * off their faces, the cloth's 7.3°); at the cloth's own stiffness it was
 * still the sharpest bend there (11.4°).
 */
export const SEAM_BEND_STIFFNESS = 4

/**
 * Bending across a seam, as within a piece: for each stitch-to-stitch edge
 * of the seam, a link between the two triangles' far vertices, as long as
 * they are apart with the two pieces laid flat edge to edge. Without these
 * a seam is a free hinge: a boxy tee's front and back each hang flat and
 * meet at the side like a paper bag's, about 110° apart, a hard line down
 * the seam, and a shorts leg hangs as a flat slab, pointed at each seam
 * (14 Dec). They come in once the seams are sewn (`ClothInput.late`):
 * a skirt's or trousers' pieces start flat in front of and behind the
 * hips, folded right over at every seam, and bending there from the start
 * twisted a shorts leg round. `a` and `b` are the seam's particles, paired
 * in order.
 */
function seamBendLinks({
  a,
  b,
  acrossEdge,
  flat,
  links,
  rest,
  compliance,
  bend,
}: {
  a: readonly number[]
  b: readonly number[]
  acrossEdge: ReadonlyMap<string, number>
  flat: readonly number[]
  links: number[]
  rest: number[]
  compliance: number[]
  bend: (particle: number) => number
}) {
  const far = (p: number, q: number) => acrossEdge.get(p < q ? `${p},${q}` : `${q},${p}`)
  // Along the edge p→q, and out from it, of vertex o: millimetres on its piece.
  const foot = (p: number, q: number, o: number) => {
    const ex = flat[q * 2]! - flat[p * 2]!
    const ey = flat[q * 2 + 1]! - flat[p * 2 + 1]!
    const length = Math.hypot(ex, ey) || 1
    const ox = flat[o * 2]! - flat[p * 2]!
    const oy = flat[o * 2 + 1]! - flat[p * 2 + 1]!
    return { along: (ox * ex + oy * ey) / length, out: Math.abs(ox * ey - oy * ex) / length, length }
  }

  for (let k = 0; k + 1 < a.length; k += 1) {
    const [pa, qa, pb, qb] = [a[k]!, a[k + 1]!, b[k]!, b[k + 1]!]

    // A seam's end sewn to a point (both stitches on one particle) has no edge.
    if (pa === qa || pb === qb) {
      continue
    }

    const oa = far(pa, qa)
    const ob = far(pb, qb)

    if (oa === undefined || ob === undefined || oa === ob) {
      continue
    }

    const sa = foot(pa, qa, oa)
    const sb = foot(pb, qb, ob)
    // Laid flat across the seam, each edge scaled to their mean length.
    const scale = (sa.length + sb.length) / 2
    const along = (sa.along / sa.length - sb.along / sb.length) * scale
    links.push(oa, ob)
    rest.push(Math.hypot(along, sa.out + sb.out) / 1000)
    compliance.push((bend(oa) + bend(ob)) / 2 / SEAM_BEND_STIFFNESS)
  }
}

export function buildCloth({
  pieces,
  seams,
  colliders,
  spacing = DEFAULT_SPACING_MM,
  bendAcross,
}: {
  pieces: readonly ClothPiece[]
  seams: readonly ClothSeam[]
  colliders: readonly Capsule[]
  spacing?: number
  /** Seams (ids) whose cloth bends across them as it does either side (`seamBendLinks`); none when unset. */
  bendAcross?: ReadonlySet<string>
}): BuiltCloth {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]))
  const cornerOf = (piece: ClothPiece, id: string) => {
    const index = piece.pointIds.indexOf(id)

    if (index < 0) {
      throw new Error(`Seam point ${id} is not on ${piece.id}`)
    }

    return index
  }

  const sideLength = (side: SeamSide) => {
    const piece = byId.get(side.piece)!
    return polylineLength(between(piece.flat, cornerOf(piece, side.from), cornerOf(piece, side.to)))
  }

  // One sample count per seam, shared by both sides so stitches pair up. A
  // chain shares its count out over its parts by length. Keyed `seam:side`.
  const sideCounts = new Map<string, number>()
  /** `seam:side` keys of the sides an eased seam gathers. */
  const gathered = new Set<string>()

  for (const seam of seams) {
    const a = sideLength(seam.a)

    if (!seam.chain) {
      const b = sideLength(seam.b)
      const count = Math.max(2, Math.round((a + b) / 2 / spacing))
      sideCounts.set(`${seam.id}:a`, count)
      sideCounts.set(`${seam.id}:b`, count)

      if (seam.ease !== undefined && Math.abs(a - b) > 1) {
        gathered.add(a > b ? `${seam.id}:a` : `${seam.id}:b`)
      }

      continue
    }

    const parts = runSides(seam)
    const lengths = parts.map(({ side }) => sideLength(side))
    const b = lengths.reduce((sum, length) => sum + length, 0)
    const count = Math.max(2, parts.length, Math.round((a + b) / 2 / spacing))
    sideCounts.set(`${seam.id}:a`, count)
    shareSamples(lengths, count).forEach((share, index) => sideCounts.set(parts[index]!.key, share))

    if (seam.ease !== undefined && Math.abs(a - b) > 1) {
      for (const key of a > b ? [`${seam.id}:a`] : parts.map((part) => part.key)) {
        gathered.add(key)
      }
    }
  }

  const positions: number[] = []
  const flat: number[] = []
  const pieceOf: number[] = []
  const layerOffset: number[] = []
  const invMass: number[] = []
  const holdY: number[] = []
  const thickness: number[] = []
  const triangles: number[] = []
  const links: number[] = []
  /** Each outline edge (`low,high` particle) to the vertex of its triangle across from it. */
  const acrossEdge = new Map<string, number>()
  const rest: number[] = []
  const compliance: number[] = []
  /** Links (by index) that only resist stretch: the cloth by a gathered edge. */
  const slack: number[] = []
  /** `seam:side` → particle indices from `from` to `to`. */
  const seamParticles = new Map<string, number[]>()

  pieces.forEach((piece, pieceIndex) => {
    const seamStarts = new Map<number, { key: string; end: number; count: number }[]>()
    const breakSet = new Set<number>()

    for (const seam of seams) {
      for (const { key, side } of [{ key: `${seam.id}:a`, side: seam.a }, ...runSides(seam)]) {
        if (side.piece !== piece.id) {
          continue
        }

        const start = cornerOf(piece, side.from)
        const end = cornerOf(piece, side.to)
        breakSet.add(start)
        breakSet.add(end)
        const list = seamStarts.get(start) ?? []
        list.push({ key, end, count: sideCounts.get(key)! })
        seamStarts.set(start, list)
      }
    }

    const breaks = [...breakSet].sort((a, b) => a - b)
    const cornerCount = piece.pointIds.length

    if (breaks.length === 0) {
      breaks.push(0)
    }

    const boundary: Point2[] = []
    const runs: { key: string; startAt: number; count: number }[] = []
    /** Boundary indices on the waistband, if the piece has one. */
    const band = new Set<number>()
    const bandStart = piece.waistband ? cornerOf(piece, piece.waistband[0]) : -1
    const bandEnd = piece.waistband ? cornerOf(piece, piece.waistband[1]) : -1

    for (let r = 0; r < breaks.length; r += 1) {
      const start = breaks[r]!
      const end = breaks[(r + 1) % breaks.length]!
      const seamRun = seamStarts.get(start)?.find((entry) => entry.end === end)

      if (seamRun) {
        const samples = sampleRun(between(piece.flat, start, end), seamRun.count)
        runs.push({ key: seamRun.key, startAt: boundary.length, count: samples.length })
        boundary.push(...samples.slice(0, -1))
        continue
      }

      // A free edge keeps its corners: each corner-to-corner part is sampled on its own.
      const stop = breaks.length === 1 ? start + cornerCount : end <= start ? end + cornerCount : end

      for (let c = start; c < stop; c += 1) {
        const part = between(piece.flat, c % cornerCount, (c + 1) % cornerCount)
        const samples = sampleRun(part, Math.max(1, Math.round(polylineLength(part) / spacing)))
        const onBand = c % cornerCount === bandStart && (c + 1) % cornerCount === bandEnd

        if (onBand) {
          for (let k = 0; k < samples.length; k += 1) {
            band.add(boundary.length + k)
          }
        }

        boundary.push(...samples.slice(0, -1))
      }
    }

    // Each hole is one more boundary ring after the outline's; seams stay on the outline.
    const holeRings = (piece.holes ?? []).map((hole) => holeRing(hole, spacing))
    const holePoints = holeRings.reduce((sum, ring) => sum + ring.length, 0)
    const mesh = triangulatePiece({ outline: boundary, holes: holeRings, spacing })
    const base = positions.length / 3

    mesh.points.forEach((p, index) => {
      const [wx, wy, wz] = piece.place(p)
      positions.push(wx, wy, wz)
      flat.push(p[0], p[1])
      pieceOf.push(pieceIndex)
      layerOffset.push(piece.layerOffset ?? 0)
      thickness.push(piece.thickness ?? DEFAULT_CLOTH_THICKNESS)
      invMass.push(1 / (piece.massScale ?? 1))
      // `band` counts the outline then the lattice, as it did before holes:
      // hole points are never on it.
      const at = index < boundary.length ? index : index < boundary.length + holePoints ? -1 : index - holePoints
      // The band's last sample is the next run's first point.
      holdY.push(band.has(at) || (band.has(boundary.length) && index === 0) ? wy - WAISTBAND_SLACK_M : -Infinity)
    })

    for (const run of runs) {
      const indices: number[] = []

      for (let k = 0; k < run.count; k += 1) {
        indices.push(base + ((run.startAt + k) % boundary.length))
      }

      seamParticles.set(run.key, indices)
    }

    const edgeTris = new Map<string, number[]>()

    for (let t = 0; t < mesh.triangles.length; t += 3) {
      const tri = [mesh.triangles[t]!, mesh.triangles[t + 1]!, mesh.triangles[t + 2]!]
      triangles.push(base + tri[0]!, base + tri[1]!, base + tri[2]!)

      for (let e = 0; e < 3; e += 1) {
        const i = tri[e]!
        const j = tri[(e + 1) % 3]!
        const key = i < j ? `${i},${j}` : `${j},${i}`
        const opposite = tri[(e + 2) % 3]!
        const list = edgeTris.get(key)

        if (list) {
          list.push(opposite)
        } else {
          edgeTris.set(key, [opposite])
        }
      }
    }

    const flatDistance = (i: number, j: number) =>
      Math.hypot(mesh.points[i]![0] - mesh.points[j]![0], mesh.points[i]![1] - mesh.points[j]![1]) / 1000

    // Mesh points near an edge this piece gathers (an eased seam's longer side).
    const gatherRuns = runs.filter((run) => gathered.has(run.key)).map((run) => mesh.points.slice(run.startAt, run.startAt + run.count))
    const nearGather = gatherRuns.length > 0 ? mesh.points.map((p) => gatherRuns.some((run) => distanceToRun(p, run) <= spacing * GATHER_DEPTH_SPACINGS)) : null
    const gatherLink = (i: number, j: number) => {
      if (nearGather?.[i] && nearGather[j]) {
        slack.push(links.length / 2 - 1)
      }
    }

    // An outline edge's one triangle: the vertex across it, for bending across a seam.
    for (const [key, opposite] of edgeTris) {
      if (opposite.length === 1) {
        const [i, j] = key.split(',').map(Number) as [number, number]
        acrossEdge.set(`${base + i},${base + j}`, base + opposite[0]!)
      }
    }

    // Stretch links first, then bending, each in a fixed order.
    const keys = [...edgeTris.keys()].sort()
    const bendPairs = new Set<string>()

    for (const key of keys) {
      const [i, j] = key.split(',').map(Number) as [number, number]
      links.push(base + i, base + j)
      rest.push(flatDistance(i, j))
      compliance.push(piece.stretchCompliance)
      gatherLink(i, j)
    }

    for (const key of keys) {
      const opposite = edgeTris.get(key)!

      if (opposite.length !== 2) {
        continue
      }

      const [i, j] = opposite[0]! < opposite[1]! ? [opposite[0]!, opposite[1]!] : [opposite[1]!, opposite[0]!]
      const pair = `${i},${j}`

      // Skip a bend link that duplicates an edge or another bend link.
      if (edgeTris.has(pair) || bendPairs.has(pair)) {
        continue
      }

      bendPairs.add(pair)
      links.push(base + i, base + j)
      rest.push(flatDistance(i, j))
      compliance.push(piece.bendCompliance)
      gatherLink(i, j)
    }
  })

  const stitches: number[] = []
  // Links after this come in once the seams are sewn (`ClothInput.late`).
  const lateFrom = links.length / 2

  for (const seam of seams) {
    const a = seamParticles.get(`${seam.id}:a`)

    if (!seam.chain) {
      const b = seamParticles.get(`${seam.id}:b`)

      if (!a || !b || a.length !== b.length) {
        throw new Error(`Seam ${seam.id} didn't pair up`)
      }

      for (let k = 0; k < a.length; k += 1) {
        stitches.push(a[k]!, b[b.length - 1 - k]!)
      }

      if (bendAcross?.has(seam.id)) {
        seamBendLinks({ a, b: [...b].reverse(), acrossEdge, flat, links, rest, compliance, bend: (particle) => pieces[pieceOf[particle]!]!.bendCompliance })
      }

      continue
    }

    // A chain: `a` runs against the parts laid end to end. Where two parts
    // meet, that sample of `a` is stitched to both ends.
    const parts = runSides(seam).map(({ key }) => seamParticles.get(key))
    const total = parts.reduce((sum, part) => sum + (part ? part.length - 1 : 0), 0)

    if (!a || parts.some((part) => !part) || a.length - 1 !== total) {
      throw new Error(`Seam ${seam.id} didn't pair up`)
    }

    for (let k = 0; k < a.length; k += 1) {
      let at = total - k

      for (const part of parts as number[][]) {
        if (at >= 0 && at < part.length) {
          stitches.push(a[k]!, part[at]!)
        }

        at -= part.length - 1
      }
    }
  }

  return {
    input: {
      positions: Float64Array.from(positions),
      links: Uint32Array.from(links),
      rest: Float64Array.from(rest),
      compliance: Float64Array.from(compliance),
      stitches: Uint32Array.from(stitches),
      colliders,
      layerOffset: layerOffset.some((offset) => offset > 0) ? Float64Array.from(layerOffset) : undefined,
      // Only a fabric with its own mass sends weights; the rest drape as before.
      invMass: invMass.some((w) => w !== 1) ? Float64Array.from(invMass) : undefined,
      holdY: holdY.some((y) => Number.isFinite(y)) ? Float64Array.from(holdY) : undefined,
      // Only an eased seam with a stated ease sends these; the rest drape as before.
      ...(slack.length > 0 ? { slack: Uint32Array.from(slack) } : {}),
      // Only bending across seams sends this; every other drape solves as before.
      ...(links.length / 2 > lateFrom ? { late: { from: lateFrom, to: links.length / 2 } } : {}),
      // Cloth collides with cloth.
      triangles: Uint32Array.from(triangles),
      clothThickness: Float64Array.from(thickness),
    },
    pieceOf: Uint16Array.from(pieceOf),
    flat: Float64Array.from(flat),
    triangles: Uint32Array.from(triangles),
    pieceIds: pieces.map((p) => p.id),
  }
}

/** A lower garment's waistband: its two waist points, when they're neighbours on the outline. */
function waistbandOf(piece: { outline: readonly { id: string }[]; roles?: { waist?: string[] } }): [string, string] | undefined {
  const [first, second] = piece.roles?.waist ?? []

  if (!first || !second) {
    return undefined
  }

  const ids = piece.outline.map((point) => point.id)
  const a = ids.indexOf(first)
  const b = ids.indexOf(second)

  if (a < 0 || b < 0) {
    return undefined
  }

  // Counter-clockwise from one to the next with nothing between.
  if ((a + 1) % ids.length === b) {
    return [first, second]
  }

  return (b + 1) % ids.length === a ? [second, first] : undefined
}

/** About this many particles keeps a drape quick on a phone. */
const TARGET_PARTICLES = 2200

/**
 * The mesh spacing for a pattern: 25 mm, or coarser for a big garment so
 * it stays near `TARGET_PARTICLES`. Decided by the pattern alone, so the
 * same pattern always meshes the same way.
 */
export function spacingFor({ pattern }: { pattern: CanonicalPattern }) {
  let area = 0

  for (const piece of expandPieces({ pattern })) {
    area += Math.abs(signedArea(flattenOutline({ outline: piece.outline }).points))

    for (const hole of piece.holes ?? []) {
      area -= Math.abs(signedArea(flattenOutline({ outline: hole }).points))
    }
  }

  // A triangular lattice holds one particle per s² · √3/2.
  const spacing = Math.sqrt(area / (TARGET_PARTICLES * 0.866))
  return Math.round(Math.min(40, Math.max(DEFAULT_SPACING_MM, spacing)))
}

/** The cloth for a stored pattern: mirrors drawn, curves flattened, pieces placed. */
export function clothFromPattern({
  pattern,
  colliders,
  spacing = spacingFor({ pattern }),
  shape = DRAPE_SHAPE,
}: {
  pattern: CanonicalPattern
  colliders: readonly Capsule[]
  spacing?: number
  /** The drape body the colliders are: on the round one, torso pieces start wrapped (`place.ts`). */
  shape?: DrapeShape
}): BuiltCloth {
  const expanded = expandPieces({ pattern })
  // Skirts and trousers are the inner layer; anything else worn with them sits outside.
  const lower = (anchor: string) => anchor.startsWith('hip-') || anchor.startsWith('leg-')
  const layered = expanded.some((piece) => lower(piece.place.anchor)) && expanded.some((piece) => !lower(piece.place.anchor))
  const pieces: ClothPiece[] = expanded.map((piece) => {
    const flat = flattenOutline({ outline: piece.outline })
    const fabric = FABRICS[piece.fabric ?? 'jersey']

    return {
      id: piece.id,
      flat,
      pointIds: piece.outline.map((point) => point.id),
      place: placementFor({ place: piece.place, outline: flat.points, shape }),
      stretchCompliance: fabric.stretch,
      bendCompliance: fabric.bend,
      ...(fabric.massScale !== undefined && fabric.massScale !== 1 ? { massScale: fabric.massScale } : {}),
      layerOffset: layered && !lower(piece.place.anchor) ? LAYER_OFFSET_M : 0,
      waistband: lower(piece.place.anchor) ? waistbandOf(piece) : undefined,
      holes: piece.holes?.map((hole) => flattenOutline({ outline: hole })),
      thickness: FABRIC_THICKNESS_MM[piece.fabric ?? 'jersey'] / 1000,
    }
  })

  // On the round body (engine 4) a plain seam bends like the cloth either
  // side of it, once it is sewn (`seamBendLinks`).
  const bendAcross = shape === 'round' ? new Set(pattern.seams.filter((seam) => seam.kind === 'sew' && !seam.chain).map((seam) => seam.id)) : undefined
  return buildCloth({ pieces, seams: pattern.seams, colliders, spacing, bendAcross })
}
