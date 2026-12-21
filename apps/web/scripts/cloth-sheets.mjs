// The two sheets of a thick cloth (hoodie @2): the Style3D models give their
// cloth thickness, so each piece is a closed shell of an outer and an inner
// sheet joined by a strip along its cut edge. `build-template.mjs` prints the
// outer one (`"outerSheet"`); `print-coverage.mjs` tells the lining from
// cloth left bare.
import { BufferAttribute, BufferGeometry, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** A triangle's area and unit normal, from its corners. */
function faceOf([a, b, c]) {
  const u = [0, 1, 2].map((k) => b[k] - a[k])
  const v = [0, 1, 2].map((k) => c[k] - a[k])
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const length = Math.hypot(...normal)
  return { area: length / 2, normal: normal.map((value) => value / (length || 1)) }
}

/**
 * The sheets of a primitive's pieces: by piece, then by sheet, its triangles
 * (`{ triangle, corners, mid, normal, area }`).
 *
 * Corners that share a place and a fabric UV are one sheet's: the two sheets
 * only share places along the cut edge, where their fabric UVs differ.
 */
export function sheetsOf({ name, primitive, world, pieces, keep = null }) {
  const indices = primitive.getIndices().getArray()
  const fabric = primitive.getAttribute('TEXCOORD_0')
  if (!fabric) throw new Error(`${name}: needs fabric UVs to tell its sheets apart`)
  const place = (vertex) => [0, 1, 2].map((k) => Math.round(world[vertex * 3 + k] * 1e5)).join(',')
  const cornersOf = (triangle) => [0, 1, 2].map((corner) => indices[triangle * 3 + corner])
  const parent = Int32Array.from({ length: world.length / 3 }, (_, index) => index)
  const find = (index) => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]]
      index = parent[index]
    }
    return index
  }
  const seen = new Map()
  for (let index = 0; index < parent.length; index += 1) {
    const key = `${place(index)},${fabric.getElement(index, []).map((value) => Math.round(value * 2000))}`
    if (seen.has(key)) parent[find(index)] = find(seen.get(key))
    else seen.set(key, index)
  }
  for (let at = 0; at < indices.length; at += 3) {
    parent[find(indices[at + 1])] = find(indices[at])
    parent[find(indices[at + 2])] = find(indices[at])
  }

  const byPiece = new Map()
  for (let triangle = 0; triangle < pieces.length; triangle += 1) {
    if (keep !== null && !keep(pieces[triangle])) continue
    const vertices = cornersOf(triangle)
    const corners = vertices.map((vertex) => [0, 1, 2].map((k) => world[vertex * 3 + k]))
    const { area, normal } = faceOf(corners)
    const mid = [0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3)
    const sheets = byPiece.get(pieces[triangle]) ?? new Map()
    const id = find(vertices[0])
    const sheet = sheets.get(id) ?? { triangles: [], area: 0 }
    sheet.triangles.push({ triangle, corners, mid, normal, area })
    sheet.area += area
    sheets.set(id, sheet)
    byPiece.set(pieces[triangle], sheets)
  }
  return new Map([...byPiece].map(([piece, sheets]) => [piece, [...sheets.values()]]))
}

/**
 * Which triangles are the cloth's outside: 1 for the outer sheet and the
 * strip along its cut edge, 0 for the inner sheet (or a piece `keep` drops).
 *
 * Pieces sewn together are one, with more sheets than two. A piece with one
 * sheet (its sides share their fabric UVs), or one that folds over itself, is
 * told by the way it faces instead (`facingOut`). Otherwise the outer sheet
 * faces out (`outward` at a point) over most of its area. The
 * strip may belong to either; on the inner sheet it is the triangles, from
 * the cut edge on, nearer the outer sheet than the cloth is thick. With
 * `turned`, the inner sheet's parts that turn over to face out (a lapel)
 * are outside too.
 */
