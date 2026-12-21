// Each model's print space, for prints that match at the seams (collaborator
// point 8, 6 Dec): a check, stripe or fill drawn per panel from the panel's
// own corner was offset, cut or re-scaled at every side seam. Professional
// garment tools lay the print over the pieces as one length of fabric; this
// measures, from each model's own mesh, how its print UVs (`TEXCOORD_1`)
// place every atlas row in one shared space (metres), so the atlas can draw
// a pattern there and have it meet itself across the seams.
//
//   node scripts/build-print-space.mjs
//
// Run it again whenever a template's GLB changes: a test checks that every
// table names its model's current SHA-256 (its first 16 characters).
//
// What is measured, per model:
// - `metresPerUv`: how far one atlas width is on the cloth. Every template
//   lays its panels out at one scale, so this is one number per model.
// - per render panel, the UV islands it holds (the pieces as cut, stacked
//   up the rectangle) and each one's height offset, so the front and back
//   agree on the height of every point of the seams that join them, and a
//   piece sewn under another (a bodice over a skirt) continues it;
// - per row band, a small stretch and shift across (`k`, `c`) that makes the
//   front's and back's side and shoulder seams land on the same place across
//   the body. Seen from the front, a point's place across is where it is on
//   the wearer (toward their left); the back is mirrored into the same frame,
//   as the template's `renderMirrorX` already says. The two sides meet half
//   way, so neither is stretched by more than half their difference.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import draco3d from 'draco3dgltf'
import { Matrix4, Vector3 } from 'three'

import { TEMPLATE_IDS, resolveTemplate } from '../src/lib/template-manifest.ts'
import { capTop, hasLegs, fitLine, hoodShifts, sleeveFromBody, sleevesFollowBody } from './print-space-rules.mjs'

const OUT = 'src/lib/print-space.gen.ts'
// The models' hashes, for the test that each table is current; kept out of
// the bundle, which only needs the tables.
const SHAS = 'src/lib/print-space.shas.json'
/** Row bands per panel: enough to follow a curved side seam to a millimetre or two. */
const BANDS = 24
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() })

/** Every model-based manifest, one per model file (the newest that uses it). */
function glbManifests() {
  const byFile = new Map()

  for (const id of TEMPLATE_IDS) {
    for (let version = 1; version <= 50; version += 1) {
      const resolved = resolveTemplate({ id, version })

      if (resolved.ok && resolved.manifest.geometry.kind === 'glb') {
        byFile.set(resolved.manifest.geometry.file, resolved.manifest)
      }
    }
  }

  return [...byFile.values()]
}

/** Every printing triangle: corners in model space and their print UVs. */
async function printTriangles({ bytes }) {
  const document = await io.readBinary(new Uint8Array(bytes))
  const triangles = []
  const point = new Vector3()

  for (const node of document.getRoot().listNodes()) {
    const matrix = new Matrix4().fromArray(node.getWorldMatrix())

    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const uv = primitive.getAttribute('TEXCOORD_1')

      if (!uv) {
        continue
      }

      const position = primitive.getAttribute('POSITION')
      const indices = primitive.getIndices()?.getArray()
      const count = indices ? indices.length : position.getCount()

      for (let at = 0; at < count; at += 3) {
        const corners = [0, 1, 2].map((k) => (indices ? indices[at + k] : at + k))
        const uvs = corners.map((corner) => uv.getElement(corner, []))

        if (uvs.some(([u, v]) => u < 0 || v < 0)) {
          continue
        }

        triangles.push({
          positions: corners.map((corner) => point.fromArray(position.getElement(corner, [])).applyMatrix4(matrix).toArray()),
          uvs,
        })
      }
    }
  }

  return triangles
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

function panelOf({ regions, u, v }) {
  const slack = 0.002
  return regions.find(({ uv }) => u >= uv.u0 - slack && u <= uv.u1 + slack && v >= uv.v0 - slack && v <= uv.v1 + slack) ?? null
}

/** How far out, of the outermost seam near a band, a seam still counts as the body's side. */
const SIDE_SEAM = 0.7

