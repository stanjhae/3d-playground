// Replace a model's cloth normal map with a clean one drawn from its own
// topstitching (beta audit, 6 Dec: grey smudges on the white Overall dress).
//
// The studio drops a model's base colour map so the cloth is exactly the
// garment colour (`neutraliseBakedCloth`), but keeps its normal map for the
// cloth's relief. The Overall dress's normal map isn't its own: it is a
// grid of large blobs that lines up with none of its pattern pieces, so on
// white cloth it showed as blotchy grey stains, and on dark cloth as uneven
// sheen. Its emissive map (unused: the factor is black) still holds the
// garment's real topstitching, one bright line per row of stitches on dark
// denim, laid out on the pieces. This draws the new normal map from those
// lines: a stitch is a slight ridge, and the cloth between is flat, as on
// the other Style3D models, whose normal maps are their seams and stitches.
//
//   node scripts/clean-normal-map.mjs --glb public/models/overall.glb
//
// Only the normal map's image bytes change. The GLB is patched in place, so
// its geometry, Draco data and every other texture keep their exact bytes,
// and the tables measured from its mesh (print space, front outlines,
// avatar seats) hold their values; they only take the new SHA-256.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parseArgs } from 'node:util'

// ndarray-pixels (with sharp) comes with @gltf-transform/functions, which
// uses it to read and write textures in node; it isn't a direct dependency.
const require = createRequire(createRequire(import.meta.url).resolve('@gltf-transform/functions'))
const { getPixels, savePixels } = require('ndarray-pixels')
const ndarray = require('ndarray')

const GLB_MAGIC = 0x46546c67
const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942

/** A GLB's JSON and binary chunks. */
export function readGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  if (view.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error('Not a GLB')
  }

  const jsonLength = view.getUint32(12, true)

  if (view.getUint32(16, true) !== JSON_CHUNK) {
    throw new Error('The GLB has no JSON chunk first')
  }

  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)))
  const binAt = 20 + jsonLength
  const binLength = view.getUint32(binAt, true)

  if (view.getUint32(binAt + 4, true) !== BIN_CHUNK) {
    throw new Error('The GLB has no binary chunk')
  }

  return { json, bin: bytes.subarray(binAt + 8, binAt + 8 + binLength) }
}

const pad4 = (n) => (n + 3) & ~3

/**
 * The GLB with one buffer view's bytes swapped for `replacement`. Every
 * buffer view is laid out again in its own order, 4-byte aligned, so the
 * others keep their bytes and only their offsets move.
 */
export function replaceBufferView({ json, bin, viewIndex, replacement }) {
  const views = json.bufferViews.map((view, index) => (index === viewIndex ? replacement : bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)))
  const total = views.reduce((sum, view) => pad4(sum) + view.byteLength, 0)
  const nextBin = new Uint8Array(pad4(total))
  let at = 0

  views.forEach((view, index) => {
    at = pad4(at)
    nextBin.set(view, at)
    json.bufferViews[index] = { ...json.bufferViews[index], byteOffset: at, byteLength: view.byteLength }
    at += view.byteLength
  })

  json.buffers[0].byteLength = nextBin.byteLength
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json))
  const jsonPadded = new Uint8Array(pad4(jsonBytes.byteLength)).fill(0x20)
  jsonPadded.set(jsonBytes)
  const out = new Uint8Array(12 + 8 + jsonPadded.byteLength + 8 + nextBin.byteLength)
  const view = new DataView(out.buffer)
  view.setUint32(0, GLB_MAGIC, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.byteLength, true)
  view.setUint32(12, jsonPadded.byteLength, true)
  view.setUint32(16, JSON_CHUNK, true)
  out.set(jsonPadded, 20)
  view.setUint32(20 + jsonPadded.byteLength, nextBin.byteLength, true)
  view.setUint32(24 + jsonPadded.byteLength, BIN_CHUNK, true)
  out.set(nextBin, 28 + jsonPadded.byteLength)
  return out
}

/**
 * A tangent-space normal map (RGB, 0–255) from a stitch map's luminance:
 * bright lines become low ridges, everything else flat (128, 128, 255).
 * `width` × `height` RGBA in, RGBA out.
 */
