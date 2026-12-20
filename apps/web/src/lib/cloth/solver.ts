import type { BodyField } from './body-field.ts'
import { type Capsule, DRAPE_SHAPE } from './colliders.ts'
import { type SelfCollisionMode, createSelfCollision } from './self-collision.ts'

/**
 * A "small steps" XPBD cloth solver (Macklin et al. 2019): many short
 * substeps with one constraint pass each. Plain arithmetic and `Math.sqrt`
 * only, with a fixed constraint order, so a run is repeatable on one
 * engine. Cross-engine bit equality isn't promised; the stored mesh is the
 * source of truth (docs/decisions.md).
 */
export const SOLVER_VERSION = 2

/**
 * Version history (a stored mesh is keyed by the version that draped it):
 * 1. The first solver.
 * 2. Cloth-to-cloth collision (`self-collision.ts`): drapes changed, so a
 *    mesh stored at 1 is no longer looked up; the owner's next view drapes
 *    afresh and stores it at 2.
 */

/**
 * The drape engine: everything outside the solver that shapes a drape,
 * first of all how each piece is meshed (`triangulate.ts`). A stored mesh
 * is keyed by solver and engine version. Unlike a solver bump, a design's
 * mesh stored by an older engine is still loaded (decision rule 2: the
 * stored mesh is the source of truth); only a fresh drape uses this one.
 *
 * 1. Unconstrained Bowyer–Watson meshing, trimmed by triangle centroid.
 * 2. Constrained Delaunay (Delaunator and Constrainautor): every outline
 *    and hole edge is a mesh edge, so narrow notches and spikes stay open.
 * 3. The round drape body (`DrapeShape`, behind `VITE_FLP_ROUND_DRAPE`): a
 *    dress form's chest and hip depth, torso pieces wrapped round it at the
 *    start, normals shared across seams. Off, the engine stays 2.
 * 4. The round body's torso seams bend like the cloth either side of them
 *    (`seamBendLinks`, `build-cloth.ts`), where they were free hinges.
 *    Engine 3 only ever draped on development builds, never on beta.
 */
export const DRAPE_ENGINE_VERSION = DRAPE_SHAPE === 'round' ? 4 : 2

/**
 * The newest engine any client may drape with. The API server never
 * drapes, and runs without the build's flags, so it accepts a stored mesh
 * from any engine up to this one (publishing checks one is ready).
 */
export const DRAPE_ENGINE_LATEST = 4

export type ClothInput = {
  /** Start positions, metres, xyz per particle. */
  positions: Float64Array
  /** Stretch and bend links: particle pairs, rest lengths, compliance. */
  links: Uint32Array
  rest: Float64Array
  compliance: Float64Array
  /** Seam stitches: particle pairs pulled together as the drape starts. */
  stitches: Uint32Array
  colliders: readonly Capsule[]
  /**
   * A figure's real body (`body-field.ts`), in place of the capsules. Absent
   * (every drape on the standard body), the solve is exactly as before.
   */
  field?: BodyField
  /** Pinned particles keep their start position (none for a garment on a body). */
  pinned?: Uint8Array
  /**
   * Extra distance from the body per particle, metres: an outer layer (a
   * jacket over trousers) keeps clear of the inner one without cloth-to-
   * cloth collision.
   */
  layerOffset?: Float64Array
  /**
   * The lowest each particle may go, metres (−Infinity for most): a
   * waistband stays at its height as if its elastic held it.
   */
  holdY?: Float64Array
  /**
   * Inverse mass per particle (1 when absent): a light fabric (chiffon)
   * weighs less than a heavy one (canvas). Absent, every particle weighs
   * the same, as before this field existed.
   */
  invMass?: Float64Array
  /**
   * Trims: particles sewn onto the middle of another piece, not edge to
   * edge. Each one is pulled onto a point inside a triangle of the other
   * piece (`tri`, three particles each; `weights`, its barycentric
   * weights), ramping in like the stitches. A patch pocket is sewn this way
   * along its sewn edges. Absent (every pattern without trims), the solve
   * is exactly as before, so `SOLVER_VERSION` stands.
   */
  /**
   * Links (by index into `links`) that resist stretch but not squeezing:
   * the cloth by an edge gathered into a shorter one (an eased seam with a
   * stated ease), so it bunches instead of stretching the other side.
   * Absent (every pattern without one), the solve is exactly as before.
   */
  slack?: Uint32Array
  /**
   * Links in this range (by index into `links`, `to` not included) come in
   * only once the seams are sewn: none
   * before `rampSeconds`, then stiffening to their compliance over the next
   * `rampSeconds`. Bending across a seam (`seamBendLinks`) is one: pieces
   * that start apart fold right over at the seam as it closes, and bending
   * there from the start fought it. Absent, every link is solved from the
   * start, exactly as before.
   */
  late?: { from: number; to: number }
  attach?: {
    particle: Uint32Array
    tri: Uint32Array
    weights: Float64Array
    /** Per attach, XPBD compliance (m/N); 0 (sewn) when absent. A soft one only rests the cloth on the other. */
    compliance?: Float64Array
  }
  /**
   * Cloth triangles, three particles each: with them, cloth collides with
   * cloth (itself and the other pieces). Absent, it passes through.
   */
  triangles?: Uint32Array
  /** Fabric thickness per particle, metres, for cloth-to-cloth contact (`DEFAULT_CLOTH_THICKNESS` when absent). */
  clothThickness?: Float64Array
}

