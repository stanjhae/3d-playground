import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions'
import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, validateCanonicalDocument } from '../canonical-document'
import { isCanonicalGarment } from '../concept-flags'
import { garmentCredit, garmentPanels } from '../garments'
import { HOUSE_COPY } from '../house-copy'
import { toRenderDocument } from '../render-projection'
import { resolveTemplate, TEE_CREW_SHORT_V3, templateForGarment, type TemplateManifest } from '../template-manifest'
import { HOODIE_V2 } from './hoodie-v2'
import { TEE_CREW_SHORT_V4 } from './tee-v4'
import { TEE_CREW_SHORT_V5 } from './tee-v5'
import { TEE_CREW_SHORT_V6 } from './tee-v6'
import { TEE_CREW_SHORT_V7 } from './tee-v7'
import { TEE_CREW_SHORT_V8 } from './tee-v8'
import { COAT_V1 } from './coat'
import { COAT_V2 } from './coat-v2'
import { GOWN_V1 } from './gown'
import { GOWN_V2 } from './gown-v2'
import { MIXED_V2 } from './mixed-v2'
import { OVERALL_V1 } from './overall'
import { OVERALL_V2 } from './overall-v2'
import { SLIP_V1 } from './slip'
import { SLIP_V2 } from './slip-v2'
import { SUIT_V2 } from './suit-v2'
import { TAILORED_V2 } from './tailored-v2'
import { VEST_V1 } from './vest'
import { BOMBER_V1 } from './bomber'
import { CROP_V1 } from './crop'
import { TRUCKER_V1 } from './trucker'
import { DRESS_V1 } from './dress'
import { TROUSERS_V1 } from './trousers'
import { TROUSERS_V2 } from './trousers-v2'

/** Node's file reader; tests run in Vitest, not the browser bundle. */
async function readBytes({ path }: { path: string }) {
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in
    'node:fs'
  )) as { readFileSync: (filePath: string) => Uint8Array<ArrayBuffer> }
  return readFileSync(path)
}

function glbJson({ bytes }: { bytes: Uint8Array }) {
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(12, true)
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as {
    nodes: Array<{ name?: string; mesh?: number }>
    meshes: Array<{ primitives: Array<{ attributes: Record<string, number> }> }>
  }
}

const TEMPLATES: Array<{ manifest: TemplateManifest; panels: string[] }> = [
  { manifest: HOODIE_V2, panels: ['front', 'back', 'left', 'right', 'hood-left', 'hood-right'] },
  { manifest: TEE_CREW_SHORT_V8, panels: ['front', 'back', 'left', 'right'] },
  { manifest: MIXED_V2, panels: ['front', 'back', 'left', 'right'] },
  { manifest: COAT_V2, panels: ['front', 'back', 'left', 'right'] },
  { manifest: SUIT_V2, panels: ['front', 'back', 'left', 'right'] },
  { manifest: TAILORED_V2, panels: ['front', 'back', 'left', 'right'] },
  { manifest: SLIP_V2, panels: ['front', 'back'] },
  { manifest: OVERALL_V2, panels: ['front', 'back'] },
  { manifest: GOWN_V2, panels: ['front', 'back'] },
  // From a download, prepared for the studio (scripts/prepare-sourced-garment.mjs).
  { manifest: BOMBER_V1, panels: ['front', 'back', 'left', 'right'] },
  // Roadmap D1: baked from their pattern recipes.
  { manifest: VEST_V1, panels: ['front', 'back'] },
  { manifest: CROP_V1, panels: ['front', 'back', 'left', 'right'] },
  { manifest: DRESS_V1, panels: ['front', 'back'] },
  { manifest: TROUSERS_V2, panels: ['front', 'back'] },
]

