import { BufferAttribute, DataTexture, MeshStandardMaterial, type Material, type Mesh, type Texture } from 'three'

function meshMaterials({ mesh }: { mesh: Mesh }) {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material]
}

/**
 * Template-built garments print through their own UV set (`TEXCOORD_1`,
 * three's `uv1`; `scripts/build-template.mjs`): each panel upright in its
 * atlas rectangle, everything else at (−1, −1), which never takes ink.
 */
function hasPrintUv({ mesh }: { mesh: Mesh }) {
  const uv1 = mesh.geometry?.getAttribute?.('uv1')

  if (!uv1) {
    return false
  }

  // The shader reads it under its own name, declared there, with the cloth's
  // stray unprinted triangles given their neighbours' print.
  if (!mesh.geometry.getAttribute('inkUv')) {
    const position = mesh.geometry.getAttribute('position')
    const filled = position ? fillUnprintedUv({ uv: uv1.array, positions: position.array }) : null
    mesh.geometry.setAttribute('inkUv', filled ? new BufferAttribute(filled, 2) : uv1)
  }

  return true
}

/**
 * Print UVs for the few triangles of a printed piece that the template's
 * build left unprinted (collaborator point 8, 6 Dec). Where the tee's cloth
 * folds under the arm, some triangles were dropped from the print (UV −1)
 * and showed the bare garment colour: white flecks along the sides of a dark
 * check. Each such corner takes the print UV of the nearest printed corner,
 * so the fold carries the print next to it.
 *
 * Only pieces with a few stray gaps are mended: trim built unprinted on
 * purpose (the tee's rib collar) and pieces whose inside or lining is
 * unprinted (the planar-printed coat and hoodie) keep the garment colour.
 * Returns null when there is nothing to mend.
 */
