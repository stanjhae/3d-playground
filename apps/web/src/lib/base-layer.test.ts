import { MeshStandardMaterial, ShaderLib } from 'three'
import { describe, expect, test } from 'vitest'

import { BASE_LAYER_CUT, BASE_TOP_BODICE_SHARE, coverBaseTop, dressBaseLayer, wearsBaseLayer, wearsBaseTop } from './base-layer'

/**
 * The figures' base layer (beta audit, 6 Dec): shorts on both, a crop top on
 * the female figure, painted on the skin so it can't clip through a garment.
 * Heights are the figures' own rest frame, measured from the built models
 * (`public/models/avatars`): knee joints at 0.54 m, hip joints at 0.94–0.97 m,
 * the bust's middle at 1.27 m (female), the armpits at about 1.36 m.
 */

const KNEE = 0.54
const HIP_JOINT = { male: 0.971, female: 0.944 }

describe('wearsBaseLayer', () => {
  for (const build of ['male', 'female'] as const) {
    test(`the ${build} figure wears shorts from the hips to above the knee, and no further`, () => {
      // Round the seat and the thighs.
      for (const y of [HIP_JOINT[build] - 0.05, 0.85, 0.75]) {
        expect(wearsBaseLayer({ build, x: 0.1, y }), `y ${y}`).toBe(true)
        expect(wearsBaseLayer({ build, x: -0.1, y }), `y ${y}`).toBe(true)
      }

      // Bare knees, shins and feet.
      for (const y of [KNEE + 0.05, KNEE, 0.3, 0.05]) {
        expect(wearsBaseLayer({ build, x: 0.11, y }), `y ${y}`).toBe(false)
      }

      // Mid-thigh shorts, not briefs: the hem a hand above the knee joint.
      expect(BASE_LAYER_CUT[build].hem - KNEE).toBeGreaterThan(0.12)
      expect(BASE_LAYER_CUT[build].hem - KNEE).toBeLessThan(0.2)
      // Up past the hip joints.
      expect(BASE_LAYER_CUT[build].waist).toBeGreaterThan(HIP_JOINT[build])
    })
  }

  test('the female figure wears a top over the bust; the male figure none', () => {
    expect(wearsBaseLayer({ build: 'female', x: 0.07, y: 1.27 })).toBe(true)
    expect(wearsBaseLayer({ build: 'female', x: -0.07, y: 1.2 })).toBe(true)
    expect(wearsBaseLayer({ build: 'male', x: 0.07, y: 1.27 })).toBe(false)
    // The neck, the shoulders and the T-pose arms stay bare.
    expect(wearsBaseLayer({ build: 'female', x: 0, y: 1.45 })).toBe(false)
    expect(wearsBaseLayer({ build: 'female', x: 0.3, y: 1.4 })).toBe(false)
    // So does the waist between the top and the shorts.
    expect(wearsBaseLayer({ build: 'female', x: 0, y: 1.08 })).toBe(false)
  })
})

describe('dressBaseLayer', () => {
  test('paints the base layer on a copy of the skin, the loaded model’s own untouched', () => {
    const skin = new MeshStandardMaterial({ vertexColors: true })
    const dressed = dressBaseLayer({ material: skin, build: 'female' })
    expect(dressed).not.toBe(skin)
    expect(skin.onBeforeCompile).not.toBe(dressed.onBeforeCompile)
    expect(dressed.customProgramCacheKey()).not.toBe(dressBaseLayer({ material: skin, build: 'male' }).customProgramCacheKey())
  })

  test('finds what it hooks into in three’s standard shader', () => {
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }
    dressBaseLayer({ material: new MeshStandardMaterial(), build: 'male' }).onBeforeCompile(shader as never, undefined as never)
    expect(shader.vertexShader).toContain('vRest = position;')
    expect(shader.fragmentShader).toContain('uniform vec3 baseTone;')
    expect(shader.fragmentShader).toContain('diffuseColor.rgb = mix(diffuseColor.rgb, baseTone')
    expect(shader.uniforms.baseTone).toBeDefined()
  })
})

describe('coverBaseTop', () => {
  /** Skin points (x, y, z each): four across the female top, the last on the shorts. */
  const rest = [0, 1.2, 0.1, 0.1, 1.25, 0.1, -0.1, 1.3, 0.1, 0.15, 1.3, 0, 0, 0.8, 0.1]
  const sides = (material: MeshStandardMaterial) => (material.userData.baseLayer as { sides: { value: number } }).sides.value

  test('the points are where the top is, but the last', () => {
    expect([0, 1, 2, 3, 4].map((i) => wearsBaseTop({ build: 'female', x: rest[i * 3]!, y: rest[i * 3 + 1]! }))).toEqual([true, true, true, true, false])
  })

  test('under a bodice the top’s sides go; under trousers alone they stay', () => {
    const dressed = dressBaseLayer({ material: new MeshStandardMaterial(), build: 'female' })
    // A dress (beta, 7 Dec): most of the top under the cloth, its side under the arm bare.
    expect(coverBaseTop({ material: dressed, rest, covered: [1, 1, 0, 0, 1] })).toBe(false)
    expect(sides(dressed)).toBe(0)
    // Trousers: the shorts covered, none of the top.
    expect(coverBaseTop({ material: dressed, rest, covered: [0, 0, 0, 0, 1] })).toBe(true)
    expect(sides(dressed)).toBe(1)
  })

  test('an open front (the gown’s, the overall’s bib) is no bodice', () => {
    const dressed = dressBaseLayer({ material: new MeshStandardMaterial(), build: 'female' })
    const many = Array.from({ length: 20 }, (_, i) => [0, 1.2 + i * 0.005, 0.1]).flat()
    // Just under the share: 4 of 20.
    const covered = Array.from({ length: 20 }, (_, i) => (i < 20 * BASE_TOP_BODICE_SHARE - 1 ? 1 : 0))
    expect(coverBaseTop({ material: dressed, rest: many, covered })).toBe(true)
  })

  test('nothing worn draws it whole again', () => {
    const dressed = dressBaseLayer({ material: new MeshStandardMaterial(), build: 'female' })
    coverBaseTop({ material: dressed, rest, covered: [1, 1, 1, 1, 1] })
    expect(coverBaseTop({ material: dressed, rest, covered: null })).toBe(true)
    expect(sides(dressed)).toBe(1)
  })

  test('a skin without the base layer, or the male figure (no top), is left alone', () => {
    expect(coverBaseTop({ material: new MeshStandardMaterial(), rest, covered: [1, 1, 1, 1, 1] })).toBe(true)
    const male = dressBaseLayer({ material: new MeshStandardMaterial(), build: 'male' })
    expect(coverBaseTop({ material: male, rest, covered: [1, 1, 1, 1, 1] })).toBe(true)
  })

  test('the shader reads the sides from the uniform the cover sets', () => {
    const shader = { uniforms: {} as Record<string, { value: number }>, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }
    const dressed = dressBaseLayer({ material: new MeshStandardMaterial(), build: 'female' })
    dressed.onBeforeCompile(shader as never, undefined as never)
    expect(shader.vertexShader).toContain('vRestNormal = normal;')
    expect(shader.fragmentShader).toContain('uniform float baseTopSides;')
    coverBaseTop({ material: dressed, rest, covered: [1, 1, 0, 0, 1] })
    expect(shader.uniforms.baseTopSides!.value).toBe(0)
  })
})
