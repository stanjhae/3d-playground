import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { describe, expect, test } from 'vitest'

import { resolveTemplate, templateForGarment } from '../template-manifest'
import { findCuffs, findHem, findNeckline } from './neckline'
import { ALL_EDGES, type GarmentFitting, type GarmentPocket, type PocketLook, TRIM_PRESETS, type TrimPresetId, beltLoopOffsets, fittingDefaults, fittingSpot } from './garment-trims'
import { buildFitting } from './fitting-geometry'
import { createSurfaceMap, type SurfacePart } from './surface-map'
import { BUTTON_PROFILE, RIVET_PROFILE, SNAP_PROFILE, bandGeometry, buildPocket, buttonShapes, studShapes } from './trim-geometry'

/**
 * Trims on the real models: the neckline a collar follows and where a panel
 * point lands, read from the shipped GLBs (Node, not the browser bundle).
 */

type Loaded = { name: string; part: SurfacePart }

async function loadGarment({ garmentId, version }: { garmentId: string; version?: number }) {
  const current = templateForGarment({ garmentId })!
  const pinned = version === undefined ? null : resolveTemplate({ id: current.id, version })
  const manifest = pinned?.ok ? pinned.manifest : current
  // @ts-expect-error untyped CommonJS module
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in
    'node:fs'
  )) as { readFileSync: (filePath: string) => Uint8Array<ArrayBuffer> }
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(readFileSync(`public${manifest.geometry.file}`))
  const out: Loaded[] = []

  for (const node of document.getRoot().listNodes()) {
    const m = node.getWorldMatrix()

    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const position = primitive.getAttribute('POSITION')!
      const normal = primitive.getAttribute('NORMAL')!
      const uv1 = primitive.getAttribute('TEXCOORD_1')
      const n = position.getCount()
      const positions = new Float32Array(n * 3)
      const normals = new Float32Array(n * 3)

      for (let i = 0; i < n; i += 1) {
        const [x, y, z] = position.getElement(i, [0, 0, 0]) as [number, number, number]
        positions.set([m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]], i * 3)
        const [a, b, c] = normal.getElement(i, [0, 0, 0]) as [number, number, number]
        normals.set([m[0] * a + m[4] * b + m[8] * c, m[1] * a + m[5] * b + m[9] * c, m[2] * a + m[6] * b + m[10] * c], i * 3)
      }

      out.push({
        name: node.getName(),
        part: { positions, normals, printUv: uv1 ? (uv1.getArray() as Float32Array) : new Float32Array(n * 2).fill(-1), index: primitive.getIndices()?.getArray() ?? null },
      })
    }
  }

  return { manifest, parts: out }
}

const cloth = (parts: Loaded[]) => parts.filter((entry) => !/collar|hardware/.test(entry.name)).map((entry) => entry.part)

describe('the neckline a collar is sewn to', () => {
  test('the tee, dress, crop top, vest and trucker have one: round the neck, at the top, the right length', async () => {
    for (const garmentId of ['tee', 'dress', 'crop', 'vest', 'trucker']) {
      const { manifest, parts } = await loadGarment({ garmentId })
      const neck = findNeckline({ parts: cloth(parts) })
      expect(neck.ok, garmentId).toBe(true)
      if (!neck.ok) continue
      const top = manifest.geometry.bounds?.max[1] ?? Math.max(...neck.loop.map((p) => p[1]))
      // Within a hand's width of the top, and between a child's and a wide boat neck.
      expect(Math.min(...neck.loop.map((p) => p[1])), garmentId).toBeGreaterThan(top - 0.3)
      expect(neck.length, garmentId).toBeGreaterThan(0.35)
      expect(neck.length, garmentId).toBeLessThan(0.8)
      // It starts at the front centre.
      expect(neck.loop[0]![2], garmentId).toBeGreaterThan(neck.axis[1])
    }
  }, 60_000)

  test('the hoodie (hood sewn in), the bomber (collar sewn in), the coat and the trousers have none', async () => {
    for (const garmentId of ['hoodie', 'bomber', 'coat', 'trousers']) {
      const { parts } = await loadGarment({ garmentId })
      expect(findNeckline({ parts: cloth(parts) }).ok, garmentId).toBe(false)
    }
  }, 60_000)
})

