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

  return wearsBaseTop({ build, x, y })
}

/** Whether a point of the skin, in the rest frame, is under the base layer's top (the female figure's alone). */
export function wearsBaseTop({ build, x, y }: { build: 'male' | 'female'; x: number; y: number }) {
  const top = BASE_LAYER_CUT[build].top
  return Boolean(top && Math.abs(x) < top.halfWidth && y >= top.under && y <= top.over)
}

/**
 * The share of the top's skin a garment must cover to be a bodice over it
 * (`coverBaseTop`). Measured on the female figure: a vest, dress, slip or
 * crop top covers 36–56% of it (a tee or coat more); the gown's and the
 * overall's open fronts 12–17%; trousers none.
 */
export const BASE_TOP_BODICE_SHARE = 0.25

/**
 * Where the top's side starts under a bodice: skin whose rest normal points
 * this far sideways (|x| of the unit normal) is the side under the arm, not
 * the bust. Faded across the range, so there is no edge.
 */
export const BASE_TOP_SIDE_NORMAL: readonly [number, number] = [0.5, 0.75]

/** What `dressBaseLayer` keeps on its material, for `coverBaseTop`. */
type BaseLayerState = { build: 'male' | 'female'; sides: { value: number } }

/**
 * Under a bodice, the base layer's top keeps its front and back but not its
 * sides. The skin it is painted on goes wherever the cloth wraps it, so what
 * was left of it was what a neckline shows (meant: in a vest's V, above a
 * slip) and the strip under the arm seen through the armhole (not meant).
 * There, in the arm's shade, the graphite read as a black hole in a
 * sleeveless dress (beta, 7 Dec). The figure's own side shows there now, as
 * on the male figure, and as in a photo of someone wearing it. With nothing
 * over the top (trousers alone, or the gown's open front) it stays whole.
 *
 * `covered` is per vertex of the skin (1: under the cloth; null with nothing
 * worn), `rest` the skin's rest positions (x, y, z per vertex: the frame the
 * base layer is cut in). Returns whether the top's sides are drawn.
 */
export function coverBaseTop({ material, rest, covered }: { material: unknown; rest: ArrayLike<number>; covered: ArrayLike<number> | null }) {
  const state = (material as { userData?: { baseLayer?: BaseLayerState } } | null)?.userData?.baseLayer

  if (!state) {
    return true
  }

  let under = 0
  let hidden = 0

  for (let i = 0; covered && i < covered.length; i += 1) {
    if (wearsBaseTop({ build: state.build, x: rest[i * 3]!, y: rest[i * 3 + 1]! })) {
      under += 1
      hidden += covered[i] ? 1 : 0
    }
  }

  const sides = under === 0 || hidden / under < BASE_TOP_BODICE_SHARE
  state.sides.value = sides ? 1 : 0
  return sides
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
  // 1 while the top's sides are drawn (`coverBaseTop`): a uniform, so the program stays.
  const topSides = { value: 1 }
  dressed.userData.baseLayer = { build, sides: topSides } satisfies BaseLayerState
  const band = (low: string, high: string, value: string) =>
    `smoothstep(${low} - aa, ${low} + aa, ${value}) * (1.0 - smoothstep(${high} - aa, ${high} + aa, ${value}))`
  const top = cut.top
    ? `max(cover, topSide * ${band(glsl(cut.top.under), glsl(cut.top.over), 'vRest.y')} * (1.0 - smoothstep(${glsl(cut.top.halfWidth)} - aa, ${glsl(cut.top.halfWidth)} + aa, abs(vRest.x))))`
    : 'cover'

  dressed.onBeforeCompile = (shader) => {
    shader.uniforms.baseTone = { value: tone }
    shader.uniforms.baseTopSides = topSides
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nvarying vec3 vRestNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\nvRestNormal = normal;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nvarying vec3 vRestNormal;\nuniform vec3 baseTone;\nuniform float baseTopSides;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float aa = max(fwidth(vRest.y), 0.002);
        // Under a bodice the top's side, under the arm, is bare (coverBaseTop).
        float topSide = mix(1.0 - smoothstep(${glsl(BASE_TOP_SIDE_NORMAL[0])}, ${glsl(BASE_TOP_SIDE_NORMAL[1])}, abs(normalize(vRestNormal).x)), 1.0, baseTopSides);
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
