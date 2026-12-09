import { BoxGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, NoColorSpace, SRGBColorSpace, Texture } from 'three'
import { describe, expect, test } from 'vitest'

import { applyDesignOverrides } from '../apply-overrides'
import { applyCanonicalCommand, createCanonicalStack } from '../canonical-commands'
import { type CanonicalDocument, createEmptyCanonicalDocument, readCanonicalDocument, validateCanonicalDocument } from '../canonical-document'
import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { hashCanonicalDocument, serializeCanonicalDocument } from '../canonical-hash'
import { customMapKey } from '../fabric-maps'
import { prepareContent, uploadedAssetReferences } from '../flp-api/contract'
import { publicSceneDocument } from '../flp-api/public-scene'
import { withCopiedAssets } from '../flp-api/remix'
import { FABRIC_REPEAT_MM } from '../pattern/pattern-scene'
import { toRenderDocument } from '../render-projection'
import { uploadedAssetIds } from '../uploaded-images'
import { type CanonicalCustomFabric, FABRIC_UV_MM, customFabricRepeat, customFabricTint } from './custom-fabric'

const DENIM: CanonicalCustomFabric = {
  name: 'Indigo Twill 12oz',
  maps: { color: { assetId: 'asset_fabriccolor01' }, normal: { assetId: 'asset_fabricnormal1' }, roughness: { assetId: 'asset_fabricrough01' } },
  repeatMm: [120, 80],
  drape: 'denim',
  tone: '#3a5f8c',
  weightGsm: 410,
  thicknessMm: 0.8,
  composition: '98% Cotton, 2% Elastane',
}

function withFabric({ customFabric = DENIM, fabric = 'denim' as const }: { customFabric?: unknown; fabric?: 'denim' | null } = {}): CanonicalDocument {
  const document = createEmptyCanonicalDocument()
  return {
    ...document,
    base: { kind: 'solid', color: '#3a5f8c', ...(fabric ? { fabric } : {}), customFabric: customFabric as CanonicalCustomFabric },
  }
}

const MOTIF = 'dots'

const issuesOf = (value: unknown) => {
  const result = validateCanonicalDocument({ value })
  return result.ok ? [] : result.issues
}

describe('base.customFabric in the document', () => {
  test('a document with an imported fabric validates, reads, and round-trips through the stored form', async () => {
    const document = withFabric()

    expect(issuesOf(document)).toEqual([])
    expect(readCanonicalDocument({ value: JSON.parse(serializeCanonicalDocument({ document })) }).ok).toBe(true)

    const prepared = await prepareContent({ value: document })
    expect(prepared.ok).toBe(true)
  })

  test('is optional: a design without one serializes and hashes exactly as before', async () => {
    // The golden document's hash is pinned in canonical-hash.test.ts.
    expect(serializeCanonicalDocument({ document: GOLDEN_DOCUMENT })).not.toContain('customFabric')
    expect(await hashCanonicalDocument({ document: GOLDEN_DOCUMENT })).toBe(await hashCanonicalDocument({ document: structuredClone(GOLDEN_DOCUMENT) }))
  })

  test('is allowed on every base kind that takes a fabric', () => {
    for (const base of [
      { kind: 'stripes', colors: ['#111318', '#f4ead4'], period: 0.08, angle: 0.785398 },
      { kind: 'check', colors: ['#111318', '#f4ead4'], period: 0.08 },
      { kind: 'motif', motif: MOTIF, colors: ['#111318', '#f4ead4'], period: 0.08 },
    ]) {
      expect(issuesOf({ ...createEmptyCanonicalDocument(), base: { ...base, fabric: 'denim', customFabric: DENIM } })).toEqual([])
    }
  })

  test.each([
    ['without its preset beside it', withFabric({ fabric: null }), '$.base.fabric'],
    ['with an unknown field', withFabric({ customFabric: { ...DENIM, price: 3 } }), '$.base.customFabric.price'],
    ['without a name', withFabric({ customFabric: { ...DENIM, name: '' } }), '$.base.customFabric.name'],
    ['with a name that has control characters', withFabric({ customFabric: { ...DENIM, name: 'a\u0007b' } }), '$.base.customFabric.name'],
    ['with no maps', withFabric({ customFabric: { ...DENIM, maps: {}, tone: undefined } }), '$.base.customFabric.maps'],
    ['with a map that is not an asset id', withFabric({ customFabric: { ...DENIM, maps: { ...DENIM.maps, color: { assetId: 'https://x.test/a.png' } } } }), '$.base.customFabric.maps.color.assetId'],
    ['with a map that carries more than its id', withFabric({ customFabric: { ...DENIM, maps: { ...DENIM.maps, color: { assetId: 'asset_fabriccolor01', src: 'x' } } } }), '$.base.customFabric.maps.color.assetId'],
    ['with an unknown map', withFabric({ customFabric: { ...DENIM, maps: { ...DENIM.maps, alpha: { assetId: 'asset_fabricalpha01' } } } }), '$.base.customFabric.maps.alpha'],
    ['with a colour map but no tone', withFabric({ customFabric: { ...DENIM, tone: undefined } }), '$.base.customFabric.tone'],
    ['with a tone but no colour map', withFabric({ customFabric: { ...DENIM, maps: { normal: DENIM.maps.normal } } }), '$.base.customFabric.tone'],
    ['with a repeat of zero', withFabric({ customFabric: { ...DENIM, repeatMm: [0, 80] } }), '$.base.customFabric.repeatMm[0]'],
    ['with one repeat side', withFabric({ customFabric: { ...DENIM, repeatMm: [120] } }), '$.base.customFabric.repeatMm'],
    ['with a drape the solver lacks', withFabric({ customFabric: { ...DENIM, drape: 'kevlar' } }), '$.base.customFabric.drape'],
    ['with roughness above 1', withFabric({ customFabric: { ...DENIM, roughness: 1.5 } }), '$.base.customFabric.roughness'],
    ['with a sheen of 0 (left out instead)', withFabric({ customFabric: { ...DENIM, sheen: 0 } }), '$.base.customFabric.sheen'],
    ['with an impossible weight', withFabric({ customFabric: { ...DENIM, weightGsm: 99_999 } }), '$.base.customFabric.weightGsm'],
  ])('is refused %s', (_label, document, path) => {
    // `undefined` fields are dropped first, as JSON would.
    expect(issuesOf(JSON.parse(JSON.stringify(document))).map((issue) => issue.path)).toContain(path)
  })
})


