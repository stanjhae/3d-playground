import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { validateBytes, type ValidatorReport } from 'gltf-validator'
import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Texture } from 'three'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { dressTrims } from '../../components/scene/PatternTrims'
import { bindInkMap } from '../apply-ink'
import { applyDesignOverrides, applyLiveOverrides, captureMeshMaterials } from '../apply-overrides'
import { type DrapeMessage, type DrapedMesh, runDrapeJob } from '../cloth/drape-job'
import type { PanelId } from '../design-document'
import type { CanonicalPattern, PatternTrims } from '../pattern/pattern-document'
import { buildPatternScene, patternSeat } from '../pattern/pattern-scene'
import { PATTERN_TEMPLATE_KEYS, patternPresetFor, patternTemplateFor } from '../pattern/templates'
import { garmentGlb } from './garment-glb'

/**
 * "3D model (GLB)" checked by the Khronos glTF Validator (`gltf-validator`,
 * docs/format-validation.md): every garment template's export, as the
 * studio would write it with a fabric on (sheen, a relief normal map) and a
 * print baked in, must have no errors, and the warnings it once had stay
 * gone. Pattern mode drapes each recipe (and the shorts preset, and a tee
 * with every trim); template mode reads each shipped model.
 *
 * Vitest runs in Node, so the browser pieces GLTFExporter reaches for (a 2D
 * canvas, FileReader, ImageData) are stood in for, as in
 * `garment-glb-trims.test.ts`: every picture is a 1×1 PNG. The geometry,
 * materials and file layout are the real ones.
 *
 * With `FLV_FORMAT_SAMPLES` set to a folder, each GLB and its report are
 * written there too (CI keeps them when a check fails).
 */

// A transparent 1×1 PNG.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))

class FakeCanvas {
  width = 1
  height = 1
  getContext() {
    const { width, height } = this
    return {
      fillStyle: '',
      fillRect() {},
      drawImage() {},
      putImageData() {},
      translate() {},
      scale() {},
      getImageData() {
        return { data: new Uint8ClampedArray(width * height * 4) }
      },
    }
  }
  toBlob(done: (blob: Blob) => void, type = 'image/png') {
    done(new Blob([PNG], { type }))
  }
}

class FakeFileReader {
  result: ArrayBuffer | string | null = null
  onloadend: (() => void) | null = null
  readAsArrayBuffer(blob: Blob) {
    void blob.arrayBuffer().then((buffer) => {
      this.result = buffer
      this.onloadend?.()
    })
  }
}

const stand = {
  document: { createElement: () => new FakeCanvas() },
  HTMLCanvasElement: FakeCanvas,
  FileReader: FakeFileReader,
  ImageData: class {
    constructor(
      public data: Uint8ClampedArray,
      public width: number,
      public height: number,
    ) {}
  },
}
const saved = new Map<string, unknown>()

beforeAll(() => {
  for (const [key, value] of Object.entries(stand)) {
    saved.set(key, (globalThis as Record<string, unknown>)[key])
    ;(globalThis as Record<string, unknown>)[key] = value
  }
})

afterAll(() => {
  for (const [key, value] of saved) {
    ;(globalThis as Record<string, unknown>)[key] = value
  }
})

type NodeFs = {
  readFileSync: (path: URL) => Uint8Array
  readdirSync: (path: URL) => string[]
  writeFileSync: (path: string, data: Uint8Array | string) => void
  mkdirSync: (path: string, options: { recursive: true }) => void
}

async function nodeFs() {
  return (await import(
    // @ts-expect-error Node built-in; tests run in Vitest, not the browser bundle
    'node:fs'
  )) as NodeFs
}

const SAMPLES = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.FLV_FORMAT_SAMPLES

