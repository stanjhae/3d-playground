// Make a downloaded garment model (a game prop, arms held out, colour
// painted into its textures) into plain cloth the studio can dress, before
// scripts/build-template.mjs gives it print UVs.
//
//   node scripts/prepare-sourced-garment.mjs --spec templates/<id>.prepare.json
//
// The spec (JSON) names the download, the output, the credit, and how the
// model sits on the house body:
//
//   src, out          the download and the prepared GLB
//   credit            { author, title, license, source }: stamped into asset.extras
//   seat              { pivotX, pivotY }: where each sleeve's armhole middle lands on
//                     the house body, metres (its half width out from the middle and
//                     its height): that sets the scale; `depth` scales front to back
//                     on top (a model cut over a bulkier body), and `z` is where its
//                     middle front to back lands (default 0)
//   color             the cloth's colour as the model opens (the app recolours it)
//   arms              { drop, swing, blend }: the sleeves are bent at the shoulder
//                     to hang `drop` radians out from straight down and `swing`
//                     forward, over a `blend` (metres) either side of the armhole
//   sleeveFrom        how far out from the middle the sleeves start, as a share of
//                     the cloth's half width at the armpit (default 1)
//   lengthen          { from, by, front }: the body below `from` (metres) stretched
//                     down so its hem drops `by` at the back and `front` (default
//                     `by`) at the front, easing between round the sides (a hem
//                     riding up at the back over a figure's hips bares the skin
//                     above the shorts; one low at the front, at the groin, has
//                     the figure leave that skin out, avatar-cover.ts)
//   hem               { fade, front, back }: over the body's lowest `fade` metres, cloth
//                     standing more than `front` in front of or `back` behind the middle is drawn in to
//                     it, fully at the hem (a rib hem gripping the hips: one standing
//                     off them shows the skin the figure leaves out under it,
//                     avatar-cover.ts)
//   hardware          [{ min, max }]: boxes (download's own frame, after its node
//                     transforms) whose small pieces are hardware (a zip pull)
//   normalMap         the normal map's size in pixels (0 drops it); the base colour,
//                     metal/roughness and occlusion maps are always dropped
//   roughness         the plain cloth's roughness
//
// Every step is geometry only: nothing in the download is run.
//
// What it does, in order:
// 1. Bakes the node transforms into the vertices (one frame, y up, front +z).
// 2. Finds each sleeve: the cloth out past the body's side at the armpit. Its
//    axis is the line through it (principal direction), its pivot where that
//    line meets the armhole.
// 3. Bends each sleeve down about its pivot, weighted smoothly over the
//    armhole (`blend`), so the shoulder and the underarm fold rather than
//    tear. Cloth the bend tucks into the body's side is pushed back out
//    to it.
// 4. Seats the model on the house body (`seat`).
// 5. Splits the mesh: the body (`body`), each sleeve (`body-1` at +x, the
//    wearer's left; `body-2` at −x), small hardware pieces (`hardware`).
// 6. Drops the painted maps, keeps the normal map (folds), plain white cloth
//    the app colours, and stamps the credit.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import draco3d from 'draco3dgltf'

const { values } = parseArgs({ options: { spec: { type: 'string' } } })
const spec = JSON.parse(readFileSync(values.spec, 'utf8'))

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
})
const source = await io.read(spec.src)

// 1. Every triangle in one frame.
const positions = []
const normals = []
const tangents = []
const uvs = []
const triangles = []
let normalTexture = null

for (const node of source.getRoot().listNodes()) {
  const mesh = node.getMesh()
  if (!mesh) continue
  const m = node.getWorldMatrix()
  const point = (v) => [0, 1, 2].map((i) => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2] + m[12 + i])
  const direction = (v) => {
    const out = [0, 1, 2].map((i) => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2])
    const length = Math.hypot(...out) || 1
    return out.map((value) => value / length)
  }

  for (const primitive of mesh.listPrimitives()) {
    const base = positions.length
    const position = primitive.getAttribute('POSITION')
    const normal = primitive.getAttribute('NORMAL')
    const tangent = primitive.getAttribute('TANGENT')
    const uv = primitive.getAttribute('TEXCOORD_0')
    normalTexture ??= primitive.getMaterial()?.getNormalTexture() ?? null

    for (let i = 0; i < position.getCount(); i += 1) {
      positions.push(point(position.getElement(i, [])))
      normals.push(normal ? direction(normal.getElement(i, [])) : [0, 1, 0])
      const t = tangent ? tangent.getElement(i, []) : [1, 0, 0, 1]
      tangents.push([...direction(t), t[3] ?? 1])
      uvs.push(uv ? uv.getElement(i, []) : [0, 0])
    }

    const indices = primitive.getIndices()
    const count = indices ? indices.getCount() : position.getCount()
    for (let i = 0; i < count; i += 3) {
      const at = (k) => base + (indices ? indices.getScalar(i + k) : i + k)
      triangles.push([at(0), at(1), at(2)])
    }
  }
}

