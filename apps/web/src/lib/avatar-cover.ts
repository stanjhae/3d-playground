/**
 * Which of the figure's skin is under the garment, so it can be left out
 * while dressed: an arm can't poke through a sleeve, nor a hip through a
 * skirt, when the skin there isn't drawn at all.
 *
 * Two answers per vertex, from its limb axis (the bone it hangs from, or
 * the spine) out through it:
 * - `depth`: skin that pokes out through the cloth (cloth between the axis
 *   and the skin, or just under the skin along its normal) is sunk back in
 *   behind it, by this much;
 * - `covered`: skin the cloth wraps (cloth just beyond the skin, within
 *   `reachOut`, and the opposite way from the axis, within `reachBack`)
 *   isn't drawn at all. Skin in an opening (a V neck, an armhole, a bare arm
 *   next to a dress) has cloth on one side only, and stays drawn.
 *
 * Pure: positions, axes and cloth in one frame (the world), so it's tested
 * without a renderer.
 */

/** Cloth up to this far beyond the skin (metres) still wraps it. */
export const COVER_REACH_OUT = 0.12
/** The cloth on the far side must be within this of the axis (metres). */
export const COVER_REACH_BACK = 0.32
/** The grid the cloth's triangles are binned in (metres). */
const CELL = 0.04

type Grid = { cells: Map<string, number[]>; triangles: Float32Array }

function cellKey(x: number, y: number, z: number) {
  return `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`
}

/** Bins each cloth triangle (9 floats each) in every cell its box touches. */
export function clothGrid({ triangles }: { triangles: Float32Array }): Grid {
  const cells = new Map<string, number[]>()

  for (let t = 0; t < triangles.length / 9; t += 1) {
    const o = t * 9
    const min = [0, 1, 2].map((axis) => Math.floor(Math.min(triangles[o + axis], triangles[o + 3 + axis], triangles[o + 6 + axis]) / CELL))
    const max = [0, 1, 2].map((axis) => Math.floor(Math.max(triangles[o + axis], triangles[o + 3 + axis], triangles[o + 6 + axis]) / CELL))

    // A sliver across the whole garment (a broken mesh) would fill the grid: skip it.
    if ((max[0] - min[0] + 1) * (max[1] - min[1] + 1) * (max[2] - min[2] + 1) > 512) {
      continue
    }

    for (let x = min[0]; x <= max[0]; x += 1) {
      for (let y = min[1]; y <= max[1]; y += 1) {
        for (let z = min[2]; z <= max[2]; z += 1) {
          const key = `${x},${y},${z}`
          const list = cells.get(key)

          if (list) {
            list.push(t)
          } else {
            cells.set(key, [t])
          }
        }
      }
    }
  }

  return { cells, triangles }
}

const EPSILON = 1e-9

/** Where along the segment a→a+d (0–1) it crosses triangle t, or −1 (Möller–Trumbore). */
function segmentHit(tri: Float32Array, t: number, ax: number, ay: number, az: number, dx: number, dy: number, dz: number) {
  const o = t * 9
  const e1x = tri[o + 3] - tri[o]
  const e1y = tri[o + 4] - tri[o + 1]
  const e1z = tri[o + 5] - tri[o + 2]
  const e2x = tri[o + 6] - tri[o]
  const e2y = tri[o + 7] - tri[o + 1]
  const e2z = tri[o + 8] - tri[o + 2]
  const px = dy * e2z - dz * e2y
  const py = dz * e2x - dx * e2z
  const pz = dx * e2y - dy * e2x
  const det = e1x * px + e1y * py + e1z * pz

  if (Math.abs(det) < EPSILON) {
    return -1
  }

  const inv = 1 / det
  const sx = ax - tri[o]
  const sy = ay - tri[o + 1]
  const sz = az - tri[o + 2]
  const u = (sx * px + sy * py + sz * pz) * inv

  if (u < 0 || u > 1) {
    return -1
  }

  const qx = sy * e1z - sz * e1y
  const qy = sz * e1x - sx * e1z
  const qz = sx * e1y - sy * e1x
  const v = (dx * qx + dy * qy + dz * qz) * inv

  if (v < 0 || u + v > 1) {
    return -1
  }

  const along = (e2x * qx + e2y * qy + e2z * qz) * inv
  return along >= 0 && along <= 1 ? along : -1
}