/** The fabric a design wears: a cloth with sheen and its relief, as the studio dresses a garment. */
function dress(root: Group, color: string) {
  const names = new Set<string>()
  root.traverse((object) => {
    if (object instanceof Mesh) {
      names.add(object.name)
    }
  })
  applyDesignOverrides({ root, overrides: [...names].map((meshName) => ({ meshName, color, mapId: 'denim-twill', sheen: 0.4, sheenRoughness: 0.6, sheenColor: '#ffffff', detailId: 'twill' as const, detailScale: 0.6 })) })
}

/** A print on every mesh with print UVs, as `bindInkMap` leaves it: the export bakes it in. */
function print(root: Group) {
  root.traverse((object) => {
    if (!(object instanceof Mesh)) {
      return
    }

    const uv1 = object.geometry.getAttribute('uv1')

    if (!uv1) {
      return
    }

    object.geometry.setAttribute('inkUv', uv1)

    bindInkMap({ meshes: [object], inkMap: new Texture(), printUv: true })
  })
}

function drape(pattern: CanonicalPattern): DrapedMesh {
  const messages: DrapeMessage[] = []
  runDrapeJob({ type: 'drape', job: 1, pattern }, (message) => messages.push(message))
  const done = messages.at(-1)!

  if (done.type !== 'done') {
    throw new Error(done.type === 'failed' ? done.message : 'no drape')
  }

  return done.mesh
}

/** Each print frame a cell of a square grid on the atlas. */
function gridPanels(frames: Record<string, unknown>) {
  const ids = Object.keys(frames)
  const side = Math.max(1, Math.ceil(Math.sqrt(ids.length)))
  const panelUv: Partial<Record<PanelId, { u0: number; v0: number; u1: number; v1: number }>> = {}
  const renderPanels: Record<string, PanelId> = {}

  ids.forEach((id, index) => {
    const u0 = (index % side) / side
    const v0 = Math.floor(index / side) / side
    renderPanels[id] = id as PanelId
    panelUv[id as PanelId] = { u0, v0, u1: u0 + 1 / side, v1: v0 + 1 / side }
  })

  return { panelUv, renderPanels }
}

const TEE_TRIMS: PatternTrims = {
  pockets: [{ id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, r: 20, sewn: ['right', 'bottom', 'left'] }],
  buttons: [{ id: 'button1', piece: 'front', x: 112, y: 500, size: 15 }],
  collar: { style: 'rib', height: 20 },
}

/** The newest version of every template with a pattern, its presets, and the tee with trims. */
function patternCases() {
  const newest = new Map<string, number>()

  for (const key of PATTERN_TEMPLATE_KEYS) {
    const [id, version] = key.split('@') as [string, string]
    newest.set(id, Math.max(newest.get(id) ?? 0, Number(version)))
  }

  const cases = [...newest].map(([templateId, templateVersion]) => ({ name: `${templateId}@${templateVersion}`, template: patternTemplateFor({ templateId, templateVersion })!, trims: false }))
  const shorts = patternPresetFor({ templateId: 'trousers', templateVersion: 1, preset: 'shorts' })!
  const tee = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: newest.get('tee-crew-short')! })!
  return [
    ...cases,
    { name: 'trousers@1-shorts', template: shorts, trims: false },
    { name: `tee-crew-short@${newest.get('tee-crew-short')}-trims`, template: { ...tee, pattern: { ...tee.pattern, trims: TEE_TRIMS } }, trims: true },
  ]
}

async function patternGlb({ template, trims }: ReturnType<typeof patternCases>[number]) {
  const { pattern, frames } = template
  const mesh = drape(pattern)
  const { panelUv, renderPanels } = gridPanels(frames)
  const scene = buildPatternScene({ mesh, render: { pattern, renderPanels }, panelUv, color: '#2f4f7f' })
  dress(scene, '#2f4f7f')
  print(scene)
  const meshes: Mesh[] = []
  scene.traverse((object) => object instanceof Mesh && meshes.push(object))
  const dressed = trims ? dressTrims({ mesh, pattern, seat: patternSeat({ pattern }), color: '#2f4f7f' }).root : null
  return new Uint8Array(await garmentGlb({ meshes, trims: dressed, atlas: new FakeCanvas() as unknown as HTMLCanvasElement }))
}