describe.each(TEMPLATES)('$manifest.id@$manifest.version (real model)', ({ manifest, panels }) => {
  const GLB = `public${manifest.geometry.file}`
  const garmentId = manifest.garmentId

  test('pins the exact GLB it was built from', async () => {
    const digest = await crypto.subtle.digest('SHA-256', await readBytes({ path: GLB }))
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    expect(sha256).toBe(manifest.geometry.sha256)
  })

  test('is its garment, current and resolvable', () => {
    expect(templateForGarment({ garmentId })).toBe(manifest)
    expect(resolveTemplate({ id: manifest.id, version: manifest.version })).toEqual({ ok: true, manifest })
    expect(isCanonicalGarment({ garmentId: garmentId as 'tee' })).toBe(true)
  })

  test('lays each panel in its own rectangle of the atlas', () => {
    const rects = Object.values(manifest.regions).map((region) => region.uv)

    for (const rect of rects) {
      expect(rect.u0).toBeGreaterThanOrEqual(0)
      expect(rect.v0).toBeGreaterThanOrEqual(0)
      expect(rect.u1).toBeLessThanOrEqual(1)
      expect(rect.v1).toBeLessThanOrEqual(1)
      expect(rect.u1).toBeGreaterThan(rect.u0)
      expect(rect.v1).toBeGreaterThan(rect.v0)
    }

    rects.forEach((a, i) =>
      rects.slice(i + 1).forEach((b) => {
        const overlaps = a.u0 < b.u1 && b.u0 < a.u1 && a.v0 < b.v1 && b.v0 < a.v1
        expect(overlaps).toBe(false)
      }),
    )
  })

  test('keeps canonical x toward the wearer\'s left: only the back renders mirrored', () => {
    for (const [id, region] of Object.entries(manifest.regions)) {
      expect(region.renderMirrorX, id).toBe(id === 'back')
    }
  })

  test('names sleeves for the wearer and routes them like the tee: render `left` is the wearer\'s right', () => {
    const left = manifest.regions.left
    const right = manifest.regions.right

    if (!left || !right) {
      expect(left ?? right).toBeUndefined()
      return
    }

    // Canonical ids: the wearer's own sides (+x is the wearer's left).
    expect(left.center![0]).toBeGreaterThan(0)
    expect(right.center![0]).toBeLessThan(0)
    // Named as worn, in the house's words, like the tee's tabs.
    expect(left.label).toBe(HOUSE_COPY.wearerLeft)
    expect(right.label).toBe(HOUSE_COPY.wearerRight)
    // Render ids: the camera's, as on every tee version.
    expect(left.renderPanel).toBe(TEE_CREW_SHORT_V3.regions.left!.renderPanel)
    expect(right.renderPanel).toBe(TEE_CREW_SHORT_V3.regions.right!.renderPanel)
  })

  test('the editor lists its panels by render id, in the tee\'s order, each labelled for the wearer', () => {
    const listed = garmentPanels({ garmentId })
    const label = Object.fromEntries(Object.values(manifest.regions).map((region) => [region.renderPanel, region.label]))

    expect(listed.slice(0, 4).map((panel) => panel.id)).toEqual(['front', 'back', 'left', 'right'].filter((id) => id in label))
    for (const panel of listed) {
      expect(panel.label).toBe(label[panel.id])
    }
  })

  test('a mark on the wearer\'s right sleeve shows on the Right sleeve tab, and its preset frames that sleeve', () => {
    if (!('right' in manifest.regions)) {
      return
    }

    const document = createEmptyCanonicalDocument({ templateId: manifest.id })
    document.panels.right!.layers.push({
      id: 'mark',
      kind: 'text',
      content: 'R',
      face: 'sans',
      color: '#111111',
      x: 0.5,
      y: 0.5,
      scale: 0.2,
      rotation: 0,
      opacity: 1,
      visible: true,
    })
    const render = toRenderDocument({ document }).document
    const tab = garmentPanels({ garmentId }).find((panel) => panel.label === HOUSE_COPY.wearerRight)!

    expect(render.layers.find((layer) => layer.id === 'mark')).toMatchObject({ panel: tab.id })
    expect(render.panelUv![tab.id]).toEqual(manifest.regions.right!.uv)
    // The preset with the tab's id aims at the wearer's right, at −x.
    expect(render.modelFrame!.sleeves[tab.id as 'left']).toEqual(manifest.regions.right!.center)
    expect(manifest.regions.right!.center![0]).toBeLessThan(0)
  })

  test('each sleeve view frames the sleeve its preset names', () => {
    const render = toRenderDocument({ document: createEmptyCanonicalDocument({ templateId: manifest.id }) }).document
    const sleeves = render.modelFrame?.sleeves ?? {}

    if ('left' in manifest.regions) {
      // The `left` preset looks at −x, the wearer's right.
      expect(sleeves.left![0]).toBeLessThan(0)
      expect(sleeves.right![0]).toBeGreaterThan(0)
    } else {
      expect(sleeves).toEqual({})
    }
  })

  test('every printing node carries print UVs', async () => {
    const json = glbJson({ bytes: await readBytes({ path: GLB }) })
    const printing = new Set(Object.values(manifest.regions).flatMap((region) => region.mesh.split(' ')))

    for (const node of json.nodes) {
      if (node.mesh === undefined || !printing.has(node.name ?? '')) continue
      for (const primitive of json.meshes[node.mesh]!.primitives) {
        expect(primitive.attributes.TEXCOORD_1, node.name).toBeTypeOf('number')
      }
    }
  })

  test('a new design validates and lists the template panels', () => {
    const document = createEmptyCanonicalDocument({ templateId: manifest.id })

    expect(document.template).toEqual({ id: manifest.id, version: manifest.version })
    expect(Object.keys(document.panels)).toEqual(panels)
    expect(validateCanonicalDocument({ value: document }).ok).toBe(true)
    expect(garmentPanels({ garmentId }).map((panel) => panel.id).sort()).toEqual(
      Object.values(manifest.regions).map((region) => region.renderPanel).sort(),
    )
  })

  test('renders through its own rectangles at its own atlas size', () => {
    const document = createEmptyCanonicalDocument({ templateId: manifest.id })
    // The last panel: a sleeve where there is one, else the back.
    const panel = panels.at(-1)!
    document.panels[panel]!.layers.push({
      id: 'mark',
      kind: 'text',
      content: 'L',
      face: 'sans',
      color: '#111111',
      x: 0.5,
      y: 0.5,
      scale: 0.2,
      rotation: 0,
      opacity: 1,
      visible: true,
    })
    const render = toRenderDocument({ document }).document

    const route = manifest.regions[panel]!.renderPanel

    expect(render.garmentId).toBe(garmentId)
    expect(render.atlasSize).toBe(2048)
    expect(render.modelSrc).toBe(manifest.geometry.file)
    expect(render.panelUv?.[route]).toEqual(manifest.regions[panel]!.uv)
    // Each panel prints in its own rectangle, whatever its render id.
    expect(render.layers.find((layer) => layer.id === 'mark')).toMatchObject({ panel: route })
  })
})

