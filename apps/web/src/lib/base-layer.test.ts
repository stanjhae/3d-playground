import { MeshStandardMaterial, ShaderLib } from 'three'
import { describe, expect, test } from 'vitest'

import { BASE_LAYER_CUT, dressBaseLayer, wearsBaseLayer } from './base-layer'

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
