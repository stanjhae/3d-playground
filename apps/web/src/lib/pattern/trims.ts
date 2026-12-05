import { type BuiltCloth, type ClothPiece, FABRICS, buildCloth } from './build-cloth.ts'
import { flattenOutline } from './bezier.ts'
import { expandPieces } from './mirror.ts'
import type { CanonicalPattern } from './pattern-document.ts'
import { type Point2, distanceToPolygon } from './triangulate.ts'

/**
 * SPIKE (spike/pattern-trims, never merged): trims as pattern pieces.
 *
 * - A patch pocket is one more piece, drawn in the front panel's own flat
 *   frame. Its sides and bottom are sewn onto the front with attach
 *   constraints (a particle pulled onto a point inside a front triangle);
 *   its top is a free, hemmed edge. It drapes in the same solve as the tee.
 * - A rib collar is a band swept round the draped neckline (front and back
 *   neck edges, joined at the shoulder seams). It isn't simulated: a rib
 *   stands up on its own, so following the sewn neckline is enough.
 * - A button sits at a front-panel point, found on the drape the same way
 *   the studio finds a print point (`panel-point-at.ts`), in reverse.
 */
export type TrimSpec = {
  pocket?: {
    /** Front-panel millimetres: centre x, top y, width, depth, bottom corner radius. */
    cx: number
    top: number
    width: number
    depth: number
    radius: number
  }
  collar?: { height: number }
  /** Front-panel millimetres. */
  button?: { x: number; y: number }
}

export const TRIM_DEMO: TrimSpec = {
  pocket: { cx: 112, top: 520, width: 120, depth: 135, radius: 22 },
  collar: { height: 20 },
  button: { x: 112, y: 504 },
}

/** What the renderer needs to dress the trims, as particle indices into the drape. */
export type TrimLayout = {
  pocketPiece: number
  /** The pocket's outline particles, counter-clockwise, and which are sewn (1) or the free top (0). */
  pocketRing: Uint32Array
  pocketSewn: Uint8Array
  /** The neckline, front then back, as one closed loop. */
  neckLoop: Uint32Array
  frontPiece: number
}

const POCKET_SPACING = 11
/** The pocket sits this far off the tee as it starts, metres. */
const POCKET_LIFT = 0.006
/** How loosely the pocket's free cloth rests on the tee (XPBD compliance, m/N). */
const POCKET_REST_COMPLIANCE = 2e-4
const POCKET_LIP_COMPLIANCE = 5e-5

export function pocketOutline(spec: NonNullable<TrimSpec['pocket']>): Point2[] {
  const { cx, top, width, depth, radius } = spec
  const x0 = cx - width / 2
  const x1 = cx + width / 2
  const y0 = top - depth
  const out: Point2[] = [[x0, top]]

  // Down the left side, round the bottom corners, up the right: counter-clockwise.
  const arc = (ox: number, oy: number, from: number, to: number) => {
    for (let k = 0; k <= 6; k += 1) {
      const a = from + ((to - from) * k) / 6
      out.push([ox + Math.cos(a) * radius, oy + Math.sin(a) * radius])
    }
  }

  arc(x0 + radius, y0 + radius, Math.PI, Math.PI * 1.5)
  arc(x1 - radius, y0 + radius, Math.PI * 1.5, Math.PI * 2)
  out.push([x1, top])
  return out
}

export type Bary = { tri: [number, number, number]; weights: [number, number, number] }

type FlatMesh = { flat: ArrayLike<number>; pieceOf: ArrayLike<number>; triangles: ArrayLike<number> }

/**
 * The triangle of `piece` holding a flat point, with barycentric weights
 * (nearest if outside): a panel point found on the drape, the reverse of
 * `panel-point-at.ts`.
 */
export function locate(built: FlatMesh, piece: number, p: Point2): Bary | null {
  let best: Bary | null = null
  let bestOut = Infinity
  const f = built.flat
  const t = built.triangles

  for (let k = 0; k < t.length; k += 3) {
    const a = t[k]!
    const b = t[k + 1]!
    const c = t[k + 2]!

    if (built.pieceOf[a] !== piece) {
      continue
    }

    const ax = f[a * 2]!
    const ay = f[a * 2 + 1]!
    const v0x = f[b * 2]! - ax
    const v0y = f[b * 2 + 1]! - ay
    const v1x = f[c * 2]! - ax
    const v1y = f[c * 2 + 1]! - ay
    const v2x = p[0] - ax
    const v2y = p[1] - ay
    const den = v0x * v1y - v1x * v0y

    if (Math.abs(den) < 1e-9) {
      continue
    }

    const wb = (v2x * v1y - v1x * v2y) / den
    const wc = (v0x * v2y - v2x * v0y) / den
    const wa = 1 - wb - wc
    const out = Math.max(0, -wa) + Math.max(0, -wb) + Math.max(0, -wc)

    if (out < bestOut) {
      bestOut = out
      // Clamp onto the triangle when the point is just outside it.
      const ca = Math.max(0, wa)
      const cb = Math.max(0, wb)
      const cc = Math.max(0, wc)
      const sum = ca + cb + cc || 1
      best = { tri: [a, b, c], weights: [ca / sum, cb / sum, cc / sum] }

      if (out === 0) {
        break
      }
    }
  }

  return best
}

