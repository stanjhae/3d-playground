import { type BuiltCloth, type ClothPiece, FABRICS, FABRIC_THICKNESS_MM, buildCloth } from './build-cloth.ts'
import { DEFAULT_CLOTH_THICKNESS } from '../cloth/solver.ts'
import { expandPieces } from './mirror.ts'
import type { CanonicalPattern, PatternPocket } from './pattern-document.ts'
import { type Point2, distanceToPolygon, pointInPolygon } from './triangulate.ts'
import { flapButtonAt, flapShape, neckPolyline, neckRuns, pocketOutline, pocketPointSewn } from './trims.ts'

/**
 * Trims as cloth: each patch pocket is one more piece, meshed in its host
 * piece's own flat frame and placed just off it. Its sewn edges are held
 * onto the host by `attach` constraints (a particle pulled onto a point
 * inside a host triangle); its open edges and middle rest on the host
 * softly, so the pocket can ease off it a little. It drapes in the same
 * solve as the garment.
 *
 * A pocket's flap is one more piece over it, sewn onto the host along its
 * top edge only: the rest falls onto the pocket and rests there, held off
 * it by cloth-to-cloth collision (and, with a button, held to it there).
 *
 * Everything the renderer needs afterwards (which particles ring each
 * pocket, the neckline a collar follows, where a button lands) is worked
 * out again from any draped mesh and its pattern (`trimLayout`, `locate`),
 * so a stored mesh needs no more than its piece ids to be dressed.
 */

/** The pocket starts this far off its host, metres. */
const POCKET_LIFT = 0.006
/** A flap starts this far off the host: clear above its pocket, which it falls onto. */
const FLAP_LIFT = 0.014
/** A flap's button holds it to the pocket this firmly (XPBD compliance, m/N). */
const FLAP_BUTTON_COMPLIANCE = 1e-6
/** It keeps this much further off the body than its host (no cloth-to-cloth collision). */
const POCKET_LAYER_M = 0.0025
/** How loosely the pocket's middle rests on the host (XPBD compliance, m/N). */
const POCKET_REST_COMPLIANCE = 2e-4
/** …and its open edges: a hemmed mouth stands a little proud, but no more. */
const POCKET_LIP_COMPLIANCE = 5e-5
/**
 * Pockets are meshed this finely at most, millimetres. At 11 a pocket's
 * particles (about 7% of the garment's) kept some drapes restless for longer:
 * on a 4×-slower phone the coat took 49% longer to drape with a pocket. At 16
 * that is 3–12% on the tee, hoodie and coat, and the pocket still lies flat.
 */
const POCKET_MIN_SPACING = 16
/** Pockets may add this share of the garment's particles (the brief's budget is 15%, boundary included). */
export const POCKET_PARTICLE_SHARE = 0.11

/** The mesh piece id of a pocket, and of its flap. */
export const pocketPieceId = (id: string) => `pocket:${id}`
export const flapPieceId = (id: string) => `flap:${id}`

export type Bary = { tri: [number, number, number]; weights: [number, number, number] }

/** Enough of a mesh to find a flat point on it: built cloth or a draped mesh. */
export type FlatMesh = { flat: ArrayLike<number>; pieceOf: ArrayLike<number>; triangles: ArrayLike<number> }

/**
 * The triangle of `piece` holding a flat point (millimetres in the
 * piece's frame), with barycentric weights; the nearest, clamped onto it,
 * when the point is just outside. The reverse of `panel-point-at.ts`: a
 * piece point found on the drape.
 */
export function locate(mesh: FlatMesh, piece: number, p: Point2): Bary | null {
  let best: Bary | null = null
  let bestOut = Infinity
  const f = mesh.flat
  const t = mesh.triangles

  for (let k = 0; k < t.length; k += 3) {
    const a = t[k]!
    const b = t[k + 1]!
    const c = t[k + 2]!

    if (mesh.pieceOf[a] !== piece) {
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

/** The point a barycentric location names, xyz. */
export function baryPoint(positions: ArrayLike<number>, { tri, weights }: Bary): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0]

  for (let k = 0; k < 3; k += 1) {
    for (let d = 0; d < 3; d += 1) {
      out[d] += weights[k] * positions[tri[k] * 3 + d]!
    }
  }

  return out
}

/** The triangle's unit normal, turned to face away from the body's middle (out of the garment). */
function outwardNormal(positions: ArrayLike<number>, { tri }: Bary, from: readonly [number, number]): [number, number, number] {
  const [a, b, c] = tri.map((i) => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]) as [number[], number[], number[]]
  const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!]
  const v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!]
  const n: [number, number, number] = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]
  const len = Math.hypot(...n) || 1
  // Outward: away from the body's vertical axis through `from` (x, z).
  const ox = a[0]! - from[0]
  const oz = a[2]! - from[1]
  const s = n[0] * ox + n[2] * oz < 0 ? -1 / len : 1 / len
  return [n[0] * s, n[1] * s, n[2] * s]
}

