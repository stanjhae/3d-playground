// The finishing a baked pattern drape needs before it ships as a model
// (scripts/bake-pattern-glb.mjs). The studio's live drape is quick and
// rough on purpose; a shipped model is looked at closely, next to licensed
// ones, so the bake drapes finer and then tidies what a cloth solve leaves:
//
// - Seams. The solver pulls each seam's stitch pairs together but never
//   joins them, and a stitch keeps a little give: the shipped dress showed a
//   12 mm gap round the waist and a crease of light down every seam, where
//   each piece's normals stopped at its own edge (point 14, "lines on the
//   dress"). `closeSeams` moves each stitched group to one point, and
//   `clothNormals` shades it as one surface.
// - Symmetry. The solver works through its constraints in a fixed order, so
//   a drape leans to one side: the vest hung lower on the wearer's right and
//   its neckline wandered. The body and every recipe are symmetric, so
//   `symmetrize` averages each point with its mirror image (found on the
//   flat pattern, so it is the same point of cloth, not the nearest one).
// - Winding. Pieces are cut flat and placed facing different ways, so some
//   came out with their triangles wound inside out. `orientOutward` turns
//   each piece to face away from the body, so seams can share normals.
// - Edges. A free edge (a hem, an armhole, a neckline) is one row of
//   particles; a light pass of smoothing along it (`smoothFreeEdges`) and
//   over the cloth (`smoothCloth`) takes out the zigzag the lattice leaves.
//
// Everything here is pure arithmetic on typed arrays, so a bake stays
// deterministic: the same drape gives the same bytes.

/** Union-find over particle indices. */
function groups({ count, pairs }) {
  const parent = new Int32Array(count)

  for (let i = 0; i < count; i += 1) {
    parent[i] = i
  }

  const find = (i) => {
    let root = i

    while (parent[root] !== root) {
      root = parent[root]
    }

    while (parent[i] !== root) {
      const next = parent[i]
      parent[i] = root
      i = next
    }

    return root
  }

  for (let k = 0; k < pairs.length; k += 2) {
    const a = find(pairs[k])
    const b = find(pairs[k + 1])

    if (a !== b) {
      parent[Math.max(a, b)] = Math.min(a, b)
    }
  }

  const members = new Map()

  for (let i = 0; i < count; i += 1) {
    const root = find(i)

    if (root !== i || members.has(root)) {
      const list = members.get(root) ?? [root]

      if (root !== i) {
        list.push(i)
      }

      members.set(root, list)
    }
  }

  return { find, members: [...members.values()].filter((list) => list.length > 1) }
}

/** Seam groups: the particles each seam point joins (two, or more where seams meet). */
export function seamGroups({ count, stitches }) {
  return groups({ count, pairs: stitches }).members
}

/** Moves every stitched group to its centroid, so seams are closed. */
export function closeSeams({ positions, stitches }) {
  const out = Float64Array.from(positions)
  let widest = 0

  for (const group of seamGroups({ count: positions.length / 3, stitches })) {
    let cx = 0
    let cy = 0
    let cz = 0

    for (const i of group) {
      cx += positions[i * 3]
      cy += positions[i * 3 + 1]
      cz += positions[i * 3 + 2]
    }

    cx /= group.length
    cy /= group.length
    cz /= group.length

    for (const i of group) {
      widest = Math.max(widest, Math.hypot(positions[i * 3] - cx, positions[i * 3 + 1] - cy, positions[i * 3 + 2] - cz))
      out[i * 3] = cx
      out[i * 3 + 1] = cy
      out[i * 3 + 2] = cz
    }
  }

  return { positions: out, widestGap: widest * 2 }
}

function triangleNormal(positions, a, b, c) {
  const ux = positions[b * 3] - positions[a * 3]
  const uy = positions[b * 3 + 1] - positions[a * 3 + 1]
  const uz = positions[b * 3 + 2] - positions[a * 3 + 2]
  const vx = positions[c * 3] - positions[a * 3]
  const vy = positions[c * 3 + 1] - positions[a * 3 + 1]
  const vz = positions[c * 3 + 2] - positions[a * 3 + 2]
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
}

/**
 * Winds each piece's triangles so they face away from the body's axis
 * (x = 0, z = 0). Measured as the flux of the horizontal position through
 * the piece, which is positive for a surface facing out whether it is a
 * panel in front of the body or a sleeve round an arm.
 */
export function orientOutward({ positions, indices, pieceOf }) {
  const out = Uint32Array.from(indices)
  const flux = new Map()

  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]]
    const [nx, , nz] = triangleNormal(positions, a, b, c)
    const x = (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3
    const z = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3
    flux.set(pieceOf[a], (flux.get(pieceOf[a]) ?? 0) + x * nx + z * nz)
  }

  const flipped = [...flux].filter(([, value]) => value < 0).map(([piece]) => piece)

  for (let t = 0; t < out.length; t += 3) {
    if (flipped.includes(pieceOf[out[t]])) {
      const b = out[t + 1]
      out[t + 1] = out[t + 2]
      out[t + 2] = b
    }
  }

  return { indices: out, flipped }
}

/** Vertices at the same point (a closed seam's two sides), as groups of two or more. */
export function coincident({ positions }) {
  const byPoint = new Map()

  for (let i = 0; i < positions.length / 3; i += 1) {
    const key = `${Math.round(positions[i * 3] * 1e6)},${Math.round(positions[i * 3 + 1] * 1e6)},${Math.round(positions[i * 3 + 2] * 1e6)}`
    const list = byPoint.get(key)

    if (list) {
      list.push(i)
    } else {
      byPoint.set(key, [i])
    }
  }

  return [...byPoint.values()].filter((list) => list.length > 1)
}