export function outerSheets({ name, primitive, world, pieces, keep = null, outward, turned = false }) {
  const indices = primitive.getIndices().getArray()
  const place = (vertex) => [0, 1, 2].map((k) => Math.round(world[vertex * 3 + k] * 1e5)).join(',')
  const cornersOf = (triangle) => [0, 1, 2].map((corner) => indices[triangle * 3 + corner])
  const outside = new Uint8Array(pieces.length)
  for (const [piece, sheets] of sheetsOf({ name, primitive, world, pieces, keep })) {
    // One open sheet (a jacket back with no thickness): all outside, or all the lining.
    const share = (sheet) => sheet.triangles.reduce((sum, { mid, normal, area }) => sum + (dot(normal, outward(mid)) > 0 ? area : 0), 0) / sheet.area
    const ranked = sheets.map((sheet) => ({ ...sheet, out: share(sheet) })).sort((a, b) => b.out - a.out)
    const outers = ranked.filter(({ out }) => out >= 0.5)
    const inners = ranked.filter(({ out }) => out < 0.5)
    if (sheets.length === 1 && isOpen(sheets[0])) {
      if (outers.length) for (const { triangle } of sheets[0].triangles) outside[triangle] = 1
      continue
    }
    if (sheets.length === 2 && outers.length !== 1) {
      throw new Error(`${name}: can't tell the outer sheet (${ranked.map(({ out }) => `${(100 * out).toFixed(0)}%`).join(' and ')} of the two face out)`)
    }
    if (sheets.length !== 2 && (!outers.length || !inners.length || ranked.some(({ out }) => Math.abs(out - 0.5) < 0.15))) {
      // Its two sides share their fabric UVs, or it folds over itself (a collar on its stand): told apart by the way it faces, place by place.
      const facing = facingOut({ primitive, world, pieces, keep: (other) => other === piece, outward })
      for (const { triangle } of sheets.flatMap((sheet) => sheet.triangles)) outside[triangle] = facing[triangle]
      continue
    }
    // One of each, or several sewn together (a sleeve and its cuff).
    const [outer, inner] = [outers, inners].map((some) => ({ triangles: some.flatMap(({ triangles }) => triangles), area: some.reduce((sum, { area }) => sum + area, 0) }))
    for (const { triangle } of outer.triangles) outside[triangle] = 1

    const bvh = new MeshBVH(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(outer.triangles.flatMap(({ corners }) => corners.flat())), 3)))
    const at = new Vector3()
    const apart = inner.triangles.map(({ mid }) => bvh.closestPointToPoint(at.fromArray(mid)).distance)
    // The cloth's thickness: how far from the outer sheet half the inner one's area lies.
    const order = inner.triangles.map((_, index) => index).sort((a, b) => apart[a] - apart[b])
    let reached = 0
    const thickness = apart[order.find((index) => (reached += inner.triangles[index].area) >= inner.area / 2)]
    // Grown from where the sheets meet: a fold of the inner one may touch the outer elsewhere.
    const strip = new Set(outer.triangles.flatMap(({ triangle }) => cornersOf(triangle).map(place)))
    const waiting = new Set(order.filter((index) => apart[index] < thickness * 0.85))
    for (let grew = true; grew; ) {
      grew = false
      for (const index of waiting) {
        const places = cornersOf(inner.triangles[index].triangle).map(place)
        if (!places.some((corner) => strip.has(corner))) continue
        for (const corner of places) strip.add(corner)
        outside[inner.triangles[index].triangle] = 1
        waiting.delete(index)
        grew = true
      }
    }
    if (turned) {
      const facing = facingOut({ primitive, world, pieces, keep: (other) => other === piece, outward })
      const facings = inner.triangles.filter(({ triangle }) => facing[triangle] && !outside[triangle])
      for (const { triangle } of largeRegions({ faces: facings, places: ({ triangle }) => cornersOf(triangle).map(place) })) outside[triangle] = 1
    }
  }
  return outside
}

/** The smallest turned-over part of a lining taken for a lapel, m²: folds of a lining face out in scraps, a lapel as one. */
const LAPEL_AREA = 0.004

/** The faces that hang together, sharing corners, over at least `LAPEL_AREA`. */
function largeRegions({ faces, places }) {
  const at = new Map()
  for (const face of faces) for (const key of places(face)) at.set(key, [...(at.get(key) ?? []), face])
  const seen = new Set()
  const kept = []
  for (const start of faces) {
    if (seen.has(start)) continue
    const region = [start]
    seen.add(start)
    for (const face of region) {
      for (const key of places(face)) {
        for (const other of at.get(key)) {
          if (seen.has(other)) continue
          seen.add(other)
          region.push(other)
        }
      }
    }
    if (region.reduce((sum, { area }) => sum + area, 0) >= LAPEL_AREA) kept.push(...region)
  }
  return kept
}

/** Whether a sheet has free edges all along its outline, so it is cloth of no thickness rather than a closed shell. */
export function isOpen({ triangles }) {
  const edges = new Map()
  for (const { corners: at } of triangles) {
    const corners = at.map((corner) => corner.map((value) => Math.round(value * 1e5)).join(','))
    for (let corner = 0; corner < 3; corner += 1) {
      const [a, b] = [corners[corner], corners[(corner + 1) % 3]]
      if (a === b) continue
      const key = a < b ? `${a}|${b}` : `${b}|${a}`
      edges.set(key, (edges.get(key) ?? 0) + 1)
    }
  }
  return [...edges.values()].filter((count) => count === 1).length > edges.size * 0.01
}