/** Two layers of cloth rest this far apart when the fabric doesn't say, metres. */
export const DEFAULT_CLOTH_THICKNESS = 0.002

export type ClothOptions = {
  substepsPerSecond?: number
  /** Simulated seconds before giving up on settling. */
  maxSeconds?: number
  /** Simulated seconds over which gravity and stitches ramp up. */
  rampSeconds?: number
  thickness?: number
  friction?: number
  /** Velocity damping per second. */
  damping?: number
  /** Cloth-to-cloth collision: every substep, fewer passes for slow devices, or none. */
  selfCollision?: SelfCollisionMode
  /** Called about every 1/10 simulated second; return false to stop. */
  onProgress?: (progress: { seconds: number; maxSpeed: number }) => boolean | void
}

export type ClothResult = {
  positions: Float64Array
  seconds: number
  settled: boolean
  substeps: number
  /** Largest gap left at a stitch, metres. */
  stitchGap: number
}

const GRAVITY = -9.81
/**
 * Settling is judged over windows of 0.1 s: a particle that moved more
 * than `SETTLE_DRIFT` in a window is still going somewhere. Jitter on a
 * contact moves back and forth and nets out, so it doesn't hold a drape
 * up. Settled after `SETTLE_WINDOWS` windows in a row with no more than
 * `SETTLE_RESTLESS` of the particles drifting.
 */
const SETTLE_WINDOW_S = 0.1
const SETTLE_DRIFT = 0.0015
const SETTLE_RESTLESS = 0.01
const SETTLE_WINDOWS = 3
/** A particle pushed out of the body can't fling across the room. */
const MAX_SPEED = 3
/** Once the drape has formed, damping climbs to this to quiet contact jitter. */
const FINAL_DAMPING = 60