/** Area-weighted vertex normals, shared across each closed seam so it shades as one surface. */
export function clothNormals({ positions, indices }) {
  const sum = new Float64Array(positions.length)

  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]]
    const n = triangleNormal(positions, a, b, c)

    for (const v of [a, b, c]) {
      sum[v * 3] += n[0]
      sum[v * 3 + 1] += n[1]
      sum[v * 3 + 2] += n[2]
    }
  }

  for (const group of coincident({ positions })) {
    const total = [0, 0, 0]

    for (const i of group) {
      total[0] += sum[i * 3]
      total[1] += sum[i * 3 + 1]
      total[2] += sum[i * 3 + 2]
    }

    for (const i of group) {
      sum[i * 3] = total[0]
      sum[i * 3 + 1] = total[1]
      sum[i * 3 + 2] = total[2]
    }
  }

  const normals = new Float32Array(positions.length)

  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(sum[i], sum[i + 1], sum[i + 2]) || 1
    normals[i] = sum[i] / length
    normals[i + 1] = sum[i + 1] / length
    normals[i + 2] = sum[i + 2] / length
  }

  return normals
}

/** Each piece's triangles, bucketed on a grid over its flat pattern, for point lookups. */
function flatIndex({ flat, indices, pieceOf, cell = 40 }) {
  const byPiece = new Map()

  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t], indices[t + 1], indices[t + 2]]
    const piece = pieceOf[tri[0]]
    const xs = tri.map((v) => flat[v * 2])
    const ys = tri.map((v) => flat[v * 2 + 1])
    const entry = byPiece.get(piece) ?? new Map()

    for (let gx = Math.floor(Math.min(...xs) / cell); gx <= Math.floor(Math.max(...xs) / cell); gx += 1) {
      for (let gy = Math.floor(Math.min(...ys) / cell); gy <= Math.floor(Math.max(...ys) / cell); gy += 1) {
        const key = `${gx},${gy}`
        const list = entry.get(key) ?? []
        list.push(tri)
        entry.set(key, list)
      }
    }

    byPiece.set(piece, entry)
  }

  /** The triangle of `piece` holding flat point (x, y), with barycentric weights; the nearest one if none does. */
  return ({ piece, x, y }) => {
    const entry = byPiece.get(piece)

    if (!entry) {
      return null
    }

    let best = null
    let bestScore = -Infinity

    for (let ring = 0; ring <= 2 && bestScore < -1e-9; ring += 1) {
      const gx = Math.floor(x / cell)
      const gy = Math.floor(y / cell)

      for (let dx = -ring; dx <= ring; dx += 1) {
        for (let dy = -ring; dy <= ring; dy += 1) {
          for (const tri of entry.get(`${gx + dx},${gy + dy}`) ?? []) {
            const [a, b, c] = tri
            const ax = flat[a * 2]
            const ay = flat[a * 2 + 1]
            const v0x = flat[b * 2] - ax
            const v0y = flat[b * 2 + 1] - ay
            const v1x = flat[c * 2] - ax
            const v1y = flat[c * 2 + 1] - ay
            const v2x = x - ax
            const v2y = y - ay
            const den = v0x * v1y - v1x * v0y

            if (Math.abs(den) < 1e-12) {
              continue
            }

            const wb = (v2x * v1y - v1x * v2y) / den
            const wc = (v0x * v2y - v2x * v0y) / den
            const wa = 1 - wb - wc
            const score = Math.min(wa, wb, wc)

            if (score > bestScore) {
              bestScore = score
              best = { tri, weights: [wa, wb, wc] }
            }
          }
        }
      }
    }

    if (!best) {
      return null
    }

    // Outside every triangle (a point just past an edge): clamp onto the nearest one.
    const clamped = best.weights.map((w) => Math.max(0, w))
    const total = clamped[0] + clamped[1] + clamped[2]
    return { tri: best.tri, weights: clamped.map((w) => w / total) }
  }
}

/** Least-squares affine map from points `from` to points `to` (both [x, y] lists): [a, b, c, d, e, f] for (a x + b y + c, d x + e y + f). */
function fitAffine(from, to) {
  // Normal equations for each output coordinate against (x, y, 1).
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  const rx = [0, 0, 0]
  const ry = [0, 0, 0]

  from.forEach(([x, y], k) => {
    const row = [x, y, 1]

    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        m[i * 3 + j] += row[i] * row[j]
      }

      rx[i] += row[i] * to[k][0]
      ry[i] += row[i] * to[k][1]
    }
  })

  const det =
    m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6])

  if (Math.abs(det) < 1e-9) {
    return null
  }

  const solve = (r) => {
    const replaced = (col) => m.map((value, index) => (index % 3 === col ? r[Math.floor(index / 3)] : value))
    const d = (a) => a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6])
    return [d(replaced(0)) / det, d(replaced(1)) / det, d(replaced(2)) / det]
  }

  return [...solve(rx), ...solve(ry)]
}

/**
 * Each piece's mirror image, found from where the recipe first places the
 * pieces (`start`, before the drape): the piece that lies where this one
 * would, reflected across the body's centre line (x → −x), and the map
 * from a point on this piece's flat pattern to the matching point on that
 * one's. A front or back is its own mirror (the map flips it about its
 * centre line); a sleeve's is the other sleeve. Placement is a plane or a
 * cylinder, both affine in the flat pattern, so the map is fitted as an
 * affine one, on the pieces' inner points. A piece with no mirror within
 * `tolerance` is left out.
 */