export function fillUnprintedUv({
  uv,
  positions,
  mostlyPrinted = 0.95,
}: {
  uv: ArrayLike<number>
  positions: ArrayLike<number>
  /** The share of corners that must be printed for the rest to be mended. */
  mostlyPrinted?: number
}): Float32Array | null {
  const count = Math.min(uv.length / 2, positions.length / 3)
  let printed = 0

  for (let at = 0; at < count; at += 1) {
    if (uv[at * 2]! >= 0 && uv[at * 2 + 1]! >= 0) {
      printed += 1
    }
  }

  if (printed === count || printed === 0 || printed / count < mostlyPrinted) {
    return null
  }

  // Printed corners in a coarse grid (2 cm cells in the model's units, metres
  // or millimetres alike: the cell follows the piece's own size).
  let span = 0
  for (let axis = 0; axis < 3; axis += 1) {
    let min = Infinity
    let max = -Infinity
    for (let at = 0; at < count; at += 1) {
      const value = positions[at * 3 + axis]!
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
    span = Math.max(span, max - min)
  }

  const cell = Math.max(1e-9, span / 32)
  const grid = new Map<string, number[]>()
  const keyOf = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`

  for (let at = 0; at < count; at += 1) {
    if (uv[at * 2]! < 0 || uv[at * 2 + 1]! < 0) {
      continue
    }

    const key = keyOf(positions[at * 3]!, positions[at * 3 + 1]!, positions[at * 3 + 2]!)
    const list = grid.get(key)
    if (list) list.push(at)
    else grid.set(key, [at])
  }

  const out = Float32Array.from({ length: count * 2 }, (_, index) => uv[index]!)

  for (let at = 0; at < count; at += 1) {
    if (uv[at * 2]! >= 0 && uv[at * 2 + 1]! >= 0) {
      continue
    }

    const [x, y, z] = [positions[at * 3]!, positions[at * 3 + 1]!, positions[at * 3 + 2]!]
    const [cx, cy, cz] = [Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)]
    let best = -1
    let bestDistance = Infinity

    // Out ring by ring until a printed corner turns up (a fold is small).
    for (let ring = 1; ring <= 32 && best < 0; ring += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        for (let dy = -ring; dy <= ring; dy += 1) {
          for (let dz = -ring; dz <= ring; dz += 1) {
            if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== ring && ring > 1) {
              continue
            }

            for (const other of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
              const distance = (positions[other * 3]! - x) ** 2 + (positions[other * 3 + 1]! - y) ** 2 + (positions[other * 3 + 2]! - z) ** 2
              if (distance < bestDistance) {
                best = other
                bestDistance = distance
              }
            }
          }
        }
      }
    }

    if (best >= 0) {
      out[at * 2] = uv[best * 2]!
      out[at * 2 + 1] = uv[best * 2 + 1]!
    }
  }

  return out
}

/** Nothing printed: what a compiled ink shader samples while no print is bound. */
let clearInk: DataTexture | null = null

function noInk() {
  if (!clearInk) {
    clearInk = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
    clearInk.needsUpdate = true
  }

  return clearInk
}

type InkUniform = { value: Texture }

/**
 * What `bindInkMap` last installed on each material: its shader's key, the
 * print's uniform, and the print itself. Kept here, not in `userData`: a
 * material rebuilt from another (`toPhysicalMaterial`, `Material.clone`)
 * copies `userData` through JSON but never the shader hook, so a rebuilt
 * cloth believed itself printed and drew no print (client, 19 Dec: a
 * fabric or Surface change wiped the design until a reload). A rebuilt
 * material is a new key here, so it is bound afresh.
 */
type InkBinding = { key: string; uniform: InkUniform | null; map: Texture | null }

const inkBindings = new WeakMap<Material, InkBinding>()

/** The print `bindInkMap` last bound to this material, or null (read by the GLB export). */
export function inkMapOf({ material }: { material: Material }): Texture | null {
  return inkBindings.get(material)?.map ?? null
}

/**
 * The print over the cloth colour. The print's texture is premultiplied
 * (`Garment.tsx`): filtering and mip levels then average colour and
 * coverage together, so an edge fades toward the cloth, not toward black
 * through the transparent texels around it (a dark rim round graphics on
 * light cloth). Source-over in premultiplied terms: same pixels at full
 * and no coverage as the straight-alpha mix it replaces.
 */
export const INK_OVER = 'diffuseColor.rgb = diffuseColor.rgb * (1.0 - inkTexel.a) + inkTexel.rgb;'

/**
 * Only the outside of the cloth is printed (client, 17 Dec: through an open
 * neck the back's print showed on its inside, mirrored). Every shipped model
 * and every drape winds its cloth so the outside is the front face
 * (`print-side.test.ts`). Sheer cloth does show its print from behind,
 * fainter, as dyed chiffon does. The texel is premultiplied, so scaling all
 * of it fades the ink. three.js draws sheer cloth's insides in a pass of
 * their own with the winding flipped, so `gl_FrontFacing` is true there:
 * `FLIP_SIDED` is what marks that pass.
 */
export const INK_INSIDE_SHEER = 0.4
export const INK_SIDE = `#ifdef OPAQUE
  if (!gl_FrontFacing) inkTexel = vec4(0.0);
#elif defined(FLIP_SIDED)
  inkTexel *= ${INK_INSIDE_SHEER.toFixed(2)};
#endif`

/** On sheer cloth, ink closes part of what it covers, so a print stays readable. No effect on opaque cloth (its alpha is 1). */
export const INK_BODY = 'diffuseColor.a += (1.0 - diffuseColor.a) * inkTexel.a * 0.45;'

/**
 * The material define holding a cloth's thickness cue (`FabricLook.edge`):
 * three.js makes it part of the program's key, so cloths without one keep
 * the plain shader.
 */
export const CLOTH_EDGE_DEFINE = 'CLOTH_EDGE'

/**
 * How much of a sheer cloth's far side shows through its near one: less than
 * the near side itself, so the garment is see-through without the crumple of
 * its armholes, or the back's print, competing with the front.
 */
export const SHEER_INSIDE = 0.6

/** The cloth as it turns out of view: a heavy one rolls into shade, a sheer one closes up. */
function edgeCloth(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
#ifdef ${CLOTH_EDGE_DEFINE}
{
  float turned = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
  #ifdef OPAQUE
    diffuseColor.rgb *= 1.0 - ${CLOTH_EDGE_DEFINE} * turned * turned * turned;
  #else
    diffuseColor.a += (1.0 - diffuseColor.a) * ${CLOTH_EDGE_DEFINE} * turned * turned * turned;
    #ifdef FLIP_SIDED
      diffuseColor.a *= ${SHEER_INSIDE.toFixed(2)};
    #endif
  #endif
}
#endif`)
}

/**
 * White cloth, softly held below paper white (collaborator point 8, 6 Dec:
 * a white dress looked washed out, almost see-through). A colour at full
 * white sent every lit side of the cloth into the tone curve's shoulder,
 * where light and shade come out nearly the same, so folds and turns
 * vanished and the dress read as a glow on the backdrop. Real white
 * fabric reflects about 80-85%. Colours below the knee (in linear
 * luminance) are untouched; above it they ease toward the ceiling, with no
 * hue change, so a white keeps its shading and a print's whites match the
 * cloth's. Applied after the print, to both.
 */
export const ALBEDO_KNEE = 0.7
export const ALBEDO_CEILING = 0.84

/** The luminance the shader gives a colour of linear luminance `l` (for tests and the probe). */
export function heldAlbedo({ l }: { l: number }) {
  if (l <= ALBEDO_KNEE) {
    return l
  }

  const t = Math.min(1, (l - ALBEDO_KNEE) / (1 - ALBEDO_KNEE))
  return ALBEDO_KNEE + (ALBEDO_CEILING - ALBEDO_KNEE) * (2 * t - t * t)
}

export const ALBEDO_HOLD = `{
  float clothLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  if (clothLum > ${ALBEDO_KNEE.toFixed(3)}) {
    float t = min(1.0, (clothLum - ${ALBEDO_KNEE.toFixed(3)}) / ${(1 - ALBEDO_KNEE).toFixed(3)});
    diffuseColor.rgb *= (${ALBEDO_KNEE.toFixed(3)} + ${(ALBEDO_CEILING - ALBEDO_KNEE).toFixed(3)} * (2.0 * t - t * t)) / clothLum;
  }
}`

/** The plain cloth shader: no print, its white still held. */
function holdAlbedo(shader: { fragmentShader: string }) {
  edgeCloth(shader)
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
${ALBEDO_HOLD}`)
}

/**
 * A drape's baked ambient occlusion (`cloth/occlusion.ts`), one byte per
 * vertex. Read by the cloth shader as a plain vertex attribute, so the
 * folds' shading costs nothing per frame.
 */
export const CLOTH_AO_ATTRIBUTE = 'clothAo'

/**
 * How much of the direct light the baked occlusion also takes: ambient
 * occlusion strictly shades only the ambient and environment light, but
 * the studio's key light reaches into folds a shadow map is too coarse to
 * see, so half of it is shaded too, for a fold that reads.
 */
export const CLOTH_AO_DIRECT = 0.5

/** Shade the cloth by its baked occlusion: the ambient and environment light, and part of the direct. */
export function shadeClothAo(shader: { vertexShader: string; fragmentShader: string }) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
attribute float ${CLOTH_AO_ATTRIBUTE};
varying float vClothAo;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vClothAo = ${CLOTH_AO_ATTRIBUTE};`)
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
varying float vClothAo;`)
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>
reflectedLight.indirectDiffuse *= vClothAo;
reflectedLight.indirectSpecular *= vClothAo;
reflectedLight.directDiffuse *= mix(1.0, vClothAo, ${CLOTH_AO_DIRECT.toFixed(2)});`)
}

