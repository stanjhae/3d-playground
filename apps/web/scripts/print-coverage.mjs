// How much of a garment's visible cloth takes print, per part (client, zip
// jacket: a stripe left bare patches). A flat print view leaves the cloth
// that turns away from it unprinted; a wrapped one shouldn't.
//
//   node scripts/print-coverage.mjs coat@1 coat@2
//   node scripts/print-coverage.mjs --json coat@2
//
// For each template version (its GLB, as its manifest names it):
// - Parts come from the newest pieces file of that template
//   (`templates/<id>[-vN].pieces.json`): every panel is a part, and panels
//   that share a mesh node (a front and back cut from the same pieces) are
//   one part, so before and after are measured over the same cloth.
// - A triangle is visible cloth when someone outside the garment can see
//   it: from one of 48 directions round it (every 30°, from 15° below to
//   40° above), facing it, a ray from it toward the viewer leaves the
//   garment without hitting it. Hardware (zip, pullers) isn't cloth.
// - Cloth with thickness has an outer and an inner sheet, and the inner one,
//   the lining, shows in a neck or a hood. Of each piece's two sheets, the
//   one that bulges away from the piece's middle is its outside; `outside(area)` leaves linings out, and
//   `lining` is how much of the lining that shows prints.
// - It prints when its print UVs (`TEXCOORD_1`) aren't the unprinted −1.
//
// - `seen` is what a camera sees: of the points of cloth in front of 16
//   cameras round the garment (a ray every 5 mm), how many show print. A
//   lining that shows (a neck, a cuff's mouth) counts as bare, so it stops
//   a little short of 100%.
//
// The other shares are by area. `glb-templates.test.ts` asserts the coat's.
import { fileURLToPath } from 'node:url'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import draco3d from 'draco3dgltf'
import { BufferAttribute, BufferGeometry, DoubleSide, Raycaster, Vector3 } from 'three'
import { computeBoundsTree } from 'three-mesh-bvh'

import { facingOut, isOpen, sheetsOf } from './cloth-sheets.mjs'
import { resolveTemplate } from '../src/lib/template-manifest.ts'

BufferGeometry.prototype.computeBoundsTree = computeBoundsTree

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() })

/** The newest pieces file of a template: its parts' picks. */
function piecesFileFor({ templateId }) {
  const files = readdirSync('templates').filter((name) => name.endsWith('.pieces.json'))
  let best = null
  for (const name of files) {
    const spec = JSON.parse(readFileSync(`templates/${name}`, 'utf8'))
    if (spec.templateId === templateId && (!best || spec.version > best.version)) best = { ...spec, file: name }
  }
  return best
}

/** Connected pieces of a primitive (vertices at the same place joined), as in build-template. */
function piecesOf({ positions, indices }) {
  const count = positions.length / 3
  const parent = Int32Array.from({ length: count }, (_, index) => index)
  const find = (index) => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]]
      index = parent[index]
    }
    return index
  }
  const seen = new Map()
  for (let index = 0; index < count; index += 1) {
    const key = [0, 1, 2].map((k) => Math.round(positions[index * 3 + k] * 1e5)).join(',')
    if (seen.has(key)) parent[find(index)] = find(seen.get(key))
    else seen.set(key, index)
  }
  for (let at = 0; at < indices.length; at += 3) {
    parent[find(indices[at + 1])] = find(indices[at])
    parent[find(indices[at + 2])] = find(indices[at])
  }
  return Int32Array.from({ length: indices.length / 3 }, (_, triangle) => find(indices[triangle * 3]))
}

/** Whether a pick (`{ node, piece?, where? }`, as in pieces files) keeps a piece, given its centroid. */
function picks({ pick, centroid, pieceCentroids }) {
  if (pick.where) {
    return Object.entries(pick.where).every(([axis, [low, high]]) => {
      const value = centroid['xyz'.indexOf(axis)]
      return value >= low && value <= high
    })
  }
  if (pick.piece === '+x' || pick.piece === '-x') {
    const sign = pick.piece === '+x' ? 1 : -1
    const best = Math.max(...pieceCentroids.map((other) => sign * other[0]))
    return sign * centroid[0] === best
  }
  return true
}