describe('a panel point on the model', () => {
  test('the tee’s front centre lands on its front, facing out, and its panels measure as a tee', async () => {
    const { manifest, parts } = await loadGarment({ garmentId: 'tee' })
    const rects = Object.fromEntries(Object.values(manifest.regions).map((region) => [region.renderPanel, region.uv]))
    const map = createSurfaceMap({ parts: cloth(parts), rects })
    const chest = map.locate('front', 0.5, 0.7)!
    expect(chest).not.toBeNull()
    // The front faces +z.
    expect(chest.point[2]).toBeGreaterThan(map.axis[1])
    expect(chest.normal[2]).toBeGreaterThan(0.7)
    const back = map.locate('back', 0.5, 0.7)!
    expect(back.point[2]).toBeLessThan(map.axis[1])
    expect(back.normal[2]).toBeLessThan(-0.7)
    // About half a metre across and three-quarters of one down: a tee's front.
    const front = map.scale("front")!
    expect(front.mmX).toBeGreaterThan(380)
    expect(front.mmX).toBeLessThan(700)
    expect(front.mmY).toBeGreaterThan(500)
    expect(front.mmY).toBeLessThan(900)
    // A step across the panel is the measured share of it on the cloth.
    const left = map.locate('front', 0.4, 0.5)!.point
    const right = map.locate('front', 0.6, 0.5)!.point
    expect(Math.hypot(left[0] - right[0], left[1] - right[1], left[2] - right[2]) * 1000).toBeCloseTo(front.mmX * 0.2, -1.5)
  }, 60_000)

  test('a hoodie and a coat with thickness give the outside of the cloth', async () => {
    for (const garmentId of ['hoodie', 'coat']) {
      const { manifest, parts } = await loadGarment({ garmentId })
      const rects = Object.fromEntries(Object.values(manifest.regions).map((region) => [region.renderPanel, region.uv]))
      const map = createSurfaceMap({ parts: cloth(parts), rects })
      const hit = map.locate('front', 0.5, 0.55)
      expect(hit, garmentId).not.toBeNull()
      expect(hit!.normal[2], garmentId).toBeGreaterThan(0.5)
    }
  }, 60_000)
})

