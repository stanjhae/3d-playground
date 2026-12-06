import { BufferAttribute, DataTexture, MeshStandardMaterial, type Mesh, type Texture } from 'three'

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
 * The print over the cloth colour. The print's texture is premultiplied
 * (`Garment.tsx`): filtering and mip levels then average colour and
 * coverage together, so an edge fades toward the cloth, not toward black
 * through the transparent texels around it (a dark rim round graphics on
 * light cloth). Source-over in premultiplied terms: same pixels at full
 * and no coverage as the straight-alpha mix it replaces.
 */
export const INK_OVER = 'diffuseColor.rgb = diffuseColor.rgb * (1.0 - inkTexel.a) + inkTexel.rgb;'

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

    for (const material of meshMaterials({ mesh })) {
      if (!(material instanceof MeshStandardMaterial)) {
        continue
      }

      material.userData.inkMap = meshInk
      const key = printUv ? 'cloth-ink-print' : 'cloth-ink'
      const uniform = material.userData.inkUniform as InkUniform | undefined

      // A material that has had a print keeps its ink shader, and the print
      // is cleared or swapped through its uniform. Going back to the plain
      // shader and then to this one again reused the compiled program with
      // the plain shader's uniforms, leaving `inkMap` unbound: it sampled
      // the model's own map instead (the hoodie's baked camouflage, after a
      // publish or a card still took the side outline off a blank garment).
      if (uniform && material.userData.inkKey === key) {
        uniform.value = meshInk ?? noInk()
        continue
      }

      if (!meshInk) {
        material.customProgramCacheKey = () => 'cloth'
        material.onBeforeCompile = () => {}
        material.needsUpdate = true
        continue
      }

      const inkUniform: InkUniform = { value: meshInk }
      material.userData.inkUniform = inkUniform
      material.userData.inkKey = key
      material.customProgramCacheKey = () => key
      material.onBeforeCompile = (shader) => {
        shader.uniforms.inkMap = inkUniform
        shader.vertexShader = shader.vertexShader.replace(
          '#include <common>',
          printUv
            ? `#include <common>
attribute vec2 inkUv;
varying vec2 vInkUv;`
            : `#include <common>
varying vec2 vInkUv;`,
        )
        shader.vertexShader = shader.vertexShader.replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
vInkUv = ${printUv ? 'inkUv' : 'uv'};`,
        )
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <common>',
          `#include <common>
uniform sampler2D inkMap;
varying vec2 vInkUv;`,
        )
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          printUv
            ? `#include <map_fragment>
if (vInkUv.x >= 0.0 && vInkUv.y >= 0.0) {
  vec4 inkTexel = texture2D(inkMap, vInkUv);
  ${INK_OVER}
}`
            : `#include <map_fragment>
vec4 inkTexel = texture2D(inkMap, vInkUv);
${INK_OVER}`,
        )
      }
      material.needsUpdate = true
    }
  }

  return meshes
}