/** `quick` measures only what cameras see (`seen`), for the test that keeps it up (`printed-all-round.test.ts`). */
export async function measure({ key, quick = false, by = null }) {
  const [templateId, version] = key.split('@')
  const resolved = resolveTemplate({ id: templateId, version: Number(version) })
  // A version being built may not be registered yet: its pieces file names its GLB.
  const own = readdirSync('templates')
    .filter((name) => name.endsWith('.pieces.json'))
    .map((name) => JSON.parse(readFileSync(`templates/${name}`, 'utf8')))
    .find((spec) => spec.templateId === templateId && spec.version === Number(version))
  if (!resolved.ok && !own) throw new Error(`No template ${key}`)
  const file = resolved.ok ? `public${resolved.manifest.geometry.file}` : own.out
  if (!existsSync(file)) throw new Error(`No model ${file}`)
  const spec = piecesFileFor({ templateId })
  const document = await io.read(file)

  // Parts: panels joined where they share a node.
  const parts = []
  for (const panel of spec.panels) {
    const nodes = new Set(panel.pieces.map((pick) => pick.node))
    const joined = parts.find((part) => part.panels.some((other) => other.pieces.some((pick) => nodes.has(pick.node) && !pick.where && !panel.pieces.find((own) => own.node === pick.node)?.where)))
    if (joined) joined.panels.push(panel)
    else parts.push({ panels: [panel] })
  }
  for (const part of parts) part.name = part.panels.map((panel) => panel.id).join('+')

  // Every cloth triangle in world space, with its part (or none) and whether it prints.
  const triangles = []
  const allPositions = []
  /** Which cloth triangle each of the model's triangles is. */
  const clothAt = []
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const m = node.getWorldMatrix()
    const cloth = !node.getName().startsWith('hardware')
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION')
      const uv = primitive.getAttribute('TEXCOORD_1')
      const indices = primitive.getIndices().getArray()
      const world = new Float64Array(position.getCount() * 3)
      const point = [0, 0, 0]
      for (let index = 0; index < position.getCount(); index += 1) {
        position.getElement(index, point)
        for (let k = 0; k < 3; k += 1) world[index * 3 + k] = m[k] * point[0] + m[4 + k] * point[1] + m[8 + k] * point[2] + m[12 + k]
      }
      for (let at = 0; at < indices.length; at += 1) allPositions.push(world[indices[at] * 3], world[indices[at] * 3 + 1], world[indices[at] * 3 + 2])
      if (!cloth) continue
      const first = allPositions.length / 9 - indices.length / 3

      const pieces = piecesOf({ positions: world, indices })
      const sums = new Map()
      for (let triangle = 0; triangle < pieces.length; triangle += 1) {
        const sum = sums.get(pieces[triangle]) ?? [0, 0, 0, 0]
        for (let corner = 0; corner < 3; corner += 1) for (let k = 0; k < 3; k += 1) sum[k] += world[indices[triangle * 3 + corner] * 3 + k]
        sum[3] += 3
        sums.set(pieces[triangle], sum)
      }
      const centroids = new Map([...sums].map(([id, sum]) => [id, [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]]]))
      const partOfPiece = new Map()
      for (const [id, centroid] of centroids) {
        const part = parts.find((candidate) =>
          candidate.panels.some((panel) =>
            panel.pieces.some((pick) => pick.node === node.getName() && picks({ pick, centroid, pieceCentroids: [...centroids.values()] })),
          ),
        )
        partOfPiece.set(id, part?.name ?? null)
      }

      const lining = new Set()
      for (const [piece, sheets] of sheetsOf({ name: node.getName(), primitive, world, pieces })) {
        const middle = centroids.get(piece)
        const away = (at) => at.map((value, k) => value - middle[k])
        // Cloth with no thickness has no lining of its own.
        if (sheets.length === 1 && isOpen(sheets[0])) continue
        if (sheets.length === 1) {
          // Both its sides share their fabric UVs: told apart by the way they face.
          const facing = facingOut({ primitive, world, pieces, keep: (other) => other === piece, outward: away })
          for (const { triangle } of sheets[0].triangles) if (!facing[triangle]) lining.add(triangle)
          continue
        }
        const bulges = sheets.map((sheet) => sheet.triangles.reduce((sum, { mid, normal: n, area }) => sum + area * away(mid).reduce((dot, value, k) => dot + value * n[k], 0), 0))
        // Of two sheets, the one that bulges less; of several sewn together (a sleeve and its cuff), each that faces in.
        const least = Math.min(...bulges)
        sheets.forEach((sheet, index) => {
          if (sheets.length === 2 ? bulges[index] !== least : bulges[index] >= 0) return
          for (const { triangle } of sheet.triangles) lining.add(triangle)
        })
      }

      for (let triangle = 0; triangle < pieces.length; triangle += 1) {
        const corners = [0, 1, 2].map((corner) => new Vector3().fromArray(world, indices[triangle * 3 + corner] * 3))
        const normal = new Vector3().subVectors(corners[1], corners[0]).cross(new Vector3().subVectors(corners[2], corners[0]))
        const area = normal.length() / 2
        if (area === 0) continue
        clothAt[first + triangle] = triangles.length
        triangles.push({
          part: partOfPiece.get(pieces[triangle]),
          node: node.getName(),
          lining: lining.has(triangle),
          centre: new Vector3().add(corners[0]).add(corners[1]).add(corners[2]).divideScalar(3),
          normal: normal.normalize(),
          area,
          printed: uv ? uv.getElement(indices[triangle * 3], [0, 0])[0] >= 0 : false,
        })
      }
    }
  }

  // Visibility: rays off each triangle's outer face, against the whole garment.
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(allPositions), 3))
  geometry.computeBoundsTree()
  const raycaster = new Raycaster()
  // Cameras all round, from a little below to well above: the studio's views and its orbit.
  const cameras = []
  for (const elevation of [-15, 0, 20, 40]) {
    for (let azimuth = 0; azimuth < 360; azimuth += 30) {
      const [e, a] = [(elevation * Math.PI) / 180, (azimuth * Math.PI) / 180]
      cameras.push(new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)))
    }
  }
  const origin = new Vector3()
  const escapes = ({ centre, normal }) =>
    cameras
      // Either face: a one-layer cloth shows both; a two-layer shell's inner face is behind its outer one.
      .map((direction) => ({ direction, facing: Math.abs(normal.dot(direction)) }))
      .filter(({ facing }) => facing >= 0.1)
      .sort((a, b) => b.facing - a.facing)
      .some(({ direction }) => {
        raycaster.set(origin.copy(centre).addScaledVector(direction, 2e-4), direction)
        return !geometry.boundsTree.raycastFirst(raycaster.ray, DoubleSide)
      })

  const nameOf = ({ part, node, centre }) => (part ?? 'other cloth') + (by === 'node' ? ` ${node}` : by === 'band' ? ` y${(Math.floor(centre.y * 20) / 20).toFixed(2)}` : '')
  const seen = {}
  geometry.computeBoundingSphere()
  const { center: middle, radius } = geometry.boundingSphere
  for (const camera of cameras.filter(({ y }, index) => index % 12 % 3 !== 1 && y > -0.01 && y < 0.4)) {
    const right = new Vector3(camera.z, 0, -camera.x).normalize()
    const up = new Vector3().crossVectors(camera, right)
    for (let across = -radius; across < radius; across += 0.005) {
      for (let high = -radius; high < radius; high += 0.005) {
        raycaster.set(origin.copy(middle).addScaledVector(camera, 2 * radius).addScaledVector(right, across).addScaledVector(up, high), new Vector3().copy(camera).negate())
        const hit = geometry.boundsTree.raycastFirst(raycaster.ray, DoubleSide)
        const triangle = hit && triangles[clothAt[geometry.index.array[hit.faceIndex * 3] / 3]]
        if (!triangle) continue
        const entry = (seen[nameOf(triangle)] ??= { points: 0, printed: 0 })
        entry.points += 1
        // The shader prints front faces only.
        if (triangle.printed && triangle.normal.dot(camera) > 0) entry.printed += 1
      }
    }
  }

  const out = {}
  for (const { part, area, printed, ...rest } of triangles) {
    const name = nameOf({ part, ...rest })
    const entry = (out[name] ??= { triangles: 0, visible: 0, area: 0, visibleArea: 0, printedArea: 0, printedVisibleArea: 0, printedTriangles: 0, printedVisible: 0, outsideArea: 0, printedOutsideArea: 0, liningArea: 0, printedLiningArea: 0 })
    entry.triangles += 1
    entry.area += area
    if (printed) {
      entry.printedTriangles += 1
      entry.printedArea += area
    }
    if (!quick && escapes(rest)) {
      const side = rest.lining ? 'lining' : 'outside'
      entry[`${side}Area`] += area
      if (printed) entry[side === 'lining' ? 'printedLiningArea' : 'printedOutsideArea'] += area
      entry.visible += 1
      entry.visibleArea += area
      if (printed) {
        entry.printedVisible += 1
        entry.printedVisibleArea += area
      }
    }
  }

  return Object.fromEntries(
    Object.entries(out).map(([name, entry]) => [
      name,
      {
        /** Of the points of cloth cameras round it see: what a customer sees. */
        seen: seen[name] ? seen[name].printed / seen[name].points : 1,
        triangles: entry.triangles,
        visibleTriangles: entry.visible,
        /** Of all its cloth, by area. */
        printed: entry.printedArea / entry.area,
        /** Of the visible cloth that isn't lining, by area: the number that matters. */
        printedOutside: entry.outsideArea ? entry.printedOutsideArea / entry.outsideArea : 1,
        /** Of the lining that shows, by area. */
        printedLining: entry.liningArea ? entry.printedLiningArea / entry.liningArea : 0,
        /** Of its visible cloth, linings too, by area. */
        printedVisible: entry.visibleArea ? entry.printedVisibleArea / entry.visibleArea : 1,
        /** Of its visible triangles, by count. */
        printedVisibleTriangles: entry.visible ? entry.printedVisible / entry.visible : 1,
      },
    ]),
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const json = process.argv.includes('--json')
  const by = process.argv.find((arg) => arg.startsWith('--by='))?.slice(5) ?? null
  const keys = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
  const results = {}
  for (const key of keys.length ? keys : ['coat@1']) results[key] = await measure({ key, by })

  if (json) {
    console.log(JSON.stringify(results, null, 2))
  } else {
    const pct = (value) => `${(value * 100).toFixed(1)}%`.padStart(7)
    for (const [key, parts] of Object.entries(results)) {
      console.log(`${key}`)
      console.log(`  ${'part'.padEnd(16)} ${'tris'.padStart(7)} ${'visible'.padStart(7)}     seen  printed: all  outside(area)   lining  visible(area)  visible(tris)`)
      for (const [name, entry] of Object.entries(parts)) {
        console.log(`  ${name.padEnd(16)} ${String(entry.triangles).padStart(7)} ${String(entry.visibleTriangles).padStart(7)}  ${pct(entry.seen)}  ${pct(entry.printed)}      ${pct(entry.printedOutside)}  ${pct(entry.printedLining)}        ${pct(entry.printedVisible)}        ${pct(entry.printedVisibleTriangles)}`)
      }
    }
  }
}