/** Union-find over UV-welded corners: each panel's islands (its pieces as laid out). */
function islandsOf({ triangles }) {
  const parent = new Map()
  const find = (key) => {
    let root = key
    while (parent.get(root) !== root) root = parent.get(root)
    parent.set(key, root)
    return root
  }
  const keyOf = ([u, v]) => `${Math.round(u * 1e5)},${Math.round(v * 1e5)}`

  for (const triangle of triangles) {
    const keys = triangle.uvs.map(keyOf)
    for (const key of keys) if (!parent.has(key)) parent.set(key, key)
    parent.set(find(keys[1]), find(keys[0]))
    parent.set(find(keys[2]), find(keys[0]))
  }

  return (uv) => find(keyOf(uv))
}

function buildSpace({ manifest, triangles }) {
  const regions = Object.values(manifest.regions).map((region) => ({ ...region, id: region.renderPanel }))
  // Metres per atlas width: every edge's length on the cloth over its length in the atlas.
  const ratios = []
  for (const { positions, uvs } of triangles) {
    for (let k = 0; k < 3; k += 1) {
      const [a, b] = [k, (k + 1) % 3]
      const across = Math.hypot(uvs[a][0] - uvs[b][0], uvs[a][1] - uvs[b][1])
      if (across > 1e-5) ratios.push(Math.hypot(...positions[a].map((value, axis) => value - positions[b][axis])) / across)
    }
  }
  const metresPerUv = median(ratios)

  // Seams: an edge two triangles share on the cloth that is two edges in the atlas.
  const islandOf = islandsOf({ triangles })
  const edges = new Map()
  const pointKey = (p) => p.map((value) => Math.round(value * 2000)).join(',')
  for (const { positions, uvs } of triangles) {
    for (let k = 0; k < 3; k += 1) {
      const [a, b] = [k, (k + 1) % 3]
      const [ka, kb] = [pointKey(positions[a]), pointKey(positions[b])]
      const flip = ka > kb
      const key = flip ? `${kb}|${ka}` : `${ka}|${kb}`
      const list = edges.get(key) ?? []
      list.push(flip ? [uvs[b], uvs[a]] : [uvs[a], uvs[b]])
      edges.set(key, list)
    }
  }

  const pairs = []
  for (const list of edges.values()) {
    if (list.length !== 2) continue
    const [[a0, a1], [b0, b1]] = list
    if (Math.hypot(a0[0] - b0[0], a0[1] - b0[1]) + Math.hypot(a1[0] - b1[0], a1[1] - b1[1]) < 0.002) continue
    for (const s of [0.25, 0.5, 0.75]) {
      const one = [a0[0] + (a1[0] - a0[0]) * s, a0[1] + (a1[1] - a0[1]) * s]
      const two = [b0[0] + (b1[0] - b0[0]) * s, b0[1] + (b1[1] - b0[1]) * s]
      const panelOne = panelOf({ regions, u: one[0], v: one[1] })
      const panelTwo = panelOf({ regions, u: two[0], v: two[1] })
      if (panelOne && panelTwo) {
        // Which way the seam runs in the atlas: up the body (a side seam) or across it (a shoulder).
        const upright = Math.abs(a1[1] - a0[1]) >= Math.abs(a1[0] - a0[0])
        pairs.push({ upright, one: { uv: one, region: panelOne, island: islandOf(a0) }, two: { uv: two, region: panelTwo, island: islandOf(b0) } })
      }
    }
  }

  // Front and back (and any piece sewn to a piece of them) share heights;
  // a sleeve hangs from a curved armhole, so it keeps its own.
  const torso = (region) => region.id === 'front' || region.id === 'back'
  const sharesHeight = ({ one, two }) => torso(one.region) === torso(two.region) && (torso(one.region) || one.region.id === two.region.id)

  // Each island's rows and height offset (metres), solved by relaxation.
  const islands = new Map()
  for (const { uvs } of triangles) {
    const region = panelOf({ regions, u: (uvs[0][0] + uvs[1][0] + uvs[2][0]) / 3, v: (uvs[0][1] + uvs[1][1] + uvs[2][1]) / 3 })
    if (!region) continue
    const id = islandOf(uvs[0])
    const island = islands.get(id) ?? { id, region, vMin: Infinity, vMax: -Infinity, area: 0, offset: 0, fixed: false, linked: false }
    for (const [, v] of uvs) {
      island.vMin = Math.min(island.vMin, v)
      island.vMax = Math.max(island.vMax, v)
    }
    island.area += Math.abs((uvs[1][0] - uvs[0][0]) * (uvs[2][1] - uvs[0][1]) - (uvs[2][0] - uvs[0][0]) * (uvs[1][1] - uvs[0][1])) / 2
    islands.set(id, island)
  }

  const links = pairs.filter((pair) => pair.one.island !== pair.two.island && sharesHeight(pair))
  for (const { one, two } of links) {
    islands.get(one.island).linked = true
    islands.get(two.island).linked = true
  }
  // The front's largest piece sets heights: its lowest point is 0.
  const anchor = [...islands.values()].filter((island) => island.region.id === 'front').sort((a, b) => b.area - a.area)[0]
  if (anchor) {
    anchor.offset = -anchor.vMin * metresPerUv
    anchor.fixed = true
  }
  // A planar print (UVs projected from the front and back) already agrees
  // on height at its seams: every piece is laid out at the atlas's heights.
  const heightGap = median(links.map(({ one, two }) => Math.abs(one.uv[1] - two.uv[1]) * metresPerUv))
  const planar = links.length > 0 && heightGap < 0.001
  for (let round = 0; round < (planar ? 0 : 400); round += 1) {
    const sums = new Map()
    for (const { one, two } of links) {
      const a = islands.get(one.island)
      const b = islands.get(two.island)
      const gap = one.uv[1] * metresPerUv + a.offset - (two.uv[1] * metresPerUv + b.offset)
      for (const [island, delta] of [[a, -gap], [b, gap]]) {
        const sum = sums.get(island) ?? [0, 0]
        sums.set(island, [sum[0] + delta, sum[1] + 1])
      }
    }
    for (const [island, [delta, count]] of sums) {
      if (!island.fixed) island.offset += (delta / count) * 0.5
    }
  }
  // Pieces sewn, through others, to the front's largest keep their solved
  // offset. A torso piece that isn't (a planar print's loose parts) is laid
  // out at the atlas's own heights, as the largest is; a sleeve is measured
  // from its own middle.
  const reached = new Set(anchor && !planar ? [anchor.id] : [])
  for (let grew = true; grew; ) {
    grew = false
    for (const { one, two } of links) {
      if (reached.has(one.island) !== reached.has(two.island)) {
        reached.add(one.island)
        reached.add(two.island)
        grew = true
      }
    }
  }
  // A model with a second copy of the cloth (a lining, a second layer) has
  // pieces sewn to each other but not to the front's largest: that group
  // keeps its own solved heights, moved as one so its front sits where the
  // largest's does (resetting each piece would undo the solve: a wrapped
  // back skirt landed 2.4 cm off the front at the side seams).
  const groups = new Map()
  const groupOf = (id) => {
    let root = id
    while (groups.has(root) && groups.get(root) !== root) root = groups.get(root)
    return root
  }
  for (const { one, two } of links) {
    if (reached.has(one.island) || reached.has(two.island)) continue
    for (const id of [one.island, two.island]) if (!groups.has(id)) groups.set(id, id)
    groups.set(groupOf(one.island), groupOf(two.island))
  }
  if (anchor && !planar) {
    const members = new Map()
    for (const id of groups.keys()) members.set(groupOf(id), [...(members.get(groupOf(id)) ?? []), islands.get(id)])
    for (const group of members.values()) {
      const fronts = group.filter((island) => island.region.id === 'front')
      const area = fronts.reduce((sum, island) => sum + island.area, 0)
      if (area === 0) continue
      const shift = anchor.offset - fronts.reduce((sum, island) => sum + island.offset * island.area, 0) / area
      for (const island of group) {
        island.offset += shift
        reached.add(island.id)
      }
    }
  }
  for (const island of islands.values()) {
    if (reached.has(island.id)) continue
    island.offset = torso(island.region) && anchor ? anchor.offset : -((island.vMin + island.vMax) / 2) * metresPerUv
  }

  // Across: a pair of the front's and back's seams should meet half way.
  const acrossRaw = (region, u) => (u - (region.uv.u0 + region.uv.u1) / 2) * metresPerUv * (region.renderMirrorX ? -1 : 1)
  const anchors = new Map(regions.map((region) => [region.id, Array.from({ length: BANDS }, () => ({ left: [], right: [], sideLeft: [], sideRight: [] }))]))
  for (const { one, two, upright } of pairs) {
    if (!torso(one.region) || !torso(two.region) || one.region.id === two.region.id) continue
    const rawOne = acrossRaw(one.region, one.uv[0])
    const rawTwo = acrossRaw(two.region, two.uv[0])
    // Points on the centre line aren't on a side seam.
    if (Math.sign(rawOne) !== Math.sign(rawTwo)) continue
    const target = (rawOne + rawTwo) / 2
    for (const [side, raw] of [[one, rawOne], [two, rawTwo]]) {
      const { uv } = side.region
      const band = Math.min(BANDS - 1, Math.max(0, Math.floor(((side.uv[1] - uv.v0) / (uv.v1 - uv.v0)) * BANDS)))
      const entry = anchors.get(side.region.id)[band]
      entry[raw < 0 ? 'left' : 'right'].push([raw, target])
      // Where a side seam crosses this band, a print can wrap round it.
      if (upright) entry[raw < 0 ? 'sideLeft' : 'sideRight'].push(target)
    }
  }

  // Two legs meet front to back along their inner sides too, near the
  // centre: only the outermost seam round a height is the body's side.
  const legs = hasLegs({ templateId: manifest.id, version: manifest.version })
  if (legs) {
    const near = (values, band) => Math.max(...values.slice(Math.max(0, band - 3), band + 4))
    for (const bands of anchors.values()) {
      for (const side of ['left', 'right']) {
        const most = bands.map((entry) => Math.max(0, ...entry[side].map(([, target]) => Math.abs(target))))
        bands.forEach((entry, band) => {
          const outermost = near(most, band) * SIDE_SEAM
          entry[side] = entry[side].filter(([, target]) => Math.abs(target) >= outermost)
          const upright = side === 'left' ? 'sideLeft' : 'sideRight'
          entry[upright] = entry[upright].filter((target) => Math.abs(target) >= outermost)
        })
      }
    }
  }

  const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places
  const panels = {}
  for (const region of regions) {
    // Per band: across = k × raw + c, where both sides of the body have seams.
    const fits = anchors.get(region.id).map(({ left, right }) => {
      if (left.length === 0 || right.length === 0) return null
      const mean = (list, at) => list.reduce((sum, entry) => sum + entry[at], 0) / list.length
      const [rawL, targetL, rawR, targetR] = [mean(left, 0), mean(left, 1), mean(right, 0), mean(right, 1)]
      const k = (targetR - targetL) / (rawR - rawL)
      return { k, c: targetL - k * rawL }
    })
    // Bands with no seam take the nearest fits' blend.
    if (legs) {
      // A height where one side's seam is hidden (a pocket, a hem) reads askew: each takes the middle of those round it.
      const read = fits.map((fit) => fit && { ...fit })
      fits.forEach((fit, band) => {
        const round = read.slice(Math.max(0, band - 2), band + 3).filter(Boolean)
        if (fit) Object.assign(fit, { k: median(round.map(({ k }) => k)), c: median(round.map(({ c }) => c)) })
      })
    }
    const known = fits.flatMap((fit, band) => (fit ? [band] : []))
    const filled = fits.map((fit, band) => {
      if (fit) return fit
      if (known.length === 0) return { k: 1, c: 0 }
      const below = known.filter((at) => at < band).at(-1)
      const above = known.find((at) => at > band)
      if (below === undefined) return fits[above]
      if (above === undefined) return fits[below]
      const t = (band - below) / (above - below)
      return { k: fits[below].k + (fits[above].k - fits[below].k) * t, c: fits[below].c + (fits[above].c - fits[below].c) * t }
    })
    // A row is in one piece. Pieces stacked up the rectangle (a bodice over
    // a skirt) each keep their own offset; where pieces sit side by side (a
    // planar print's many parts), the largest speaks for its rows.
    const own = []
    for (const island of [...islands.values()].filter((island) => island.region.id === region.id).sort((a, b) => b.area - a.area)) {
      const slack = 0.002
      if (own.every((kept) => island.vMax <= kept.vMin + slack || island.vMin >= kept.vMax - slack) && island.area > 1e-5) {
        own.push(island)
      }
    }
    own.sort((a, b) => a.vMin - b.vMin)
    // Under a millimetre or a part in a thousand is measuring noise.
    const identity = filled.every(({ k, c }) => Math.abs(k - 1) < 2e-3 && Math.abs(c) < 1e-3)
    // Each band's side seams across (metres), left and right as the panel is
    // drawn's canonical x (toward the wearer's right, then left); null where
    // the band has none (the armholes, where a sleeve is sewn on instead).
    // To the millimetre: a seam's line is no finer than that on the mesh.
    const average = (list) => (list.length >= 2 ? round(list.reduce((sum, value) => sum + value, 0) / list.length, 3) : null)
    const sides = anchors.get(region.id).map(({ sideLeft, sideRight }) => [average(sideLeft), average(sideRight)])
    const wraps = sides.some(([left, right]) => left !== null || right !== null)

    panels[region.id] = {
      ...(region.renderMirrorX ? { mirror: true } : {}),
      // [vMin, vMax, offset] per piece, bottom first, in atlas v and metres.
      pieces: own.map((island) => [round(island.vMin, 4), round(island.vMax, 4), round(island.offset, 4)]),
      ...(identity ? {} : { k: filled.map(({ k }) => round(k, 3)), c: filled.map(({ c }) => round(c, 4)) }),
      ...(wraps ? { seamLeft: sides.map(([left]) => left) } : {}),
      // Most garments are cut alike both sides: the right is then the left's mirror and isn't stored.
      ...(wraps && !sides.every(([left, right]) => (left === null) === (right === null) && (left === null || Math.abs(left + right) <= 0.0015))
        ? { seamRight: sides.map(([, right]) => right) }
        : {}),
    }
  }

  // From coat @2 on (`print-space-rules.mjs`), each sleeve is phased from
  // the body: its heights share the body's zero and its across meets the
  // body's at the top of the shoulder. Older tables keep their own-middle
  // sleeves, so designs on them draw exactly as before.
  if (sleevesFollowBody({ templateId: manifest.id, version: manifest.version })) {
    const inRegion = (region, { uvs }) => panelOf({ regions, u: (uvs[0][0] + uvs[1][0] + uvs[2][0]) / 3, v: (uvs[0][1] + uvs[1][1] + uvs[2][1]) / 3 }) === region
    const front = regions.find((region) => region.id === 'front')
    const torsoRegions = regions.filter(torso)
    // The body's height in print space along the model's height, from the front's pieces.
    const heights = []
    for (const triangle of triangles) {
      if (!inRegion(front, triangle)) continue
      const island = islands.get(islandOf(triangle.uvs[0]))
      triangle.positions.forEach((position, corner) => heights.push([position[1], triangle.uvs[corner][1] * metresPerUv + island.offset]))
    }
    const height = fitLine(heights)
    const across = (region, u, v) => {
      const { k, c } = panels[region.id]
      const t = (v - region.uv.v0) / (region.uv.v1 - region.uv.v0)
      const at = (values) => {
        if (!values) return null
        const index = Math.min(values.length - 1, Math.max(0, t * values.length - 0.5))
        const below = Math.floor(index)
        const above = Math.min(values.length - 1, below + 1)
        return values[below] + (values[above] - values[below]) * (index - below)
      }
      return (at(k) ?? 1) * acrossRaw(region, u) + (at(c) ?? 0)
    }
    const bodyAcrossAt = (point) => {
      let best = null
      for (const triangle of triangles) {
        const region = torsoRegions.find((candidate) => inRegion(candidate, triangle))
        if (!region) continue
        triangle.positions.forEach((position, corner) => {
          const distance = Math.hypot(position[0] - point[0], position[1] - point[1], position[2] - point[2])
          if (!best || distance < best.distance) best = { distance, region, uv: triangle.uvs[corner] }
        })
      }
      return across(best.region, best.uv[0], best.uv[1])
    }
    for (const region of regions.filter((candidate) => !torso(candidate))) {
      const cap = capTop({ triangles: triangles.filter((triangle) => inRegion(region, triangle)), metresPerUv })
      const { offset, shift } = sleeveFromBody({ cap, metresPerUv, rawAcross: (u) => acrossRaw(region, u), bodyHeightAt: height.at, bodyAcrossAt })
      const entry = panels[region.id]
      entry.pieces = entry.pieces.map(([vMin, vMax]) => [vMin, vMax, round(offset, 4)])
      entry.k = Array.from({ length: BANDS }, () => 1)
      entry.c = Array.from({ length: BANDS }, () => round(shift, 4))
      if (region.id.startsWith('hood')) {
        // The hood's halves meet each other at the centre back, not the body at a shoulder.
        const seams = Array.from({ length: BANDS }, () => [])
        for (const { one, two } of pairs) {
          if (one.region === two.region || ![one, two].every((side) => side.region.id.startsWith('hood'))) continue
          const { uv } = one.region === region ? one : two.region === region ? two : { uv: null }
          // The halves also touch at the opening, in front: the centre back is the far side of each.
          const back = region.id === 'hood-left' ? 1 : -1
          if (uv && acrossRaw(region, uv[0]) * back > 0) seams[Math.min(BANDS - 1, Math.max(0, Math.floor(((uv[1] - region.uv.v0) / (region.uv.v1 - region.uv.v0)) * BANDS)))].push(acrossRaw(region, uv[0]))
        }
        entry.c = hoodShifts({ seams }).map((value) => round(value, 4))
        console.log(`  ${region.id}: ${seams.filter((list) => list.length).length} of ${BANDS} bands have the centre-back seam`)
      }
      console.log(`  ${region.id}: cap top at ${(cap.point[1] * 100).toFixed(1)} cm on the model, ${(height.at(cap.point[1]) * 100).toFixed(1)} cm in print space; across shifted ${(shift * 100).toFixed(1)} cm`)
    }
  }

  return { metresPerUv: round(metresPerUv, 5), panels, pairs: pairs.length }
}

