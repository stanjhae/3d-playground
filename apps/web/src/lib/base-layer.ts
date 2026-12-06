import { Color, type MeshStandardMaterial } from 'three'

/**
 * The styled figures' base layer (beta audit, 6 Dec): fitted shorts on both,
 * and a crop top over the bust on the female figure, in a muted mannequin
 * grey, as 3D fashion tools dress their avatars. Under a tee the legs were
 * bare skin to the hip, so the figure read as in his underwear.
 *
 * It is painted on the skin, not a mesh of its own: it can never clip through
 * a garment, and wherever a garment covers the skin it goes with it
 * (`coverSkin`), so it shows only where the garment doesn't cover. The edges
 * are drawn per pixel from the skin's rest pose (the figure's own T-pose
 * frame, metres, y up: `scripts/build-avatars.mjs`), so a hem is a clean
 * line, not the jagged edge of the low-poly body's triangles.
 */

/** A soft graphite: reads as cloth beside the pale clay skin, and sits quietly under any colour. */
export const BASE_LAYER_COLOR = '#77736f'

/** Where the base layer is, in the figure's rest frame (metres). */
export type BaseLayerCut = {
  /** The shorts' hem, a hand above the knee (the knee joint is at 0.54 m on both figures). */
  hem: number
  /** The shorts' waistband, low on the hips: under the waist of every trouser and skirt, so it never shows above one. */
  waist: number
  /** The top's lower and upper edges (none on the male figure); its sides stop at the armpits. */
  top?: { under: number; over: number; halfWidth: number }
}

export const BASE_LAYER_CUT: Readonly<Record<'male' | 'female', BaseLayerCut>> = Object.freeze({
  male: { hem: 0.7, waist: 0.985 },
  female: { hem: 0.69, waist: 0.975, top: { under: 1.15, over: 1.355, halfWidth: 0.168 } },
})

/** The shorts' legs and hips are inside this half-width; the T-pose arms are far above them. */
const SHORTS_HALF_WIDTH = 0.3

/** Whether a point of the skin, in the rest frame, wears the base layer (the shader draws the same rule). */
export function wearsBaseLayer({ build, x, y }: { build: 'male' | 'female'; x: number; y: number }) {
  const cut = BASE_LAYER_CUT[build]

  if (Math.abs(x) < SHORTS_HALF_WIDTH && y >= cut.hem && y <= cut.waist) {
    return true
  }

  return Boolean(cut.top && Math.abs(x) < cut.top.halfWidth && y >= cut.top.under && y <= cut.top.over)
}

const glsl = (value: number) => value.toFixed(4)

/**
 * Paints the base layer onto a figure's skin material (a copy: the loaded
 * model's own is shared). The rest position is the skinned mesh's own
 * `position`, before the skeleton moves it.
 */
export function dressBaseLayer({ material, build }: { material: MeshStandardMaterial; build: 'male' | 'female' }) {
  const dressed = material.clone()
  const cut = BASE_LAYER_CUT[build]
  const tone = new Color(BASE_LAYER_COLOR)
  const band = (low: string, high: string, value: string) =>
    `smoothstep(${low} - aa, ${low} + aa, ${value}) * (1.0 - smoothstep(${high} - aa, ${high} + aa, ${value}))`
  const top = cut.top
    ? `max(cover, ${band(glsl(cut.top.under), glsl(cut.top.over), 'vRest.y')} * (1.0 - smoothstep(${glsl(cut.top.halfWidth)} - aa, ${glsl(cut.top.halfWidth)} + aa, abs(vRest.x))))`
    : 'cover'

  dressed.onBeforeCompile = (shader) => {
    shader.uniforms.baseTone = { value: tone }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nuniform vec3 baseTone;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float aa = max(fwidth(vRest.y), 0.002);
        float cover = ${band(glsl(cut.hem), glsl(cut.waist), 'vRest.y')} * step(abs(vRest.x), ${glsl(SHORTS_HALF_WIDTH)});
        cover = ${top};
        // A waistband a shade deeper, so the shorts read as made.
        float waistband = 1.0 - 0.12 * smoothstep(${glsl(cut.waist - 0.03)} - aa, ${glsl(cut.waist - 0.03)} + aa, vRest.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, baseTone * waistband, cover);`,
      )
  }
  // Each build cuts its own: they must not share a compiled program.
  dressed.customProgramCacheKey = () => `base-layer-${build}`
  return dressed
}