export function mirrorPartners({ start, flat, pieceOf, indices, tolerance = 0.006, sample = 5 }) {
  const byPiece = new Map()
  // Edge points are left out of the fit: where a sleeve closes round the arm its two edges meet, so their mirror is ambiguous.
  const { boundary } = meshEdges({ count: pieceOf.length, indices })

  for (let i = 0; i < pieceOf.length; i += 1) {
    if (boundary[i].length > 0) {
      continue
    }

    const list = byPiece.get(pieceOf[i]) ?? []
    list.push(i)
    byPiece.set(pieceOf[i], list)
  }

  const centroid = (list) => {
    const c = [0, 0, 0]

    for (const i of list) {
      c[0] += start[i * 3] / list.length
      c[1] += start[i * 3 + 1] / list.length
      c[2] += start[i * 3 + 2] / list.length
    }

    return c
  }

  // Triangles round each point, to place a mirrored point inside one exactly rather than at the nearest lattice point.
  const around = Array.from({ length: pieceOf.length }, () => [])

  for (let t = 0; t < indices.length; t += 3) {
    for (let k = 0; k < 3; k += 1) {
      around[indices[t + k]].push(t)
    }
  }

  /** The flat point of the start mesh at 3D point `p`, from a triangle round vertex `near`. */
  const flatAt = (p, near) => {
    let best = null
    let bestScore = -Infinity

    for (const t of around[near]) {
      const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]]
      const e1 = [0, 1, 2].map((axis) => start[b * 3 + axis] - start[a * 3 + axis])
      const e2 = [0, 1, 2].map((axis) => start[c * 3 + axis] - start[a * 3 + axis])
      const d = [0, 1, 2].map((axis) => p[axis] - start[a * 3 + axis])
      const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
      const [d11, d12, d22, dp1, dp2] = [dot(e1, e1), dot(e1, e2), dot(e2, e2), dot(d, e1), dot(d, e2)]
      const den = d11 * d22 - d12 * d12

      if (Math.abs(den) < 1e-18) {
        continue
      }

      const wb = (d22 * dp1 - d12 * dp2) / den
      const wc = (d11 * dp2 - d12 * dp1) / den
      const score = Math.min(1 - wb - wc, wb, wc)

      if (score > bestScore) {
        bestScore = score
        best = [a, b, c, 1 - wb - wc, wb, wc]
      }
    }

    if (!best) {
      return [flat[near * 2], flat[near * 2 + 1]]
    }

    const [a, b, c, wa, wb, wc] = best
    return [wa * flat[a * 2] + wb * flat[b * 2] + wc * flat[c * 2], wa * flat[a * 2 + 1] + wb * flat[b * 2 + 1] + wc * flat[c * 2 + 1]]
  }

  const partners = new Map()

  for (const [piece, list] of byPiece) {
    const [cx, cy, cz] = centroid(list)
    let other = null
    let nearest = Infinity

    for (const [candidate, candidates] of byPiece) {
      const [ox, oy, oz] = centroid(candidates)
      const distance = Math.hypot(ox + cx, oy - cy, oz - cz)

      if (distance < nearest) {
        nearest = distance
        other = candidate
      }
    }

    const targets = byPiece.get(other)
    const from = []
    const to = []
    let worst = 0

    for (let k = 0; k < list.length; k += sample) {
      const i = list[k]
      let best = -1
      let bestDistance = Infinity

      for (const j of targets) {
        const distance = Math.hypot(start[j * 3] + start[i * 3], start[j * 3 + 1] - start[i * 3 + 1], start[j * 3 + 2] - start[i * 3 + 2])

        if (distance < bestDistance) {
          bestDistance = distance
          best = j
        }
      }

      worst = Math.max(worst, bestDistance)
      from.push([flat[i * 2], flat[i * 2 + 1]])
      to.push(flatAt([-start[i * 3], start[i * 3 + 1], start[i * 3 + 2]], best))
    }

    if (worst >= tolerance * 4) {
      continue
    }

    // A sleeve is wrapped round a cylinder, so near its seam the nearest
    // mirrored point can be across the seam: fit, drop the points far off
    // the fit, and fit again on the rest.
    const off = (map, k) => Math.hypot(map[0] * from[k][0] + map[1] * from[k][1] + map[2] - to[k][0], map[3] * from[k][0] + map[4] * from[k][1] + map[5] - to[k][1])
    let map = fitAffine(from, to)
    let kept = from.map((_, k) => k)

    for (let round = 0; round < 2 && map; round += 1) {
      kept = kept.filter((k) => off(map, k) < tolerance * 1000)
      map = kept.length >= 6 ? fitAffine(kept.map((k) => from[k]), kept.map((k) => to[k])) : null
    }

    // Most points must fit (a sleeve loses the ones along its seam), each within half a spacing or so of its match.
    if (map && kept.length >= 0.75 * from.length) {
      partners.set(piece, { piece: other, map })
    }
  }

  return partners
}

/**
 * Averages each particle with the mirror image (x → −x) of the cloth at its
 * mirrored point on the pattern. The body and recipes are symmetric, so the
 * drape should be; this takes out the lean a fixed solve order leaves.
 */