export function baryPoint(positions: ArrayLike<number>, { tri, weights }: Bary): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0]

  for (let k = 0; k < 3; k += 1) {
    for (let d = 0; d < 3; d += 1) {
      out[d] += weights[k] * positions[tri[k] * 3 + d]!
    }
  }

  return out
}

function baryNormal(positions: ArrayLike<number>, { tri }: Bary): [number, number, number] {
  const [a, b, c] = tri.map((i) => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!])
  const u = [b![0]! - a![0]!, b![1]! - a![1]!, b![2]! - a![2]!]
  const v = [c![0]! - a![0]!, c![1]! - a![1]!, c![2]! - a![2]!]
  const n: [number, number, number] = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]
  const len = Math.hypot(...n) || 1
  // The front faces +z before the drape: keep the normal pointing out.
  const s = n[2] < 0 ? -1 / len : 1 / len
  return [n[0] * s, n[1] * s, n[2] * s]
}

/** Particles of `piece` lying on the outline run from point `from` to point `to` (the shorter way), in order. */
function runParticles(built: BuiltCloth, piece: number, outline: { id: string; x: number; y: number }[], from: string, to: string) {
  const flat = flattenOutline({ outline: outline as never })
  const a = outline.findIndex((p) => p.id === from)
  const b = outline.findIndex((p) => p.id === to)

  if (a < 0 || b < 0) {
    return []
  }

  const walk = (start: number, end: number) => {
    const out: Point2[] = []

    for (let i = flat.corners[start]!; ; i = (i + 1) % flat.points.length) {
      out.push(flat.points[i]!)

      if (i === flat.corners[end]! && out.length > 1) {
        return out
      }
    }
  }

  const length = (run: Point2[]) => run.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - run[i - 1]![0], p[1] - run[i - 1]![1]) : 0), 0)
  const forward = walk(a, b)
  const backward = walk(b, a).reverse()
  const run = length(forward) <= length(backward) ? forward : backward
  const found: { index: number; at: number }[] = []

  for (let i = 0; i < built.pieceOf.length; i += 1) {
    if (built.pieceOf[i] !== piece) {
      continue
    }

    const p: Point2 = [built.flat[i * 2]!, built.flat[i * 2 + 1]!]
    let walked = 0

    for (let s = 1; s < run.length; s += 1) {
      const [ax, ay] = run[s - 1]!
      const [bx, by] = run[s]!
      const len = Math.hypot(bx - ax, by - ay)
      const t = len > 0 ? Math.max(0, Math.min(1, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / (len * len))) : 0

      if (Math.hypot(ax + (bx - ax) * t - p[0], ay + (by - ay) * t - p[1]) < 0.6) {
        found.push({ index: i, at: walked + len * t })
        break
      }

      walked += len
    }
  }

  return found.sort((x, y) => x.at - y.at).map((entry) => entry.index)
}

/**
 * The tee's cloth with the trims added: the pocket's particles appended,
 * sewn on with attach constraints. Returns the layout the renderer needs.
 */