describe('the maps are the owner’s uploads, wherever assets are followed', () => {
  test('a save checks them like images (uploadedAssetReferences)', () => {
    expect(uploadedAssetReferences({ document: withFabric() })).toEqual([
      { assetId: 'asset_fabriccolor01', path: '$.base.customFabric.maps.color.assetId' },
      { assetId: 'asset_fabricnormal1', path: '$.base.customFabric.maps.normal.assetId' },
      { assetId: 'asset_fabricrough01', path: '$.base.customFabric.maps.roughness.assetId' },
    ])
  })

  test('the studio resolves them on load, and a flat thumbnail skips them', () => {
    expect(uploadedAssetIds({ document: withFabric() })).toEqual(['asset_fabriccolor01', 'asset_fabricnormal1', 'asset_fabricrough01'])
    expect(uploadedAssetIds({ document: withFabric(), fabric: false })).toEqual([])
  })

  test('the share page may stream them', () => {
    const scene = publicSceneDocument({ content: JSON.parse(JSON.stringify(withFabric())) })!

    expect(scene.assetIds).toEqual(['asset_fabriccolor01', 'asset_fabricnormal1', 'asset_fabricrough01'])
    expect((scene.document.base as { customFabric: unknown }).customFabric).toEqual(DENIM)
  })

  test('a remix points them at its own copies', () => {
    const copies = new Map([['asset_fabriccolor01', 'asset_copycolor0001']])
    const copied = withCopiedAssets({ document: JSON.parse(JSON.stringify(withFabric())), copies }) as unknown as CanonicalDocument

    expect(copied.base.customFabric?.maps.color).toEqual({ assetId: 'asset_copycolor0001' })
    expect(copied.base.customFabric?.maps.normal).toEqual(DENIM.maps.normal)
    expect(issuesOf(copied)).toEqual([])
  })
})

describe('the commands', () => {
  const stackOf = (document: CanonicalDocument) => createCanonicalStack({ document })

  test('setCustomFabric puts the import on with its preset, and null takes it off keeping the preset', () => {
    const on = applyCanonicalCommand({ stack: stackOf(createEmptyCanonicalDocument()), command: { type: 'setCustomFabric', customFabric: DENIM, fabric: 'denim' } })
    expect(on.ok && on.stack.document.base).toMatchObject({ fabric: 'denim', customFabric: DENIM })

    const off = on.ok ? applyCanonicalCommand({ stack: on.stack, command: { type: 'setCustomFabric', customFabric: null } }) : on
    expect(off.ok && off.stack.document.base.fabric).toBe('denim')
    expect(off.ok && off.stack.document.base.customFabric).toBeUndefined()
  })

  test('a new colour keeps the import; a preset picked replaces it', () => {
    const recoloured = applyCanonicalCommand({ stack: stackOf(withFabric()), command: { type: 'setBase', base: { kind: 'solid', color: '#202020' } } })
    expect(recoloured.ok && recoloured.stack.document.base).toMatchObject({ color: '#202020', fabric: 'denim', customFabric: DENIM })

    const picked = applyCanonicalCommand({ stack: stackOf(withFabric()), command: { type: 'setFabric', fabric: 'silk' } })
    expect(picked.ok && picked.stack.document.base).toEqual({ kind: 'solid', color: '#3a5f8c', fabric: 'silk' })
  })
})

