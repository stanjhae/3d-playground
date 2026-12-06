import { BoxGeometry, Mesh, MeshStandardMaterial, Texture, type WebGLProgramParametersWithUniforms } from 'three'
import { describe, expect, test } from 'vitest'

import { bindInkMap } from './apply-ink'

/** What three hands `onBeforeCompile` when it builds the material's program. */
function compile({ material }: { material: MeshStandardMaterial }) {
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <uv_vertex>',
    fragmentShader: '#include <common>\n#include <map_fragment>',
  } as unknown as WebGLProgramParametersWithUniforms
  material.onBeforeCompile(shader, undefined as never)
  return { key: material.customProgramCacheKey(), uniforms: shader.uniforms as { inkMap?: { value: Texture } } }
}

describe('binding the print to the cloth', () => {
  test('a print taken off and put back reaches the shader already built for it', () => {
    const material = new MeshStandardMaterial()
    const meshes = [new Mesh(new BoxGeometry(), material)]
    const first = new Texture()
    const second = new Texture()

    bindInkMap({ meshes, inkMap: first })
    const built = compile({ material })
    expect(built.uniforms.inkMap?.value).toBe(first)

    // Off (a still with the side outline hidden, on a blank garment): the
    // shader stays, three reuses its program, and it prints nothing.
    bindInkMap({ meshes, inkMap: null })
    expect(material.userData.inkMap).toBeNull()
    expect(material.customProgramCacheKey()).toBe(built.key)
    expect(built.uniforms.inkMap?.value).not.toBe(first)
    expect(built.uniforms.inkMap?.value.image).toMatchObject({ width: 1, height: 1 })

    // Back on: the uniform three still holds is the one that changes.
    bindInkMap({ meshes, inkMap: second })
    expect(material.userData.inkMap).toBe(second)
    expect(built.uniforms.inkMap?.value).toBe(second)
  })

  test('a material that never had a print keeps the plain shader', () => {
    const material = new MeshStandardMaterial()
    bindInkMap({ meshes: [new Mesh(new BoxGeometry(), material)], inkMap: null })
    expect(material.customProgramCacheKey()).toBe('cloth')
  })
})
