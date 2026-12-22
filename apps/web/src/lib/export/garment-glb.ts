import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DataTexture,
  Group,
  InstancedMesh,
  Matrix3,
  Color,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
} from 'three'

import { BASE_TINT_ATTRIBUTE, BASE_TINT_ON, inkMapOf } from '../apply-ink.ts'
import type { ExportCredit } from '../licence-credit.ts'

/**
 * "3D model (GLB)" (M5): the studio's garment as drawn now, shaped and
 * fitted (or, in Pattern mode, draped), with its print baked into each
 * cloth's base-colour texture, written by three's GLTFExporter. The studio
 * prints through a shader (`apply-ink.ts`) that a GLB can't carry, so each
 * inked cloth gets a texture of its colour with the atlas over it.
 */

/** Atlas texels a baked texture keeps round its edge in the cloth's own colour. */
export const BAKE_BORDER = 1

/**
 * Print UVs moved inside a texture `size` + 2 × border texels wide, whose
 * border is the cloth's colour: a point off every panel (−1, −1) samples
 * the border, so it shows the cloth, never another panel's print.
 */
export function bakedPrintUv({ uv, size }: { uv: ArrayLike<number>; size: number }) {
  const total = size + 2 * BAKE_BORDER
  const out = new Float32Array(uv.length)

  for (let i = 0; i < uv.length; i += 2) {
    const u = uv[i]!
    const v = uv[i + 1]!

    if (u < 0 || v < 0) {
      out[i] = 0.5 / total
      out[i + 1] = 0.5 / total
    } else {
      out[i] = (BAKE_BORDER + u * size) / total
      out[i + 1] = (BAKE_BORDER + v * size) / total
    }
  }

  return out
}

function bakedCanvas({ color, atlas }: { color: string; atlas: HTMLCanvasElement }) {
  const canvas = document.createElement('canvas')
  canvas.width = atlas.width + 2 * BAKE_BORDER
  canvas.height = atlas.height + 2 * BAKE_BORDER
  const context = canvas.getContext('2d')!
  context.fillStyle = color
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(atlas, BAKE_BORDER, BAKE_BORDER)
  return canvas
}

/**
 * What one export made, shared between its meshes so each picture goes in
 * the file once (GLTFExporter writes an image once per source), and freed
 * afterwards: never the studio's own textures, which the copies share.
 */
type ExportCache = {
  made: Set<{ dispose(): void }>
  copies: Map<Texture, Texture | null>
  baked: Map<string, Texture>
  canvases: Map<string, HTMLCanvasElement>
  pixels: Map<ArrayLike<number>, HTMLCanvasElement>
  normals: Map<unknown, HTMLCanvasElement>
}

function bakedTexture({ color, atlas, channel, cache }: { color: string; atlas: HTMLCanvasElement; channel: number; cache: ExportCache }) {
  const key = `${color}/${channel}`
  const known = cache.baked.get(key)

  if (known) {
    return known
  }

  const canvas = cache.canvases.get(color) ?? bakedCanvas({ color, atlas })
  cache.canvases.set(color, canvas)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.channel = channel
  cache.baked.set(key, texture)
  cache.made.add(texture)
  return texture
}

/** The texture slots a cloth may fill, which GLTFExporter writes. */
const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'sheenColorMap', 'sheenRoughnessMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap'] as const

/**
 * A texture GLTFExporter can draw: the fabric reliefs are data textures
 * (`fabric-detail.ts`), which its normal-map path can't draw, so they go
 * out as a canvas copy. Null for anything else it couldn't read.
 */
function drawable({ texture, cache }: { texture: Texture; cache: ExportCache }): Texture | null {
  if (!cache.copies.has(texture)) {
    cache.copies.set(texture, drawableCopy({ texture, cache }))
  }

  return cache.copies.get(texture)!
}