describe('tee-crew-short@4, kept for the designs pinned to it', () => {
  test('still resolves, and its GLB is unchanged', async () => {
    expect(resolveTemplate({ id: 'tee-crew-short', version: 4 })).toEqual({ ok: true, manifest: TEE_CREW_SHORT_V4 })
    const digest = await crypto.subtle.digest('SHA-256', await readBytes({ path: `public${TEE_CREW_SHORT_V4.geometry.file}` }))
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    expect(sha256).toBe(TEE_CREW_SHORT_V4.geometry.sha256)
  })

  test('@5 wraps each sleeve all round where @4 printed it flat from the side', () => {
    for (const panel of ['left', 'right'] as const) {
      expect(TEE_CREW_SHORT_V4.regions[panel]!.notes[0]).toMatch(/^Planar print/)
      expect(TEE_CREW_SHORT_V5.regions[panel]!.notes[0]).toMatch(/^Wrapped all round/)
      // Unrolled, a sleeve is wider than it is long.
      expect(TEE_CREW_SHORT_V5.regions[panel]!.surface!.panelAspect).toBeGreaterThan(1)
    }

    expect(TEE_CREW_SHORT_V5.regions.front!.renderPanel).toBe(TEE_CREW_SHORT_V4.regions.front!.renderPanel)
    expect(TEE_CREW_SHORT_V5.regions.left!.renderPanel).toBe(TEE_CREW_SHORT_V4.regions.left!.renderPanel)
  })
})

describe('tee-crew-short@5, kept for the designs pinned to it', () => {
  test('still resolves, and its GLB is unchanged', async () => {
    expect(resolveTemplate({ id: 'tee-crew-short', version: 5 })).toEqual({ ok: true, manifest: TEE_CREW_SHORT_V5 })
    const digest = await crypto.subtle.digest('SHA-256', await readBytes({ path: `public${TEE_CREW_SHORT_V5.geometry.file}` }))
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    expect(sha256).toBe(TEE_CREW_SHORT_V5.geometry.sha256)
  })
})

/** Per mesh node: how many triangles, and how many print (their print UVs aren't −1). */
async function printedTriangles({ file }: { file: string }) {
  // @ts-expect-error untyped CommonJS module
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO()
    .registerExtensions([KHRDracoMeshCompression])
    .registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(await readBytes({ path: `public${file}` }))
  const out: Record<string, { triangles: number; printed: number }> = {}

  for (const node of document.getRoot().listNodes()) {
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const uv = primitive.getAttribute('TEXCOORD_1')!
      const indices = primitive.getIndices()!.getArray()!
      const entry = (out[node.getName()] ??= { triangles: 0, printed: 0 })

      for (let corner = 0; corner < indices.length; corner += 3) {
        entry.triangles += 1
        if (uv.getElement(indices[corner]!, [0, 0])[0]! >= 0) entry.printed += 1
      }
    }
  }

  return out
}