/**
 * Where cloth crosses the segment from a to a + d, as a fraction along it:
 * the last crossing (nearest the segment's end), or −1 if none. Walks only
 * the grid cells along the segment.
 */
export function clothHit({ grid, from, delta, stamp, mark }: {
  grid: Grid
  from: readonly [number, number, number]
  delta: readonly [number, number, number]
  /** Per triangle, the last `mark` it was tested at: each is tested once per segment. */
  stamp: Uint32Array
  mark: number
}) {
  const [ax, ay, az] = from
  const [dx, dy, dz] = delta
  const length = Math.hypot(dx, dy, dz)
  const steps = Math.max(1, Math.ceil(length / (CELL * 0.5)))
  let last = ''
  let hit = -1

  for (let step = 0; step <= steps; step += 1) {
    const f = step / steps
    const key = cellKey(ax + dx * f, ay + dy * f, az + dz * f)

    if (key === last) {
      continue
    }

    last = key
    const list = grid.cells.get(key)

    if (!list) {
      continue
    }

    for (const t of list) {
      if (stamp[t] === mark) {
        continue
      }

      stamp[t] = mark
      hit = Math.max(hit, segmentHit(grid.triangles, t, ax, ay, az, dx, dy, dz))
    }
  }

  return hit
}

/** Whether any cloth crosses the segment from a to a + d. */
export function clothCrosses(options: Parameters<typeof clothHit>[0]) {
  return clothHit(options) >= 0
}

/** Cloth this far (metres) in under the skin, along its normal, means the skin pokes through it. */
export const POKE_REACH = 0.06
/** Skin found poking along its normal sinks at most this far for it (metres). */
export const POKE_UNDER_MAX = 0.03

/** Skin that pokes through sinks to this far (metres) behind the cloth it crosses. */
export const COVER_UNDER = 0.018

/**
 * Per vertex, 1 when the cloth wraps it (`covered`), and how far it pokes
 * out through the cloth (`depth`, metres: from the skin back to the cloth,
 * plus `COVER_UNDER`; 0 where it doesn't poke), and 1 where the cloth it
 * pokes through goes all round its limb (`enclosed`: skin there can be left
 * out where it can't sink far enough). `axes` holds each vertex's
 * point on its limb axis; `hideable` is 0 for skin that's always drawn (the
 * face, hands, feet).
 */
