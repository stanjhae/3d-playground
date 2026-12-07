import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial, Vector3, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { dressTrims } from '../../components/scene/PatternTrims'
import { type DrapeMessage, type DrapedMesh, runDrapeJob } from '../cloth/drape-job'
import type { CanonicalPattern, PatternTrims } from '../pattern/pattern-document'
import { patternSeat } from '../pattern/pattern-scene'
import { patternTemplateFor } from '../pattern/templates'
import { garmentGlb } from './garment-glb'

/**
 * "3D model (GLB)" in Pattern mode carries the trims dressed on the drape
 * (buttons, topstitching, the pocket's lip and the rib collar) beside the
 * garment, and the file opens in three's own GLTFLoader.
 *
 * Vitest runs in Node, so the few browser pieces GLTFExporter and
 * GLTFLoader reach for (a 2D canvas, FileReader, ImageData,
 * createImageBitmap) are stood in for: every picture becomes a 1×1 PNG.
 * The geometry, materials and file layout are the real ones.
 */

const TEE_TRIMS: PatternTrims = {
  pockets: [{ id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, r: 20, sewn: ['right', 'bottom', 'left'] }],
  buttons: [{ id: 'button1', piece: 'front', x: 112, y: 500, size: 15 }],
  collar: { style: 'rib', height: 20 },
}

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
  createImageBitmap: async () => ({ width: 1, height: 1, close() {} }),
  // GLTFLoader reads object URLs through `self.URL`.
  self: globalThis,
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

function drape(pattern: CanonicalPattern): DrapedMesh {
  const messages: DrapeMessage[] = []
  runDrapeJob({ type: 'drape', job: 1, pattern }, (message) => messages.push(message))
  const done = messages.at(-1)!

  if (done.type !== 'done') {
    throw new Error(done.type === 'failed' ? done.message : 'no drape')
  }

  return done.mesh
}

/** The drape as one plain cloth mesh, seated where the studio draws it. */
function garmentMesh({ mesh, seat }: { mesh: DrapedMesh; seat: readonly [number, number, number] }) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(mesh.normals, 3))
  geometry.setIndex(new BufferAttribute(mesh.indices, 1))
  const garment = new Mesh(geometry, new MeshStandardMaterial({ color: '#2f4f7f' }))
  garment.name = 'body'
  garment.position.set(...seat)
  return garment
}

function names(root: Object3D) {
  const out: string[] = []
  root.traverse((object) => {
    if (object instanceof Mesh) {
      out.push(object.name)
    }
  })
  return out
}

describe('the 3D model download with trims', () => {
  const pattern: CanonicalPattern = { ...patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!.pattern, trims: TEE_TRIMS }
  const mesh = drape(pattern)
  const seat = patternSeat({ pattern })
  const garment = garmentMesh({ mesh, seat })
  const trims = dressTrims({ mesh, pattern, seat, color: '#2f4f7f' })
  const atlas = new FakeCanvas() as unknown as HTMLCanvasElement

  test('holds the garment, the pocket’s lip and stitching, the button and the collar, and opens in GLTFLoader', async () => {
    expect(trims.view).toMatchObject({ pockets: 1, buttons: 1, collar: true })
    const glb = await garmentGlb({ meshes: [garment], trims: trims.root, atlas })

    const gltf = await new GLTFLoader().parseAsync(glb, '')
    const meshes = names(gltf.scene)
    expect(meshes).toEqual(
      expect.arrayContaining([
        'body',
        'trim-pocket-lip',
        'trim-topstitch',
        'trim-button-button1-body',
        'trim-button-button1-hole',
        'trim-button-button1-thread',
        'trim-collar',
      ]),
    )

    // Every topstitch dash is in it, unrolled from the instanced mesh into plain boxes.
    const stitch = gltf.scene.getObjectByName('trim-topstitch') as Mesh
    expect(stitch.geometry.getAttribute('position').count).toBe(trims.view.stitches * 24)

    // The collar keeps its rib relief.
    const collar = gltf.scene.getObjectByName('trim-collar') as Mesh
    expect((collar.material as MeshStandardMaterial).normalMap).not.toBeNull()
  })

  test('the trims sit on the draped garment, where the studio draws them', async () => {
    const glb = await garmentGlb({ meshes: [garment], trims: trims.root, atlas })
    const { scene } = await new GLTFLoader().parseAsync(glb, '')
    scene.updateMatrixWorld(true)
    const body = scene.getObjectByName('body') as Mesh
    const cloth = body.geometry.getAttribute('position')
    const points: Vector3[] = []

    for (let i = 0; i < cloth.count; i += 1) {
      points.push(new Vector3().fromBufferAttribute(cloth, i).applyMatrix4(body.matrixWorld))
    }

    const nearestCloth = (p: Vector3) => Math.min(...points.map((q) => q.distanceTo(p)))

    // The button, a few millimetres off the cloth at most (the mesh is ~1–2 cm apart).
    const button = new Vector3()
    scene.getObjectByName('trim-button-button1-body')!.getWorldPosition(button)
    expect(nearestCloth(button)).toBeLessThan(0.02)

    // And the collar's middle, on the neckline.
    const collar = scene.getObjectByName('trim-collar') as Mesh
    collar.geometry.computeBoundingBox()
    const ring = collar.geometry.getAttribute('position')
    const first = new Vector3().fromBufferAttribute(ring, 1).applyMatrix4(collar.matrixWorld)
    expect(nearestCloth(first)).toBeLessThan(0.02)
  })
})