export function stitchNormals({ rgba, width, height, low = 0.16, high = 0.3, strength = 1.6 }) {
  const mask = new Float32Array(width * height)

  for (let i = 0; i < width * height; i += 1) {
    const luminance = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255
    const t = Math.min(1, Math.max(0, (luminance - low) / (high - low)))
    mask[i] = t * t * (3 - 2 * t)
  }

  // A 3×3 binomial blur rounds each stitch line into a ridge.
  const ridge = new Float32Array(width * height)
  const weights = [1, 2, 1]

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0

      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const sx = Math.min(width - 1, Math.max(0, x + dx))
          const sy = Math.min(height - 1, Math.max(0, y + dy))
          sum += mask[sy * width + sx] * weights[dx + 1] * weights[dy + 1]
        }
      }

      ridge[y * width + x] = sum / 16
    }
  }

  const out = new Uint8Array(width * height * 4)
  const at = (x, y) => ridge[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // glTF normal maps are +Y up; image rows run down.
      const nx = -(at(x + 1, y) - at(x - 1, y)) * strength
      const ny = (at(x, y + 1) - at(x, y - 1)) * strength
      const length = Math.hypot(nx, ny, 1)
      const i = (y * width + x) * 4
      out[i] = Math.round((nx / length) * 127.5 + 127.5)
      out[i + 1] = Math.round((ny / length) * 127.5 + 127.5)
      out[i + 2] = Math.round((1 / length) * 127.5 + 127.5)
      out[i + 3] = 255
    }
  }

  return out
}

async function main() {
  const { values } = parseArgs({ options: { glb: { type: 'string' }, manifest: { type: 'string' }, material: { type: 'string', default: 'uniform_1001' } } })

  if (!values.glb) {
    console.error('Usage: clean-normal-map.mjs --glb <model.glb> [--manifest <template.ts>] [--material uniform_1001]')
    process.exit(1)
  }

  const original = new Uint8Array(readFileSync(values.glb))
  const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
  const { json, bin } = readGlb(original)
  const material = json.materials.find((entry) => entry.name === values.material)

  if (!material?.normalTexture || !material.emissiveTexture) {
    throw new Error(`${values.material} needs a normal map and an emissive (stitch) map`)
  }

  // A WebP texture names its image in EXT_texture_webp.
  const imageOf = (textureIndex) => {
    const texture = json.textures[textureIndex]
    return json.images[texture.extensions?.EXT_texture_webp?.source ?? texture.source]
  }
  const stitchImage = imageOf(material.emissiveTexture.index)
  const normalImage = imageOf(material.normalTexture.index)
  const stitchView = json.bufferViews[stitchImage.bufferView]
  const stitchBytes = bin.subarray(stitchView.byteOffset ?? 0, (stitchView.byteOffset ?? 0) + stitchView.byteLength)
  const pixels = await getPixels(stitchBytes, stitchImage.mimeType)
  const [width, height] = pixels.shape
  // ndarray-pixels gives [x, y, channel]; lay it out row by row.
  const rgba = new Uint8Array(width * height * 4)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let c = 0; c < 4; c += 1) {
        rgba[(y * width + x) * 4 + c] = pixels.shape[2] > c ? pixels.get(x, y, c) : 255
      }
    }
  }

  const normals = stitchNormals({ rgba, width, height })
  const image = ndarray(normals, [width, height, 4], [4, width * 4, 1])
  const encoded = await savePixels(image, { type: normalImage.mimeType, quality: 0.9 })
  const out = replaceBufferView({ json, bin, viewIndex: normalImage.bufferView, replacement: new Uint8Array(encoded) })
  writeFileSync(values.glb, out)

  // The template pins its GLB by SHA-256; nothing else in it changes.
  if (values.manifest) {
    const source = readFileSync(values.manifest, 'utf8')

    if (!source.includes(sha256(original))) {
      throw new Error(`${values.manifest} doesn't pin ${values.glb} as it was`)
    }

    writeFileSync(values.manifest, source.replace(sha256(original), sha256(out)))
  }

  console.log(JSON.stringify({ glb: values.glb, normalMap: { width, height, bytes: encoded.byteLength }, glbBytes: out.byteLength }))
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  await main()
}