const bounds = (points) => {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (const p of points) for (let k = 0; k < 3; k += 1) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]) }
  return { lo, hi }
}

// Hardware: the small connected pieces inside the spec's boxes.
const pieceOf = connectedPieces({ count: positions.length, triangles })
const hardwarePieces = new Set()
for (const [piece, tris] of groupBy(triangles.map((_, k) => k), (k) => pieceOf[triangles[k][0]])) {
  const verts = [...new Set(tris.flatMap((k) => triangles[k]))].map((i) => positions[i])
  const { lo, hi } = bounds(verts)
  if ((spec.hardware ?? []).some((box) => [0, 1, 2].every((k) => lo[k] >= box.min[k] && hi[k] <= box.max[k]))) hardwarePieces.add(piece)
}
const isHardware = (vertex) => hardwarePieces.has(pieceOf[vertex])

// 2. The body's side: its widest half width below the armpit, read in bands
// up from the hem until a band reaches much wider (a sleeve beside it).
const all = bounds(positions)
const height = all.hi[1] - all.lo[1]
const cloth = positions.filter((_, i) => !isHardware(i))
let bodyHalf = 0
for (let band = 0; band < 40; band += 1) {
  const y0 = all.lo[1] + (height * band) / 40
  const xs = cloth.filter((p) => p[1] >= y0 && p[1] < y0 + height / 40).map((p) => Math.abs(p[0]))
  if (!xs.length) continue
  const widest = Math.max(...xs)
  // From a tenth of the way up: the hem's first slices hold few points.
  if (band >= 4 && widest > bodyHalf * 1.25) break
  bodyHalf = Math.max(bodyHalf, widest)
}
const sleeveFrom = bodyHalf * (spec.sleeveFrom ?? 1)

/** Each sleeve's pivot and axis (from the shoulder towards the cuff). */
const sleeves = [1, -1].map((sign) => {
  const out = cloth.filter((p) => p[0] * sign > sleeveFrom * 1.25)
  const mean = [0, 1, 2].map((k) => out.reduce((sum, p) => sum + p[k], 0) / out.length)
  let axis = principal(out.map((p) => [p[0] - mean[0], p[1] - mean[1], p[2] - mean[2]]))
  if (axis[0] * sign < 0) axis = axis.map((v) => -v)
  // The armhole: where the axis crosses the body's side.
  const t = (sign * sleeveFrom - mean[0]) / axis[0]
  const pivot = mean.map((v, k) => v + axis[k] * t)
  return { sign, axis, pivot }
})

// 3. Bend each sleeve down about its pivot.
const scale = spec.seat.pivotX / ((Math.abs(sleeves[0].pivot[0]) + Math.abs(sleeves[1].pivot[0])) / 2)
const blend = spec.arms.blend / scale
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const weight = new Float64Array(positions.length)
const sleeveOf = new Int8Array(positions.length)

for (const { sign, axis, pivot } of sleeves) {
  const target = [sign * Math.sin(spec.arms.drop) * Math.cos(spec.arms.swing), -Math.cos(spec.arms.drop) * Math.cos(spec.arms.swing), Math.sin(spec.arms.swing)]
  const turn = rotationBetween(axis, target)

  for (let i = 0; i < positions.length; i += 1) {
    if (isHardware(i)) continue
    const p = positions[i]
    if (p[0] * sign <= 0) continue
    // Out past the body's side: the body itself never bends.
    const w = smooth(sleeveFrom - blend * 0.25, sleeveFrom + blend, p[0] * sign)
    if (w <= 0) continue
    weight[i] = w
    if (w > 0.5) sleeveOf[i] = sign
    const r = slerpRotation(turn, w)
    const local = [p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]]
    positions[i] = apply(r, local).map((v, k) => v + pivot[k])
    normals[i] = apply(r, normals[i])
    tangents[i] = [...apply(r, tangents[i].slice(0, 3)), tangents[i][3]]
  }
}