function drawableCopy({ texture, cache }: { texture: Texture; cache: ExportCache }): Texture | null {
  const image = texture.image as { data?: ArrayLike<number>; width?: number; height?: number } | undefined

  if (!(texture instanceof DataTexture)) {
    return image ? texture : null
  }

  const { data, width = 0, height = 0 } = image ?? {}

  if (!data || width * height * 4 !== data.length) {
    return null
  }

  // Textures over the same pixels share one canvas, so the file holds them once.
  let canvas = cache.pixels.get(data)

  if (!canvas) {
    canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
    cache.pixels.set(data, canvas)
  }

  const copy = new CanvasTexture(canvas)
  copy.colorSpace = texture.colorSpace
  copy.wrapS = texture.wrapS
  copy.wrapT = texture.wrapT
  copy.repeat.copy(texture.repeat)
  copy.offset.copy(texture.offset)
  copy.channel = texture.channel
  // A data texture's first row is its bottom one already.
  copy.flipY = false
  cache.made.add(copy)
  return copy
}

/**
 * A normal map with its green channel turned for glTF, done once per
 * picture. GLTFExporter would turn it itself (the copies carry no tangents)
 * but into a new picture for every material, so the file held the same
 * relief once per mesh.
 */
function glTFNormalMap({ texture, cache }: { texture: Texture; cache: ExportCache }): Texture {
  const image = texture.image as CanvasImageSource & { width: number; height: number }
  let canvas = cache.normals.get(image)

  if (!canvas) {
    canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)

    for (let i = 1; i < pixels.data.length; i += 4) {
      pixels.data[i] = 255 - pixels.data[i]!
    }

    context.putImageData(pixels, 0, 0)
    cache.normals.set(image, canvas)
  }

  const copy = new CanvasTexture(canvas)
  copy.wrapS = texture.wrapS
  copy.wrapT = texture.wrapT
  copy.repeat.copy(texture.repeat)
  copy.offset.copy(texture.offset)
  copy.channel = texture.channel
  copy.flipY = texture.flipY
  cache.made.add(copy)
  return copy
}

/** A material GLTFExporter writes as the studio shows it, print baked in where it has one. */
function exportMaterial({
  material,
  atlas,
  channel,
  cache,
  tinted = false,
}: {
  material: Material
  atlas: HTMLCanvasElement
  channel: number
  cache: ExportCache
  /** The mesh carries its unprinted trim's colours per vertex (`tintedColors`): the bake's border is white under them. */
  tinted?: boolean
}) {
  const out = material.clone()
  // The studio's notes would go out as glTF extras (the live print is `inkMapOf`'s, not among them).
  out.userData = {}
  out.onBeforeCompile = () => {}
  const slots = out as unknown as Record<string, Texture | null | undefined>

  for (const slot of TEXTURE_SLOTS) {
    const texture = slots[slot]

    if (texture) {
      slots[slot] = drawable({ texture, cache })
    }
  }

  if (out instanceof MeshStandardMaterial && out.normalMap && out.normalScale.y > 0) {
    out.normalMap = glTFNormalMap({ texture: out.normalMap, cache })
    // Already turned: GLTFExporter leaves a map alone when y is negative.
    out.normalScale.y = -out.normalScale.y
  }

  if (material instanceof MeshStandardMaterial && out instanceof MeshStandardMaterial && inkMapOf({ material })) {
    // An imported fabric's colour is its map, dyed by a near-white tint; the
    // bake is flat, so it takes the garment colour the map averages to.
    const clothColor = typeof material.userData.clothColor === 'string' ? material.userData.clothColor : `#${material.color.getHexString()}`
    out.map = bakedTexture({ color: tinted ? '#ffffff' : clothColor, atlas, channel, cache })
    out.color.set('#ffffff')
    out.vertexColors = tinted
  }

  cache.made.add(out)
  return out
}

/** Whether an object and everything above it are drawn. */
function shown(object: Object3D) {
  for (let at: Object3D | null = object; at; at = at.parent) {
    if (!at.visible) {
      return false
    }
  }

  return true
}

/**
 * The trims' meshes, flattened. Each keeps its own world placement, so a
 * button's parts land where the button is drawn.
 */