describe('pockets and buttons that look made (6.2)', () => {
  async function onModel({ garmentId }: { garmentId: string }) {
    const { manifest, parts } = await loadGarment({ garmentId })
    const rects = Object.fromEntries(Object.values(manifest.regions).map((region) => [region.renderPanel, region.uv]))
    const used = cloth(parts)
    const map = createSurfaceMap({ parts: used, rects })
    return { map, hosts: used.map(() => ({ extra: [] })), scale: map.scale('front')! }
  }

  const look = (preset: TrimPresetId, x: number, y: number): GarmentPocket => ({ id: preset, panel: 'front', x, y, ...(TRIM_PRESETS[preset].look as PocketLook) }) as GarmentPocket

  test('a chest pocket stands off the cloth with a shadow round it, a lip and topstitching; a label is flatter with none', async () => {
    const { map, hosts, scale } = await onModel({ garmentId: 'tee' })
    const pocket = buildPocket({ pocket: look('chest-pocket', 0.65, 0.68), scale, map, hosts })!
    expect(pocket).not.toBeNull()
    expect(pocket.shadow).not.toBeNull()
    // The shadow carries its own alpha, darkest at the pocket's edge.
    const colors = pocket.shadow!.getAttribute('color')
    expect(colors.itemSize).toBe(4)
    const alphas = Array.from({ length: colors.count }, (_, k) => colors.getW(k))
    expect(Math.max(...alphas)).toBeGreaterThan(0.3)
    expect(Math.min(...alphas)).toBe(0)
    expect(pocket.lip).not.toBeNull()
    expect(pocket.dashes.length).toBeGreaterThan(40)
    expect(pocket.flap).toBeNull()

    const label = buildPocket({ pocket: look('woven-label', 0.7, 0.12), scale, map, hosts })!
    expect(label.lip).toBeNull()
    expect(label.flap).toBeNull()
    // Sewn all round: stitched on every side.
    expect(label.dashes.length).toBeGreaterThan(10)
  }, 60_000)

  test('a cargo pocket on the trousers gets its flap over the mouth, a button on the flap and pleat stitching', async () => {
    const { map, hosts, scale } = await onModel({ garmentId: 'trousers' })
    const plain = buildPocket({ pocket: { ...look('cargo-pocket', 0.5, 0.5), flap: undefined, pleat: undefined }, scale, map, hosts })!
    const cargo = buildPocket({ pocket: look('cargo-pocket', 0.5, 0.5), scale, map, hosts })!
    expect(cargo.flap).not.toBeNull()
    expect(cargo.flapButton).not.toBeNull()
    // The button is on the flap, above the pocket's middle.
    expect(cargo.flapButton!.y).toBeGreaterThan(0.5)
    expect(cargo.dashes.length).toBeGreaterThan(plain.dashes.length)
  }, 60_000)

  test('a button’s profile has a raised rim above its dished face, and a bevel to its foot', () => {
    const heights = BUTTON_PROFILE.map(([, h]) => h)
    const rim = Math.max(...heights)
    expect(rim).toBeGreaterThan(BUTTON_PROFILE[0]![1] * 2)
    // The rim is near the edge, not the middle; the outside falls away to the cloth.
    const at = heights.indexOf(rim)
    expect(BUTTON_PROFILE[at]![0]).toBeGreaterThan(0.005)
    expect(BUTTON_PROFILE.at(-1)![1]).toBe(0)
    const shapes = buttonShapes()
    expect(shapes.shadow).toBeDefined()
  })
})