// Cloth tucked into the body's side by the bend goes back out to it: the
// body's half width at each height and depth, read from the unbent body.
const side = new Map()
const key = (y, z) => `${Math.round(y / (height / 60))},${Math.round(z / (height / 30))}`
positions.forEach((p, i) => {
  if (weight[i] > 0 || isHardware(i)) return
  const k = key(p[1], p[2])
  side.set(k, Math.max(side.get(k) ?? 0, Math.abs(p[0])))
})
const ease = height * 0.008
let pushed = 0
positions.forEach((p, i) => {
  if (weight[i] < 0.3) return
  const edge = side.get(key(p[1], p[2]))
  if (edge !== undefined && Math.abs(p[0]) < edge + ease) {
    p[0] = Math.sign(p[0]) * (edge + ease)
    pushed += 1
  }
})

// 4. Seat on the house body.
const bent = bounds(positions.filter((_, i) => !isHardware(i)))
const pivotY = (sleeves[0].pivot[1] + sleeves[1].pivot[1]) / 2
const shift = [-(sleeves[0].pivot[0] + sleeves[1].pivot[0]) / 2, -pivotY, -(bent.lo[2] + bent.hi[2]) / 2]
for (const p of positions) {
  p[0] = (p[0] + shift[0]) * scale
  p[1] = (p[1] + shift[1]) * scale + spec.seat.pivotY
  p[2] = (p[2] + shift[2]) * scale * (spec.seat.depth ?? 1) + (spec.seat.z ?? 0)
}
const seated = bounds(positions.filter((_, i) => !isHardware(i)))

if (spec.lengthen) {
  const { from, by, front = by } = spec.lengthen
  const middle = spec.seat.z ?? 0
  const depth = Math.max(seated.hi[2] - middle, middle - seated.lo[2])
  positions.forEach((p, i) => {
    if (isHardware(i) || weight[i] > 0 || p[1] >= from) return
    // Back (−z) to front (+z), smoothly.
    const t = Math.min(1, Math.max(0, ((p[2] - middle) / depth + 1) / 2))
    const drop = by + (front - by) * t * t * (3 - 2 * t)
    p[1] = from - (from - p[1]) * (1 + drop / (from - seated.lo[1]))
  })
}

if (spec.hem) {
  const middle = spec.seat.z ?? 0
  const low = Math.min(...positions.filter((_, i) => !isHardware(i) && weight[i] === 0).map((p) => p[1]))
  positions.forEach((p, i) => {
    if (isHardware(i) || weight[i] > 0) return
    const t = 1 - Math.min(1, (p[1] - low) / spec.hem.fade)
    const off = Math.abs(p[2] - middle)
    const half = p[2] > middle ? spec.hem.front : spec.hem.back
    if (t <= 0 || off <= half) return
    const s = t * t * (3 - 2 * t)
    p[2] = middle + Math.sign(p[2] - middle) * (off + (half - off) * s)
  })
}

// 5. One mesh per part, its vertices its own.
const document = new Document()
const buffer = document.createBuffer()
const scene = document.createScene('Scene')
const linear = (hex) => [1, 3, 5].map((k) => ((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))(parseInt((hex ?? '#ffffff').slice(k, k + 2), 16) / 255))
const material = document.createMaterial('cloth').setBaseColorFactor([...linear(spec.color), 1]).setMetallicFactor(0).setRoughnessFactor(spec.roughness ?? 0.85).setDoubleSided(true)
const hardware = document.createMaterial('hardware').setBaseColorFactor([0.55, 0.5, 0.38, 1]).setMetallicFactor(0.8).setRoughnessFactor(0.35)