const entries = []

for (const manifest of glbManifests()) {
  const bytes = readFileSync(`public${manifest.geometry.file}`)
  const triangles = await printTriangles({ bytes })
  const space = buildSpace({ manifest, triangles })
  entries.push([manifest.geometry.file, { sha256: createHash('sha256').update(bytes).digest('hex').slice(0, 16), ...space }])
  console.log(`${manifest.geometry.file}: ${space.metresPerUv} m per atlas width, ${space.pairs} seam samples, ${Object.entries(space.panels).map(([id, panel]) => `${id} ${panel.pieces.length} piece(s)${panel.k ? ' warped' : ''}`).join(', ')}`)
}

const body = entries
  .map(([file, { metresPerUv, panels }]) => {
    const panelLines = Object.entries(panels)
      .map(([id, { mirror, pieces, k, c, seamLeft, seamRight }]) => `      '${id}': { ${mirror ? 'mirror: true, ' : ''}pieces: ${JSON.stringify(pieces)}${k ? `, k: ${JSON.stringify(k)}, c: ${JSON.stringify(c)}` : ''}${seamLeft ? `, seamLeft: ${JSON.stringify(seamLeft)}` : ''}${seamRight ? `, seamRight: ${JSON.stringify(seamRight)}` : ''} },`)
      .join('\n')
    return `  '${file}': {\n    metresPerUv: ${metresPerUv},\n    panels: {\n${panelLines}\n    },\n  },`
  })
  .join('\n')

writeFileSync(
  OUT,
  `// Generated by scripts/build-print-space.mjs from each template's GLB. Do not edit by hand.
import type { PrintSpaceTable } from './print-space'

/** Each model's print space, by model file (see \`print-space.ts\`). */
export const PRINT_SPACES: Readonly<Record<string, PrintSpaceTable>> = {
${body}
}
`,
)
writeFileSync(SHAS, `${JSON.stringify(Object.fromEntries(entries.map(([file, { sha256 }]) => [file, sha256])), null, 2)}\n`)
console.log(`wrote ${OUT} and ${SHAS}`)
