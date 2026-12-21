import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { describe, expect, test } from 'vitest'

import { isOpen, sheetsOf } from '../../scripts/cloth-sheets.mjs'
import { measure } from '../../scripts/print-coverage.mjs'
import { SLEEVES_FROM_BODY_SINCE } from '../../scripts/print-space-rules.mjs'
import { createEmptyCanonicalDocument } from './canonical-document'
import { listRailGarments } from './garments'
import { resolveTemplate, type TemplateManifest } from './template-manifest'
import { canUpgradeTemplate, upgradeCopy, upgradeKeepsSize, upgradeToCurrentTemplate } from './template-upgrade'

/** Node's file reader; tests run in Vitest, not the browser bundle. */
async function readBytes({ path }: { path: string }) {
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in
    'node:fs'
  )) as { readFileSync: (filePath: string) => Uint8Array<ArrayBuffer> }
  return readFileSync(path)
}

/** A garment whose cloth is a thick shell: its outside prints all over, its lining stays plain (client, 19 Dec). */
const manifestOf = ({ id, version }: { id: string; version: number }) => {
  const resolved = resolveTemplate({ id, version })
  if (!resolved.ok) throw new Error(`${id}@${version}`)
  return resolved.manifest
}
// The garments that got the zip jacket's treatment after it; its own checks are in `glb-templates.test.ts` (it prints both faces).
// The T-shirt's @8 is @7's one-layer model and print UVs with only its print space new: `glb-templates.test.ts`
// and `print-space-sleeves.test.ts` hold it.
const SHELLS = Object.entries(SLEEVES_FROM_BODY_SINCE)
  .filter(([id]) => id !== 'coat' && id !== 'tee-crew-short')
  .map(([id, version]) => ({ id, V1: manifestOf({ id, version: version - 1 }), V2: manifestOf({ id, version }) }))

/**
 * Per piece of cloth, in every node but the hardware: how much of each of its
 * two sheets prints, by area, the sheet that prints most first, and which
 * panel it prints on.
 */
async function printedSheets({ file, regions }: { file: string; regions: TemplateManifest['regions'] }) {
  // @ts-expect-error untyped CommonJS module
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(await readBytes({ path: `public${file}` }))
  const pieces: Array<{ name: string; area: number; shares: number[]; panels: string[]; printed: number; open: boolean }> = []

  for (const node of document.getRoot().listNodes()) {
    if (node.getName().startsWith('hardware')) continue
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const world = primitive.getAttribute('POSITION')!.getArray()!
      const indices = primitive.getIndices()!.getArray()!
      const uv = primitive.getAttribute('TEXCOORD_1')!
      for (const [piece, sheets] of sheetsOf({ name: node.getName(), primitive, world, pieces: shellsOf({ world, indices }) })) {
        const panels = new Set<string>()
        const shares = sheets.map((sheet) => {
          let printed = 0
          for (const { triangle, area } of sheet.triangles) {
            const [u, v] = uv.getElement(indices[triangle * 3]!, [0, 0]) as [number, number]
            if (u < 0) continue
            printed += area
            for (const [panel, { uv: rect }] of Object.entries(regions)) {
              if (u >= rect.u0 && u <= rect.u1 && v >= rect.v0 && v <= rect.v1) panels.add(panel)
            }
          }
          return printed / sheet.area
        })
        // In square metres, whatever the model's own units.
        pieces.push({ name: `${node.getName()} ${piece}`, area: Math.max(...sheets.map((sheet) => sheet.area)) * node.getWorldScale()[0] ** 2, shares: [...shares].sort((one, two) => two - one), panels: [...panels], printed: shares.reduce((sum, share, at) => sum + share * sheets[at]!.area, 0) / sheets.reduce((sum, { area }) => sum + area, 0), open: sheets.length === 1 && isOpen(sheets[0]!) })
      }
    }
  }

  return pieces
}

/** A hood's plain inside shows wide open from the front. */
const HOOD_SEEN = 0.7

/** Connected pieces of cloth: triangles whose corners share a place are one shell's. */
function shellsOf({ world, indices }: { world: ArrayLike<number>; indices: ArrayLike<number> }) {
  const parent = Int32Array.from({ length: world.length / 3 }, (_, index) => index)
  const find = (index: number) => {
    let at = index
    while (parent[at] !== at) at = parent[at] = parent[parent[at]!]!
    return at
  }
  const seen = new Map<string, number>()
  for (let index = 0; index < parent.length; index += 1) {
    const key = [0, 1, 2].map((k) => Math.round(world[index * 3 + k]! * 1e5)).join()
    const first = seen.get(key)
    if (first === undefined) seen.set(key, index)
    else parent[find(index)] = find(first)
  }
  for (let at = 0; at < indices.length; at += 3) {
    parent[find(indices[at + 1]!)] = find(indices[at]!)
    parent[find(indices[at + 2]!)] = find(indices[at]!)
  }
  return Int32Array.from({ length: indices.length / 3 }, (_, triangle) => find(indices[triangle * 3]!))
}

/**
 * Printed all round (client, 19 Dec: "some areas have not been fully
 * colored"): @1 printed flat views, so cloth turned away from them stayed
 * bare. `scripts/print-coverage.mjs` measures the same by what a camera sees.
 */