if (normalTexture && spec.normalMap) {
  const work = mkdtempSync(join(tmpdir(), 'sourced-'))
  const ext = normalTexture.getMimeType() === 'image/png' ? 'png' : 'jpg'
  writeFileSync(join(work, `in.${ext}`), normalTexture.getImage())
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', join(work, `in.${ext}`), '-vf', `scale=${spec.normalMap}:${spec.normalMap}:flags=area`, join(work, 'out.png')])
  const texture = document.createTexture('normal').setImage(readFileSync(join(work, 'out.png'))).setMimeType('image/png')
  material.setNormalTexture(texture).setNormalScale(spec.normalScale ?? 1)
  rmSync(work, { recursive: true })
}

const partOf = (tri) => {
  const [a, b, c] = triangles[tri]
  if (isHardware(a)) return 'hardware'
  const votes = [sleeveOf[a], sleeveOf[b], sleeveOf[c]]
  const left = votes.filter((v) => v === 1).length
  const right = votes.filter((v) => v === -1).length
  return left >= 2 ? 'body-1' : right >= 2 ? 'body-2' : 'body'
}

const counts = {}
for (const [name, tris] of groupBy(triangles.map((_, k) => k), partOf)) {
  const remap = new Map()
  const index = []
  for (const k of tris) for (const v of triangles[k]) {
    if (!remap.has(v)) remap.set(v, remap.size)
    index.push(remap.get(v))
  }
  const order = [...remap.keys()]
  const accessor = (type, rows) => document.createAccessor().setType(type).setArray(new Float32Array(rows.flat())).setBuffer(buffer)
  const primitive = document.createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', order.map((v) => positions[v])))
    .setAttribute('NORMAL', accessor('VEC3', order.map((v) => normals[v])))
    .setAttribute('TANGENT', accessor('VEC4', order.map((v) => tangents[v])))
    .setAttribute('TEXCOORD_0', accessor('VEC2', order.map((v) => uvs[v])))
    .setIndices(document.createAccessor().setType('SCALAR').setArray(new Uint32Array(index)).setBuffer(buffer))
    .setMaterial(name === 'hardware' ? hardware : material)
  scene.addChild(document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive)))
  counts[name] = tris.length
}

document.getRoot().getAsset().extras = { ...spec.credit }
await io.write(spec.out, document)

console.log(JSON.stringify({ out: spec.out, scale: +scale.toFixed(5), y: [+seated.lo[1].toFixed(3), +seated.hi[1].toFixed(3)], width: +(seated.hi[0] - seated.lo[0]).toFixed(3), bodyHalf: +(bodyHalf * scale).toFixed(4), pushed, sleeves: sleeves.map(({ sign, axis }) => ({ sign, axis: axis.map((v) => +v.toFixed(3)) })), triangles: counts }))

function connectedPieces({ count, triangles }) {
  const parent = Int32Array.from({ length: count }, (_, i) => i)
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i] } return i }
  for (const [a, b, c] of triangles) { parent[find(b)] = find(a); parent[find(c)] = find(a) }
  // Vertices split at UV seams sit on one point: join those too.
  const at = new Map()
  for (let i = 0; i < count; i += 1) {
    const k = positions[i].map((v) => v.toFixed(5)).join(',')
    if (at.has(k)) parent[find(i)] = find(at.get(k))
    else at.set(k, i)
  }
  return Array.from({ length: count }, (_, i) => find(i))
}

function groupBy(items, keyOf) {
  const out = new Map()
  for (const item of items) { const k = keyOf(item); if (!out.has(k)) out.set(k, []); out.get(k).push(item) }
  return out
}

function principal(points) {
  const c = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  for (const p of points) for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) c[i][j] += p[i] * p[j]
  let v = [1, 0.3, 0.1]
  for (let n = 0; n < 60; n += 1) {
    const next = c.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2])
    const length = Math.hypot(...next)
    v = next.map((x) => x / length)
  }
  return v
}

/** The rotation (axis, angle) taking unit `a` to unit `b`. */
function rotationBetween(a, b) {
  const axis = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const length = Math.hypot(...axis) || 1
  return { axis: axis.map((v) => v / length), angle: Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) }
}

function slerpRotation({ axis, angle }, t) {
  return { axis, angle: angle * t }
}

/** Rodrigues' rotation of `v`. */
function apply({ axis: k, angle }, v) {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const dot = k[0] * v[0] + k[1] * v[1] + k[2] * v[2]
  const cross = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]]
  return [0, 1, 2].map((i) => v[i] * cos + cross[i] * sin + k[i] * dot * (1 - cos))
}
