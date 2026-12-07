/**
 * Cloth-to-cloth collision: each particle is kept a fabric's thickness off
 * every cloth triangle near it, its own piece's included, so loose fabric
 * can't fold through itself and layered pieces (a pocket, its flap, the
 * piece under them) stay in order.
 *
 * Cheap by design. Every few substeps the particles go into a spatial
 * hash and the triangles, in small patches, pick out those near their
 * planes (their boxes padded by a reach), giving a list of particle–
 * triangle pairs that might touch before the next rebuild; each substep
 * only walks that list. The list is rebuilt once enough particles have
 * moved half the reach, so a falling drape rebuilds every few substeps
 * and a settling one rarely.
 *
 * Each pair remembers which side of the triangle its particle was on, so
 * a particle that has slipped a little way through is pushed back to the
 * side it came from rather than out of the far side.
 *
 * A particle never collides with triangles of its own neighbourhood: the
 * particles it's linked to (stretch and bend links, about two rings), and
 * whatever it's stitched or attached to along with their links. Those are
 * held by the cloth itself; colliding them too would only fight the seams.
 *
 * Plain arithmetic in a fixed order, like the solver, so a run repeats.
 */

export type SelfCollisionMode = 'full' | 'light' | 'off'

export type SelfCollisionInput = {
  /** Particle count. */
  n: number
  /** Cloth triangles, three particles each. */
  triangles: Uint32Array
  /** Fabric thickness per particle, metres: two layers rest this far apart (the average of the two). */
  thickness: Float64Array
  links: Uint32Array
  stitches: Uint32Array
  attach?: { particle: Uint32Array; tri: Uint32Array }
}

/**
 * Per mode: how far past the thickness a pair is caught, metres, and how
 * many substeps between collision passes. Measured on the templates (PR
 * notes): a reach of 1.2 cm is the cheapest; shorter rebuilds too often,
 * longer walks too many pairs.
 */
const SCHEDULE: Record<Exclude<SelfCollisionMode, 'off'>, { reach: number; solveEvery: number }> = {
  full: { reach: 0.012, solveEvery: 1 },
  // For slow phones: a pass every other substep, with a little more reach.
  light: { reach: 0.016, solveEvery: 2 },
}

/** Triangles per patch (see `trianglePatches`), and about how many edges across a patch spans. */
const PATCH_SIZE = 6
const PATCH_SPAN = 2
/** Numbers kept per triangle of the patch being built: its padded box, unit normal, two edges and barycentric terms. */
const FRAME = 19
/** Grid cells are this share of a padded patch across (fewer cells per patch against fewer particles per cell). */
const CELL_SCALE = 0.6
/** This share of the particles may move past the slack before the pairs are rebuilt (see `due`). */
const RESTLESS_SHARE = 0.005
/** A particle through a triangle by more than this many thicknesses has really crossed (or was never in front): let it be. */
const GIVE_UP_DEPTH = 3
/** Barycentric slack past a triangle's edge: the next triangle takes over beyond it. */
const EDGE_SLACK = 0.02

export type SelfCollision = {
  /** Call every substep after the constraints: rebuilds the pairs when due, then pushes apart. */
  step: (x: Float64Array, w: Float64Array, substep: number) => void
  /** Pairs in the last rebuild, and rebuilds so far (for tests and profiling). */
  readonly pairCount: number
  readonly rebuilds: number
}