describe('tee-crew-short@6: the sides print (seam gaps, 17 Nov)', () => {
  test('front and back wrap round the body, so nearly all of the torso prints, where @5 left its sides bare', async () => {
    const v5 = await printedTriangles({ file: TEE_CREW_SHORT_V5.geometry.file })
    const v6 = await printedTriangles({ file: TEE_CREW_SHORT_V6.geometry.file })

    for (const node of ['body-front', 'body-back']) {
      const before = v5[node]!.printed / v5[node]!.triangles
      const after = v6[node]!.printed / v6[node]!.triangles
      // @5 dropped the cloth turned away from a flat view: about a sixth of each side.
      expect(before, node).toBeLessThan(0.9)
      // @6 leaves only a few triangles at the armhole and hem folds.
      expect(after, node).toBeGreaterThan(0.99)
    }

    // The sleeves' inner seam is unrolled too, so they print more than before.
    expect(v6['body-sleeves']!.printed).toBeGreaterThan(v5['body-sleeves']!.printed)
    // The collar is no panel, on either version.
    expect(v6['body-collar']!.printed).toBe(0)
  }, 30_000)

  test('front and back are unrolled to the side seams, and each panel carries its print-space frame', () => {
    for (const panel of ['front', 'back'] as const) {
      expect(TEE_CREW_SHORT_V5.regions[panel]!.notes[0]).toMatch(/^Planar print/)
      expect(TEE_CREW_SHORT_V6.regions[panel]!.notes[0]).toMatch(/^Wrapped round the body/)
      // Unrolled, the body is wider than its flat view.
      expect(TEE_CREW_SHORT_V6.regions[panel]!.surface!.panelAspect).toBeGreaterThan(TEE_CREW_SHORT_V5.regions[panel]!.surface!.panelAspect)
    }

    const perMetre = ({ uv, frame }: { uv: { v0: number; v1: number }; frame?: { y0: number; y1: number } }) => ((uv.v1 - uv.v0) * 2048) / (frame!.y1 - frame!.y0)
    for (const [id, region] of Object.entries(TEE_CREW_SHORT_V6.regions)) {
      const { frame, uv } = region
      expect(frame!.x1, id).toBeGreaterThan(frame!.x0)
      // One shared scale up the garment, so bands keep their width on every panel.
      expect(perMetre(region), id).toBeCloseTo(perMetre(TEE_CREW_SHORT_V6.regions.front!), 0)
      // Each rectangle has its frame's shape, except the back, which spans the front's seam-to-seam width.
      if (id !== 'back') expect((uv.u1 - uv.u0) / (uv.v1 - uv.v0), id).toBeCloseTo((frame!.x1 - frame!.x0) / (frame!.y1 - frame!.y0), 2)
    }

    // Canonical x runs toward the wearer's left on both from the wearer's
    // right seam to the left one, so a pattern phased from the origin meets
    // itself at both side seams.
    const { front, back } = TEE_CREW_SHORT_V6.regions
    expect(front!.frame!.x0).toBeLessThan(0)
    expect(front!.frame!.x1).toBeGreaterThan(0)
    expect([back!.frame!.x0, back!.frame!.x1]).toEqual([front!.frame!.x0, front!.frame!.x1])
    // The back's own arc is within a tenth of the front's.
    const backWidth = ((back!.uv.u1 - back!.uv.u0) * 2048) / perMetre(back!)
    expect(backWidth / (front!.frame!.x1 - front!.frame!.x0)).toBeGreaterThan(0.9)
    // The bake pads panels wider apart, so their edges can bleed (paint-atlas.ts).
    expect(TEE_CREW_SHORT_V6.regions.back!.uv.u0 * 2048).toBeGreaterThanOrEqual(16 - 1e-3)
  })

  test('renders the same panels as @5', () => {
    for (const panel of ['front', 'back', 'left', 'right'] as const) {
      expect(TEE_CREW_SHORT_V6.regions[panel]!.renderPanel).toBe(TEE_CREW_SHORT_V5.regions[panel]!.renderPanel)
      expect(TEE_CREW_SHORT_V6.regions[panel]!.renderMirrorX).toBe(TEE_CREW_SHORT_V5.regions[panel]!.renderMirrorX)
    }
  })
})

describe('tee-crew-short@6, kept for the designs pinned to it', () => {
  test('still resolves, and its GLB is unchanged', async () => {
    expect(resolveTemplate({ id: 'tee-crew-short', version: 6 })).toEqual({ ok: true, manifest: TEE_CREW_SHORT_V6 })
    const digest = await crypto.subtle.digest('SHA-256', await readBytes({ path: `public${TEE_CREW_SHORT_V6.geometry.file}` }))
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    expect(sha256).toBe(TEE_CREW_SHORT_V6.geometry.sha256)
  })
})

/**
 * Per sleeve and per body piece: the share of its cloth, by area, whose
 * triangles print. The two sleeves are one mesh node (`body-sleeves`), told
 * apart by side: the wearer's left at +x.
 */
