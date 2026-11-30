import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DataTexture,
  Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Material,
  type Texture,
} from 'three'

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
function exportMaterial({ material, atlas, channel, cache }: { material: Material; atlas: HTMLCanvasElement; channel: number; cache: ExportCache }) {
  const out = material.clone()
  // The studio's notes (the live ink texture among them) would go out as glTF extras.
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

  if (material instanceof MeshStandardMaterial && out instanceof MeshStandardMaterial && material.userData.inkMap) {
    out.map = bakedTexture({ color: `#${material.color.getHexString()}`, atlas, channel, cache })
    out.color.set('#ffffff')
  }

  cache.made.add(out)
  return out
}

/** The garment's meshes, copied into one group in the scene's frame, print baked. */
export function garmentExportScene({ meshes, atlas }: { meshes: readonly Mesh[]; atlas: HTMLCanvasElement }) {
  const cache: ExportCache = { made: new Set(), copies: new Map(), baked: new Map(), canvases: new Map(), pixels: new Map(), normals: new Map() }
  const { made } = cache
  const root = new Group()
  root.name = 'garment'

  for (const mesh of meshes) {
    if (!mesh.visible) {
      continue
    }

    const source = mesh.geometry
    const geometry = new BufferGeometry()
    // The print UVs, under three's name for TEXCOORD_1 (the studio also keeps a copy as `inkUv`).
    const printUv = source.getAttribute('inkUv') ? 1 : 0
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const inked = materials.some((material) => material.userData.inkMap)

    for (const name of ['position', 'normal', 'uv', 'uv1'] as const) {
      const attribute = source.getAttribute(name)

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

    const baked = materials.map((material) => exportMaterial({ material, atlas, channel: printUv, cache }))
    const copy = new Mesh(geometry, Array.isArray(mesh.material) ? baked : baked[0])
    copy.name = mesh.name
    mesh.updateWorldMatrix(true, false)
    mesh.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale)
    root.add(copy)
  }

  return { root, dispose: () => made.forEach((item) => item.dispose()) }
}

/** The garment as GLB bytes. GLTFExporter is its own chunk, fetched on first use. */
export async function garmentGlb({ meshes, atlas }: { meshes: readonly Mesh[]; atlas: HTMLCanvasElement }) {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
  const { root, dispose } = garmentExportScene({ meshes, atlas })

  try {
    return (await new GLTFExporter().parseAsync(root, { binary: true })) as ArrayBuffer
  } finally {
    dispose()
  }
}