export function createSelfCollision(input: SelfCollisionInput, mode: SelfCollisionMode = 'full'): SelfCollision | null {
  const { n, triangles, thickness } = input
  const triCount = triangles.length / 3

  if (mode === 'off' || triCount === 0) {
    return null
  }

  const { reach: extra, solveEvery } = SCHEDULE[mode]
  const excluded = neighbourhoods(input)
  let maxThickness = 0

  for (let i = 0; i < n; i += 1) {
    maxThickness = Math.max(maxThickness, thickness[i]!)
  }

  const reach = maxThickness + extra
  // Both ends of a pair may move: each may go half the slack before it's missed.
  const drift2 = (extra / 2) ** 2
  const restless = Math.max(2, Math.round(n * RESTLESS_SHARE))
  const anchor = new Float64Array(n * 3)
  let built = false
  let cellSize = 0.02
  let baryReach = 1
  // Per triangle, the particles it never collides with (sorted, for a binary search).
  const triExcluded = triangleExclusions({ triangles, excluded, n })
  // Particles bucketed by cell (one entry each); triangles look them up.
  const tableSize = nextPow2(n * 2)
  const mask = tableSize - 1
  const cellOf = new Int32Array(n)
  const bucketStart = new Int32Array(tableSize + 1)
  const bucketFill = new Int32Array(tableSize)
  const bucketed = new Int32Array(n)
  // Positions in bucket order, so a cell's particles are read from one run of memory.
  const sorted = new Float64Array(n * 3)
  // Triangles in small edge-connected patches: neighbours share most of their cells and particles, so a patch looks them up once.
  const patches = trianglePatches(triangles, n)
  const patchCount = patches.start.length - 1
  const frame = new Float64Array(PATCH_SIZE * FRAME)
  const found = new Int32Array(n)
  // A stamp per particle, so a patch's lookup meets each particle once.
  const particleStamp = new Int32Array(n)
  let stamp = 0
  let pairP = new Int32Array(1024)
  let pairT = new Int32Array(1024)
  let pairSide = new Int8Array(1024)
  let pairs = 0
  let rebuilds = 0

  const hash = (ix: number, iy: number, iz: number) => (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) & mask

  function addPair(p: number, t: number, d: number) {
    if (pairs === pairP.length) {
      pairP = grow(pairP)
      pairT = grow(pairT)
      pairSide = grow(pairSide)
    }

    pairP[pairs] = p
    pairT[pairs] = t
    pairSide[pairs] = d >= 0 ? 1 : -1
    pairs += 1
  }

  /** Cell size and reaches from the first positions: the cloth's own scale. */
  function measure(x: Float64Array) {
    let edgeSum = 0

    for (let t = 0; t < triCount; t += 1) {
      const a = triangles[t * 3]! * 3
      const b = triangles[t * 3 + 1]! * 3
      edgeSum += Math.sqrt((x[a]! - x[b]!) ** 2 + (x[a + 1]! - x[b + 1]!) ** 2 + (x[a + 2]! - x[b + 2]!) ** 2)
    }

    const edge = edgeSum / triCount
    cellSize = Math.max(0.01, (edge * PATCH_SPAN + reach * 2) * CELL_SCALE)
    // How far beside a triangle (barycentric) a particle can be and still slide over it before the next rebuild.
    baryReach = extra / Math.max(0.005, edge * 0.8) + EDGE_SLACK
  }

  /** Counting sort of the particles into their cells, with their positions in bucket order. */
  function bucket(x: Float64Array, inv: number) {
    bucketFill.fill(0)

    for (let p = 0; p < n; p += 1) {
      const h = hash(Math.floor(x[p * 3]! * inv), Math.floor(x[p * 3 + 1]! * inv), Math.floor(x[p * 3 + 2]! * inv))
      cellOf[p] = h
      bucketFill[h] = bucketFill[h]! + 1
    }

    bucketStart[0] = 0

    for (let h = 0; h < tableSize; h += 1) {
      bucketStart[h + 1] = bucketStart[h]! + bucketFill[h]!
      bucketFill[h] = bucketStart[h]!
    }

    for (let p = 0; p < n; p += 1) {
      const h = cellOf[p]!
      const e = bucketFill[h]!
      bucketed[e] = p
      sorted[e * 3] = x[p * 3]!
      sorted[e * 3 + 1] = x[p * 3 + 1]!
      sorted[e * 3 + 2] = x[p * 3 + 2]!
      bucketFill[h] = e + 1
    }
  }

  /**
   * Writes triangle `t`'s padded box and frame at `f` in `frame`: an empty
   * box for a degenerate triangle, which catches nothing.
   */
  function frameOf(x: Float64Array, t: number, f: number) {
    const ao = triangles[t * 3]! * 3
    const bo = triangles[t * 3 + 1]! * 3
    const co = triangles[t * 3 + 2]! * 3
    const e1x = x[bo]! - x[ao]!
    const e1y = x[bo + 1]! - x[ao + 1]!
    const e1z = x[bo + 2]! - x[ao + 2]!
    const e2x = x[co]! - x[ao]!
    const e2y = x[co + 1]! - x[ao + 1]!
    const e2z = x[co + 2]! - x[ao + 2]!
    const nx = e1y * e2z - e1z * e2y
    const ny = e1z * e2x - e1x * e2z
    const nz = e1x * e2y - e1y * e2x
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
    const live = len >= 1e-12
    const d11 = e1x * e1x + e1y * e1y + e1z * e1z
    const d12 = e1x * e2x + e1y * e2y + e1z * e2z
    const d22 = e2x * e2x + e2y * e2y + e2z * e2z
    frame[f] = live ? Math.min(x[ao]!, x[bo]!, x[co]!) - reach : Infinity
    frame[f + 1] = Math.min(x[ao + 1]!, x[bo + 1]!, x[co + 1]!) - reach
    frame[f + 2] = Math.min(x[ao + 2]!, x[bo + 2]!, x[co + 2]!) - reach
    frame[f + 3] = live ? Math.max(x[ao]!, x[bo]!, x[co]!) + reach : -Infinity
    frame[f + 4] = Math.max(x[ao + 1]!, x[bo + 1]!, x[co + 1]!) + reach
    frame[f + 5] = Math.max(x[ao + 2]!, x[bo + 2]!, x[co + 2]!) + reach
    frame[f + 6] = live ? nx / len : 0
    frame[f + 7] = live ? ny / len : 0
    frame[f + 8] = live ? nz / len : 0
    frame[f + 9] = e1x
    frame[f + 10] = e1y
    frame[f + 11] = e1z
    frame[f + 12] = e2x
    frame[f + 13] = e2y
    frame[f + 14] = e2z
    frame[f + 15] = d11
    frame[f + 16] = d12
    frame[f + 17] = d22
    frame[f + 18] = 1 / (d11 * d22 - d12 * d12)
  }

  /**
   * Triangle `t` (its frame at `f`) against the particles listed in
   * `found` (bucket entries): each that's near enough becomes a pair.
   */
  function catchFound(x: Float64Array, t: number, f: number, count: number) {
    const tMinX = frame[f]!
    const tMinY = frame[f + 1]!
    const tMinZ = frame[f + 2]!
    const tMaxX = frame[f + 3]!
    const tMaxY = frame[f + 4]!
    const tMaxZ = frame[f + 5]!
    const nx = frame[f + 6]!
    const ny = frame[f + 7]!
    const nz = frame[f + 8]!
    const e1x = frame[f + 9]!
    const e1y = frame[f + 10]!
    const e1z = frame[f + 11]!
    const e2x = frame[f + 12]!
    const e2y = frame[f + 13]!
    const e2z = frame[f + 14]!
    const d11 = frame[f + 15]!
    const d12 = frame[f + 16]!
    const d22 = frame[f + 17]!
    const invDen = frame[f + 18]!
    const ao = triangles[t * 3]! * 3
    const ax = x[ao]!
    const ay = x[ao + 1]!
    const az = x[ao + 2]!
    const exFrom = triExcluded.start[t]!
    const exTo = triExcluded.start[t + 1]!

    for (let j = 0; j < count; j += 1) {
      const e = found[j]!
      const px = sorted[e * 3]!
      const py = sorted[e * 3 + 1]!
      const pz = sorted[e * 3 + 2]!

      if (px < tMinX || px > tMaxX || py < tMinY || py > tMaxY || pz < tMinZ || pz > tMaxZ) {
        continue
      }

      const vx = px - ax
      const vy = py - ay
      const vz = pz - az
      const d = vx * nx + vy * ny + vz * nz

      if (d > reach || d < -reach) {
        continue
      }

      const q1 = vx * e1x + vy * e1y + vz * e1z
      const q2 = vx * e2x + vy * e2y + vz * e2z
      const bb = (d22 * q1 - d12 * q2) * invDen
      const bc = (d11 * q2 - d12 * q1) * invDen
      const p = bucketed[e]!

      if (bb < -baryReach || bc < -baryReach || 1 - bb - bc < -baryReach || has(triExcluded.list, exFrom, exTo, p)) {
        continue
      }

      addPair(p, t, d)
    }
  }

  /** The particles (bucket entries) in the box, each once, into `found`; how many. */
  function gather(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, inv: number) {
    stamp += 1
    let count = 0
    const ix1 = Math.floor(maxX * inv)
    const iy1 = Math.floor(maxY * inv)
    const iz1 = Math.floor(maxZ * inv)

    for (let ix = Math.floor(minX * inv); ix <= ix1; ix += 1) {
      for (let iy = Math.floor(minY * inv); iy <= iy1; iy += 1) {
        for (let iz = Math.floor(minZ * inv); iz <= iz1; iz += 1) {
          const h = hash(ix, iy, iz)

          for (let e = bucketStart[h]!; e < bucketStart[h + 1]!; e += 1) {
            const px = sorted[e * 3]!
            const py = sorted[e * 3 + 1]!
            const pz = sorted[e * 3 + 2]!

            // Two cells of one box can hash alike: each particle once.
            if (px < minX || px > maxX || py < minY || py > maxY || pz < minZ || pz > maxZ || particleStamp[e] === stamp) {
              continue
            }

            particleStamp[e] = stamp
            found[count] = e
            count += 1
          }
        }
      }
    }

    return count
  }

  /** The list afresh: each patch, in order, against the particles in the cells its padded box covers. */
  function rebuild(x: Float64Array) {
    if (!built) {
      measure(x)
    }

    const inv = 1 / cellSize
    rebuilds += 1
    anchor.set(x)
    built = true
    bucket(x, inv)
    pairs = 0

    for (let q = 0; q < patchCount; q += 1) {
      const from = patches.start[q]!
      const to = patches.start[q + 1]!
      let minX = Infinity
      let minY = Infinity
      let minZ = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      let maxZ = -Infinity

      for (let k = from; k < to; k += 1) {
        const f = (k - from) * FRAME
        frameOf(x, patches.list[k]!, f)
        minX = Math.min(minX, frame[f]!)
        minY = Math.min(minY, frame[f + 1]!)
        minZ = Math.min(minZ, frame[f + 2]!)
        maxX = Math.max(maxX, frame[f + 3]!)
        maxY = Math.max(maxY, frame[f + 4]!)
        maxZ = Math.max(maxZ, frame[f + 5]!)
      }

      if (minX > maxX) {
        continue
      }

      const count = gather(minX, minY, minZ, maxX, maxY, maxZ, inv)

      for (let k = from; k < to; k += 1) {
        catchFound(x, patches.list[k]!, (k - from) * FRAME, count)
      }
    }
  }

  function solve(x: Float64Array, w: Float64Array) {
    for (let k = 0; k < pairs; k += 1) {
      const p = pairP[k]!
      const t = pairT[k]!
      const a = triangles[t * 3]!
      const b = triangles[t * 3 + 1]!
      const c = triangles[t * 3 + 2]!
      const wp = w[p]!
      const wa = w[a]!
      const wb = w[b]!
      const wc = w[c]!

      if (wp + wa + wb + wc === 0) {
        continue
      }

      const ao = a * 3
      const bo = b * 3
      const co = c * 3
      const po = p * 3
      const e1x = x[bo]! - x[ao]!
      const e1y = x[bo + 1]! - x[ao + 1]!
      const e1z = x[bo + 2]! - x[ao + 2]!
      const e2x = x[co]! - x[ao]!
      const e2y = x[co + 1]! - x[ao + 1]!
      const e2z = x[co + 2]! - x[ao + 2]!
      let nx = e1y * e2z - e1z * e2y
      let ny = e1z * e2x - e1x * e2z
      let nz = e1x * e2y - e1y * e2x
      const area2 = Math.sqrt(nx * nx + ny * ny + nz * nz)

      if (area2 < 1e-12) {
        continue
      }

      nx /= area2
      ny /= area2
      nz /= area2
      const vx = x[po]! - x[ao]!
      const vy = x[po + 1]! - x[ao + 1]!
      const vz = x[po + 2]! - x[ao + 2]!
      const d = vx * nx + vy * ny + vz * nz
      const side = pairSide[k]!
      const h = (thickness[p]! + thickness[a]!) / 2
      const depth = d * side

      if (depth >= h) {
        continue
      }

      if (depth < -h * GIVE_UP_DEPTH) {
        // Through by far more than a substep could carry it: it's on the other side now.
        pairSide[k] = -side as -1 | 1
        continue
      }

      // Where the particle sits over the triangle (barycentric, in its plane).
      const qx = vx - d * nx
      const qy = vy - d * ny
      const qz = vz - d * nz
      const d11 = e1x * e1x + e1y * e1y + e1z * e1z
      const d12 = e1x * e2x + e1y * e2y + e1z * e2z
      const d22 = e2x * e2x + e2y * e2y + e2z * e2z
      const q1 = qx * e1x + qy * e1y + qz * e1z
      const q2 = qx * e2x + qy * e2y + qz * e2z
      const den = d11 * d22 - d12 * d12
      const bb = (d22 * q1 - d12 * q2) / den
      const bc = (d11 * q2 - d12 * q1) / den
      const ba = 1 - bb - bc

      if (ba < -EDGE_SLACK || bb < -EDGE_SLACK || bc < -EDGE_SLACK) {
        continue
      }

      const wsum = wp + ba * ba * wa + bb * bb * wb + bc * bc * wc

      if (wsum === 0) {
        continue
      }

      // Push apart along the triangle's normal, towards the particle's side.
      const lambda = (h - depth) / wsum
      const sx = nx * side * lambda
      const sy = ny * side * lambda
      const sz = nz * side * lambda
      x[po] = x[po]! + sx * wp
      x[po + 1] = x[po + 1]! + sy * wp
      x[po + 2] = x[po + 2]! + sz * wp
      x[ao] = x[ao]! - sx * ba * wa
      x[ao + 1] = x[ao + 1]! - sy * ba * wa
      x[ao + 2] = x[ao + 2]! - sz * ba * wa
      x[bo] = x[bo]! - sx * bb * wb
      x[bo + 1] = x[bo + 1]! - sy * bb * wb
      x[bo + 2] = x[bo + 2]! - sz * bb * wb
      x[co] = x[co]! - sx * bc * wc
      x[co + 1] = x[co + 1]! - sy * bc * wc
      x[co + 2] = x[co + 2]! - sz * bc * wc
    }
  }

  /**
   * Whether enough particles have moved far enough since the last rebuild
   * to miss a contact. A few are let off: a seam corner where pieces meet
   * can jitter on the spot for the whole drape, and it alone mustn't force
   * a rebuild every substep.
   */
  function due(x: Float64Array) {
    if (!built) {
      return true
    }

    let moved = 0

    for (let o = 0; o < x.length; o += 3) {
      const dx = x[o]! - anchor[o]!
      const dy = x[o + 1]! - anchor[o + 1]!
      const dz = x[o + 2]! - anchor[o + 2]!

      if (dx * dx + dy * dy + dz * dz > drift2) {
        moved += 1

        if (moved > restless) {
          return true
        }
      }
    }

    return false
  }

  return {
    step(x, w, substep) {
      if (due(x)) {
        rebuild(x)
      }

      if (substep % solveEvery === 0) {
        solve(x, w)
      }
    },
    get pairCount() {
      return pairs
    },
    get rebuilds() {
      return rebuilds
    },
  }
}