export function symmetrize({ positions, flat, indices, pieceOf, partners }) {
  const locate = flatIndex({ flat, indices, pieceOf })
  const out = Float64Array.from(positions)
  let moved = 0

  for (let i = 0; i < positions.length / 3; i += 1) {
    const partner = partners.get(pieceOf[i])

    if (!partner) {
      continue
    }

    const [a, b, c, d, e, f] = partner.map
    const fx = flat[i * 2]
    const fy = flat[i * 2 + 1]
    const hit = locate({ piece: partner.piece, x: a * fx + b * fy + c, y: d * fx + e * fy + f })

    if (!hit) {
      continue
    }

    const mirror = [0, 0, 0]

    hit.tri.forEach((v, k) => {
      mirror[0] += hit.weights[k] * positions[v * 3]
      mirror[1] += hit.weights[k] * positions[v * 3 + 1]
      mirror[2] += hit.weights[k] * positions[v * 3 + 2]
    })

    const x = (positions[i * 3] - mirror[0]) / 2
    const y = (positions[i * 3 + 1] + mirror[1]) / 2
    const z = (positions[i * 3 + 2] + mirror[2]) / 2
    moved = Math.max(moved, Math.hypot(x - positions[i * 3], y - positions[i * 3 + 1], z - positions[i * 3 + 2]))
    out[i * 3] = x
    out[i * 3 + 1] = y
    out[i * 3 + 2] = z
  }

  return { positions: out, moved }
}

/** Each vertex's neighbours along the mesh's edges, and which edges are on its boundary (one triangle). */
export function meshEdges({ count, indices }) {
  const edgeCount = new Map()

  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e += 1) {
      const a = indices[t + e]
      const b = indices[t + ((e + 1) % 3)]
      const key = a < b ? a * count + b : b * count + a
      edgeCount.set(key, (edgeCount.get(key) ?? 0) + 1)
    }
  }

  const neighbours = Array.from({ length: count }, () => [])
  const boundary = Array.from({ length: count }, () => [])

  for (const [key, uses] of edgeCount) {
    const a = Math.floor(key / count)
    const b = key % count
    neighbours[a].push(b)
    neighbours[b].push(a)

    if (uses === 1) {
      boundary[a].push(b)
      boundary[b].push(a)
    }
  }

  return { neighbours, boundary }
}

/**
 * Smooths the free edges (hems, armholes, necklines) along their own line:
 * each free-edge particle moves toward the middle of its two neighbours on
 * the edge. Seams (stitched particles) and corners stay put, so the outline
 * keeps its shape and the seams stay closed.
 */
export function smoothFreeEdges({ positions, indices, stitches, iterations = 6, weight = 0.5 }) {
  const count = positions.length / 3
  const { boundary } = meshEdges({ count, indices })
  const stitched = new Uint8Array(count)

  for (const i of stitches) {
    stitched[i] = 1
  }

  let current = Float64Array.from(positions)

  for (let pass = 0; pass < iterations; pass += 1) {
    const next = Float64Array.from(current)

    for (let i = 0; i < count; i += 1) {
      const along = boundary[i]

      if (stitched[i] || along.length !== 2 || along.some((j) => stitched[j] && boundary[j].length !== 2)) {
        continue
      }

      const [a, b] = along

      for (let axis = 0; axis < 3; axis += 1) {
        const mid = (current[a * 3 + axis] + current[b * 3 + axis]) / 2
        next[i * 3 + axis] = current[i * 3 + axis] + weight * (mid - current[i * 3 + axis])
      }
    }

    current = next
  }

  return current
}

/**
 * Taubin smoothing (a shrink step, then an inflate step) over the cloth's
 * inside: takes out the lattice's crinkle without shrinking the drape. Edge
 * and stitched particles stay put, so outlines and seams are kept.
 */
export function smoothCloth({ positions, indices, stitches, iterations = 4, lambda = 0.45, mu = -0.47 }) {
  const count = positions.length / 3
  const { neighbours, boundary } = meshEdges({ count, indices })
  const fixed = new Uint8Array(count)

  for (const i of stitches) {
    fixed[i] = 1
  }

  for (let i = 0; i < count; i += 1) {
    if (boundary[i].length > 0) {
      fixed[i] = 1
    }
  }

  let current = Float64Array.from(positions)

  const step = (factor) => {
    const next = Float64Array.from(current)

    for (let i = 0; i < count; i += 1) {
      if (fixed[i] || neighbours[i].length === 0) {
        continue
      }

      for (let axis = 0; axis < 3; axis += 1) {
        let mean = 0

        for (const j of neighbours[i]) {
          mean += current[j * 3 + axis]
        }

        mean /= neighbours[i].length
        next[i * 3 + axis] = current[i * 3 + axis] + factor * (mean - current[i * 3 + axis])
      }
    }

    current = next
  }

  for (let pass = 0; pass < iterations; pass += 1) {
    step(lambda)
    step(mu)
  }

  return current
}

/**
 * Bend links across each seam. A piece's own bend links stop at its edge,
 * so a seam drapes as a free hinge: the skirt's side seams folded in on
 * themselves in a sharp crease from hip to hem. A pressed seam is no softer
 * than the cloth round it, so each stitched pair gets a link between the
 * nearest point straight in from the seam on each side, at the length the
 * two would have laid flat, with the softer piece's bend compliance.
 */