/** How far a cut edge's triangle may face in and still go with the outside (the sine of 20°). */
const EDGE_TURN = 0.35
/** The largest scrap, m², taken for a fold of the cloth round it. */
const SCRAP_AREA = 0.0006

/**
 * Which triangles are outside, for cloth whose sheets can't be told by their
 * fabric UVs, or that turns over (a lapel's lining is its outside): 1 where
 * the cloth round a triangle faces out (`outward` at a point), on average
 * over what lies within `reach` metres of it along the cloth. A fold's flank
 * faces in on its own, but not with the cloth it is a fold of. Turning costs
 * distance too (a half turn all of `reach`), so the average never runs over
 * the cut edge on to the other sheet.
 */
export function facingOut({ primitive, world, pieces, keep = null, outward, reach = 0.04 }) {
  const indices = primitive.getIndices().getArray()
  const places = new Map()
  const placeOf = Int32Array.from({ length: world.length / 3 }, (_, vertex) => {
    const key = [0, 1, 2].map((k) => Math.round(world[vertex * 3 + k] * 1e5)).join(',')
    if (!places.has(key)) places.set(key, places.size)
    return places.get(key)
  })
  const faces = new Map()
  const edges = new Map()
  for (let triangle = 0; triangle < pieces.length; triangle += 1) {
    if (keep !== null && !keep(pieces[triangle])) continue
    const vertices = [0, 1, 2].map((corner) => indices[triangle * 3 + corner])
    const corners = vertices.map((vertex) => [0, 1, 2].map((k) => world[vertex * 3 + k]))
    const { area, normal } = faceOf(corners)
    const mid = [0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3)
    faces.set(triangle, { mid, normal, area, weight: area * dot(normal, outward(mid)), near: [] })
    const at = vertices.map((vertex) => placeOf[vertex])
    for (let corner = 0; corner < 3; corner += 1) {
      const [a, b] = [at[corner], at[(corner + 1) % 3]]
      if (a === b) continue
      const key = `${Math.min(a, b)},${Math.max(a, b)}`
      edges.set(key, [...(edges.get(key) ?? []), triangle])
    }
  }
  for (const sharing of edges.values()) {
    for (const one of sharing) {
      for (const two of sharing) {
        if (one === two) continue
        const [from, to] = [faces.get(one), faces.get(two)]
        const turn = Math.acos(Math.min(1, Math.max(-1, dot(from.normal, to.normal))))
        from.near.push([two, Math.hypot(...to.mid.map((value, k) => value - from.mid[k])) + (reach * turn) / Math.PI])
      }
    }
  }

  const outside = new Uint8Array(pieces.length)
  for (const triangle of faces.keys()) {
    // The nearest first, out along the cloth from face to face, each counting less the further it is.
    const distance = new Map([[triangle, 0]])
    const waiting = new Set([triangle])
    let sum = 0
    while (waiting.size) {
      let next = null
      for (const candidate of waiting) if (next === null || distance.get(candidate) < distance.get(next)) next = candidate
      waiting.delete(next)
      const face = faces.get(next)
      sum += face.weight * (1 - distance.get(next) / reach)
      for (const [other, step] of face.near) {
        const along = distance.get(next) + step
        if (along >= reach || along >= (distance.get(other) ?? Infinity)) continue
        distance.set(other, along)
        waiting.add(other)
      }
    }
    if (sum > 0) outside[triangle] = 1
  }

  // The turned edge faces neither way: it goes with the outside it runs along, as far as it doesn't face in.
  const grown = [...faces.keys()].filter((triangle) => outside[triangle])
  for (const triangle of grown) {
    for (const [other] of faces.get(triangle).near) {
      const face = faces.get(other)
      if (outside[other] || face.weight < -EDGE_TURN * face.area) continue
      outside[other] = 1
      grown.push(other)
    }
  }
  // A scrap that reads the other way from the cloth all round it is a fold of it.
  const left = new Set(faces.keys())
  for (const start of faces.keys()) {
    if (!left.delete(start)) continue
    const region = [start]
    for (const triangle of region) {
      for (const [other] of faces.get(triangle).near) {
        if (outside[other] !== outside[start] || !left.delete(other)) continue
        region.push(other)
      }
    }
    if (region.reduce((sum, triangle) => sum + faces.get(triangle).area, 0) > SCRAP_AREA) continue
    if (!region.some((triangle) => faces.get(triangle).near.some(([other]) => outside[other] !== outside[start]))) continue
    const turned = 1 - outside[start]
    for (const triangle of region) outside[triangle] = turned
  }
  return outside
}