export function addTrims({ built, pattern, spec }: { built: BuiltCloth; pattern: CanonicalPattern; spec: TrimSpec }): { built: BuiltCloth; layout: TrimLayout | null } {
  const pieces = expandPieces({ pattern })
  const frontPiece = pieces.findIndex((piece) => piece.place.anchor === 'front')
  const backPiece = pieces.findIndex((piece) => piece.place.anchor === 'back')

  if (frontPiece < 0) {
    return { built, layout: null }
  }

  // The neckline: front neck then back neck, joined at the shoulders.
  let neckLoop: number[] = []
  const front = pieces[frontPiece]!
  const back = backPiece >= 0 ? pieces[backPiece]! : null
  const frontNeck = runParticles(built, frontPiece, front.outline, 'neckL', 'neckR')
  const backNeck = back ? runParticles(built, backPiece, back.outline, 'neckL', 'neckR') : []

  if (spec.collar && frontNeck.length > 2 && backNeck.length > 2) {
    const p = built.input.positions
    const last = frontNeck[frontNeck.length - 1]!
    // Before the drape the pieces stand apart, so match the ends by side (x), not by distance.
    const sideOf = (i: number) => Math.sign(p[i * 3]!)
    const ordered = sideOf(backNeck[0]!) === sideOf(last) ? backNeck : [...backNeck].reverse()
    neckLoop = [...frontNeck, ...ordered]
  }

  if (!spec.pocket) {
    return { built, layout: null }
  }

  const outline = pocketOutline(spec.pocket)
  const fabric = FABRICS[front.fabric ?? 'jersey']
  const start = built.input.positions
  const pocket: ClothPiece = {
    id: 'pocket',
    flat: { points: outline, corners: outline.map((_, i) => i) },
    pointIds: outline.map((_, i) => `p${i}`),
    place: (point) => {
      const at = locate(built, frontPiece, point)

      if (!at) {
        return [0, 1.2, 0.2]
      }

      const [x, y, z] = baryPoint(start, at)
      const [nx, ny, nz] = baryNormal(start, at)
      return [x + nx * POCKET_LIFT, y + ny * POCKET_LIFT, z + nz * POCKET_LIFT]
    },
    stretchCompliance: fabric.stretch,
    bendCompliance: fabric.bend,
  }
  const extra = buildCloth({ pieces: [pocket], seams: [], colliders: built.input.colliders, spacing: POCKET_SPACING })
  const base = built.pieceOf.length
  const pocketIndex = built.pieceIds.length
  const count = extra.pieceOf.length
  const top = spec.pocket.top
  const ring: { index: number; angle: number; sewn: boolean }[] = []
  const attachParticle: number[] = []
  const attachTri: number[] = []
  const attachWeights: number[] = []
  const attachCompliance: number[] = []
  const cx = spec.pocket.cx
  const cy = top - spec.pocket.depth / 2

  for (let i = 0; i < count; i += 1) {
    const p: Point2 = [extra.flat[i * 2]!, extra.flat[i * 2 + 1]!]

    if (distanceToPolygon(p, outline) > 0.5) {
      // Inside: the pocket rests on the tee, free to ease off it a little.
      const at = locate(built, frontPiece, p)

      if (at) {
        attachParticle.push(base + i)
        attachTri.push(...at.tri)
        attachWeights.push(...at.weights)
        attachCompliance.push(POCKET_REST_COMPLIANCE)
      }

      continue
    }

    const sewn = p[1] < top - 0.5
    ring.push({ index: base + i, angle: Math.atan2(p[1] - cy, p[0] - cx), sewn })

    if (sewn) {
      const at = locate(built, frontPiece, p)

      if (at) {
        attachParticle.push(base + i)
        attachTri.push(...at.tri)
        attachWeights.push(...at.weights)
        attachCompliance.push(0)
      }
    } else {
      // The hemmed top edge stands a little proud of the tee, but no more.
      const at = locate(built, frontPiece, p)

      if (at) {
        attachParticle.push(base + i)
        attachTri.push(...at.tri)
        attachWeights.push(...at.weights)
        attachCompliance.push(POCKET_LIP_COMPLIANCE)
      }
    }
  }

  ring.sort((a, b) => a.angle - b.angle)

  const concat = <T extends Float64Array | Uint32Array | Uint16Array>(make: (n: number) => T, a: ArrayLike<number>, b: ArrayLike<number>, shift = 0) => {
    const out = make(a.length + b.length)
    out.set(a as never)

    for (let i = 0; i < b.length; i += 1) {
      out[a.length + i] = b[i]! + shift
    }

    return out
  }

  const n = base + count
  const layerOffset = new Float64Array(n)
  layerOffset.set(built.input.layerOffset ?? new Float64Array(base))
  // The pocket rides on the tee: it keeps a little further off the body.
  layerOffset.fill(0.0025, base)
  const pieceOf = new Uint16Array(n)
  pieceOf.set(built.pieceOf)
  pieceOf.fill(pocketIndex, base)

  const merged: BuiltCloth = {
    input: {
      ...built.input,
      positions: concat((k) => new Float64Array(k), built.input.positions, extra.input.positions),
      links: concat((k) => new Uint32Array(k), built.input.links, extra.input.links, base),
      rest: concat((k) => new Float64Array(k), built.input.rest, extra.input.rest),
      compliance: concat((k) => new Float64Array(k), built.input.compliance, extra.input.compliance),
      layerOffset,
      invMass: built.input.invMass ? concat((k) => new Float64Array(k), built.input.invMass, new Float64Array(count).fill(1)) : undefined,
      holdY: built.input.holdY ? concat((k) => new Float64Array(k), built.input.holdY, new Float64Array(count).fill(-Infinity)) : undefined,
      attach: {
        particle: Uint32Array.from(attachParticle),
        tri: Uint32Array.from(attachTri),
        weights: Float64Array.from(attachWeights),
        compliance: Float64Array.from(attachCompliance),
      },
    },
    pieceOf,
    flat: concat((k) => new Float64Array(k), built.flat, extra.flat),
    triangles: concat((k) => new Uint32Array(k), built.triangles, extra.triangles, base),
    pieceIds: [...built.pieceIds, 'pocket'],
  }

  return {
    built: merged,
    layout: {
      pocketPiece: pocketIndex,
      pocketRing: Uint32Array.from(ring.map((r) => r.index)),
      pocketSewn: Uint8Array.from(ring.map((r) => (r.sewn ? 1 : 0))),
      neckLoop: Uint32Array.from(neckLoop),
      frontPiece,
    },
  }
}

/**
 * Trims on with `?trims` in the address, or
 * `localStorage['flv.spike.trims'] = '1'`. Off, Pattern mode is unchanged.
 */
export function trimsOn() {
  try {
    return new URLSearchParams(window.location.search).has('trims') || window.localStorage.getItem('flv.spike.trims') === '1'
  } catch {
    return false
  }
}
