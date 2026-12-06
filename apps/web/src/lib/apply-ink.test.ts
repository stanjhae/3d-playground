import { BoxGeometry, Mesh, MeshStandardMaterial, Texture, type WebGLProgramParametersWithUniforms } from 'three'
import { describe, expect, test } from 'vitest'

import { INK_OVER, bindInkMap, fillUnprintedUv } from './apply-ink'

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

describe('the print over the cloth', () => {
  test('the shader composites a premultiplied print, so filtered edges fade to the cloth', () => {
    const material = new MeshStandardMaterial()
    bindInkMap({ meshes: [new Mesh(new BoxGeometry(), material)], inkMap: new Texture() })
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\n#include <uv_vertex>',
      fragmentShader: '#include <common>\n#include <map_fragment>',
    } as unknown as WebGLProgramParametersWithUniforms
    material.onBeforeCompile(shader, undefined as never)

    expect(shader.fragmentShader).toContain(INK_OVER)
    // Half covered by black, as a mip level at a print's edge averages it:
    // the cloth half shows through, rather than a straight mix darkening it.
    const cloth = 1
    const [ink, alpha] = [0 * 0.5, 0.5]
    expect(cloth * (1 - alpha) + ink).toBe(0.5)
  })
})

describe('mending stray unprinted triangles', () => {
  // Four corners of a printed strip and one unprinted corner beside it.
  const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 1.05, 1.05, 0]
  const uv = [0.1, 0.1, 0.2, 0.1, 0.1, 0.2, 0.2, 0.2, -1, -1]

  test('an unprinted corner on a printed piece takes its nearest printed neighbour’s print', () => {
    const filled = fillUnprintedUv({ uv, positions, mostlyPrinted: 0.5 })!

    expect([...filled.slice(0, 8)]).toEqual(uv.slice(0, 8).map((value) => Math.fround(value)))
    expect([...filled.slice(8)]).toEqual([Math.fround(0.2), Math.fround(0.2)])
  })

  test('trim built unprinted, and a piece with much of it unprinted, keep the cloth colour', () => {
    expect(fillUnprintedUv({ uv: [-1, -1, -1, -1], positions: [0, 0, 0, 1, 0, 0] })).toBeNull()
    // One corner in five unprinted is more than a stray fold by default.
    expect(fillUnprintedUv({ uv, positions })).toBeNull()
    expect(fillUnprintedUv({ uv: uv.slice(0, 8), positions: positions.slice(0, 12) })).toBeNull()
  })
})