/**
 * The garment's cloth with its pockets added: their particles appended
 * and sewn on with attach constraints. A pattern without pockets comes
 * back as it was (the same object).
 */
export function addTrims({ built, pattern }: { built: BuiltCloth; pattern: CanonicalPattern }): BuiltCloth {
  const pockets = (pattern.trims?.pockets ?? []).filter((pocket) => built.pieceIds.includes(pocket.piece))

  if (pockets.length === 0) {
    return built
  }

  const drawn = new Map(expandPieces({ pattern }).map((piece) => [piece.id, piece]))
  const start = built.input.positions
  const base = built.pieceOf.length
  // The body's axis, for which way is out: the cloth's middle, seen from above.
  let cx = 0
  let cz = 0

  for (let i = 0; i < base; i += 1) {
    cx += start[i * 3]!
    cz += start[i * 3 + 2]!
  }

  const axis = [cx / base, cz / base] as const
  // Each pocket, then each flap: one more cloth piece apiece.
  const parts = [
    ...pockets.map((pocket) => ({ pocket, kind: 'pocket' as const, shape: pocket })),
    ...pockets.flatMap((pocket) => {
      const shape = flapShape(pocket)
      return shape ? [{ pocket, kind: 'flap' as const, shape }] : []
    }),
  ]
  // Fine enough to fold well, coarse enough to stay within the particle budget.
  const area = parts.reduce((sum, part) => sum + part.shape.w * part.shape.h, 0)
  const spacing = Math.max(POCKET_MIN_SPACING, Math.sqrt(area / (POCKET_PARTICLE_SHARE * base * 0.866)))
  const hostOf = new Map(pockets.map((pocket) => [pocket.id, built.pieceIds.indexOf(pocket.piece)]))
  const outlines = parts.map((part) => pocketOutline(part.shape))
  const pieces: ClothPiece[] = parts.map((part, index) => {
    const outline = outlines[index]!
    const host = hostOf.get(part.pocket.id)!
    const fabricName = drawn.get(part.pocket.piece)?.fabric ?? 'jersey'
    const fabric = FABRICS[fabricName]
    const lift = part.kind === 'flap' ? FLAP_LIFT : POCKET_LIFT

    return {
      id: part.kind === 'flap' ? flapPieceId(part.pocket.id) : pocketPieceId(part.pocket.id),
      flat: { points: outline, corners: outline.map((_, i) => i) },
      pointIds: outline.map((_, i) => `p${i}`),
      place: (point) => {
        const at = locate(built, host, point)

        if (!at) {
          return [0, 1.2, 0.2]
        }

        const [x, y, z] = baryPoint(start, at)
        const [nx, ny, nz] = outwardNormal(start, at, axis)
        return [x + nx * lift, y + ny * lift, z + nz * lift]
      },
      stretchCompliance: fabric.stretch,
      bendCompliance: fabric.bend,
      thickness: FABRIC_THICKNESS_MM[fabricName] / 1000,
      ...(fabric.massScale !== undefined && fabric.massScale !== 1 ? { massScale: fabric.massScale } : {}),
    }
  })
  const extra = buildCloth({ pieces, seams: [], colliders: built.input.colliders, spacing })
  const count = extra.pieceOf.length
  const attachParticle: number[] = []
  const attachTri: number[] = []
  const attachWeights: number[] = []
  const attachCompliance: number[] = []
  const layer = new Float64Array(count)
  const buttonFor = new Map<number, { at: Point2; best: number; distance: number }>()

  for (let i = 0; i < count; i += 1) {
    const partIndex = extra.pieceOf[i]!
    const part = parts[partIndex]!
    const host = hostOf.get(part.pocket.id)!
    const p: Point2 = [extra.flat[i * 2]!, extra.flat[i * 2 + 1]!]
    const onEdge = distanceToPolygon(p, outlines[partIndex]!) <= 0.5
    const hostLayer = built.input.layerOffset?.[built.pieceOf.indexOf(host)] ?? 0
    layer[i] = hostLayer + (part.kind === 'flap' ? POCKET_LAYER_M * 2 : POCKET_LAYER_M)

    if (part.kind === 'flap') {
      const button = flapButtonAt(part.pocket)

      if (button) {
        const distance = Math.hypot(p[0] - button[0], p[1] - button[1])
        const held = buttonFor.get(partIndex)

        if (!held || distance < held.distance) {
          buttonFor.set(partIndex, { at: button, best: i, distance })
        }
      }

      // Only its top edge is sewn on; the rest hangs free.
      if (!onEdge || !pocketPointSewn(part.shape, p)) {
        continue
      }
    }

    const at = locate(built, host, p)

    if (!at) {
      continue
    }

    attachParticle.push(base + i)
    attachTri.push(...at.tri)
    attachWeights.push(...at.weights)
    attachCompliance.push(part.kind === 'flap' ? 0 : !onEdge ? POCKET_REST_COMPLIANCE : pocketPointSewn(part.pocket, p) ? 0 : POCKET_LIP_COMPLIANCE)
  }

  // A flap's button goes through flap and pocket: the flap is held to the pocket there.
  for (const [partIndex, { at, best }] of buttonFor) {
    const pocketPart = parts.findIndex((part) => part.kind === 'pocket' && part.pocket.id === parts[partIndex]!.pocket.id)
    const on = locate({ flat: extra.flat, pieceOf: extra.pieceOf, triangles: extra.triangles }, pocketPart, at)

    if (on) {
      attachParticle.push(base + best)
      attachTri.push(...on.tri.map((k) => base + k))
      attachWeights.push(...on.weights)
      attachCompliance.push(FLAP_BUTTON_COMPLIANCE)
    }
  }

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
  layerOffset.set(layer, base)
  const pieceOf = new Uint16Array(n)
  pieceOf.set(built.pieceOf)

  for (let i = 0; i < count; i += 1) {
    pieceOf[base + i] = built.pieceIds.length + extra.pieceOf[i]!
  }

  return {
    input: {
      ...built.input,
      positions: concat((k) => new Float64Array(k), built.input.positions, extra.input.positions),
      links: concat((k) => new Uint32Array(k), built.input.links, extra.input.links, base),
      rest: concat((k) => new Float64Array(k), built.input.rest, extra.input.rest),
      compliance: concat((k) => new Float64Array(k), built.input.compliance, extra.input.compliance),
      layerOffset,
      invMass:
        built.input.invMass || extra.input.invMass
          ? concat((k) => new Float64Array(k), built.input.invMass ?? new Float64Array(base).fill(1), extra.input.invMass ?? new Float64Array(count).fill(1))
          : undefined,
      triangles: concat((k) => new Uint32Array(k), built.input.triangles ?? new Uint32Array(0), extra.input.triangles ?? new Uint32Array(0), base),
      clothThickness: concat((k) => new Float64Array(k), built.input.clothThickness ?? new Float64Array(base).fill(DEFAULT_CLOTH_THICKNESS), extra.input.clothThickness ?? new Float64Array(count).fill(DEFAULT_CLOTH_THICKNESS)),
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
    pieceIds: [...built.pieceIds, ...pieces.map((piece) => piece.id)],
  }
}

/** Where a draped pocket is: its mesh piece, its host's, and its outline particles in order round it. */
export type PocketLayout = {
  pocket: PatternPocket
  piece: number
  host: number
  /** Outline particles, counter-clockwise from the top-left corner, and whether each is sewn (1) or open (0). */
  ring: Uint32Array
  sewn: Uint8Array
}

export type TrimLayout = {
  pockets: PocketLayout[]
  /** The neckline, front then back, as one closed loop of particles (empty without a collar). */
  neckLoop: Uint32Array
}

type LayoutMesh = { positions: ArrayLike<number>; flat: ArrayLike<number>; pieceOf: ArrayLike<number>; pieceIds: readonly string[] }

/** Particles of `piece` on a flat polyline (within half a millimetre), in order along it. */
function particlesAlong(mesh: LayoutMesh, piece: number, run: readonly Point2[]) {
  const found: { index: number; at: number }[] = []

  for (let i = 0; i < mesh.pieceOf.length; i += 1) {
    if (mesh.pieceOf[i] !== piece) {
      continue
    }

    const px = mesh.flat[i * 2]!
    const py = mesh.flat[i * 2 + 1]!
    let walked = 0

    for (let s = 1; s < run.length; s += 1) {
      const [ax, ay] = run[s - 1]!
      const [bx, by] = run[s]!
      const len = Math.hypot(bx - ax, by - ay)
      const t = len > 0 ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / (len * len))) : 0

      if (Math.hypot(ax + (bx - ax) * t - px, ay + (by - ay) * t - py) < 0.6) {
        found.push({ index: i, at: walked + len * t })
        break
      }

      walked += len
    }
  }

  return found.sort((a, b) => a.at - b.at).map((entry) => entry.index)
}