describe('drawstrings, zips and belt loops on the models (12 Dec)', () => {
  async function onModel({ garmentId, version }: { garmentId: string; version?: number }) {
    const { manifest, parts } = await loadGarment({ garmentId, version })
    const rects = Object.fromEntries(Object.values(manifest.regions).map((region) => [region.renderPanel, region.uv]))
    const used = cloth(parts)
    const map = createSurfaceMap({ parts: used, rects })
    const scale = map.scale('front')!
    // As the studio tells cloth (`GarmentTrims.tsx`) and places one: at the top of the front's cloth, centred.
    const onCloth = map.covers
    const spot = (kind: GarmentFitting['kind']) => fittingSpot({ kind, garmentId, panel: 'front', centreX: 0.5, scale, onCloth })
    const fitting = (kind: GarmentFitting['kind'], at: { x: number; y: number }): GarmentFitting => ({ id: kind, kind, panel: 'front', ...at, ...fittingDefaults({ kind, garmentId }) })
    return { map, hosts: used.map(() => ({ extra: [] })), scale, spot, fitting }
  }

  test('a hoodie’s drawstring: two eyelets near the neckline and cords that hang their length down the front', async () => {
    const { map, hosts, scale, spot, fitting } = await onModel({ garmentId: 'hoodie' })
    const at = spot('drawstring')!
    expect(at).not.toBeNull()
    // Near the top of the front.
    expect(at.y).toBeGreaterThan(0.6)
    const drawstring = fitting('drawstring', at)
    const built = buildFitting({ fitting: drawstring, scale, map, hosts })!
    expect(built.eyelets).toHaveLength(2)
    expect(built.aglets).toHaveLength(2)
    expect(built.cord).not.toBeNull()
    const eyelet = map.locate('front', at.x, at.y)!.point
    const cord = built.cord!.getAttribute('position')
    const ys = Array.from({ length: cord.count }, (_, k) => cord.getY(k))
    // The cords fall most of their 24 cm below the eyelets, but no further.
    const fall = eyelet[1] - Math.min(...ys)
    expect(fall).toBeGreaterThan(0.17)
    expect(fall).toBeLessThan(0.26)
    // Light: a few thousand vertices for both cords.
    expect(cord.count).toBeLessThan(4000)
  }, 60_000)

  test('a hoodie’s front zip: tape on the cloth, a tooth every 1.6 mm, stops, slider and pull', async () => {
    const { map, hosts, scale, fitting } = await onModel({ garmentId: 'hoodie' })
    const zip = fitting('zip', { x: 0.5, y: 0.45 })
    expect(zip.across).toBeUndefined()
    const built = buildFitting({ fitting: zip, scale, map, hosts })!
    expect(built.cloth).not.toBeNull()
    expect(built.teeth.length).toBeGreaterThan(zip.w / 1.6 - 20)
    expect(built.metal).not.toBeNull()
    // Stitched down both edges of the tape.
    expect(built.dashes.length).toBeGreaterThan((zip.w / 4.6) * 1.6)
    expect(built.shadow).not.toBeNull()
  }, 60_000)

  test('trousers’ belt loops at the waist: one strip per loop, bar-tacked at both ends', async () => {
    const { map, hosts, scale, spot, fitting } = await onModel({ garmentId: 'trousers' })
    const at = spot('belt-loops')!
    expect(at.y).toBeGreaterThan(0.85)
    const loops = fitting('belt-loops', at)
    const built = buildFitting({ fitting: loops, scale, map, hosts })!
    expect(built.cloth).not.toBeNull()
    expect(built.dashes).toHaveLength(4 * (loops.count ?? 0))
    // Standing off the cloth in the middle for a belt.
    const loop = built.cloth!.getAttribute('position')
    expect(loop.count).toBeGreaterThan(0)
    // A drawstring at the trousers' waist too.
    const drawstring = buildFitting({ fitting: fitting('drawstring', spot('drawstring')!), scale, map, hosts })!
    expect(drawstring.eyelets).toHaveLength(2)
  }, 60_000)

  /**
   * Belt loops sat on the waist's very edge, their tops 0.2–0.4 mm above
   * it (15 Dec): the waist line was read through the surface map's snap,
   * which reaches about 15 mm past a free edge on the trousers, so loops
   * placed 8 mm under it started above the cloth and their top rows piled
   * onto the edge. Each loop's top now sits under the waist edge above it,
   * in 3D, by about the 8 mm the placement asks for. On the trousers saved
   * designs keep (`@1`) and the ones with a seat and thighs (`@2`, 15 Dec).
   */
  test.each([1, 2])('trousers @%i: belt loops sit on the waistband, their tops under its edge', async (version) => {
    const { map, hosts, scale, spot, fitting } = await onModel({ garmentId: 'trousers', version })
    const loops = fitting('belt-loops', spot('belt-loops')!)
    const built = buildFitting({ fitting: loops, scale, map, hosts })!
    const strip = built.cloth!.getAttribute('position')
    const below: number[] = []

    for (const offset of beltLoopOffsets(loops)) {
      const x = loops.x + offset / scale.mmX
      const middle = map.locate('front', x, loops.y)!.point
      // The waist's edge above the loop, in 3D: the first cloth down the panel's line (snapped onto the edge).
      let edge = -Infinity
      for (let y = 1; y > loops.y && edge === -Infinity; y -= 0.0025) edge = map.locate('front', x, y)?.point[1] ?? -Infinity
      let top = -Infinity
      for (let k = 0; k < strip.count; k += 1) {
        if (Math.abs(strip.getX(k) - middle[0]) < 0.008 && Math.abs(strip.getZ(k) - middle[2]) < 0.02) top = Math.max(top, strip.getY(k))
      }
      below.push(Math.round((edge - top) * 10000) / 10)
    }

    // Millimetres from each loop's top down from the edge.
    for (const mm of below) {
      expect(mm, below.join(', ')).toBeGreaterThan(5)
      expect(mm, below.join(', ')).toBeLessThan(12)
    }
  }, 60_000)

  test('off the cloth, nothing is built', async () => {
    const { map, hosts, scale, fitting } = await onModel({ garmentId: 'trousers' })
    // Somewhere on the front's panel with no cloth (between the legs, or past the edge).
    const grid = Array.from({ length: 400 }, (_, k) => ({ x: (k % 20) / 20 + 0.025, y: Math.floor(k / 20) / 20 + 0.025 }))
    const bare = grid.find((at) => map.locate('front', at.x, at.y) === null)!
    expect(bare).toBeDefined()
    expect(buildFitting({ fitting: fitting('zip', bare), scale, map, hosts })).toBeNull()
  }, 60_000)
})