/** A shipped model (Draco) as plain three meshes in their places, as the studio loads it. */
async function modelMeshes(bytes: Uint8Array) {
  // @ts-expect-error no types for the Draco decoder
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(bytes)
  const root = new Group()
  root.name = 'garment'

  for (const node of document.getRoot().listNodes()) {
    const source = node.getMesh()

    if (!source) {
      continue
    }

    source.listPrimitives().forEach((primitive, index) => {
      const geometry = new BufferGeometry()

      for (const [semantic, name] of [
        ['POSITION', 'position'],
        ['NORMAL', 'normal'],
        ['TEXCOORD_0', 'uv'],
        ['TEXCOORD_1', 'uv1'],
      ] as const) {
        const accessor = primitive.getAttribute(semantic)

        if (accessor) {
          geometry.setAttribute(name, new BufferAttribute(Float32Array.from(accessor.getArray()!), accessor.getElementSize()))
        }
      }

      const indices = primitive.getIndices()

      if (indices) {
        geometry.setIndex(new BufferAttribute(Uint32Array.from(indices.getArray()!), 1))
      }

      const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: '#ffffff' }))
      mesh.name = index === 0 ? node.getName() : `${node.getName()}_${index}`
      new Matrix4().fromArray(node.getWorldMatrix()).decompose(mesh.position, mesh.quaternion, mesh.scale)
      root.add(mesh)
    })
  }

  root.updateMatrixWorld(true)
  return root
}

async function modelGlb(bytes: Uint8Array) {
  const root = await modelMeshes(bytes)
  dress(root, '#8a2b2b')
  print(root)
  const meshes: Mesh[] = []
  root.traverse((object) => object instanceof Mesh && meshes.push(object))
  return new Uint8Array(await garmentGlb({ meshes, atlas: new FakeCanvas() as unknown as HTMLCanvasElement }))
}

type Result = { name: string; report: ValidatorReport }
const results: Result[] = []

async function check(name: string, glb: Uint8Array) {
  const report = await validateBytes(glb, { uri: `${name}.glb`, format: 'glb', maxIssues: 0 })
  results.push({ name, report })

  if (SAMPLES) {
    const fs = await nodeFs()
    fs.mkdirSync(`${SAMPLES}/glb`, { recursive: true })
    fs.writeFileSync(`${SAMPLES}/glb/${name}.glb`, glb)
    fs.writeFileSync(`${SAMPLES}/glb/${name}.report.json`, JSON.stringify(report, null, 2))
  }

  return report
}

const codes = (report: ValidatorReport, severity: number) => report.issues.messages.filter((message) => message.severity === severity).map((message) => message.code)

/**
 * The one warning kept on purpose: a cloth with a relief (a normal map)
 * carries no tangents, so a viewer makes its own, as glTF says it should
 * (MikkTSpace). Writing three's own tangents instead would add 16 bytes a
 * vertex and could shade the relief differently from a viewer's MikkTSpace;
 * docs/format-validation.md.
 */
const ACCEPTED_WARNINGS = new Set(['MESH_PRIMITIVE_GENERATED_TANGENT_SPACE'])

function expectValid(report: ValidatorReport) {
  expect(codes(report, 0)).toEqual([])
  expect(codes(report, 1).filter((code) => !ACCEPTED_WARNINGS.has(code))).toEqual([])
}

afterAll(async () => {
  // The summary docs/format-validation.md quotes; in the samples folder too, as Vitest hides a passing test's log.
  const lines = results.map(({ name, report }) => {
    const { numErrors, numWarnings, numInfos, numHints } = report.issues
    const kinds = [...new Set(report.issues.messages.map((message) => message.code))].join(', ')
    return `${name.padEnd(34)} errors ${numErrors}  warnings ${numWarnings}  infos ${numInfos}  hints ${numHints}${kinds ? `  (${kinds})` : ''}`
  })
  const version = results[0]?.report.validatorVersion ?? '?'
  const summary = `glTF Validator ${version}, ${results.length} GLBs\n${lines.join('\n')}\n`
  console.log(summary)

  if (SAMPLES) {
    ;(await nodeFs()).writeFileSync(`${SAMPLES}/glb/summary.txt`, summary)
  }
})