describe('render-material selection', () => {
  const sources = { asset_fabriccolor01: 'blob:color', asset_fabricnormal1: 'blob:normal', asset_fabricrough01: 'blob:rough' }

  test('the garment override carries the import’s maps, repeat and dye over its closest preset', () => {
    const [override] = toRenderDocument({ document: withFabric(), assetSources: sources }).document.overrides

    expect(override).toMatchObject({
      meshName: 'body',
      color: '#3a5f8c',
      mapId: 'denim-twill',
      custom: { maps: { color: 'blob:color', normal: 'blob:normal', roughness: 'blob:rough' }, repeat: [400 / 120, 5], tint: '#ffffff' },
    })
  })

  test('until its maps are known, the closest preset draws alone, never sheer or coated', () => {
    const [override] = toRenderDocument({ document: withFabric() }).document.overrides

    expect(override).toMatchObject({ meshName: 'body', mapId: 'denim-twill', roughness: 0.85 })
    expect(override).not.toHaveProperty('custom')

    const sheer = toRenderDocument({ document: { ...withFabric(), base: { kind: 'solid', color: '#3a5f8c', fabric: 'chiffon', customFabric: DENIM } }, assetSources: sources }).document.overrides[0]
    expect(sheer).not.toHaveProperty('opacity')
  })

  test('a garment without an import draws its preset exactly as before', () => {
    const document = { ...createEmptyCanonicalDocument(), base: { kind: 'solid' as const, color: '#3a5f8c' as const, fabric: 'denim' as const } }
    const [override] = toRenderDocument({ document, assetSources: sources }).document.overrides

    expect(override).not.toHaveProperty('custom')
  })

  function mapTexture(name: string) {
    const texture = new Texture()
    texture.name = name
    return texture
  }

  const meshOf = () => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: '#ffffff' }))
    mesh.name = 'body'
    return mesh
  }

  test('once all its maps have loaded, the material draws them to scale, dyed, with the garment colour kept for a flat bake', () => {
    const [override] = toRenderDocument({ document: withFabric({ customFabric: { ...DENIM } }), assetSources: sources }).document.overrides
    const dyed = { ...override!, color: '#1d2f46', custom: { ...override!.custom!, tint: customFabricTint({ color: '#1d2f46', tone: DENIM.tone! }) } }
    const maps = {
      [customMapKey({ url: 'blob:color' })]: mapTexture('color'),
      [customMapKey({ url: 'blob:normal' })]: mapTexture('normal'),
      [customMapKey({ url: 'blob:rough' })]: mapTexture('rough'),
    }
    const mesh = meshOf()

    applyDesignOverrides({ root: mesh, overrides: [dyed], maps })
    const material = mesh.material as MeshPhysicalMaterial

    expect(material.map?.name).toBe('color')
    expect(material.map?.colorSpace).toBe(SRGBColorSpace)
    expect(material.map?.repeat.toArray()).toEqual([400 / 120, 5])
    expect(material.normalMap?.name).toBe('normal')
    expect(material.normalMap?.colorSpace).toBe(NoColorSpace)
    expect(material.roughnessMap?.name).toBe('rough')
    expect(material.roughness).toBe(1)
    expect(`#${material.color.getHexString()}`).toBe(customFabricTint({ color: '#1d2f46', tone: '#3a5f8c' }))
    expect(material.userData).toMatchObject({ mapId: 'custom', detailId: 'custom', clothColor: '#1d2f46' })
  })

  test('with a map still loading, the closest preset draws', () => {
    const [override] = toRenderDocument({ document: withFabric(), assetSources: sources }).document.overrides
    const mesh = meshOf()

    applyDesignOverrides({ root: mesh, overrides: [override!], maps: { [customMapKey({ url: 'blob:color' })]: mapTexture('color') } })
    const material = mesh.material as MeshPhysicalMaterial

    expect(material.userData.mapId).toBe('denim-twill')
    expect(material.userData.clothColor).toBeUndefined()
    expect(`#${material.color.getHexString()}`).toBe('#3a5f8c')
  })
})

describe('tint and repeat', () => {
  test('the tone itself dyes white; other colours dye toward themselves, never brighter than the scan', () => {
    expect(customFabricTint({ color: '#3a5f8c', tone: '#3a5f8c' })).toBe('#ffffff')
    expect(customFabricTint({ color: '#1d2f46', tone: '#3a5f8c' })).toBe('#807e80')
    expect(customFabricTint({ color: '#ffffff', tone: '#3a5f8c' })).toBe('#ffffff')
    expect(customFabricTint({ color: '#ff0000', tone: '#000000' })).toBe('#ffffff')
  })

  test('a repeat in mm tiles at the scale Pattern mode lays fabric UVs, clamped', () => {
    expect(FABRIC_UV_MM).toBe(FABRIC_REPEAT_MM)
    expect(customFabricRepeat({ repeatMm: [100, 200] })).toEqual([4, 2])
    expect(customFabricRepeat({ repeatMm: [1, 10_000] })).toEqual([64, 0.25])
  })
})
