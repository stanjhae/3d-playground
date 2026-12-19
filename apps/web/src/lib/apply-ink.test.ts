import { BoxGeometry, BufferAttribute, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Texture, type WebGLProgramParametersWithUniforms } from 'three'
import { describe, expect, test } from 'vitest'

import { ALBEDO_CEILING, ALBEDO_HOLD, ALBEDO_KNEE, CLOTH_AO_ATTRIBUTE, INK_BODY, INK_OVER, INK_SIDE, bindInkMap, fillUnprintedUv, heldAlbedo, inkMapOf } from './apply-ink'
import { applyLiveOverrides, captureMeshMaterials } from './apply-overrides'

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

/** The fragment shader `onBeforeCompile` makes of three's template. */
function fragmentOf({ material }: { material: MeshStandardMaterial }) {
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <uv_vertex>',
    fragmentShader: '#include <common>\n#include <map_fragment>',
  } as unknown as WebGLProgramParametersWithUniforms
  material.onBeforeCompile(shader, undefined as never)
  return shader.fragmentShader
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
    expect(inkMapOf({ material })).toBeNull()
    expect(material.customProgramCacheKey()).toBe(built.key)
    expect(built.uniforms.inkMap?.value).not.toBe(first)
    expect(built.uniforms.inkMap?.value.image).toMatchObject({ width: 1, height: 1 })

    // Back on: the uniform three still holds is the one that changes.
    bindInkMap({ meshes, inkMap: second })
    expect(inkMapOf({ material })).toBe(second)
    expect(built.uniforms.inkMap?.value).toBe(second)
  })

  // Client, 19 Dec: a colour, fabric or Surface change rebuilt the cloth's
  // material from its base, `userData` and all but without the print shader,
  // and the rebuilt material, believing itself printed, never drew the print.
  for (const Base of [MeshStandardMaterial, MeshPhysicalMaterial]) {
    test(`a cloth rebuilt by the overrides takes the print again (${Base.name} base)`, () => {
      const mesh = new Mesh(new BoxGeometry(), new Base())
      mesh.name = 'body'
      const meshes = [mesh]
      const baseMaterials = captureMeshMaterials({ root: mesh })
      const print = new Texture()

      bindInkMap({ meshes, inkMap: print })
      expect(fragmentOf({ material: mesh.material as MeshStandardMaterial })).toContain('uniform sampler2D inkMap')

      for (const overrides of [[{ meshName: 'body', color: '#c03030' }], [{ meshName: 'body', color: '#3030c0', mapId: 'denim' }]]) {
        applyLiveOverrides({ meshes, baseMaterials, overrides, animate: false, surface: 'knit' })
        const rebuilt = mesh.material as MeshStandardMaterial
        expect(rebuilt).not.toBe(baseMaterials.get(mesh.uuid))
        // Nothing of the print's binding travels with the copied `userData`.
        expect(inkMapOf({ material: rebuilt })).toBeNull()

        bindInkMap({ meshes, inkMap: print })
        const built = compile({ material: rebuilt })
        expect(fragmentOf({ material: rebuilt })).toContain('uniform sampler2D inkMap')
        expect(fragmentOf({ material: rebuilt })).toContain(INK_OVER)
        expect(built.uniforms.inkMap?.value).toBe(print)
        expect(inkMapOf({ material: rebuilt })).toBe(print)
      }
    })
  }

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