function trimMeshes(trims: Object3D | null | undefined) {
  const out: Mesh[] = []
  trims?.updateWorldMatrix(true, true)
  trims?.traverse((object) => {
    // A contact shadow is shade for the screen, not a part of the garment.
    if (object instanceof Mesh && shown(object) && !object.userData.notExported) {
      out.push(object)
    }
  })
  return out
}

/**
 * An instanced mesh (the topstitch dashes) as one plain geometry, every
 * instance laid out where it is drawn. GLB has an instancing extension, but
 * not every viewer reads it; a few hundred small boxes cost little.
 */
function unrolled(mesh: InstancedMesh) {
  const source = mesh.geometry
  const geometry = new BufferGeometry()
  const instance = new Matrix4()
  const normalMatrix = new Matrix3()
  const count = mesh.count
  const position = source.getAttribute('position')
  const normal = source.getAttribute('normal')
  const uv = source.getAttribute('uv')
  const index = source.index
  const vertices = position.count
  const positions = new Float32Array(vertices * count * 3)
  const normals = normal ? new Float32Array(vertices * count * 3) : null
  const uvs = uv ? new Float32Array(vertices * count * 2) : null
  const indices = index ? new Uint32Array(index.count * count) : null
  const p = new Vector3()

  for (let k = 0; k < count; k += 1) {
    mesh.getMatrixAt(k, instance)
    normalMatrix.getNormalMatrix(instance)

    for (let v = 0; v < vertices; v += 1) {
      const at = k * vertices + v
      p.fromBufferAttribute(position, v).applyMatrix4(instance).toArray(positions, at * 3)

      if (normals && normal) {
        p.fromBufferAttribute(normal, v).applyMatrix3(normalMatrix).normalize().toArray(normals, at * 3)
      }

      if (uvs && uv) {
        uvs[at * 2] = uv.getX(v)
        uvs[at * 2 + 1] = uv.getY(v)
      }
    }

    if (indices && index) {
      for (let i = 0; i < index.count; i += 1) {
        indices[k * index.count + i] = index.getX(i) + k * vertices
      }
    }
  }

  geometry.setAttribute('position', new BufferAttribute(positions, 3))

  if (normals) {
    geometry.setAttribute('normal', new BufferAttribute(normals, 3))
  }

  if (uvs) {
    geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
  }

  if (indices) {
    geometry.setIndex(new BufferAttribute(indices, 1))
  }

  return geometry
}

/**
 * The garment's meshes, copied into one group in the scene's frame, print
 * baked; and the trims dressed on it (Pattern mode), with the same
 * geometry and materials as on screen.
 */
export function garmentExportScene({ meshes, trims, atlas }: { meshes: readonly Mesh[]; trims?: Object3D | null; atlas: HTMLCanvasElement }) {
  const cache: ExportCache = { made: new Set(), copies: new Map(), baked: new Map(), canvases: new Map(), pixels: new Map(), normals: new Map() }
  const { made } = cache
  const root = new Group()
  root.name = 'garment'

  for (const mesh of [...meshes, ...trimMeshes(trims)]) {
    if (!shown(mesh)) {
      continue
    }

    const instanced = mesh instanceof InstancedMesh ? unrolled(mesh) : null

    if (instanced) {
      made.add(instanced)
    }

    const source = instanced ?? mesh.geometry
    const geometry = new BufferGeometry()
    // The print UVs, under three's name for TEXCOORD_1 (the studio also keeps a copy as `inkUv`).
    const printUv = source.getAttribute('inkUv') ? 1 : 0
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const inked = materials.some((material) => inkMapOf({ material }) !== null)

    for (const name of ['position', 'normal', 'uv', 'uv1'] as const) {
      // glTF numbers UV sets from 0 with no gap: a mesh with print UVs and no
      // others (the coat's, suit's and mixed outfit's hardware) takes them as
      // its first set too, or the file is invalid (glTF Validator).
      const attribute = source.getAttribute(name) ?? (name === 'uv' ? source.getAttribute('uv1') : undefined)

      if (!attribute) {
        continue
      }

      const copy = attribute.clone() as BufferAttribute
      const isPrint = (printUv === 1 && name === 'uv1') || (printUv === 0 && name === 'uv')
      geometry.setAttribute(name, inked && isPrint ? new BufferAttribute(bakedPrintUv({ uv: copy.array, size: atlas.width }), 2) : copy)
    }

    made.add(geometry)

    if (source.index) {
      geometry.setIndex(source.index.clone())
    }

    for (const group of source.groups) {
      geometry.addGroup(group.start, group.count, group.materialIndex)
    }

    // Unprinted trim following a gradient or blend base (`tintUnprinted`): its colours go out per vertex.
    const tint = inked && !instanced ? tintedColors({ geometry: source, materials }) : null

    if (tint) {
      geometry.setAttribute('color', tint)
    }

    const baked = materials.map((material) => exportMaterial({ material, atlas, channel: printUv, cache, tinted: tint !== null }))
    const copy = new Mesh(geometry, Array.isArray(mesh.material) ? baked : baked[0])
    copy.name = mesh.name
    mesh.updateWorldMatrix(true, false)
    mesh.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale)
    root.add(copy)
  }

  return { root, dispose: () => made.forEach((item) => item.dispose()) }
}