export function simulateCloth(input: ClothInput, options: ClothOptions = {}): ClothResult {
  const hz = options.substepsPerSecond ?? 600
  const dt = 1 / hz
  const maxSeconds = options.maxSeconds ?? 6
  const ramp = options.rampSeconds ?? 0.6
  const thickness = options.thickness ?? 0.004
  const friction = options.friction ?? 0.3
  const damping = options.damping ?? 3
  const n = input.positions.length / 3
  const x = Float64Array.from(input.positions)
  const prev = new Float64Array(x.length)
  const v = new Float64Array(x.length)
  const w = new Float64Array(n)

  for (let i = 0; i < n; i += 1) {
    w[i] = input.pinned?.[i] ? 0 : (input.invMass?.[i] ?? 1)
  }

  const links = input.links
  const linkCount = links.length / 2
  const alphaOverDt2 = new Float64Array(linkCount)

  for (let k = 0; k < linkCount; k += 1) {
    alphaOverDt2[k] = input.compliance[k]! / (dt * dt)
  }

  // A gathered edge's links only pull (`slack`).
  const tensionOnly = input.slack && input.slack.length > 0 ? new Uint8Array(linkCount) : null

  for (const k of input.slack ?? []) {
    if (tensionOnly && k < linkCount) {
      tensionOnly[k] = 1
    }
  }

  const stitches = input.stitches
  const stitchCount = stitches.length / 2
  const colliders = input.colliders.map((c) => prepareCollider(c, thickness))
  const contact = input.triangles
    ? createSelfCollision(
        {
          n,
          triangles: input.triangles,
          thickness: input.clothThickness ?? new Float64Array(n).fill(DEFAULT_CLOTH_THICKNESS),
          links,
          stitches,
          attach: input.attach,
        },
        options.selfCollision ?? 'full',
      )
    : null
  const maxSteps = Math.round(maxSeconds * hz)
  const reportEvery = Math.round(hz / 10)
  const windowSteps = Math.round(SETTLE_WINDOW_S * hz)
  const snapshot = Float64Array.from(x)
  let calmWindows = 0
  let step = 0
  let settled = false

  for (; step < maxSteps; step += 1) {
    const t = step * dt
    // First the seams close with almost no weight on the cloth, so a heavy
    // garment can't slide off the shoulders before it's sewn; then gravity
    // comes in.
    const sewT = t < ramp ? t / ramp : 1
    const rampT = t < ramp * 0.5 ? 0 : t < ramp * 1.5 ? (t - ramp * 0.5) / ramp : 1
    const g = GRAVITY * (0.05 + 0.95 * rampT)
    const stitchAlpha = (sewT < 1 ? 1e-3 * (1 - sewT) * (1 - sewT) + 1e-8 : 1e-8) / (dt * dt)
    // Damping holds until the drape has formed, then climbs to calm it.
    const settleRamp = t < ramp * 4 ? 0 : Math.min(1, (t - ramp * 4) / (ramp * 4))
    const damp = 1 - (damping + (FINAL_DAMPING - damping) * settleRamp) * dt

    for (let i = 0; i < n; i += 1) {
      const o = i * 3

      prev[o] = x[o]!
      prev[o + 1] = x[o + 1]!
      prev[o + 2] = x[o + 2]!

      if (w[i] === 0) {
        continue
      }

      v[o + 1] = v[o + 1]! + g * dt
      x[o] = x[o]! + v[o]! * dt
      x[o + 1] = x[o + 1]! + v[o + 1]! * dt
      x[o + 2] = x[o + 2]! + v[o + 2]! * dt
    }

    // Every link but the late ones (`ClothInput.late`), in order.
    const lateFrom = input.late?.from ?? linkCount
    const lateTo = input.late?.to ?? linkCount

    for (let k = 0; k < linkCount; k = k + 1 === lateFrom ? lateTo : k + 1) {
      solveDistance(x, w, links[k * 2]!, links[k * 2 + 1]!, input.rest[k]!, alphaOverDt2[k]!, tensionOnly ? tensionOnly[k] === 1 : false)
    }

    if (lateFrom < lateTo && t >= ramp) {
      const come = Math.min(1, (t - ramp) / ramp)
      const soften = 1 / Math.max(1e-4, come * come)

      for (let k = lateFrom; k < lateTo; k += 1) {
        solveDistance(x, w, links[k * 2]!, links[k * 2 + 1]!, input.rest[k]!, alphaOverDt2[k]! * soften, tensionOnly ? tensionOnly[k] === 1 : false)
      }
    }

    for (let k = 0; k < stitchCount; k += 1) {
      solveDistance(x, w, stitches[k * 2]!, stitches[k * 2 + 1]!, 0, stitchAlpha)
    }

    if (input.attach) {
      solveAttach(x, w, input.attach, stitchAlpha, 1 / (dt * dt))
    }

    // Cloth off cloth, then the body last: a push off a fold never ends inside
    // it. From the first substep: loose edges cross each other while the
    // seams are still pulling in (a side slit's corners did).
    contact?.step(x, w, step)

    for (let i = 0; i < n; i += 1) {
      if (w[i] === 0) {
        continue
      }

      for (let c = 0; c < colliders.length; c += 1) {
        const collider = colliders[c]!
        collide(x, prev, i * 3, collider, collider.friction ?? friction, input.layerOffset?.[i] ?? 0)
      }

      if (input.field) {
        collideField(x, prev, i * 3, input.field, thickness + (input.layerOffset?.[i] ?? 0), friction)
      }

      // The floor.
      if (x[i * 3 + 1]! < thickness) {
        x[i * 3 + 1] = thickness
      }

      const hold = input.holdY?.[i]

      if (hold !== undefined && x[i * 3 + 1]! < hold) {
        x[i * 3 + 1] = hold
      }
    }

    let maxSpeed2 = 0
    const cap2 = MAX_SPEED * MAX_SPEED

    for (let o = 0; o < x.length; o += 3) {
      let vx = ((x[o]! - prev[o]!) / dt) * damp
      let vy = ((x[o + 1]! - prev[o + 1]!) / dt) * damp
      let vz = ((x[o + 2]! - prev[o + 2]!) / dt) * damp
      let s2 = vx * vx + vy * vy + vz * vz

      if (s2 > cap2) {
        const k = MAX_SPEED / Math.sqrt(s2)
        vx *= k
        vy *= k
        vz *= k
        s2 = cap2
      }

      v[o] = vx
      v[o + 1] = vy
      v[o + 2] = vz

      if (s2 > maxSpeed2) {
        maxSpeed2 = s2
      }
    }

    if (step % reportEvery === 0 && options.onProgress) {
      if (options.onProgress({ seconds: t, maxSpeed: Math.sqrt(maxSpeed2) }) === false) {
        break
      }
    }

    if ((step + 1) % windowSteps === 0) {
      const drift2 = SETTLE_DRIFT * SETTLE_DRIFT
      let drifting = 0

      for (let o = 0; o < x.length; o += 3) {
        const dx = x[o]! - snapshot[o]!
        const dy = x[o + 1]! - snapshot[o + 1]!
        const dz = x[o + 2]! - snapshot[o + 2]!

        if (dx * dx + dy * dy + dz * dz > drift2) {
          drifting += 1
        }

        snapshot[o] = x[o]!
        snapshot[o + 1] = x[o + 1]!
        snapshot[o + 2] = x[o + 2]!
      }

      calmWindows = rampT >= 1 && drifting <= n * SETTLE_RESTLESS ? calmWindows + 1 : 0

      if (calmWindows >= SETTLE_WINDOWS) {
        settled = true
        step += 1
        break
      }
    }
  }

  let stitchGap = 0

  for (let k = 0; k < stitchCount; k += 1) {
    const a = stitches[k * 2]! * 3
    const b = stitches[k * 2 + 1]! * 3
    const dx = x[a]! - x[b]!
    const dy = x[a + 1]! - x[b + 1]!
    const dz = x[a + 2]! - x[b + 2]!
    stitchGap = Math.max(stitchGap, Math.sqrt(dx * dx + dy * dy + dz * dz))
  }

  // Weld: each stitched group of particles meets at its average, so seams
  // close exactly. Groups are joined through shared particles (a corner
  // can sit on two seams).
  weldStitches(x, stitches, n)

  return { positions: x, seconds: step * dt, settled, substeps: step, stitchGap }
}

