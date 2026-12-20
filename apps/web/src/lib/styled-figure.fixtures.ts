import type { Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/**
 * A styled figure's model as the studio loads it, for tests: read with
 * glTF Transform (which has a Draco decoder for Node), its pictures left
 * out, then parsed by three.
 */
export async function loadFigureScene({ build }: { build: 'male' | 'female' | 'neutral' }): Promise<Object3D> {
  const { NodeIO, VertexLayout } = await import('@gltf-transform/core')
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions')
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in
    'node:fs'
  )) as { readFileSync: (path: string) => Uint8Array }
  // @ts-expect-error no types for the Draco decoder
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  // Each attribute on its own, as Draco gives them to the studio: the figure's shaping edits their arrays.
  io.setVertexLayout(VertexLayout.SEPARATE)
  const document = await io.readBinary(readFileSync(`public/models/avatars/${build === 'female' ? 'female' : 'male'}.glb`))
  document.getRoot().listTextures().forEach((texture) => texture.dispose())
  document.getRoot().listExtensionsUsed().forEach((extension) => extension.dispose())
  const bytes = await io.writeBinary(document)
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '')
  return scene
}
