// Reads a .gltf with its .bin, dropping its textures: the avatars are restyled to flat matte colours.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'

export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)

export async function readUntextured(path) {
  const json = JSON.parse(readFileSync(path, 'utf8'))
  delete json.images
  delete json.textures
  delete json.samplers
  for (const material of json.materials ?? []) {
    const pbr = material.pbrMetallicRoughness ?? {}
    delete pbr.baseColorTexture
    delete pbr.metallicRoughnessTexture
    delete material.normalTexture
    delete material.occlusionTexture
    delete material.emissiveTexture
  }
  const resources = {}
  for (const buffer of json.buffers ?? []) {
    if (buffer.uri && !buffer.uri.startsWith('data:')) {
      resources[buffer.uri] = new Uint8Array(readFileSync(join(dirname(path), decodeURIComponent(buffer.uri))))
    }
  }
  return io.readJSON({ json, resources })
}