export function skinCover({
  positions,
  normals,
  underReach = new Float32Array(positions.length / 3).fill(POKE_REACH),
  pokeLimit = new Float32Array(positions.length / 3).fill(Infinity),
  enclosureReach = new Float32Array(positions.length / 3),
  axes,
  hideable,
  cloth,
  reachOut = COVER_REACH_OUT,
  reachBack = COVER_REACH_BACK,
}: {
  positions: Float32Array
  /** Each vertex's outward normal (unit), to find cloth just under the skin. */
  normals?: Float32Array
  /** Per vertex, how far in along its normal to look for cloth (0: don't; default `POKE_REACH`). */
  underReach?: Float32Array
  /** Per vertex, the deepest its skin can poke through cloth (metres; deeper is cloth under bare skin). */
  pokeLimit?: Float32Array
  /**
   * Per vertex, how far round its axis to look for cloth enclosing it (0:
   * don't). Skin poking out of cloth that encloses its limb (a sleeve, not an
   * armhole's edge) pokes through however deep (`enclosed`).
   */
  enclosureReach?: Float32Array
  axes: Float32Array
  hideable: Uint8Array
  /** The cloth's triangles, 9 floats each, in the positions' frame. */
  cloth: Float32Array
  reachOut?: number
  reachBack?: number
}) {
  const count = positions.length / 3
  const covered = new Uint8Array(count)
  const depth = new Float32Array(count)
  const enclosed = new Uint8Array(count)

  if (cloth.length === 0) {
    return { covered, depth, enclosed }
  }

  const grid = clothGrid({ triangles: cloth })
  const stamp = new Uint32Array(cloth.length / 9)
  let mark = 0

  for (let i = 0; i < count; i += 1) {
    if (!hideable[i]) {
      continue
    }

    const ax = axes[i * 3]
    const ay = axes[i * 3 + 1]
    const az = axes[i * 3 + 2]
    let ox = positions[i * 3] - ax
    let oy = positions[i * 3 + 1] - ay
    let oz = positions[i * 3 + 2] - az
    const reach = Math.hypot(ox, oy, oz)

    if (reach < 1e-6) {
      continue
    }

    ox /= reach
    oy /= reach
    oz /= reach
    mark += 1

    // Cloth between the axis and the skin: the skin pokes out through it.
    const poke = clothHit({ grid, from: [ax, ay, az], delta: [ox * reach, oy * reach, oz * reach], stamp, mark })
    let pokes = poke >= 0 ? (1 - poke) * reach : -1

    // Or cloth just under the skin, straight in from it (where the axis runs
    // along the skin, as over the top of a shoulder, the axis misses it).
    if (normals && underReach[i] > 0) {
      const px = positions[i * 3]
      const py = positions[i * 3 + 1]
      const pz = positions[i * 3 + 2]
      const inward = Math.min(underReach[i], reach * 0.8)
      const nx = normals[i * 3] * inward
      const ny = normals[i * 3 + 1] * inward
      const nz = normals[i * 3 + 2] * inward
      mark += 1
      const under = clothHit({ grid, from: [px - nx, py - ny, pz - nz], delta: [nx, ny, nz], stamp, mark })

      if (under >= 0) {
        // Shallow: cloth well under the skin along its normal is more likely an edge passing under bare skin.
        pokes = Math.max(pokes, Math.min((1 - under) * inward, POKE_UNDER_MAX))
      }
    }

    // Deeper than this part's skin may poke: cloth passing under bare skin (an
    // armhole's edge inside the shoulder), not skin through cloth. Left be,
    // unless the cloth goes all round the limb there.
    if (pokes > pokeLimit[i] || (pokes >= 0 && enclosureReach[i] > 0)) {
      const round = enclosureReach[i]
      // Two directions across the skin's own, and back through the axis.
      let qx = oz
      let qz = -ox
      const across = Math.hypot(qx, qz)

      if (round > 0 && across > 1e-3) {
        qx /= across
        qz /= across
        const sides: [number, number, number][] = [
          [-ox, -oy, -oz],
          [qx, 0, qz],
          [-qx, 0, -qz],
        ]
        enclosed[i] = sides.every(([sx, sy, sz]) => {
          mark += 1
          return clothCrosses({ grid, from: [ax, ay, az], delta: [sx * round, sy * round, sz * round], stamp, mark })
        })
          ? 1
          : 0
      }

      if (pokes > pokeLimit[i] && !enclosed[i]) {
        continue
      }
    }

    if (pokes >= 0) {
      depth[i] = pokes + COVER_UNDER
    }

    // Wrapped: cloth just outside the skin (not poking through it: that's sunk,
    // not hidden, as cloth under bare skin at an armhole would leave a hole) ...
    if (pokes >= 0) {
      continue
    }

    mark += 1
    const out = clothCrosses({
      grid,
      from: [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]],
      delta: [ox * reachOut, oy * reachOut, oz * reachOut],
      stamp,
      mark,
    })

    if (!out) {
      continue
    }

    // ... and the opposite way from the axis.
    mark += 1
    covered[i] = clothCrosses({ grid, from: [ax, ay, az], delta: [-ox * reachBack, -oy * reachBack, -oz * reachBack], stamp, mark }) ? 1 : 0
  }

  return { covered, depth, enclosed }
}

/** Per vertex, 1 when the cloth wraps it (`skinCover`). */
export function coveredVertices(options: Parameters<typeof skinCover>[0]) {
  return skinCover(options).covered
}

/** The triangles still drawn: each with at least one corner the cloth doesn't wrap. */
export function uncoveredIndex({ index, covered }: { index: ArrayLike<number>; covered: Uint8Array }) {
  const kept: number[] = []

  for (let t = 0; t + 2 < index.length; t += 3) {
    const a = index[t]
    const b = index[t + 1]
    const c = index[t + 2]

    if (!(covered[a] && covered[b] && covered[c])) {
      kept.push(a, b, c)
    }
  }

  return kept
}