async function printedArea({ file }: { file: string }) {
  // @ts-expect-error untyped CommonJS module
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO()
    .registerExtensions([KHRDracoMeshCompression])
    .registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(await readBytes({ path: `public${file}` }))
  const sums: Record<string, { area: number; printed: number }> = {}
  /** Per piece, sums for the correlation of printed triangles' height with their print v. */
  const rise: Record<string, number[]> = {}

  for (const node of document.getRoot().listNodes()) {
    const m = node.getWorldMatrix()
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const position = primitive.getAttribute('POSITION')!
      const uv = primitive.getAttribute('TEXCOORD_1')!
      const indices = primitive.getIndices()!.getArray()!
      const world = (index: number) => {
        const [x, y, z] = position.getElement(index, [0, 0, 0]) as [number, number, number]
        return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]] as const
      }

      for (let corner = 0; corner < indices.length; corner += 3) {
        const [a, b, c] = [world(indices[corner]!), world(indices[corner + 1]!), world(indices[corner + 2]!)]
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
        const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
        const area = Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2
        const name = node.getName() === 'body-sleeves' ? (a[0] + b[0] + c[0] > 0 ? 'left sleeve' : 'right sleeve') : node.getName()
        const entry = (sums[name] ??= { area: 0, printed: 0 })
        entry.area += area
        if (uv.getElement(indices[corner]!, [0, 0])[0]! < 0) continue
        entry.printed += area
        const height = (a[1] + b[1] + c[1]) / 3
        const printV = [0, 1, 2].reduce((sum, k) => sum + uv.getElement(indices[corner + k]!, [0, 0])[1]!, 0) / 3
        const r = (rise[name] ??= [0, 0, 0, 0, 0, 0])
        ;[1, height, printV, height * height, printV * printV, height * printV].forEach((value, k) => (r[k]! += value))
      }
    }
  }

  const correlation = ([n, y, v, yy, vv, yv]: number[]) => (yv! / n! - (y! / n!) * (v! / n!)) / Math.sqrt((yy! / n! - (y! / n!) ** 2) * (vv! / n! - (v! / n!) ** 2))
  return {
    printed: Object.fromEntries(Object.entries(sums).map(([name, { area, printed }]) => [name, printed / area])),
    /** +1 where print v runs up the garment as the body's does, −1 where it runs down. */
    rise: Object.fromEntries(Object.entries(rise).map(([name, r]) => [name, correlation(r)])),
  }
}

describe('tee-crew-short@7: both sleeves print all round, the same on each side (round 2)', () => {
  test('each sleeve prints at least 97% of its cloth, within 1.5 points of the other, where @6 left the right sleeve 9% bare', async () => {
    const v6 = (await printedArea({ file: TEE_CREW_SHORT_V6.geometry.file })).printed
    const v7 = (await printedArea({ file: TEE_CREW_SHORT_V7.geometry.file })).printed

    // @6: the wearer's right sleeve left about twice the left's bare streaks.
    expect(v6['right sleeve']!).toBeLessThan(0.92)
    expect(v6['left sleeve']! - v6['right sleeve']!).toBeGreaterThan(0.03)

    for (const sleeve of ['left sleeve', 'right sleeve']) expect(v7[sleeve]!, sleeve).toBeGreaterThanOrEqual(0.97)
    expect(Math.abs(v7['left sleeve']! - v7['right sleeve']!)).toBeLessThanOrEqual(0.015)
    // The body is as @6 left it.
    for (const node of ['body-front', 'body-back']) expect(v7[node]!, node).toBeGreaterThan(0.99)
    expect(v7['body-collar']).toBe(0)
  }, 30_000)

  test('a sleeve\'s panel runs up the arm, as the body\'s does, where @6 ran it down (marks showed upside down)', async () => {
    const v6 = (await printedArea({ file: TEE_CREW_SHORT_V6.geometry.file })).rise
    const v7 = (await printedArea({ file: TEE_CREW_SHORT_V7.geometry.file })).rise

    for (const piece of ['body-front', 'body-back']) expect(v7[piece]!, piece).toBeGreaterThan(0.9)
    for (const sleeve of ['left sleeve', 'right sleeve']) {
      expect(v6[sleeve]!, sleeve).toBeLessThan(-0.9)
      expect(v7[sleeve]!, sleeve).toBeGreaterThan(0.9)
    }
  }, 30_000)

  test('the two sleeves lay out as mirror images in rectangles of one size', () => {
    const { left, right } = TEE_CREW_SHORT_V7.regions
    const size = ({ uv }: { uv: { u0: number; u1: number; v0: number; v1: number } }) => [uv.u1 - uv.u0, uv.v1 - uv.v0]
    expect(size(right!)[0]).toBeCloseTo(size(left!)[0]!, 5)
    expect(size(right!)[1]).toBeCloseTo(size(left!)[1]!, 5)
    expect(right!.surface).toEqual(left!.surface)
    expect(right!.notes).toEqual(left!.notes)
    // Panel x runs the other way round the right sleeve: its frame is the left's, flipped across.
    expect([right!.frame!.x0, right!.frame!.x1]).toEqual([-left!.frame!.x1, -left!.frame!.x0])
    expect([right!.frame!.y0, right!.frame!.y1]).toEqual([left!.frame!.y0, left!.frame!.y1])
  })

  test('the body is unchanged from @6, and the panels render the same', () => {
    for (const panel of ['front', 'back'] as const) expect(TEE_CREW_SHORT_V7.regions[panel]).toEqual(TEE_CREW_SHORT_V6.regions[panel])
    for (const panel of ['front', 'back', 'left', 'right'] as const) {
      expect(TEE_CREW_SHORT_V7.regions[panel]!.renderPanel).toBe(TEE_CREW_SHORT_V6.regions[panel]!.renderPanel)
      expect(TEE_CREW_SHORT_V7.regions[panel]!.renderMirrorX).toBe(TEE_CREW_SHORT_V6.regions[panel]!.renderMirrorX)
    }
  })
})