/** Whether a mesh carries baked occlusion for the cloth shader. */
function hasClothAo({ mesh }: { mesh: Mesh }) {
  return Boolean(mesh.geometry?.getAttribute?.(CLOTH_AO_ATTRIBUTE))
}

export function bindInkMap({
  meshes,
  inkMap,
  printUv = false,
}: {
  meshes: Mesh[]
  inkMap: Texture | null
  /** Sample the print UV set instead of the mesh's own UVs. */
  printUv?: boolean
}) {
  for (const mesh of meshes) {
    // Trim such as the tee collar is built with `printable: false` (#165);
    // on a template-built garment, only meshes with print UVs take ink.
    const meshInk =
      mesh.userData.printable === false || (printUv && !hasPrintUv({ mesh })) ? null : inkMap
    // A drape's folds, baked: its own programs, since the attribute must be there to read.
    const ao = hasClothAo({ mesh })

    for (const material of meshMaterials({ mesh })) {
      if (!(material instanceof MeshStandardMaterial)) {
        continue
      }

      const key = `${printUv ? 'cloth-ink-print' : 'cloth-ink'}${ao ? '-ao' : ''}`
      const bound = inkBindings.get(material)
      const uniform = bound?.uniform

      // A material that has had a print keeps its ink shader, and the print
      // is cleared or swapped through its uniform. Going back to the plain
      // shader and then to this one again reused the compiled program with
      // the plain shader's uniforms, leaving `inkMap` unbound: it sampled
      // the model's own map instead (the hoodie's baked camouflage, after a
      // publish or a card still took the side outline off a blank garment).
      if (uniform && bound.key === key) {
        uniform.value = meshInk ?? noInk()
        bound.map = meshInk
        continue
      }

      if (!meshInk) {
        const plainKey = ao ? 'cloth-ao' : 'cloth'

        // Already plain: nothing to compile again.
        if (bound?.key === plainKey) {
          continue
        }

        inkBindings.set(material, { key: plainKey, uniform: null, map: null })
        material.customProgramCacheKey = () => plainKey
        material.onBeforeCompile = ao
          ? (shader) => {
              holdAlbedo(shader)
              shadeClothAo(shader)
            }
          : holdAlbedo
        material.needsUpdate = true
        continue
      }

      const inkUniform: InkUniform = { value: meshInk }
      inkBindings.set(material, { key, uniform: inkUniform, map: meshInk })
      material.customProgramCacheKey = () => key
      material.onBeforeCompile = (shader) => {
        shader.uniforms.inkMap = inkUniform
        shader.vertexShader = shader.vertexShader.replace(
          '#include <common>',
          printUv
            ? `#include <common>
attribute vec2 inkUv;
attribute vec4 ${BASE_TINT_ATTRIBUTE};
varying vec2 vInkUv;
varying vec4 vBaseTint;`
            : `#include <common>
varying vec2 vInkUv;`,
        )
        shader.vertexShader = shader.vertexShader.replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
vInkUv = ${printUv ? 'inkUv' : 'uv'};${printUv ? `\nvBaseTint = ${BASE_TINT_ATTRIBUTE};` : ''}`,
        )
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <common>',
          `#include <common>
uniform sampler2D inkMap;
varying vec2 vInkUv;${printUv ? '\nvarying vec4 vBaseTint;' : ''}`,
        )
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          printUv
            ? `#include <map_fragment>
if (vInkUv.x >= 0.0 && vInkUv.y >= 0.0) {
  vec4 inkTexel = texture2D(inkMap, vInkUv);
  ${INK_SIDE}
  ${INK_OVER}
  ${INK_BODY}
} else if (vBaseTint.w > ${BASE_TINT_ON.toFixed(1)} - 0.5) {
  // Unprinted trim (a rib, a cuff) following a gradient or blend base: \`tintUnprinted\`.
  vec4 inkTexel = vec4(vBaseTint.rgb, 1.0);
  ${INK_SIDE}
  ${INK_OVER}
}
${ALBEDO_HOLD}`
            : `#include <map_fragment>
vec4 inkTexel = texture2D(inkMap, vInkUv);
${INK_SIDE}
${INK_OVER}
${INK_BODY}
${ALBEDO_HOLD}`,
        )

        edgeCloth(shader)

        if (ao) {
          shadeClothAo(shader)
        }
      }
      material.needsUpdate = true
    }
  }

  return meshes
}

/**
 * The vertex attribute that colours unprinted trim (the tee's neck rib, a
 * cuff or hem band built without print UVs) with a gradient or blend base:
 * linear RGB and, in w, `BASE_TINT_ON` where it applies. A mesh without it
 * reads WebGL's default (0, 0, 0, 1) and keeps the cloth colour.
 */
export const BASE_TINT_ATTRIBUTE = 'baseTint'
export const BASE_TINT_ON = 2

/** A base colour at a print UV, as 0–255 sRGB, or null where none is drawn. */
export type BaseColorAt = (u: number, v: number) => readonly [number, number, number] | null

/** For each corner, the print UV of the nearest printed corner of any of the garment's meshes; −1 where it is printed itself or none is found. */
const nearestPrinted = new WeakMap<Mesh, { key: string; uv: Float32Array }>()

function linear(channel: number) {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/**
 * Unprinted trim follows a gradient or blend base (client, 21 Dec: the
 * tee's neck rib stayed the cloth colour, a white ring on a dark top). Each
 * corner the print never reaches takes the base's colour at the nearest
 * printed corner of the garment (`colorAt`, the base alone, never prints
 * or text, so a mark at the neckline never runs onto the rib), carried in
 * `BASE_TINT_ATTRIBUTE`. With `colorAt` null (a solid or repeating
 * pattern base) the trim keeps the cloth colour, as before.
 */
export function tintUnprinted({ meshes, colorAt }: { meshes: readonly Mesh[]; colorAt: BaseColorAt | null }) {
  const printed = meshes.filter((mesh) => mesh.geometry?.getAttribute?.('inkUv') && mesh.geometry.getAttribute('position'))

  if (printed.length === 0) {
    return
  }

  const key = printed.map((mesh) => `${mesh.geometry.uuid}:${(mesh.geometry.getAttribute('position') as BufferAttribute).version}`).join()

  if (colorAt && printed.some((mesh) => nearestPrinted.get(mesh)?.key !== key)) {
    matchNearest({ meshes: printed, key })
  }

  for (const mesh of printed) {
    const geometry = mesh.geometry
    const count = geometry.getAttribute('position').count
    let attribute = geometry.getAttribute(BASE_TINT_ATTRIBUTE) as BufferAttribute | undefined

    if (!colorAt) {
      if (attribute) {
        ;(attribute.array as Float32Array).fill(0)
        attribute.needsUpdate = true
      }
      continue
    }

    if (!attribute || attribute.count !== count) {
      attribute = new BufferAttribute(new Float32Array(count * 4), 4)
      geometry.setAttribute(BASE_TINT_ATTRIBUTE, attribute)
    }

    const values = attribute.array as Float32Array
    const nearest = nearestPrinted.get(mesh)?.uv
    values.fill(0)

    for (let at = 0; at < count && nearest; at += 1) {
      const u = nearest[at * 2]!
      const v = nearest[at * 2 + 1]!
      const rgb = u >= 0 && v >= 0 ? colorAt(u, v) : null

      if (rgb) {
        values[at * 4] = linear(rgb[0])
        values[at * 4 + 1] = linear(rgb[1])
        values[at * 4 + 2] = linear(rgb[2])
        values[at * 4 + 3] = BASE_TINT_ON
      }
    }

    attribute.needsUpdate = true
  }
}

/** `nearestPrinted` for every mesh, over all their printed corners in the garment's world frame. */
function matchNearest({ meshes, key }: { meshes: readonly Mesh[]; key: string }) {
  const world = meshes.map((mesh) => {
    mesh.updateWorldMatrix(true, false)
    const position = mesh.geometry.getAttribute('position')
    const out = new Float32Array(position.count * 3)
    const e = mesh.matrixWorld.elements

    for (let at = 0; at < position.count; at += 1) {
      const x = position.getX(at)
      const y = position.getY(at)
      const z = position.getZ(at)
      out[at * 3] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!
      out[at * 3 + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!
      out[at * 3 + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!
    }

    return out
  })
  let span = 0

  for (let axis = 0; axis < 3; axis += 1) {
    let min = Infinity
    let max = -Infinity
    for (const positions of world) {
      for (let at = axis; at < positions.length; at += 3) {
        min = Math.min(min, positions[at]!)
        max = Math.max(max, positions[at]!)
      }
    }
    span = Math.max(span, max - min)
  }

  // Printed corners in a coarse grid (the garment's size over 48), searched ring by ring.
  const cell = Math.max(1e-9, span / 48)
  const grid = new Map<string, Array<[number, number]>>()
  const cellOf = (value: number) => Math.floor(value / cell)
  const uvs = meshes.map((mesh) => mesh.geometry.getAttribute('inkUv'))

  world.forEach((positions, part) => {
    const uv = uvs[part]!

    for (let at = 0; at < positions.length / 3; at += 1) {
      if (uv.getX(at) < 0 || uv.getY(at) < 0) {
        continue
      }

      const id = `${cellOf(positions[at * 3]!)},${cellOf(positions[at * 3 + 1]!)},${cellOf(positions[at * 3 + 2]!)}`
      const list = grid.get(id)
      if (list) list.push([part, at])
      else grid.set(id, [[part, at]])
    }
  })

  world.forEach((positions, part) => {
    const uv = uvs[part]!
    const count = positions.length / 3
    const out = new Float32Array(count * 2).fill(-1)

    for (let at = 0; at < count; at += 1) {
      if (uv.getX(at) >= 0 && uv.getY(at) >= 0) {
        continue
      }

      const [x, y, z] = [positions[at * 3]!, positions[at * 3 + 1]!, positions[at * 3 + 2]!]
      const [cx, cy, cz] = [cellOf(x), cellOf(y), cellOf(z)]
      let best: [number, number] | null = null
      let bestDistance = Infinity

      for (let ring = 0; ring <= 12 && !best; ring += 1) {
        for (let dx = -ring; dx <= ring; dx += 1) {
          for (let dy = -ring; dy <= ring; dy += 1) {
            for (let dz = -ring; dz <= ring; dz += 1) {
              if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== ring) {
                continue
              }

              for (const [otherPart, other] of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
                const p = world[otherPart]!
                const distance = (p[other * 3]! - x) ** 2 + (p[other * 3 + 1]! - y) ** 2 + (p[other * 3 + 2]! - z) ** 2
                if (distance < bestDistance) {
                  best = [otherPart, other]
                  bestDistance = distance
                }
              }
            }
          }
        }
      }

      if (best) {
        out[at * 2] = uvs[best[0]]!.getX(best[1])
        out[at * 2 + 1] = uvs[best[0]]!.getY(best[1])
      }
    }

    nearestPrinted.set(meshes[part]!, { key, uv: out })
  })
}