export function seamBendLinks({ flat, triangles, stitches, pieceOf, bendOf }) {
  const count = pieceOf.length
  const { neighbours, boundary } = meshEdges({ count, indices: triangles })
  const links = []
  const rest = []
  const compliance = []

  /** The neighbour of seam point `i` straight in from its edge, and how far in it lies, on the flat pattern. */
  const inward = (i) => {
    const along = boundary[i]

    if (along.length !== 2) {
      return null
    }

    const tx = flat[along[1] * 2] - flat[along[0] * 2]
    const ty = flat[along[1] * 2 + 1] - flat[along[0] * 2 + 1]
    const tl = Math.hypot(tx, ty) || 1
    let best = null
    let bestScore = 0

    for (const j of neighbours[i]) {
      if (boundary[j].length > 0) {
        continue
      }

      const dx = flat[j * 2] - flat[i * 2]
      const dy = flat[j * 2 + 1] - flat[i * 2 + 1]
      const length = Math.hypot(dx, dy)
      // How square to the edge the step in is.
      const score = Math.abs(dx * ty - dy * tx) / tl / (length || 1)

      if (score > bestScore) {
        bestScore = score
        best = { j, depth: length / 1000 }
      }
    }

    return bestScore > 0.7 ? best : null
  }

  for (let k = 0; k < stitches.length; k += 2) {
    const a = inward(stitches[k])
    const b = inward(stitches[k + 1])

    if (!a || !b) {
      continue
    }

    links.push(a.j, b.j)
    rest.push(a.depth + b.depth)
    compliance.push(Math.max(bendOf(pieceOf[a.j]), bendOf(pieceOf[b.j])))
  }

  return { links, rest, compliance }
}

/**
 * The height to level a hem at: the free edge along the bottom of the body
 * pieces (`pieces`), taken at the height most of it hangs at. A flared
 * skirt cut with a straight hem hangs lower at its side seams, where the
 * cut is longest (the dress's side points, 5 cm below the rest); a
 * dressmaker levels it by marking one height all round and trimming to it.
 * Null when there is no hem to level (or it already hangs level).
 */
export function hemLevel({ positions, indices, stitches, pieceOf, pieces, band = 0.08, quantile = 0.8, minDip = 0.006 }) {
  const count = positions.length / 3
  const { boundary } = meshEdges({ count, indices })
  const stitched = new Uint8Array(count)

  for (const i of stitches) {
    stitched[i] = 1
  }

  let low = Infinity
  let high = -Infinity

  for (let i = 0; i < count; i += 1) {
    low = Math.min(low, positions[i * 3 + 1])
    high = Math.max(high, positions[i * 3 + 1])
  }

  const heights = []

  for (let i = 0; i < count; i += 1) {
    const y = positions[i * 3 + 1]

    if (pieces.has(pieceOf[i]) && boundary[i].length > 0 && !stitched[i] && y < low + band * (high - low)) {
      heights.push(y)
    }
  }

  if (heights.length < 8) {
    return null
  }

  heights.sort((a, b) => a - b)
  const level = heights[Math.floor(quantile * (heights.length - 1))]
  return level - heights[0] > minDip ? level : null
}

/**
 * Trims the cloth below `height`: triangles wholly below go, triangles
 * across it are cut along it, with new points where their edges cross (one
 * per edge, so neighbours share it and the cloth stays in one piece; the
 * same on both sides of a closed seam, so the seam stays closed). Each new
 * point takes its flat-pattern place by the same proportion, so its print
 * UVs follow.
 */