describe('tee-crew-short@8: @7\'s model and print, its sleeves phased from the body (client, 21 Dec)', () => {
  test('its GLB is @7\'s byte for byte, in a file of its own, so each keeps its own print space', async () => {
    const [v7, v8] = await Promise.all([readBytes({ path: `public${TEE_CREW_SHORT_V7.geometry.file}` }), readBytes({ path: `public${TEE_CREW_SHORT_V8.geometry.file}` })])
    expect(TEE_CREW_SHORT_V8.geometry.file).not.toBe(TEE_CREW_SHORT_V7.geometry.file)
    expect(TEE_CREW_SHORT_V8.geometry.sha256).toBe(TEE_CREW_SHORT_V7.geometry.sha256)
    expect(v8.length).toBe(v7.length)
    expect(v8.every((byte, at) => byte === v7[at])).toBe(true)
  })

  test('every panel, its rectangle, frame and surface, is @7\'s: a mark stays where it was', () => {
    expect(TEE_CREW_SHORT_V8.regions).toEqual(TEE_CREW_SHORT_V7.regions)
    expect(TEE_CREW_SHORT_V8.atlas).toEqual(TEE_CREW_SHORT_V7.atlas)
    expect(TEE_CREW_SHORT_V8.material).toEqual(TEE_CREW_SHORT_V7.material)
  })
})

/**
 * Roadmap D1: garments baked from their own pattern recipes
 * (scripts/bake-pattern-glb.mjs). Each GLB is pinned here by its sha256, as
 * its manifest pins it. A re-bake that moves a print region needs a new
 * version; the vest, crop top and dress were re-baked in place on 6 Dec
 * (closed seams, a level hem, symmetric, round the body) with every region
 * exactly as it was, so a saved design prints where it did. The dress was
 * re-baked again on 7 Dec on a bake body with a waist (no belly over the
 * waistband), its regions again unchanged. The trucker's material turned white on 19 Dec; its mesh is as it was.
 */
const BAKED: Array<{ manifest: TemplateManifest; sha256: string }> = [
  { manifest: VEST_V1, sha256: '906488c4c7be8ccd262d5a378bf1bf64d0c3507e83a1aab3857999639b129805' },
  { manifest: CROP_V1, sha256: '32c9078500b44501a30f31b5f5bd69865d2d7611d723a59745d2c620d8f32bb1' },
  { manifest: DRESS_V1, sha256: 'd79a0da1c02e547455b25d8db4cb55770722ed38c0aef3c18bbf9730f9f6e406' },
  { manifest: TROUSERS_V1, sha256: 'ec4c131101aca87f8485baee929a8c4988f0eaca1cb635af49a9af657c5378e1' },
  { manifest: TROUSERS_V2, sha256: 'b96b1e328602053ac2556f227f8b031504a3e2db10088e0c2a9d218e1e7fd12b' },
  { manifest: TRUCKER_V1, sha256: '88e25611950b7a84bb887d81eb568adf918e2389cff2383433949042b065a2e9' },
]

describe.each(BAKED)('$manifest.id@$manifest.version (baked from its recipe)', ({ manifest, sha256 }) => {
  test('is pinned, baked by the pattern baker from its own recipe, and named after its garment', () => {
    expect(manifest.geometry.sha256).toBe(sha256)
    expect(manifest.geometry.file).toBe(`/models/${manifest.id}${manifest.version > 1 ? `-v${manifest.version}` : ''}.glb`)
    expect(manifest.geometry.generator).toBe(`scripts/bake-pattern-glb.mjs (${manifest.id}@${manifest.version})`)
    expect(manifest.garmentId).toBe(manifest.id)
  })

  test('is our own model: no third-party credit or licence line', () => {
    expect(garmentCredit({ garmentId: manifest.garmentId })).toBeUndefined()
  })

  test('stays within the per-template GLB budget', async () => {
    const bytes = await readBytes({ path: `public${manifest.geometry.file}` })
    // scripts/budgets.json glbPerTemplateKiB
    expect(bytes.byteLength / 1024).toBeLessThanOrEqual(1228.8)
  })
})