/**
 * Where the trims are in a draped mesh: each pocket's ring of particles
 * and the neckline loop. Worked out from the mesh's flat positions alone,
 * so a stored mesh is dressed the same as a fresh drape.
 */
export function trimLayout({ mesh, pattern }: { mesh: LayoutMesh; pattern: CanonicalPattern }): TrimLayout {
  const pockets: PocketLayout[] = []

  for (const pocket of pattern.trims?.pockets ?? []) {
    const piece = mesh.pieceIds.indexOf(pocketPieceId(pocket.id))
    const host = mesh.pieceIds.indexOf(pocket.piece)

    if (piece < 0 || host < 0) {
      continue
    }

    const outline = pocketOutline(pocket)
    const ring: { index: number; angle: number; sewn: boolean }[] = []
    const top = pocket.y + pocket.h / 2
    const left = pocket.x - pocket.w / 2

    for (let i = 0; i < mesh.pieceOf.length; i += 1) {
      if (mesh.pieceOf[i] !== piece) {
        continue
      }

      const p: Point2 = [mesh.flat[i * 2]!, mesh.flat[i * 2 + 1]!]

      if (distanceToPolygon(p, outline) > 0.5) {
        continue
      }

      // Counter-clockwise from the top-left corner: the angle round the middle, measured from there.
      const from = Math.atan2(top - pocket.y, left - pocket.x)
      const angle = (Math.atan2(p[1] - pocket.y, p[0] - pocket.x) - from + Math.PI * 4) % (Math.PI * 2)
      ring.push({ index: i, angle, sewn: pocketPointSewn(pocket, p) })
    }

    ring.sort((a, b) => a.angle - b.angle)
    pockets.push({ pocket, piece, host, ring: Uint32Array.from(ring.map((entry) => entry.index)), sewn: Uint8Array.from(ring.map((entry) => (entry.sewn ? 1 : 0))) })
  }

  let neckLoop: number[] = []
  const runs = pattern.trims?.collar ? neckRuns({ pattern }) : null

  if (runs) {
    const drawn = new Map(expandPieces({ pattern }).map((piece) => [piece.id, piece]))
    const along = (run: { piece: string; from: string; to: string }) => {
      const index = mesh.pieceIds.indexOf(run.piece)
      const piece = drawn.get(run.piece)
      return index >= 0 && piece ? particlesAlong(mesh, index, neckPolyline({ piece, run })) : []
    }
    const front = along(runs.front)
    const back = along(runs.back)

    if (front.length > 2 && back.length > 2) {
      const p = mesh.positions
      const last = front[front.length - 1]!
      // The back joins the front where they meet at the shoulder: whichever end is nearer.
      const d = (i: number, j: number) => Math.hypot(p[i * 3]! - p[j * 3]!, p[i * 3 + 1]! - p[j * 3 + 1]!, p[i * 3 + 2]! - p[j * 3 + 2]!)
      const ordered = d(back[0]!, last) <= d(back[back.length - 1]!, last) ? back : [...back].reverse()
      neckLoop = [...front, ...ordered]
    }
  }

  return { pockets, neckLoop: Uint32Array.from(neckLoop) }
}