/**
 * The triangles in patches of up to PATCH_SIZE, each grown from the lowest
 * unpatched triangle across shared edges (CSR, in a fixed order).
 */
function trianglePatches(triangles: Uint32Array, n: number) {
  const triCount = triangles.length / 3
  // Triangles by edge, to find each one's neighbours.
  const byEdge = new Map<number, number[]>()

  for (let t = 0; t < triCount; t += 1) {
    for (let v = 0; v < 3; v += 1) {
      const a = triangles[t * 3 + v]!
      const b = triangles[t * 3 + ((v + 1) % 3)]!
      const key = Math.min(a, b) * n + Math.max(a, b)
      const list = byEdge.get(key)

      if (list) {
        list.push(t)
      } else {
        byEdge.set(key, [t])
      }
    }
  }

  const patched = new Uint8Array(triCount)
  const start: number[] = [0]
  const list: number[] = []

  for (let seed = 0; seed < triCount; seed += 1) {
    if (patched[seed]) {
      continue
    }

    const first = list.length
    patched[seed] = 1
    list.push(seed)

    for (let k = first; k < list.length && list.length - first < PATCH_SIZE; k += 1) {
      const t = list[k]!

      for (let v = 0; v < 3 && list.length - first < PATCH_SIZE; v += 1) {
        const a = triangles[t * 3 + v]!
        const b = triangles[t * 3 + ((v + 1) % 3)]!

        for (const other of byEdge.get(Math.min(a, b) * n + Math.max(a, b))!) {
          if (!patched[other] && list.length - first < PATCH_SIZE) {
            patched[other] = 1
            list.push(other)
          }
        }
      }
    }

    start.push(list.length)
  }

  return { start: Int32Array.from(start), list: Int32Array.from(list) }
}