export function trimBelow({ positions, flat, indices, pieceOf, height }) {
  const outPositions = Array.from(positions)
  const outFlat = Array.from(flat)
  const outPiece = Array.from(pieceOf)
  const cut = new Map()
  const triangles = []
  const above = (i) => positions[i * 3 + 1] >= height

  const crossing = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`
    const hit = cut.get(key)

    if (hit !== undefined) {
      return hit
    }

    // Ordered by position, so a seam's two sides (the same points, other indices) cut at exactly the same place.
    const [p, q] = [a, b].sort((i, j) => positions[i * 3] - positions[j * 3] || positions[i * 3 + 1] - positions[j * 3 + 1] || positions[i * 3 + 2] - positions[j * 3 + 2] || i - j)
    const t = (height - positions[p * 3 + 1]) / (positions[q * 3 + 1] - positions[p * 3 + 1])
    const index = outPiece.length

    for (let axis = 0; axis < 3; axis += 1) {
      outPositions.push(axis === 1 ? height : positions[p * 3 + axis] + t * (positions[q * 3 + axis] - positions[p * 3 + axis]))
    }

    outFlat.push(flat[p * 2] + t * (flat[q * 2] - flat[p * 2]), flat[p * 2 + 1] + t * (flat[q * 2 + 1] - flat[p * 2 + 1]))
    outPiece.push(pieceOf[a])
    cut.set(key, index)
    return index
  }

  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t], indices[t + 1], indices[t + 2]]
    const up = tri.map(above)

    if (up.every(Boolean)) {
      triangles.push(...tri)
      continue
    }

    if (!up.some(Boolean)) {
      continue
    }

    // Sutherland–Hodgman against y ≥ height, keeping the winding.
    const polygon = []

    for (let k = 0; k < 3; k += 1) {
      const a = tri[k]
      const b = tri[(k + 1) % 3]

      if (up[k]) {
        polygon.push(a)
      }

      if (up[k] !== up[(k + 1) % 3]) {
        polygon.push(crossing(a, b))
      }
    }

    for (let k = 1; k + 1 < polygon.length; k += 1) {
      triangles.push(polygon[0], polygon[k], polygon[k + 1])
    }
  }

  // Drop the points nothing uses any more, keeping the order of the rest.
  const used = new Uint8Array(outPiece.length)

  for (const i of triangles) {
    used[i] = 1
  }

  const remap = new Int32Array(outPiece.length).fill(-1)
  let next = 0

  for (let i = 0; i < outPiece.length; i += 1) {
    if (used[i]) {
      remap[i] = next
      next += 1
    }
  }

  const keptPositions = new Float64Array(next * 3)
  const keptFlat = new Float64Array(next * 2)
  const keptPiece = new Uint16Array(next)

  for (let i = 0; i < outPiece.length; i += 1) {
    const to = remap[i]

    if (to < 0) {
      continue
    }

    keptPositions.set(outPositions.slice(i * 3, i * 3 + 3), to * 3)
    keptFlat.set(outFlat.slice(i * 2, i * 2 + 2), to * 2)
    keptPiece[to] = outPiece[i]
  }

  return { positions: keptPositions, flat: keptFlat, pieceOf: keptPiece, indices: Uint32Array.from(triangles, (i) => remap[i]), remap }
}

/** Plane-placed pieces that go round the body, and which way each faces (+1 front, −1 back). */
export const WRAP_ANCHORS = { front: 1, back: -1, 'hip-front': 1, 'hip-back': -1 }

/**
 * Starts the drape with the body pieces already round the body. A recipe
 * places a front and a back as flat sheets in front of and behind the body,
 * and the solve sews them together at the sides: on a narrow body the side
 * seams never came round, so the vest and dress hung as two flat sheets
 * joined by a fin (the "flat sheet" vest, the dress's pointed side flaps).
 * Here each row of a piece is bent onto a half circle whose half
 * circumference is the row's width, so a front and a back of the same width
 * meet at the side seam before the solve starts, as a tube of the
 * garment's own girth. Heights are kept; pieces placed otherwise (sleeves)
 * are left as they are.
 */
export function wrapAroundBody({ positions, pieceOf, facing, rowMm = 12 }) {
  const out = Float64Array.from(positions)
  const rows = new Map()

  for (let i = 0; i < pieceOf.length; i += 1) {
    if (!facing.has(pieceOf[i])) {
      continue
    }

    const key = `${pieceOf[i]}:${Math.round((positions[i * 3 + 1] * 1000) / rowMm)}`
    rows.set(key, Math.max(rows.get(key) ?? 0, Math.abs(positions[i * 3])))
  }

  for (let i = 0; i < pieceOf.length; i += 1) {
    const sign = facing.get(pieceOf[i])

    if (!sign) {
      continue
    }

    const row = Math.round((positions[i * 3 + 1] * 1000) / rowMm)
    // The widest of this row and its neighbours, so a ragged lattice edge doesn't change the radius.
    const half = Math.max(...[-1, 0, 1].map((d) => rows.get(`${pieceOf[i]}:${row + d}`) ?? 0))
    const radius = (2 * half) / Math.PI

    if (radius <= 0) {
      continue
    }

    const angle = positions[i * 3] / radius
    out[i * 3] = radius * Math.sin(angle)
    out[i * 3 + 2] = sign * radius * Math.cos(angle)
  }

  return out
}

/**
 * The bake body's waist, where a dress form has one (metres, the
 * mannequin's frame). The chest stays as deep as the avatar's down to
 * `chestTo`, then narrows like a torso, not a ball, to the waist: an
 * upright ellipsoid (`taper`, half as tall again as it is round) in place
 * of the torso capsule's round end. The waist itself is a short upright
 * capsule about 71 cm round, from `from` to `to`: where the dress's 70 cm
 * waist seam hangs, a hair larger, so it sits snug. The hips' deep part ends at
 * `hipsTo`, so they flare out below the waist instead of from it.
 */
export const BAKE_WAIST = {
  chestTo: 1.2,
  taper: { y: 1.2, stretch: 1.6 },
  waist: { from: 0.93, to: 1.1, r: 0.15, s: [0.9, 1, 0.58] },
  hipsTo: 0.86,
}

/**
 * The mannequin's colliders as the studio's live drape has them, but as
 * deep as the avatar, with a waist. The live drape's torso and hips are
 * about 12 cm deep, front to back, where the avatar's are about 20 cm:
 * draped on them a garment came out a flat sheet, and the avatar's back
 * stood through it.
 *
 * Deepening the live torso and hips capsules alone (6 Dec) deepened their
 * round ends too, and those ends are the waist: the body measured about
 * 86 cm round where the dress's waist seam sits (0.98 m), against the
 * seam's 70 cm and the avatar's 80 cm. The seam was held 25% stretched,
 * rode down onto the hips' slope, and the bodice above it was pulled
 * round the torso's ball-shaped end: it swelled like a belly over the
 * waistband (beta, 7 Dec). With `BAKE_WAIST` the body tapers from the
 * chest to a 71 cm waist at the seam's height and flares to the hips
 * below it, as a dress form does.
 */
/**
 * Trousers' form (15 Dec): the hips as the live drape's round body has them
 * (`ROUND_SEAT`, src/lib/cloth/colliders.ts, kept in step by hand), ending
 * where the legs part, and thighs with a thigh's girth. On the dress
 * form's hips, which hang a 22 cm ball between the thighs, the trousers
 * were pulled round it into a bulge under the waistband; on bare 11 cm
 * legs they hung as tubes as flat from the side as the shallow form's.
 *
 * `width`: the seat's width against the house hips' (`hipX`), narrower and
 * as deep, so the seat is about as wide as the thighs under it rather than
 * standing out over them (the styled figures' seats measure 17–21 cm either
 * side of the middle and 19–22 cm deep, in the garment's frame). `thighs`:
 * short capsules round each leg from the crotch to the knee, each a
 * millimetre thinner and shallower than the one above, so the leg tapers
 * from the thigh (deeper than wide, as a thigh is) into the house leg
 * (5.6 cm) with no step: three capsules a centimetre apart in radius showed
 * as rings down the leg.
 */
export const BAKE_SEAT = {
  from: 0.84,
  to: 0.905,
  stretch: 0.85,
  width: 1.02,
  // Capsules have one radius, so the taper is a run of short ones, each 1 mm thinner than the last.
  thighs: Array.from({ length: 19 }, (_, k) => ({ from: 0.82 - k * 0.02, to: 0.84 - k * 0.02, r: 0.079 - k * 0.0012, depth: 1.1 - k * 0.006 })),
}

export function bakeColliders({ colliders, legs = false }) {
  const depth = { torso: 0.6, hips: 0.74 }
  const out = []

  for (const capsule of colliders) {
    if (capsule.name === 'torso') {
      const [x, , z] = capsule.a
      out.push(
        { ...capsule, a: [x, Math.max(capsule.a[1], BAKE_WAIST.chestTo), z], s: [capsule.s[0], capsule.s[1], depth.torso] },
        { name: 'taper', a: [x, BAKE_WAIST.taper.y, z], b: [x, BAKE_WAIST.taper.y, z], r: capsule.r, s: [capsule.s[0], BAKE_WAIST.taper.stretch, depth.torso] },
        { name: 'waist', a: [x, BAKE_WAIST.waist.from, z], b: [x, BAKE_WAIST.waist.to, z], r: BAKE_WAIST.waist.r, s: BAKE_WAIST.waist.s },
      )
      continue
    }

    if (capsule.name === 'hips' && legs) {
      const [x, , z] = capsule.a
      out.push({ ...capsule, a: [x, BAKE_SEAT.from, z], b: [x, BAKE_SEAT.to, z], s: [BAKE_SEAT.width, BAKE_SEAT.stretch, depth.hips] })
      continue
    }

    if (capsule.name === 'hips') {
      out.push({ ...capsule, b: [capsule.b[0], Math.min(capsule.b[1], BAKE_WAIST.hipsTo), capsule.b[2]], s: [capsule.s[0], capsule.s[1], depth.hips] })
      continue
    }

    if (capsule.name.startsWith('leg-') && legs) {
      const [x, , z] = capsule.a
      out.push(capsule, ...BAKE_SEAT.thighs.map((thigh, k) => ({ name: `${capsule.name.replace('leg-', 'thigh-')}-${k}`, a: [x, thigh.from, z], b: [x, thigh.to, z], r: thigh.r, s: [1, 1, thigh.depth] })))
      continue
    }

    if (capsule.name.startsWith('bust-')) {
      out.push({ ...capsule, a: [capsule.a[0], capsule.a[1], 0.06], b: [capsule.b[0], capsule.b[1], 0.06], s: [capsule.s[0], capsule.s[1], 0.75] })
      continue
    }

    out.push(capsule)
  }

  return out
}

// --- Rib and seam detail (the bomber, trucker and field jackets, 15 Dec) -----

/**
 * Splits every triangle of the named pieces into four, `levels` times
 * (midpoint split; positions, flat pattern points and pieces carried along).
 * A rib band's ridges are a few millimetres apart, finer than the 12 mm
 * drape. Only those pieces change; every other vertex keeps its index.
 */
export function subdividePieces({ positions, flat, indices, pieceOf, pieces, levels = 2 }) {
  let pos = Array.from(positions)
  let fl = Array.from(flat)
  let owner = Array.from(pieceOf)
  let tris = Array.from(indices)

  for (let level = 0; level < levels; level += 1) {
    const mid = new Map()
    const out = []
    const midpoint = (a, b) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`
      const hit = mid.get(key)
      if (hit !== undefined) return hit
      const index = owner.length
      for (let axis = 0; axis < 3; axis += 1) pos.push((pos[a * 3 + axis] + pos[b * 3 + axis]) / 2)
      fl.push((fl[a * 2] + fl[b * 2]) / 2, (fl[a * 2 + 1] + fl[b * 2 + 1]) / 2)
      owner.push(owner[a])
      mid.set(key, index)
      return index
    }

    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]]

      if (!pieces.has(owner[a])) {
        out.push(a, b, c)
        continue
      }

      const ab = midpoint(a, b)
      const bc = midpoint(b, c)
      const ca = midpoint(c, a)
      out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
    }

    tris = out
  }

  return { positions: pos, flat: fl, indices: tris, pieceOf: owner }
}