function solveDistance(x: Float64Array, w: Float64Array, i: number, j: number, rest: number, alpha: number, slack = false) {
  const wi = w[i]!
  const wj = w[j]!
  const wsum = wi + wj

  if (wsum === 0) {
    return
  }

  const a = i * 3
  const b = j * 3
  const dx = x[a]! - x[b]!
  const dy = x[a + 1]! - x[b + 1]!
  const dz = x[a + 2]! - x[b + 2]!
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz)

  if (len < 1e-12) {
    return
  }

  const c = len - rest

  // A slack link lets its ends come closer (the cloth gathers).
  if (slack && c < 0) {
    return
  }

  const lambda = -c / (wsum + alpha)
  const sx = (dx / len) * lambda
  const sy = (dy / len) * lambda
  const sz = (dz / len) * lambda

  x[a] = x[a]! + sx * wi
  x[a + 1] = x[a + 1]! + sy * wi
  x[a + 2] = x[a + 2]! + sz * wi
  x[b] = x[b]! - sx * wj
  x[b + 1] = x[b + 1]! - sy * wj
  x[b + 2] = x[b + 2]! - sz * wj
}

/** Pulls each attached particle onto its barycentric point (zero rest length). */
function solveAttach(x: Float64Array, w: Float64Array, attach: NonNullable<ClothInput['attach']>, alpha: number, soft: number) {
  const { particle, tri, weights } = attach

  for (let k = 0; k < particle.length; k += 1) {
    const p = particle[k]! * 3
    const i0 = tri[k * 3]!
    const i1 = tri[k * 3 + 1]!
    const i2 = tri[k * 3 + 2]!
    const b0 = weights[k * 3]!
    const b1 = weights[k * 3 + 1]!
    const b2 = weights[k * 3 + 2]!
    const tx = b0 * x[i0 * 3]! + b1 * x[i1 * 3]! + b2 * x[i2 * 3]!
    const ty = b0 * x[i0 * 3 + 1]! + b1 * x[i1 * 3 + 1]! + b2 * x[i2 * 3 + 1]!
    const tz = b0 * x[i0 * 3 + 2]! + b1 * x[i1 * 3 + 2]! + b2 * x[i2 * 3 + 2]!
    const dx = x[p]! - tx
    const dy = x[p + 1]! - ty
    const dz = x[p + 2]! - tz
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz)

    if (len < 1e-12) {
      continue
    }

    const wp = w[particle[k]!]!
    const wsum = wp + b0 * b0 * w[i0]! + b1 * b1 * w[i1]! + b2 * b2 * w[i2]!

    if (wsum === 0) {
      continue
    }

    const a = attach.compliance ? Math.max(alpha, attach.compliance[k]! * soft) : alpha
    const lambda = -len / (wsum + a)
    const nx = dx / len
    const ny = dy / len
    const nz = dz / len
    x[p] = x[p]! + nx * lambda * wp
    x[p + 1] = x[p + 1]! + ny * lambda * wp
    x[p + 2] = x[p + 2]! + nz * lambda * wp

    for (const [i, b] of [
      [i0, b0],
      [i1, b1],
      [i2, b2],
    ] as const) {
      const s = -lambda * b * w[i]!
      x[i * 3] = x[i * 3]! + nx * s
      x[i * 3 + 1] = x[i * 3 + 1]! + ny * s
      x[i * 3 + 2] = x[i * 3 + 2]! + nz * s
    }
  }
}