/**
 * The garment (and its trims) as GLB bytes. GLTFExporter is its own chunk,
 * fetched on first use. `credit` (`licence-credit.ts`) goes in the file's
 * `asset`, where glTF keeps copyright, so the credit travels with the model.
 */
export async function garmentGlb({
  meshes,
  trims,
  atlas,
  credit,
}: {
  meshes: readonly Mesh[]
  trims?: Object3D | null
  atlas: HTMLCanvasElement
  credit?: ExportCredit
}) {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
  const { root, dispose } = garmentExportScene({ meshes, trims, atlas })
  const exporter = new GLTFExporter()

  if (credit) {
    // The exporter has no option for these; a plugin sets them once the scene is written.
    exporter.register((writer) => ({
      afterParse: () => {
        const { copyright, ...extras } = credit
        // `json` is the writer's glTF document; three's types leave it out.
        Object.assign((writer as unknown as { json: { asset: object } }).json.asset, { copyright, extras })
      },
    }))
  }

  try {
    return (await exporter.parseAsync(root, { binary: true })) as ArrayBuffer
  } finally {
    dispose()
  }
}

/**
 * A mesh's vertex colours for the file when its unprinted trim takes a
 * gradient or blend base's colours (`BASE_TINT_ATTRIBUTE`): white where it
 * prints (the baked texture carries the colour), the tint where the trim
 * follows the base, and the cloth colour elsewhere. Null when nothing is
 * tinted. Linear, as glTF's COLOR_0 is.
 */
export function tintedColors({ geometry, materials }: { geometry: BufferGeometry; materials: readonly Material[] }) {
  const tint = geometry.getAttribute(BASE_TINT_ATTRIBUTE)
  // Printed as the file prints it: by its own print UVs (`bakedPrintUv`).
  const print = geometry.getAttribute('uv1') ?? geometry.getAttribute('inkUv')

  if (!tint || !print) {
    return null
  }

  let any = false

  for (let at = 0; at < tint.count && !any; at += 1) {
    any = tint.getW(at) > BASE_TINT_ON - 0.5
  }

  if (!any) {
    return null
  }

  const first = materials[0]
  const cloth = new Color(first instanceof MeshStandardMaterial ? (typeof first.userData.clothColor === 'string' ? first.userData.clothColor : `#${first.color.getHexString()}`) : '#ffffff')
  const out = new Float32Array(tint.count * 3)

  for (let at = 0; at < tint.count; at += 1) {
    const printed = print.getX(at) >= 0 && print.getY(at) >= 0
    const tinted = tint.getW(at) > BASE_TINT_ON - 0.5
    const [r, g, b] = printed ? [1, 1, 1] : tinted ? [tint.getX(at), tint.getY(at), tint.getZ(at)] : [cloth.r, cloth.g, cloth.b]
    out[at * 3] = r
    out[at * 3 + 1] = g
    out[at * 3 + 2] = b
  }

  return new BufferAttribute(out, 3)
}