/**
 * Rib: the named pieces ridged across their length (flat x), `periodMm`
 * from ridge to ridge, pushed in and out along the cloth's normal by
 * `depthMm`. Their sewn edges (flat y at the top) keep their place, easing
 * in over the first `periodMm`, so the seam stays closed.
 */
export function ribRidges({ positions, flat, indices, pieceOf, pieces, periodMm = 9, depthMm = 0.9 }) {
  const normals = clothNormals({ positions, indices })
  const out = Float64Array.from(positions)
  const top = new Map()

  for (let i = 0; i < pieceOf.length; i += 1) {
    if (pieces.has(pieceOf[i])) top.set(pieceOf[i], Math.max(top.get(pieceOf[i]) ?? -Infinity, flat[i * 2 + 1]))
  }

  for (let i = 0; i < pieceOf.length; i += 1) {
    if (!pieces.has(pieceOf[i])) continue
    const ease = Math.min(1, Math.max(0, (top.get(pieceOf[i]) - flat[i * 2 + 1]) / periodMm))
    const bump = (Math.cos((2 * Math.PI * flat[i * 2]) / periodMm) * depthMm * ease) / 1000
    for (let axis = 0; axis < 3; axis += 1) out[i * 3 + axis] += normals[i * 3 + axis] * bump
  }

  return out
}