/**
 * Where a button lands: on the outermost layer at that point of its
 * piece. A pocket's flap when one covers it, else a pocket, else the
 * piece itself.
 */
export function locateButton({ mesh, pattern, button }: { mesh: FlatMesh & { pieceIds: readonly string[] }; pattern: CanonicalPattern; button: { piece: string; x: number; y: number } }): Bary | null {
  const point: Point2 = [button.x, button.y]
  const mine = (pattern.trims?.pockets ?? []).filter((pocket) => pocket.piece === button.piece)
  const underFlap = mine.find((pocket) => {
    const shape = flapShape(pocket)
    return shape && pointInPolygon(point, pocketOutline(shape))
  })

  if (underFlap) {
    const flapIndex = mesh.pieceIds.indexOf(flapPieceId(underFlap.id))
    const at = flapIndex >= 0 ? locate(mesh, flapIndex, point) : null

    if (at) {
      return at
    }
  }

  const over = mine.find((pocket) => pointInPolygon(point, pocketOutline(pocket)))

  if (over) {
    const at = locate(mesh, mesh.pieceIds.indexOf(pocketPieceId(over.id)), point)

    if (at) {
      return at
    }
  }

  const host = mesh.pieceIds.indexOf(button.piece)
  return host >= 0 ? locate(mesh, host, point) : null
}