type PreparedCollider = {
  mx: number
  my: number
  mz: number
  isx: number
  isy: number
  isz: number
  sx: number
  sy: number
  sz: number
  ax: number
  ay: number
  az: number
  ux: number
  uy: number
  uz: number
  len2: number
  r: number
  /** 1 / the smallest squash: world distance to squashed-space distance. */
  inflate: number
  friction?: number
  /** Loose bounds for a cheap early out. */
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

function prepareCollider(c: Capsule, thickness: number): PreparedCollider {
  const [sx, sy, sz] = c.s
  const mx = (c.a[0] + c.b[0]) / 2
  const my = (c.a[1] + c.b[1]) / 2
  const mz = (c.a[2] + c.b[2]) / 2
  // In squashed space the capsule is round; work there.
  const ax = (c.a[0] - mx) / sx
  const ay = (c.a[1] - my) / sy
  const az = (c.a[2] - mz) / sz
  const bx = (c.b[0] - mx) / sx
  const by = (c.b[1] - my) / sy
  const bz = (c.b[2] - mz) / sz
  const ux = bx - ax
  const uy = by - ay
  const uz = bz - az
  // Room for the thickness and the outer layer's offset.
  const pad = c.r + thickness * 4 + 0.02

  return {
    mx,
    my,
    mz,
    isx: 1 / sx,
    isy: 1 / sy,
    isz: 1 / sz,
    sx,
    sy,
    sz,
    ax,
    ay,
    az,
    ux,
    uy,
    uz,
    len2: ux * ux + uy * uy + uz * uz,
    // Thickness is applied in world space along the smallest squash, so the
    // shallow torso still keeps the cloth off its skin.
    r: c.r + thickness / Math.min(sx, sy, sz),
    inflate: 1 / Math.min(sx, sy, sz),
    friction: c.friction,
    minX: Math.min(c.a[0], c.b[0]) - pad,
    maxX: Math.max(c.a[0], c.b[0]) + pad,
    minY: Math.min(c.a[1], c.b[1]) - pad,
    maxY: Math.max(c.a[1], c.b[1]) + pad,
    minZ: Math.min(c.a[2], c.b[2]) - pad,
    maxZ: Math.max(c.a[2], c.b[2]) + pad,
  }
}

function collide(x: Float64Array, prev: Float64Array, o: number, c: PreparedCollider, friction: number, offset: number) {
  const px = x[o]!
  const py = x[o + 1]!
  const pz = x[o + 2]!

  if (px < c.minX || px > c.maxX || py < c.minY || py > c.maxY || pz < c.minZ || pz > c.maxZ) {
    return
  }

  const lx = (px - c.mx) * c.isx
  const ly = (py - c.my) * c.isy
  const lz = (pz - c.mz) * c.isz
  let t = c.len2 > 0 ? ((lx - c.ax) * c.ux + (ly - c.ay) * c.uy + (lz - c.az) * c.uz) / c.len2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const qx = c.ax + c.ux * t
  const qy = c.ay + c.uy * t
  const qz = c.az + c.uz * t
  const dx = lx - qx
  const dy = ly - qy
  const dz = lz - qz
  const d2 = dx * dx + dy * dy + dz * dz
  const r = c.r + offset * c.inflate

  if (d2 >= r * r) {
    return
  }

  const d = Math.sqrt(d2)

  if (d < 1e-9) {
    return
  }

  const k = r / d
  const nx = c.mx + (qx + dx * k) * c.sx
  const ny = c.my + (qy + dy * k) * c.sy
  const nz = c.mz + (qz + dz * k) * c.sz

  // Friction: hold back the motion along the surface since the last step.
  const ox = prev[o]!
  const oy = prev[o + 1]!
  const oz = prev[o + 2]!
  x[o] = nx
  x[o + 1] = ny
  x[o + 2] = nz

  if (friction > 0) {
    // Surface normal in world space (squash scales the gradient by 1/s).
    let gx = dx * c.isx
    let gy = dy * c.isy
    let gz = dz * c.isz
    const gl = Math.sqrt(gx * gx + gy * gy + gz * gz)
    gx /= gl
    gy /= gl
    gz /= gl
    const mxv = nx - ox
    const myv = ny - oy
    const mzv = nz - oz
    const along = mxv * gx + myv * gy + mzv * gz
    const tx = mxv - along * gx
    const ty = myv - along * gy
    const tz = mzv - along * gz
    x[o] = nx - tx * friction
    x[o + 1] = ny - ty * friction
    x[o + 2] = nz - tz * friction
  }
}

/** Cloth on skin this near level (its normal's rise) rests and stays, as on the capsules' shoulders. */
const RESTING_SLOPE = 0.45
const RESTING_FRICTION = 0.95

/**
 * Off a figure's skin: the grid read between its eight cells gives how far
 * the particle is from it, and the way the readings grow is the way out.
 */
function collideField(x: Float64Array, prev: Float64Array, o: number, field: BodyField, clear: number, friction: number) {
  const { cell, size, distance } = field
  const nx = size[0]
  const sheet = nx * size[1]
  const px = (x[o]! - field.origin[0]) / cell
  const py = (x[o + 1]! - field.origin[1]) / cell
  const pz = (x[o + 2]! - field.origin[2]) / cell

  if (!(px >= 0 && py >= 0 && pz >= 0 && px < nx - 1 && py < size[1] - 1 && pz < size[2] - 1)) {
    return
  }

  const i = Math.floor(px)
  const j = Math.floor(py)
  const k = Math.floor(pz)
  const at = i + nx * j + sheet * k
  const d000 = distance[at]!

  // Further off than the cell's own corners can differ: nowhere near.
  if (d000 > clear + cell * 1.8) {
    return
  }

  const fx = px - i
  const fy = py - j
  const fz = pz - k
  const d100 = distance[at + 1]!
  const d010 = distance[at + nx]!
  const d110 = distance[at + nx + 1]!
  const d001 = distance[at + sheet]!
  const d101 = distance[at + sheet + 1]!
  const d011 = distance[at + sheet + nx]!
  const d111 = distance[at + sheet + nx + 1]!
  const a00 = d000 + (d100 - d000) * fx
  const a10 = d010 + (d110 - d010) * fx
  const a01 = d001 + (d101 - d001) * fx
  const a11 = d011 + (d111 - d011) * fx
  const b0 = a00 + (a10 - a00) * fy
  const b1 = a01 + (a11 - a01) * fy
  const d = b0 + (b1 - b0) * fz

  if (d >= clear) {
    return
  }

  let gx = ((d100 - d000) * (1 - fy) + (d110 - d010) * fy) * (1 - fz) + ((d101 - d001) * (1 - fy) + (d111 - d011) * fy) * fz
  let gy = (a10 - a00) * (1 - fz) + (a11 - a01) * fz
  let gz = b1 - b0
  const g = Math.sqrt(gx * gx + gy * gy + gz * gz)

  if (g < 1e-9) {
    return
  }

  gx /= g
  gy /= g
  gz /= g
  const out = clear - d
  const qx = x[o]! + gx * out
  const qy = x[o + 1]! + gy * out
  const qz = x[o + 2]! + gz * out
  const hold = gy > RESTING_SLOPE || (qy > field.hold[0] && qy < field.hold[1]) ? RESTING_FRICTION : friction
  const mx = qx - prev[o]!
  const my = qy - prev[o + 1]!
  const mz = qz - prev[o + 2]!
  const along = mx * gx + my * gy + mz * gz
  x[o] = qx - (mx - along * gx) * hold
  x[o + 1] = qy - (my - along * gy) * hold
  x[o + 2] = qz - (mz - along * gz) * hold
}

function weldStitches(x: Float64Array, stitches: Uint32Array, n: number) {
  const parent = new Int32Array(n)

  for (let i = 0; i < n; i += 1) {
    parent[i] = i
  }

  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!
      i = parent[i]!
    }

    return i
  }

  for (let k = 0; k < stitches.length; k += 2) {
    const a = find(stitches[k]!)
    const b = find(stitches[k + 1]!)

    if (a !== b) {
      // The lower index is the root, so the result doesn't depend on order.
      parent[Math.max(a, b)] = Math.min(a, b)
    }
  }

  const sum = new Map<number, [number, number, number, number]>()

  for (let k = 0; k < stitches.length; k += 1) {
    const i = stitches[k]!
    const root = find(i)
    const entry = sum.get(root) ?? [0, 0, 0, 0]
    sum.set(root, entry)
  }

  const members = new Set<number>(stitches)

  for (const i of [...members].sort((a, b) => a - b)) {
    const entry = sum.get(find(i))!
    entry[0] += x[i * 3]!
    entry[1] += x[i * 3 + 1]!
    entry[2] += x[i * 3 + 2]!
    entry[3] += 1
  }

  for (const i of members) {
    const [sx, sy, sz, count] = sum.get(find(i))!
    x[i * 3] = sx / count
    x[i * 3 + 1] = sy / count
    x[i * 3 + 2] = sz / count
  }
}