describe('more trims on the real models (15 Dec)', () => {
  async function onModel({ garmentId }: { garmentId: string }) {
    const { manifest, parts } = await loadGarment({ garmentId })
    const rects = Object.fromEntries(Object.values(manifest.regions).map((region) => [region.renderPanel, region.uv]))
    const used = cloth(parts)
    const map = createSurfaceMap({ parts: used, rects })
    return { used, map, hosts: used.map(() => ({ extra: [] })), scale: map.scale('front')! }
  }

  test('the tee’s sleeve ends take cuffs running on out along each sleeve, and its hem a band running down', async () => {
    const { used } = await onModel({ garmentId: 'tee' })
    const cuffs = findCuffs({ parts: used })
    expect(cuffs.ok).toBe(true)
    if (!cuffs.ok) return
    expect(cuffs.edges).toHaveLength(2)
    const sides = cuffs.edges.map((edge) => Math.sign(edge.loop.reduce((sum, p) => sum + p[0], 0)))
    expect(sides.sort()).toEqual([-1, 1])

    for (const edge of cuffs.edges) {
      // A short sleeve's end: 25 to 50 cm round, and the band runs away from the body, outward and down.
      expect(edge.length).toBeGreaterThan(0.25)
      expect(edge.length).toBeLessThan(0.5)
      const centre = edge.loop.reduce((sum, p) => sum + p[0] / edge.loop.length, 0)
      expect(Math.sign(edge.along[0])).toBe(Math.sign(centre))
      expect(edge.along[1]).toBeLessThan(0)
      // The band: every vertex past the sleeve's end, at most its depth (and the rib's roll) along.
      const band = bandGeometry({ loop: edge.loop, along: edge.along, heightMm: 60 }).getAttribute('position')
      const plane = edge.loop.reduce((sum, p) => sum + (p[0] * edge.along[0] + p[1] * edge.along[1] + p[2] * edge.along[2]) / edge.loop.length, 0)
      let furthest = -Infinity
      for (let k = 0; k < band.count; k += 1) furthest = Math.max(furthest, band.getX(k) * edge.along[0] + band.getY(k) * edge.along[1] + band.getZ(k) * edge.along[2] - plane)
      expect(furthest).toBeGreaterThan(0.05)
      expect(furthest).toBeLessThan(0.075)
    }

    const hem = findHem({ parts: used })
    expect(hem.ok && hem.edges[0]!.length).toBeGreaterThan(0.8)
    expect(hem.ok && hem.edges[0]!.along).toEqual([0, -1, 0])
  }, 60_000)

  test('garments whose ends are finished all round (with thickness) have no edge to knit a band to', async () => {
    for (const garmentId of ['hoodie', 'coat']) {
      const { used } = await onModel({ garmentId })
      expect(findCuffs({ parts: used }).ok, garmentId).toBe(false)
      expect(findHem({ parts: used }).ok, garmentId).toBe(false)
    }
  }, 60_000)

  test('a patch stands off the cloth thicker than a label, stitched round close to its edge, its words on a face of their own', async () => {
    const { map, hosts, scale } = await onModel({ garmentId: 'tee' })
    const base = { id: 'patch-1', panel: 'front', x: 0.5, y: 0.6, w: 80, h: 80, sewn: [...ALL_EDGES], color: '#6e2028', style: 'patch', ink: '#efe8d8' } as GarmentPocket

    for (const shape of [undefined, 'circle', 'shield'] as const) {
      const patch = buildPocket({ pocket: { ...base, ...(shape ? { shape } : {}), text: 'FLV' }, scale, map, hosts })!
      expect(patch, shape).not.toBeNull()
      // No mouth: no lip; a contact shadow round it; a border of close-set stitches all the way round.
      expect(patch.lip).toBeNull()
      expect(patch.shadow).not.toBeNull()
      expect(patch.dashes.length, shape).toBeGreaterThan(70)
      // Its art: a face with UVs across the patch's box.
      const uv = patch.art!.getAttribute('uv')
      let [lo, hi] = [Infinity, -Infinity]
      for (let k = 0; k < uv.count; k += 1) [lo, hi] = [Math.min(lo, uv.getX(k)), Math.max(hi, uv.getX(k))]
      expect(lo).toBeGreaterThanOrEqual(-0.01)
      expect(hi).toBeLessThanOrEqual(1.01)
    }

    // Without words or a graphic, no art face.
    expect(buildPocket({ pocket: base, scale, map, hosts })!.art).toBeNull()
    // Thicker than a woven label: its top stands further off the cloth.
    const height = (pocket: GarmentPocket) => {
      const built = buildPocket({ pocket, scale, map, hosts })!
      const hit = map.locate('front', pocket.x, pocket.y)!
      const position = built.patch.getAttribute('position')
      let most = 0
      for (let k = 0; k < position.count; k += 1) most = Math.max(most, (position.getX(k) - hit.point[0]) * hit.normal[0] + (position.getY(k) - hit.point[1]) * hit.normal[1] + (position.getZ(k) - hit.point[2]) * hit.normal[2])
      return most
    }
    expect(height(base)).toBeGreaterThan(height({ ...base, style: 'label', w: 60, h: 30, color: undefined, ink: undefined } as GarmentPocket) + 0.0005)
  }, 60_000)

  test('rivets and snaps are metal 15 mm across as a button is, so they size alike; a rivet domes, a snap is flat with a ring', () => {
    const studs = studShapes()
    const radius = (profile: readonly (readonly [number, number])[]) => Math.max(...profile.map(([r]) => r))
    expect(radius(RIVET_PROFILE)).toBeCloseTo(radius(BUTTON_PROFILE), 3)
    expect(radius(SNAP_PROFILE)).toBeCloseTo(radius(BUTTON_PROFILE), 3)
    // The rivet's crown rises well above its flange; the snap's face is level, with one pressed ring.
    expect(Math.max(...RIVET_PROFILE.map(([, h]) => h))).toBeGreaterThan(RIVET_PROFILE.at(-3)![1] * 2)
    const dips = SNAP_PROFILE.slice(1, -1).filter(([, h], k) => h < SNAP_PROFILE[k]![1] && h < SNAP_PROFILE[k + 2]![1])
    expect(dips.length).toBe(1)
    expect(studs.rivet.getAttribute('position').count).toBeGreaterThan(100)
    expect(studs.snap.getAttribute('position').count).toBeGreaterThan(100)

    // Faces out: the cap's normals point up and the rim's away from the middle. Turned the
    // other way a stud is inside out and its face shows the far wall, dark (evidence, 15 Dec).
    for (const geometry of [studs.rivet, studs.snap]) {
      const position = geometry.getAttribute('position')
      const normal = geometry.getAttribute('normal')
      let wrong = 0

      for (let k = 0; k < position.count; k += 1) {
        const r = Math.hypot(position.getX(k), position.getZ(k))
        if (r < 0.002 && normal.getY(k) <= 0) wrong += 1
        if (r > 0.007 && position.getX(k) * normal.getX(k) + position.getZ(k) * normal.getZ(k) <= 0) wrong += 1
      }

      expect(wrong).toBe(0)
    }
  })
})