describe.each(SHELLS)('$id@2 prints all round, and its inside stays plain', ({ id, V1, V2 }) => {
  test('every piece of cloth, on every panel, prints its outside and not its lining', async () => {
    const panels = new Set<string>()

    for (const { name, area, shares, printed, open, panels: on } of await printedSheets({ file: V2.geometry.file, regions: V2.regions })) {
      for (const panel of on) panels.add(panel)
      const where = `${name} (${on.join(', ')})`
      // Cloth with no thickness has one side to print.
      if (open) {
        expect(printed, where).toBeGreaterThanOrEqual(0.99)
        continue
      }
      // Of thick cloth, one side of the two: half its area and the turned edge, and a lapel or a collar a part of its lining too.
      expect(printed, where).toBeGreaterThan(0.4)
      if (area > 0.02) expect(printed, where).toBeLessThan(0.75)
      // Where the two sides are told apart by their fabric, the outer one prints to the edge.
      if (shares.length === 2 && shares[0]! > 0.8) expect(shares[0], `${where} outside`).toBeGreaterThanOrEqual(0.99)
    }
    expect([...panels].sort()).toEqual(Object.keys(V2.regions).sort())
  }, 30_000)

  test('what cameras all round it see prints, on the body and each sleeve, where @1 left more bare', async () => {
    const [before, after] = await Promise.all([measure({ key: `${id}@${V1.version}`, quick: true }), measure({ key: `${id}@${V2.version}`, quick: true })])

    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort())
    for (const [part, { seen }] of Object.entries(after)) {
      // The rest is the plain inside, in a neck, a cuff or an open front.
      expect(seen, part).toBeGreaterThanOrEqual(part.startsWith('hood') ? HOOD_SEEN : 0.965)
      expect(seen, part).toBeGreaterThan(before[part]!.seen)
    }
  }, 120_000)

  test('the panels keep @1\'s names and render panels; the sleeves are mirror images of one size', () => {
    for (const panel of Object.keys(V1.regions) as Array<keyof typeof V1.regions>) {
      expect(V2.regions[panel]!.renderPanel).toBe(V1.regions[panel]!.renderPanel)
      expect(V2.regions[panel]!.renderMirrorX).toBe(V1.regions[panel]!.renderMirrorX)
    }
    const { left, right } = V2.regions
    expect(right!.uv.u1 - right!.uv.u0).toBeCloseTo(left!.uv.u1 - left!.uv.u0, 5)
    expect(right!.uv.v1 - right!.uv.v0).toBeCloseTo(left!.uv.v1 - left!.uv.v0, 5)
  })

  test('@1, kept for the designs pinned to it, still resolves and its GLB is unchanged', async () => {
    expect(resolveTemplate({ id, version: 1 })).toEqual({ ok: true, manifest: V1 })
    const digest = await crypto.subtle.digest('SHA-256', await readBytes({ path: `public${V1.geometry.file}` }))
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    expect(sha256).toBe(V1.geometry.sha256)
  })
})

describe.each(SHELLS)('the $id @1 to @2: what a saved design is offered', ({ id }) => {
  function savedOn({ version }: { version: number }) {
    const document = createEmptyCanonicalDocument({ templateId: id, version })
    document.panels.front!.layers.push({ id: 'word-front', kind: 'text', content: 'ONE', face: 'display', color: '#111111', visible: true, opacity: 1, x: 0.4, y: 0.6, scale: 0.2, rotation: 0.2 })
    document.panels.left!.layers.push({ id: 'word-sleeve', kind: 'text', content: 'L', face: 'sans', color: '#111111', visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 0.05, rotation: 0 })
    return document
  }

  test('a design saved on @1 stays on it until moved; new designs get @2', () => {
    expect(createEmptyCanonicalDocument({ templateId: id }).template).toEqual({ id, version: 2 })
    const saved = savedOn({ version: 1 })
    expect(resolveTemplate(saved.template).ok).toBe(true)
    expect(canUpgradeTemplate({ document: saved })).toBe(true)
    expect(upgradeKeepsSize({ document: saved })).toBe(true)
  })

  test('moved, each mark keeps its distance from the middle and its size on the cloth', () => {
    const [v1, v2] = [resolveTemplate({ id, version: 1 }), resolveTemplate({ id, version: 2 })]
    if (!v1.ok || !v2.ok) throw new Error(`${id} versions`)
    const moved = upgradeToCurrentTemplate({ document: savedOn({ version: 1 }) })
    if (!moved.ok) throw new Error('not moved')
    expect(moved.document.template).toEqual({ id, version: 2 })
    for (const [panel, mark, x, scale] of [['front', 'word-front', 0.4, 0.2], ['left', 'word-sleeve', 0.5, 0.05]] as const) {
      const [a, b] = [v1.manifest.regions[panel]!, v2.manifest.regions[panel]!]
      const layer = moved.document.panels[panel]!.layers.find((entry) => entry.id === mark) as { x: number; scale: number }
      expect((layer.x - 0.5) * b.surface!.panelAspect, panel).toBeCloseTo((x - 0.5) * a.surface!.panelAspect, 6)
      const perHeight = (manifest: typeof v1.manifest, region: typeof a) => (region.uv.v1 - region.uv.v0) * manifest.atlas.height
      expect(layer.scale / perHeight(v2.manifest, b), panel).toBeCloseTo(scale / perHeight(v1.manifest, a), 8)
    }
    expect(canUpgradeTemplate({ document: moved.document })).toBe(false)
  })

  test('the offer names the garment and says what is new', () => {
    const garmentName = listRailGarments().find((garment) => garment.id === id)!.label
    const copy = upgradeCopy({ templateId: id, keepsSize: true })
    expect(copy.offer).toContain(`This design is on our earlier ${garmentName}.`)
    expect(copy.offer).toMatch(/prints? right round the body, both sleeves/)
    expect(copy.offer).toContain('meets the body’s at the shoulder')
    expect(copy.button).toBe(`Use the new ${garmentName}`)
  })
})