describe('the inside of the cloth (client, 17 Dec)', () => {
  test.each([true, false])('the print is taken off back faces before it is laid on (print UVs: %s)', (printUv) => {
    const material = new MeshStandardMaterial()
    const mesh = new Mesh(new BoxGeometry(), material)
    mesh.geometry.setAttribute('uv1', mesh.geometry.getAttribute('uv'))
    bindInkMap({ meshes: [mesh], inkMap: new Texture(), printUv })
    const fragment = fragmentOf({ material })

    expect(fragment.indexOf(INK_SIDE)).toBeGreaterThan(fragment.indexOf('texture2D(inkMap, vInkUv)'))
    expect(fragment.indexOf(INK_OVER)).toBeGreaterThan(fragment.indexOf(INK_SIDE))
    expect(fragment).toContain(INK_BODY)
  })

  test('opaque cloth takes none there; sheer cloth shows it fainter', () => {
    // three.js flips the winding for a sheer cloth's inside pass, so `gl_FrontFacing` can't tell there.
    expect(INK_SIDE).toMatch(/#ifdef OPAQUE\s+if \(!gl_FrontFacing\) inkTexel = vec4\(0\.0\);\s+#elif defined\(FLIP_SIDED\)\s+inkTexel \*= 0\.40;/)
  })
})

describe('white cloth held below paper white', () => {
  test('a white eases to the ceiling; colours below the knee are untouched', () => {
    expect(heldAlbedo({ l: 1 })).toBeCloseTo(ALBEDO_CEILING)
    expect(heldAlbedo({ l: 0.5 })).toBe(0.5)
    expect(heldAlbedo({ l: ALBEDO_KNEE })).toBe(ALBEDO_KNEE)

    // Never brighter than before, and still brighter for a brighter colour.
    let last = 0
    for (let l = 0.6; l <= 1; l += 0.02) {
      expect(heldAlbedo({ l })).toBeLessThanOrEqual(l + 1e-9)
      expect(heldAlbedo({ l })).toBeGreaterThan(last)
      last = heldAlbedo({ l })
    }
  })

  test('printed and plain cloth both hold it, after the print', () => {
    const shaderFor = ({ inkMap }: { inkMap: Texture | null }) => {
      const material = new MeshStandardMaterial()
      bindInkMap({ meshes: [new Mesh(new BoxGeometry(), material)], inkMap })
      const shader = {
        uniforms: {},
        vertexShader: '#include <common>\n#include <uv_vertex>',
        fragmentShader: '#include <common>\n#include <map_fragment>',
      } as unknown as WebGLProgramParametersWithUniforms
      material.onBeforeCompile(shader, undefined as never)
      return shader.fragmentShader
    }

    const printed = shaderFor({ inkMap: new Texture() })
    expect(printed.indexOf(ALBEDO_HOLD)).toBeGreaterThan(printed.indexOf(INK_OVER))
    expect(shaderFor({ inkMap: null })).toContain(ALBEDO_HOLD)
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

describe("a drape's baked occlusion", () => {
  const fullShader = () =>
    ({
      uniforms: {},
      vertexShader: '#include <common>\n#include <uv_vertex>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <map_fragment>\n#include <aomap_fragment>',
    }) as unknown as WebGLProgramParametersWithUniforms

  function occluded() {
    const geometry = new BoxGeometry()
    geometry.setAttribute(CLOTH_AO_ATTRIBUTE, new BufferAttribute(new Uint8Array(geometry.getAttribute('position').count).fill(128), 1, true))
    return geometry
  }

  test('shades the cloth from its vertex attribute, printed or plain, in programs of its own', () => {
    for (const inkMap of [null, new Texture()]) {
      const material = new MeshStandardMaterial()
      bindInkMap({ meshes: [new Mesh(occluded(), material)], inkMap })
      const shader = fullShader()
      material.onBeforeCompile(shader, undefined as never)

      expect(material.customProgramCacheKey()).toMatch(/-ao$/)
      expect(shader.vertexShader).toContain(`attribute float ${CLOTH_AO_ATTRIBUTE};`)
      expect(shader.vertexShader).toContain(`vClothAo = ${CLOTH_AO_ATTRIBUTE};`)
      expect(shader.fragmentShader).toContain('reflectedLight.indirectDiffuse *= vClothAo;')
      // The albedo hold is still there.
      expect(shader.fragmentShader).toContain(ALBEDO_HOLD)
    }
  })

  test('a mesh without it keeps the shaders it had', () => {
    const material = new MeshStandardMaterial()
    bindInkMap({ meshes: [new Mesh(new BoxGeometry(), material)], inkMap: new Texture() })
    const shader = fullShader()
    material.onBeforeCompile(shader, undefined as never)
    expect(material.customProgramCacheKey()).toBe('cloth-ink')
    expect(shader.vertexShader).not.toContain(CLOTH_AO_ATTRIBUTE)
  })
})