/** Whether a sorted run of `list` holds `value`. */
function has(list: Int32Array, from: number, to: number, value: number) {
  let lo = from
  let hi = to - 1

  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const at = list[mid]!

    if (at === value) {
      return true
    }

    if (at < value) {
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }

  return false
}

/**
 * Per triangle, the particles that never collide with it (CSR, each run
 * sorted): those that exclude any of its corners. Topology only, so it's
 * worked out once.
 */
function triangleExclusions({ triangles, excluded, n }: { triangles: Uint32Array; excluded: { start: Int32Array; list: Int32Array }; n: number }) {
  // Who excludes each particle: the transpose of `excluded`.
  const by = adjacencyFrom(n, excluded)
  const start = new Int32Array(triangles.length / 3 + 1)
  const list: number[] = []
  const run: number[] = []

  for (let t = 0; t < triangles.length / 3; t += 1) {
    run.length = 0

    for (let v = 0; v < 3; v += 1) {
      const corner = triangles[t * 3 + v]!

      for (let k = by.start[corner]!; k < by.start[corner + 1]!; k += 1) {
        run.push(by.list[k]!)
      }
    }

    run.sort((a, b) => a - b)

    for (let k = 0; k < run.length; k += 1) {
      if (k === 0 || run[k] !== run[k - 1]) {
        list.push(run[k]!)
      }
    }

    start[t + 1] = list.length
  }

  return { start, list: Int32Array.from(list) }
}