/**
 * Normals shared across every closed seam (`clothNormals`) but those in
 * `creases` (pairs of piece indices, as "a|b"), where each side keeps its
 * own and the seam line is sunk `depthMm` into the cloth: it shades as a
 * sewn seam (a yoke, a band, a panel seam) instead of one smooth surface.
 */
export function creasedNormals({ positions, indices, pieceOf, creases, onSeam = new Set(), depthMm = 1.2 }) {
  const creased = (a, b) => a !== b && (creases.has(`${a}|${b}`) || creases.has(`${b}|${a}`))
  const shared = clothNormals({ positions, indices })
  const sunk = Float64Array.from(positions)
  const groups = coincident({ positions })
  const sink = new Set(onSeam)

  for (const group of groups) {
    if (group.some((i) => group.some((j) => creased(pieceOf[i], pieceOf[j])))) group.forEach((i) => sink.add(i))
  }

  // Each seam point sinks along the cloth's shared normal there: the same for a closed seam's two sides.
  for (const i of sink) {
    for (let axis = 0; axis < 3; axis += 1) sunk[i * 3 + axis] -= (shared[i * 3 + axis] * depthMm) / 1000
  }

  // Area-weighted normals, shared only between sides that aren't creased.
  const sum = new Float64Array(sunk.length)
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]]
    const n = triangleNormal(sunk, a, b, c)
    for (const v of [a, b, c]) {
      sum[v * 3] += n[0]
      sum[v * 3 + 1] += n[1]
      sum[v * 3 + 2] += n[2]
    }
  }

  const total = Float64Array.from(sum)
  for (const group of groups) {
    for (const i of group) {
      for (const j of group) {
        if (i === j || creased(pieceOf[i], pieceOf[j])) continue
        total[i * 3] += sum[j * 3]
        total[i * 3 + 1] += sum[j * 3 + 1]
        total[i * 3 + 2] += sum[j * 3 + 2]
      }
    }
  }

  const normals = new Float32Array(sunk.length)
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(total[i], total[i + 1], total[i + 2]) || 1
    normals[i] = total[i] / length
    normals[i + 1] = total[i + 1] / length
    normals[i + 2] = total[i + 2] / length
  }

  return { positions: Float32Array.from(sunk), normals }
}

/** Each piece's free edges (one triangle), as [a, b] in the triangle's own order. */
function freeEdges({ indices, pieceOf }) {
  const count = new Map()
  const order = new Map()

  for (let t = 0; t < indices.length; t += 3) {
    for (let k = 0; k < 3; k += 1) {
      const a = indices[t + k]
      const b = indices[t + ((k + 1) % 3)]
      const key = a < b ? `${a},${b}` : `${b},${a}`
      count.set(key, (count.get(key) ?? 0) + 1)
      order.set(key, [a, b])
    }
  }

  const byPiece = new Map()

  for (const [key, n] of count) {
    if (n !== 1) continue
    const edge = order.get(key)
    const piece = pieceOf[edge[0]]
    if (!byPiece.has(piece)) byPiece.set(piece, [])
    byPiece.get(piece).push(edge)
  }

  return byPiece
}

/**
 * Closes the hairline cracks along a seam whose two sides were cut at
 * different spacings (a gathered hem into a rib band, the band split finer
 * for its ridges): each free edge of one side is fanned to the other
 * side's free-edge points that lie along it, so the sliver between the
 * two is cloth. Returns the triangles added and every vertex on the seam.
 */
export function zipSeams({ positions, indices, pieceOf, pairs, toleranceMm = 3 }) {
  const free = freeEdges({ indices, pieceOf })
  const tolerance = toleranceMm / 1000
  const added = []
  const onSeam = new Set()
  const at = (i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]

  for (const [p, q] of pairs) {
    for (const [mine, theirs] of [
      [p, q],
      [q, p],
    ]) {
      const edges = free.get(mine) ?? []
      const others = [...new Set((free.get(theirs) ?? []).flat())]

      for (const [a, b] of edges) {
        const [pa, pb] = [at(a), at(b)]
        const d = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]]
        const length2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2
        if (length2 < 1e-12) continue
        const between = []

        for (const w of others) {
          const pw = at(w)
          const t = ((pw[0] - pa[0]) * d[0] + (pw[1] - pa[1]) * d[1] + (pw[2] - pa[2]) * d[2]) / length2
          const off = Math.hypot(pa[0] + d[0] * t - pw[0], pa[1] + d[1] * t - pw[1], pa[2] + d[2] * t - pw[2])
          const near = Math.hypot(pw[0] - pa[0], pw[1] - pa[1], pw[2] - pa[2]) < tolerance || Math.hypot(pw[0] - pb[0], pw[1] - pb[1], pw[2] - pb[2]) < tolerance
          if (off < tolerance && t > -0.02 && t < 1.02) {
            onSeam.add(a)
            onSeam.add(b)
            onSeam.add(w)
            if (!near && t > 0.001 && t < 0.999) between.push([t, w])
          }
        }

        between.sort((x, y) => x[0] - y[0])
        // Across the edge from the cloth, so wound the other way along it (b to a): it faces as the cloth beside it does.
        const fan = [a, ...between.map(([, w]) => w), b]

        for (let k = 1; k < fan.length - 1; k += 1) {
          added.push(a, fan[k], fan[k + 1])
        }
      }
    }
  }

  return { indices: [...indices, ...added], added: added.length / 3, onSeam }
}