/**
 * The share of a model's outward-facing cloth that prints, by area, in bands
 * of angle round the body from the nearer of the front's and back's centre
 * lines: the middle (under 50°), the flanks (50–75°) and the sides (75–105°,
 * the side seams). The inner layer of a two-sided shell faces in and isn't
 * counted. Only `body*` nodes (not buckles and other hardware).
 */
async function printedRoundBody({ file }: { file: string }) {
  // @ts-expect-error untyped CommonJS module
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(await readBytes({ path: `public${file}` }))
  type Point = readonly [number, number, number]
  const triangles: { corners: [Point, Point, Point]; printed: boolean }[] = []

  for (const node of document.getRoot().listNodes()) {
    if (!node.getName().startsWith('body')) continue
    const m = node.getWorldMatrix()
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const position = primitive.getAttribute('POSITION')!
      const uv = primitive.getAttribute('TEXCOORD_1')!
      const indices = primitive.getIndices()!.getArray()!
      const world = (index: number): Point => {
        const [x, y, z] = position.getElement(index, [0, 0, 0]) as [number, number, number]
        return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]
      }
      for (let corner = 0; corner < indices.length; corner += 3) {
        triangles.push({
          corners: [world(indices[corner]!), world(indices[corner + 1]!), world(indices[corner + 2]!)],
          printed: uv.getElement(indices[corner]!, [0, 0])[0]! >= 0,
        })
      }
    }
  }

  const extent = triangles.reduce(
    (box, { corners }) => corners.reduce((inner, [x, , z]) => [Math.min(inner[0], x), Math.max(inner[1], x), Math.min(inner[2], z), Math.max(inner[3], z)], box),
    [Infinity, -Infinity, Infinity, -Infinity],
  )
  const cx = (extent[0]! + extent[1]!) / 2
  const cz = (extent[2]! + extent[3]!) / 2
  const bands = { middle: [0, 50], flanks: [50, 75], sides: [75, 105] } as const
  const sums: Record<string, { area: number; printed: number }> = {}

  for (const { corners: [a, b, c], printed } of triangles) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const
    const twice = Math.hypot(...normal)
    const mid = [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3] as const
    const out = Math.hypot(mid[0] - cx, mid[1] - cz)
    if (!twice || !out || (normal[0] * (mid[0] - cx) + normal[2] * (mid[1] - cz)) / (twice * out) < 0.3) continue
    const degrees = (Math.abs(Math.atan2(mid[0] - cx, mid[1] - cz)) * 180) / Math.PI
    const fromCentre = Math.min(degrees, 180 - degrees)
    for (const [name, [low, high]] of Object.entries(bands)) {
      if (fromCentre < low || fromCentre >= high) continue
      const entry = (sums[name] ??= { area: 0, printed: 0 })
      entry.area += twice / 2
      if (printed) entry.printed += twice / 2
    }
  }

  return Object.fromEntries(Object.entries(sums).map(([name, { area, printed }]) => [name, printed / area])) as Record<keyof typeof bands, number>
}

/** Each garment wrapped in Phase 4, with its flat-view @1 and how much of @1's sides printed (at most). */
const WRAPPED = [
  { id: 'overall', v1: OVERALL_V1, v2: OVERALL_V2, sides: 0.6, flanks: 0.9 },
  { id: 'slip', v1: SLIP_V1, v2: SLIP_V2, sides: 0.85, flanks: 0.99 },
  { id: 'gown', v1: GOWN_V1, v2: GOWN_V2, sides: 0.75, flanks: 0.99 },
] as const