/** The transpose of a CSR relation: for each q, the p whose run holds q. */
function adjacencyFrom(n: number, relation: { start: Int32Array; list: Int32Array }) {
  const start = new Int32Array(n + 1)

  for (let k = 0; k < relation.list.length; k += 1) {
    start[relation.list[k]! + 1] = start[relation.list[k]! + 1]! + 1
  }

  for (let i = 0; i < n; i += 1) {
    start[i + 1] = start[i + 1]! + start[i]!
  }

  const fill = Int32Array.from(start)
  const list = new Int32Array(relation.list.length)

  for (let p = 0; p < n; p += 1) {
    for (let k = relation.start[p]!; k < relation.start[p + 1]!; k += 1) {
      const q = relation.list[k]!
      list[fill[q]!] = p
      fill[q] = fill[q]! + 1
    }
  }

  return { start, list }
}

/**
 * Per particle, the particles it never collides with (CSR): itself, what
 * it's linked to, and what it's stitched or attached to with their links.
 */
function neighbourhoods({ n, links, stitches, attach }: SelfCollisionInput) {
  const linkAdj = adjacency(n, [{ pairs: links }])
  // Stitched particles weld into one point, so a whole group counts (a
  // corner where four pieces meet is stitched to two of them directly).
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
      parent[Math.max(a, b)] = Math.min(a, b)
    }
  }

  const joinPairs: number[] = []

  for (let i = 0; i < n; i += 1) {
    const root = find(i)

    if (root !== i) {
      joinPairs.push(i, root)
    }
  }

  if (attach) {
    for (let k = 0; k < attach.particle.length; k += 1) {
      for (let v = 0; v < 3; v += 1) {
        joinPairs.push(attach.particle[k]!, attach.tri[k * 3 + v]!)
      }
    }
  }

  const joinAdj = adjacency(n, [{ pairs: joinPairs }])
  const start = new Int32Array(n + 1)
  const list: number[] = []
  const seen = new Int32Array(n).fill(-1)

  for (let p = 0; p < n; p += 1) {
    const add = (q: number) => {
      if (seen[q] !== p) {
        seen[q] = p
        list.push(q)
      }
    }
    const addWithLinks = (q: number) => {
      add(q)

      for (let k = linkAdj.start[q]!; k < linkAdj.start[q + 1]!; k += 1) {
        add(linkAdj.list[k]!)
      }
    }
    // A stitch group hangs off its root: from any member, reach every other.
    const addGroup = (q: number) => {
      const root = find(q)
      addWithLinks(root)

      for (let k = joinAdj.start[root]!; k < joinAdj.start[root + 1]!; k += 1) {
        addWithLinks(joinAdj.list[k]!)
      }
    }

    addWithLinks(p)
    addGroup(p)

    for (let k = joinAdj.start[p]!; k < joinAdj.start[p + 1]!; k += 1) {
      addGroup(joinAdj.list[k]!)
    }

    start[p + 1] = list.length
  }

  return { start, list: Int32Array.from(list) }
}