// Every garment model the studio draws (the avatars aside).
const MODELS = Object.keys(import.meta.glob('../../../public/models/*.glb')).map((path) => /([^/]+)\.glb$/.exec(path)![1]!)

describe('GLB export, checked by the Khronos glTF Validator', () => {
  test('there are models to check', () => {
    expect(MODELS.length).toBeGreaterThan(10)
  })

  test.each(patternCases())('$name (Pattern mode, fabric and print)', async (entry) => {
    expectValid(await check(entry.name, await patternGlb(entry)))
  })

  test.each(MODELS)('model %s (template mode, fabric and print)', async (model) => {
    const fs = await nodeFs()
    const bytes = fs.readFileSync(new URL(`../../../public/models/${model}.glb`, import.meta.url))
    expectValid(await check(`model-${model}`, await modelGlb(bytes)))
  })

  test('a mesh with print UVs and no others takes them as its first UV set too', async () => {
    // The coat's hardware: TEXCOORD_1 alone broke glTF's rule that UV sets start at 0.
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
    geometry.setAttribute('uv1', new BufferAttribute(Float32Array.from([0, 0, 1, 0, 0, 1]), 2))
    const root = new Group()
    root.add(new Mesh(geometry, new MeshStandardMaterial()))
    root.children[0]!.name = 'hardware'
    dress(root, '#333333')
    print(root)
    const glb = new Uint8Array(await garmentGlb({ meshes: [root.children[0] as Mesh], atlas: new FakeCanvas() as unknown as HTMLCanvasElement }))
    const report = await validateBytes(glb, { format: 'glb', maxIssues: 0 })
    expect(report.issues.messages.filter((message) => message.severity === 0)).toEqual([])
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer).getUint32(12, true))))
    expect(Object.keys(json.meshes[0].primitives[0].attributes).sort()).toEqual(['POSITION', 'TEXCOORD_0', 'TEXCOORD_1'])
  })

  test('a print bound again after a colour change rebuilt the cloth is baked into the 3D model', async () => {
    // Client, 19 Dec: the print's binding now lives beside the material
    // (`inkMapOf`), not in its `userData`; the export reads it from there.
    const glbOf = async ({ rebind }: { rebind: boolean }) => {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
      geometry.setAttribute('uv', new BufferAttribute(Float32Array.from([0, 0, 1, 0, 0, 1]), 2))
      geometry.setAttribute('uv1', new BufferAttribute(Float32Array.from([0, 0, 1, 0, 0, 1]), 2))
      const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: '#ffffff' }))
      mesh.name = 'body'
      const baseMaterials = captureMeshMaterials({ root: mesh })
      bindInkMap({ meshes: [mesh], inkMap: new Texture(), printUv: true })
      applyLiveOverrides({ meshes: [mesh], baseMaterials, overrides: [{ meshName: 'body', color: '#1f2a44' }], animate: false })

      if (rebind) {
        bindInkMap({ meshes: [mesh], inkMap: new Texture(), printUv: true })
      }

      const glb = new Uint8Array(await garmentGlb({ meshes: [mesh], atlas: new FakeCanvas() as unknown as HTMLCanvasElement }))
      return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer).getUint32(12, true))))
    }

    const printed = await glbOf({ rebind: true })
    expect(printed.materials[0].pbrMetallicRoughness.baseColorTexture).toBeDefined()
    expect(Object.keys(printed.meshes[0].primitives[0].attributes)).toContain('TEXCOORD_1')
    // Not bound again, the rebuilt cloth has no print, and none is baked.
    const plain = await glbOf({ rebind: false })
    expect(plain.materials[0].pbrMetallicRoughness.baseColorTexture).toBeUndefined()
  })
})