describe.each(WRAPPED)('$id@2: the sides print (client, overall dress photo)', ({ id, v1: V1, v2: V2, sides, flanks }) => {
  test('front and back wrap round the body to the side seams, where @1 left part of each side bare', async () => {
    const v1 = await printedRoundBody({ file: V1.geometry.file })
    const v2 = await printedRoundBody({ file: V2.geometry.file })

    // @1 printed flat views: the cloth turned toward the side seams fell away.
    expect(v1.sides).toBeLessThan(sides)
    expect(v1.flanks).toBeLessThan(flanks)
    // @2 prints all the way round.
    for (const band of ['middle', 'flanks', 'sides'] as const) expect(v2[band], band).toBeGreaterThan(0.99)
  }, 30_000)

  test('each panel is unrolled seam to seam and carries its print-space frame, the back spanning the front\'s', () => {
    const { front, back } = V2.regions
    for (const panel of ['front', 'back'] as const) {
      expect(V1.regions[panel]!.notes[0]).toMatch(/^Planar print/)
      expect(V2.regions[panel]!.notes[0]).toMatch(/^Wrapped round the body/)
      expect(V2.regions[panel]!.surface!.panelAspect).toBeGreaterThan(V1.regions[panel]!.surface!.panelAspect)
      expect(V2.regions[panel]!.renderPanel).toBe(V1.regions[panel]!.renderPanel)
      expect(V2.regions[panel]!.renderMirrorX).toBe(V1.regions[panel]!.renderMirrorX)
    }
    expect(front!.frame!.x0).toBeLessThan(0)
    expect(front!.frame!.x1).toBeGreaterThan(0)
    expect([back!.frame!.x0, back!.frame!.x1]).toEqual([front!.frame!.x0, front!.frame!.x1])
    expect(back!.uv.u0 * 2048).toBeGreaterThanOrEqual(16 - 1e-3)
  })

  test(`${id}@1, kept for the designs pinned to it, still resolves and its GLB is unchanged`, async () => {
    expect(resolveTemplate({ id, version: 1 })).toEqual({ ok: true, manifest: V1 })
    const digest = await crypto.subtle.digest('SHA-256', await readBytes({ path: `public${V1.geometry.file}` }))
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    expect(sha256).toBe(V1.geometry.sha256)
  })
})

/** The share of each `body*` node's triangles that print (TEXCOORD_1 set), every face counted. */
async function printedByNode({ file }: { file: string }) {
  // @ts-expect-error untyped CommonJS module
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(await readBytes({ path: `public${file}` }))
  const share: Record<string, number> = {}

  for (const node of document.getRoot().listNodes()) {
    if (!node.getName().startsWith('body') || !node.getMesh()) continue
    let all = 0
    let printed = 0
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const uv = primitive.getAttribute('TEXCOORD_1')!
      const indices = primitive.getIndices()!.getArray()!
      for (let corner = 0; corner < indices.length; corner += 3) {
        all += 1
        if (uv.getElement(indices[corner]!, [0, 0])[0]! >= 0) printed += 1
      }
    }
    share[node.getName()] = printed / all
  }

  return share
}

/**
 * The zip jacket @2 (client, 19 Dec): stripes left unprinted patches on the
 * sleeves and under the arms, because @1 printed flat views. @2 wraps the
 * body and each sleeve round, and prints both faces of its thick cloth (the
 * model's hem band, cuffs and collar face in). `scripts/print-coverage.mjs`
 * measures the same by what a camera sees.
 */
describe('coat@2: the zip jacket prints all round', () => {
  test('every cloth node prints at least 99% of its triangles, where @1 left the sleeves more than half bare', async () => {
    const v1 = await printedByNode({ file: COAT_V1.geometry.file })
    const v2 = await printedByNode({ file: COAT_V2.geometry.file })

    expect(Object.keys(v2).sort()).toEqual(Object.keys(v1).sort())
    for (const [node, share] of Object.entries(v2)) expect(share, node).toBeGreaterThanOrEqual(0.99)
    // @1's sleeves (body-6 and body-9) printed under half their cloth.
    for (const sleeve of ['body-6', 'body-9']) expect(v1[sleeve]!, sleeve).toBeLessThan(0.5)
  }, 30_000)

  test('the front and back wrap round to the side seams, where @1 left part of each side bare', async () => {
    const v1 = await printedRoundBody({ file: COAT_V1.geometry.file })
    const v2 = await printedRoundBody({ file: COAT_V2.geometry.file })
    expect(v1.sides).toBeLessThan(0.99)
    for (const band of ['middle', 'flanks', 'sides'] as const) expect(v2[band], band).toBeGreaterThan(0.99)
  }, 30_000)

  test('the panels keep @1\'s names and render panels; the sleeves are mirror images of one size', () => {
    for (const panel of ['front', 'back', 'left', 'right'] as const) {
      expect(COAT_V2.regions[panel]!.renderPanel).toBe(COAT_V1.regions[panel]!.renderPanel)
      expect(COAT_V2.regions[panel]!.renderMirrorX).toBe(COAT_V1.regions[panel]!.renderMirrorX)
    }
    const { left, right } = COAT_V2.regions
    expect(right!.uv.u1 - right!.uv.u0).toBeCloseTo(left!.uv.u1 - left!.uv.u0, 5)
    expect(right!.uv.v1 - right!.uv.v0).toBeCloseTo(left!.uv.v1 - left!.uv.v0, 5)
  })

  test('coat@1, kept for the designs pinned to it, still resolves and its GLB is unchanged', async () => {
    expect(resolveTemplate({ id: 'coat', version: 1 })).toEqual({ ok: true, manifest: COAT_V1 })
    const digest = await crypto.subtle.digest('SHA-256', await readBytes({ path: `public${COAT_V1.geometry.file}` }))
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    expect(sha256).toBe(COAT_V1.geometry.sha256)
  })
})