function adjacency(n: number, sets: { pairs: ArrayLike<number> }[]) {
  const count = new Int32Array(n + 1)

  for (const { pairs } of sets) {
    for (let k = 0; k < pairs.length; k += 2) {
      count[pairs[k]! + 1] = count[pairs[k]! + 1]! + 1
      count[pairs[k + 1]! + 1] = count[pairs[k + 1]! + 1]! + 1
    }
  }

  for (let i = 0; i < n; i += 1) {
    count[i + 1] = count[i + 1]! + count[i]!
  }

  const start = Int32Array.from(count)
  const fill = Int32Array.from(count)
  const list = new Int32Array(start[n]!)

  for (const { pairs } of sets) {
    for (let k = 0; k < pairs.length; k += 2) {
      const a = pairs[k]!
      const b = pairs[k + 1]!
      list[fill[a]!] = b
      fill[a] = fill[a]! + 1
      list[fill[b]!] = a
      fill[b] = fill[b]! + 1
    }
  }

  return { start, list }
}

function nextPow2(value: number) {
  let size = 1024

  while (size < value) {
    size *= 2
  }

  return size
}

function grow<T extends Int32Array | Int8Array>(array: T): T {
  const next = new (array.constructor as new (length: number) => T)(array.length * 2)
  next.set(array)
  return next
}
