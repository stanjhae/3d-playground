import {
  Color,
  Material,
  type Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
  type Object3D,
  type Texture,
} from 'three'

import type { MaterialOverride } from './design-schema'
import { CLOTH_EDGE_DEFINE } from './apply-ink'
import { detailNormalMapAt, resolveDetail, type SurfaceChoice } from './fabric-detail'
import { customMapKey, fabricMapTileMm, surfaceMapKey } from './fabric-maps'
import { DEFAULT_FABRIC_UV_MM, measureFabricUvMm, physicalRepeat } from './fabric-scale'
import { getFabricForOverride } from './fabrics'
import { overrideMatchesMesh } from './mesh-match'

function isMesh(node: Object3D): node is Mesh {
  return node instanceof Mesh
}

function collectAncestorNames({ node }: { node: Object3D }) {
  const names: string[] = []
  let current = node.parent

  while (current) {
    if (current.name) {
      names.push(current.name)
    }

    current = current.parent
  }

  return names
}

function ancestorNamesFor({ node }: { node: Object3D }) {
  const stamped = node.userData.ancestorNames

  if (Array.isArray(stamped) && stamped.every((name) => typeof name === 'string')) {
    return stamped as string[]
  }

  return collectAncestorNames({ node })
}

export function stampAncestorNames({ root }: { root: Object3D }) {
  root.traverse((node) => {
    if (isMesh(node)) {
      node.userData.ancestorNames = collectAncestorNames({ node })
    }
  })

  return root
}

export function sealClothMaterial<T extends Material>({
  material,
}: {
  material: T
}) {
  if (!(material instanceof MeshStandardMaterial)) {
    return material
  }

  material.transparent = false
  material.opacity = 1
  material.depthWrite = true

  return material
}

/** The colour a seated model's cloth starts as once its baked texture is gone: its template's (#ffffff for every GLB). */
export const NEUTRAL_CLOTH_COLOR = '#ffffff'

/** A seated model's metal or plastic parts (`scripts/ingest-garment.py` names them). */
function isHardware({ node }: { node: Object3D }) {
  return /^hardware(-\d+)?$/.test(node.name)
}

/**
 * Takes the baked colour texture off a seated model's cloth (tester pass 3).
 * Downloaded models carry their original look as a colour map: the hoodie's
 * is green with a white hood and a Style3D logo on the body, the slip's,
 * coat's and tailored suit's are black, the shirt & skirt's skirt is black.
 * Three.js multiplies the garment colour into that map, so the 3D showed the
 * map (or a darkened mix) while the flat panels showed the chosen colour.
 * Without it the cloth is exactly the garment colour, everywhere, as the
 * flat panels draw it; its relief (normal map) and finish stay. Hardware
 * keeps its own look. Every cloth mesh that had a map is marked
 * `bakedCloth`, so the garment colour (the `body` override) reaches all of
 * it, the shirt & skirt's `skirt` pieces included.
 */
export function neutraliseBakedCloth({ root, color = NEUTRAL_CLOTH_COLOR }: { root: Object3D; color?: string }) {
  root.traverse((node) => {
    if (!isMesh(node) || isHardware({ node })) {
      return
    }

    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!(material instanceof MeshStandardMaterial) || !material.map) {
        continue
      }

      material.map = null
      material.color.set(color)
      material.needsUpdate = true
      node.userData.bakedCloth = true
    }
  })

  return root
}

function cloneMaterialEntry({ material }: { material: Material }) {
  if (material instanceof MeshStandardMaterial) {
    return sealClothMaterial({ material: material.clone() })
  }

  return material
}

export function cloneObjectMaterials({ root }: { root: Object3D }) {
  root.traverse((node) => {
    if (!isMesh(node)) {
      return
    }

    if (Array.isArray(node.material)) {
      node.material = node.material.map((material) =>
        cloneMaterialEntry({ material }),
      )
      return
    }

    node.material = cloneMaterialEntry({ material: node.material })
  })

  return root
}

function toPhysicalMaterial({
  material,
}: {
  material: MeshStandardMaterial
}) {
  if (material instanceof MeshPhysicalMaterial) {
    return sealClothMaterial({ material: material.clone() })
  }

  const next = new MeshPhysicalMaterial({
    color: material.color.clone(),
    map: material.map,
    metalness: material.metalness,
    opacity: 1,
    roughness: material.roughness,
    side: material.side,
    transparent: false,
    depthWrite: true,
  })
  next.userData = { ...material.userData }
  return sealClothMaterial({ material: next })
}

/** One clone per map and repeat, so re-applying a fabric reuses its textures. */
const fabricMapClones = new WeakMap<Texture, Map<string, Texture>>()

/**
 * Frees the GPU copies of every clone made of `map` and forgets them: for
 * an imported fabric's map once nothing draws it (`fabric-textures.ts`).
 * The presets' maps live for the page and never come here.
 */
export function disposeFabricMapClones({ map }: { map: Texture }) {
  for (const clone of fabricMapClones.get(map)?.values() ?? []) {
    clone.dispose()
  }

  fabricMapClones.delete(map)
}

function cloneFabricMap({
  map,
  repeat,
  color = true,
}: {
  map: Texture
  /** Repeats per fabric-UV unit; an imported fabric's differ across and down. */
  repeat: number | readonly [number, number]
  /** A colour map (sRGB); roughness and normal maps are data. */
  color?: boolean
}) {
  const [repeatX, repeatY] = typeof repeat === 'number' ? [repeat, repeat] : repeat
  const key = `${repeatX}x${repeatY}:${color ? 'srgb' : 'data'}`
  const clones = fabricMapClones.get(map) ?? new Map<string, Texture>()
  fabricMapClones.set(map, clones)
  const cached = clones.get(key)

  if (cached) {
    return cached
  }

  const cloned = map.clone()
  cloned.colorSpace = color ? SRGBColorSpace : NoColorSpace
  cloned.wrapS = RepeatWrapping
  cloned.wrapT = RepeatWrapping
  cloned.repeat.set(repeatX, repeatY)
  cloned.needsUpdate = true
  clones.set(key, cloned)
  return cloned
}

/** A fabric's roughness map and, for a cloth with a grain of its own, its normal map. */
type SurfaceMaps = { rough?: Texture; normal?: Texture }

/** An imported fabric's loaded maps (`MaterialOverride.custom`). */
type CustomMaps = { color?: Texture; normal?: Texture; rough?: Texture }

/**
 * An imported fabric's maps, once every one it names has loaded, so the
 * garment never shows its colour without its relief. Undefined until then,
 * and for an override without one: the closest preset draws meanwhile.
 */
function customMapsFor({ override, maps }: { override: MaterialOverride; maps?: Record<string, Texture> }): CustomMaps | undefined {
  const named = override.custom?.maps

  if (!named) {
    return undefined
  }

  const loaded = {
    color: named.color ? maps?.[customMapKey({ url: named.color })] : undefined,
    normal: named.normal ? maps?.[customMapKey({ url: named.normal })] : undefined,
    rough: named.roughness ? maps?.[customMapKey({ url: named.roughness })] : undefined,
  }

  const complete = (!named.color || loaded.color) && (!named.normal || loaded.normal) && (!named.roughness || loaded.rough)
  return complete ? loaded : undefined
}

/** The finish the Surface "Satin weave" lays on a cloth that isn't silk or satin. */
const SATIN_SURFACE = { roughness: 0.48, ior: 1.8, anisotropy: 0.7, anisotropyRotation: Math.PI / 2 }

function applyOverrideToMaterial({
  material,
  override,
  map,
  surfaceMaps,
  custom,
  surface,
  uvMm,
}: {
  material: MeshStandardMaterial
  override: MaterialOverride
  map?: Texture
  surfaceMaps?: SurfaceMaps
  custom?: CustomMaps
  surface?: SurfaceChoice
  /** Millimetres one unit of the piece's fabric UVs spans (`measureFabricUvMm`). */
  uvMm?: number
}) {
  const nextMaterial = toPhysicalMaterial({ material })
  // Set again below only while an imported fabric's colour map is drawn.
  delete nextMaterial.userData.clothColor
  const fabric = getFabricForOverride({
    mapId: override.mapId,
    color: override.color,
  })

  if (override.color !== undefined) {
    nextMaterial.color.set(override.color)
  }

  if (override.roughness !== undefined) {
    nextMaterial.roughness = override.roughness
  }

  if (override.metalness !== undefined) {
    nextMaterial.metalness = override.metalness
  }

  if (override.mapId !== undefined) {
    nextMaterial.userData.mapId = override.mapId
  }

  // The override's own surface wins (a canonical `base.fabric`, written by
  // the projection); older overrides name only a texture, so the preset is
  // found from it. An imported fabric is never the preset's sheerness or
  // coat (chiffon, leather): a scan says neither, so it is opaque, coated
  // only if it says so itself, even while the preset draws for it.
  const imported = override.custom !== undefined
  const look = imported ? undefined : fabric
  const sheen = override.sheen ?? fabric?.sheen
  const clearcoat = imported ? (override.clearcoat ?? 0) : (override.clearcoat ?? fabric?.clearcoat)
  const opacity = imported ? 1 : (override.opacity ?? fabric?.opacity)

  if (sheen !== undefined) {
    nextMaterial.sheen = sheen
    nextMaterial.sheenRoughness = override.sheenRoughness ?? fabric?.sheenRoughness ?? 0.3
    // Part of the halo is the cloth's own colour: white fibres over a dark cloth read as dust.
    nextMaterial.sheenColor = new Color(override.sheenColor ?? fabric?.sheenColor ?? '#ffffff').lerp(nextMaterial.color, look?.sheenTint ?? 0)
  } else {
    nextMaterial.sheen = 0
  }

  if (clearcoat !== undefined) {
    nextMaterial.clearcoat = clearcoat
    nextMaterial.clearcoatRoughness = override.clearcoatRoughness ?? fabric?.clearcoatRoughness ?? 0.4
  } else {
    nextMaterial.clearcoat = 0
  }

  // What the saved design never carries, since it follows from the cloth: the preset's look (`fabric-look.ts`).
  nextMaterial.specularIntensity = look?.specularIntensity ?? 1
  nextMaterial.ior = look?.ior ?? 1.5
  nextMaterial.anisotropy = look?.anisotropy ?? 0
  nextMaterial.anisotropyRotation = look?.anisotropyRotation ?? 0

  if (look?.edge) {
    nextMaterial.defines = { ...nextMaterial.defines, [CLOTH_EDGE_DEFINE]: look.edge.toFixed(2) }
  }

  // A satin weave is known by its gloss, not its relief: picked as the
  // Surface of another cloth, it brings some.
  if (surface === 'satin' && fabric?.detailId !== 'satin') {
    nextMaterial.roughness *= SATIN_SURFACE.roughness
    nextMaterial.specularIntensity = 1
    nextMaterial.ior = SATIN_SURFACE.ior
    nextMaterial.anisotropy = SATIN_SURFACE.anisotropy
    nextMaterial.anisotropyRotation = SATIN_SURFACE.anisotropyRotation
  }

  // Every map at the cloth's real size on this piece (expert audit P1-5).
  const repeat = physicalRepeat({ uvMm, tileMm: fabricMapTileMm({ mapId: override.mapId }) })

  // A chosen fabric brings its own relief, or none: a model's own normal map
  // or an earlier fabric's never shows through it. A colour alone leaves the
  // surface to the model. The relief is the fabric's detail (knit, twill…)
  // when it names one, else its own grain map (leather, velvet, corduroy…),
  // laid on in step with its colour map. A Surface choice overrides either.
  if (override.mapId !== undefined) {
    const ownDetail = override.detailId ?? fabric?.detailId
    const detail = resolveDetail({
      detailId: ownDetail,
      detailScale: override.detailScale ?? fabric?.detailScale,
      surface,
    })
    const grain = !detail && (surface ?? 'preset') === 'preset' && surfaceMaps?.normal
      ? cloneFabricMap({ map: surfaceMaps.normal, repeat, color: false })
      : null
    const scale = detail?.scale ?? (grain ? (fabric?.grainScale ?? 1) : 1)

    nextMaterial.normalMap = detail
      ? detailNormalMapAt({ id: detail.id, uvMm, unitMm: detail.id === ownDetail ? fabric?.detailMm : undefined })
      : grain
    nextMaterial.normalScale = new Vector2(scale, scale)
    nextMaterial.userData.detailId = detail?.id ?? (grain ? 'grain' : 'none')
    // A coat (leather, vinyl) follows the grain it sits on.
    nextMaterial.clearcoatNormalMap = nextMaterial.clearcoat > 0 ? nextMaterial.normalMap : null
    nextMaterial.clearcoatNormalScale = new Vector2(scale * 0.5, scale * 0.5)
    // Threads, floats and pores each catch the light their own way; the
    // preset's roughness still sets the overall finish.
    nextMaterial.roughnessMap = surfaceMaps?.rough ? cloneFabricMap({ map: surfaceMaps.rough, repeat, color: false }) : null
    nextMaterial.needsUpdate = true
  }

  if (map) {
    nextMaterial.map = cloneFabricMap({ map, repeat })
    nextMaterial.needsUpdate = true
  }

  // An imported fabric draws its own maps, to its own scale, in place of the
  // closest preset's (which drew until they loaded).
  if (custom && override.custom) {
    applyCustomMaps({ material: nextMaterial, custom, settings: override.custom, override, surface, uvMm })
  }

  sealClothMaterial({ material: nextMaterial })

  // Sheer cloth (chiffon, organza) is the one cloth drawn see-through: the
  // seal above is for every other. Double-sided and transparent, three.js
  // draws its inside first and its outside over it, and `sheer-depth.ts`
  // keeps that to one layer of each.
  if (opacity !== undefined && opacity < 1) {
    nextMaterial.transparent = true
    nextMaterial.opacity = opacity
    nextMaterial.depthWrite = false
  }

  return nextMaterial
}

function applyCustomMaps({
  material,
  custom,
  settings,
  override,
  surface,
  uvMm = DEFAULT_FABRIC_UV_MM,
}: {
  material: MeshPhysicalMaterial
  custom: CustomMaps
  settings: NonNullable<MaterialOverride['custom']>
  override: MaterialOverride
  surface?: SurfaceChoice
  uvMm?: number
}) {
  // The stored repeat is per `FABRIC_REPEAT_MM` of cloth (`customFabricRepeat`);
  // this piece's UV unit spans `uvMm`, so the scan keeps its real size here too.
  const scale = uvMm / DEFAULT_FABRIC_UV_MM
  const scaled = (value: number) => (scale === 1 ? value : Math.round(value * scale * 1000) / 1000)
  const repeat = [scaled(settings.repeat[0]), scaled(settings.repeat[1])] as const

  material.map = custom.color ? cloneFabricMap({ map: custom.color, repeat }) : null

  // The scanned colour, dyed by the garment colour relative to its own
  // average; the garment colour is kept for anything that bakes the cloth
  // flat (the GLB export), since the material's own colour is the dye.
  if (custom.color && settings.tint) {
    material.color.set(settings.tint)
    material.userData.clothColor = override.color
  }

  // The scan's relief, unless the studio's Surface choice names another.
  const chosen = surface && surface !== 'preset' ? resolveDetail({ surface }) : null

  if (!chosen) {
    material.normalMap = custom.normal ? cloneFabricMap({ map: custom.normal, repeat, color: false }) : null
    material.normalScale = new Vector2(1, 1)
    material.userData.detailId = custom.normal ? 'custom' : 'none'
  }

  material.clearcoatNormalMap = material.clearcoat > 0 ? material.normalMap : null

  // A roughness map holds the roughness itself (U3M), not a scale on it.
  if (custom.rough) {
    material.roughnessMap = cloneFabricMap({ map: custom.rough, repeat, color: false })
    material.roughness = 1
  } else {
    material.roughnessMap = null
  }

  material.userData.mapId = 'custom'
  material.needsUpdate = true
}

function applyOverrideToSlot({
  material,
  override,
  map,
  surfaceMaps,
  custom,
  surface,
  uvMm,
}: {
  material: Material
  override: MaterialOverride
  map?: Texture
  surfaceMaps?: SurfaceMaps
  custom?: CustomMaps
  surface?: SurfaceChoice
  uvMm?: number
}) {
  if (!(material instanceof MeshStandardMaterial)) {
    return material
  }

  return applyOverrideToMaterial({ material, override, map, surfaceMaps, custom, surface, uvMm })
}

/**
 * Stamps each cloth piece with how many millimetres a unit of its fabric
 * UVs spans, measured in the garment's own frame (`toGarment`, metres), so
 * its fabric is laid at its real size (`fabric-scale.ts`). A piece without
 * a measure (hardware, collapsed UVs) takes `DEFAULT_FABRIC_UV_MM`.
 */
export function stampFabricUvScale({ meshes, toGarment }: { meshes: readonly Mesh[]; toGarment: readonly Matrix4[] }) {
  meshes.forEach((mesh, index) => {
    const uvMm = measureFabricUvMm({ geometry: mesh.geometry, matrix: toGarment[index] })

    if (uvMm === undefined) {
      delete mesh.userData.fabricUvMm
    } else {
      mesh.userData.fabricUvMm = uvMm
    }
  })
}

function fabricUvMmOf({ node }: { node: Object3D }) {
  const value = node.userData.fabricUvMm
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function findOverrideForMesh({
  node,
  overrides,
}: {
  node: Object3D
  overrides: MaterialOverride[]
}) {
  const ancestorNames = ancestorNamesFor({ node })

  for (let index = overrides.length - 1; index >= 0; index -= 1) {
    const override = overrides[index]

    if (
      override &&
      overrideMatchesMesh({
        meshName: override.meshName,
        nodeName: node.name,
        ancestorNames,
      })
    ) {
      return override
    }
  }

  // A model's cloth, whatever its node is called, takes the garment colour
  // when nothing names it (`neutraliseBakedCloth`).
  if (node.userData.bakedCloth === true) {
    return overrides.findLast((override) => override.meshName === 'body')
  }

  return undefined
}

export function listMeshes({ root }: { root: Object3D }) {
  const meshes: Mesh[] = []

  root.traverse((node) => {
    if (isMesh(node)) {
      meshes.push(node)
    }
  })

  return meshes
}

export function captureMeshMaterials({ root }: { root: Object3D }) {
  const materials = new Map<string, Mesh['material']>()

  root.traverse((node) => {
    if (isMesh(node)) {
      materials.set(node.uuid, node.material)
    }
  })

  return materials
}

export function restoreMeshMaterials({
  meshes,
  baseMaterials,
}: {
  meshes: Mesh[]
  baseMaterials: Map<string, Mesh['material']>
}) {
  for (const mesh of meshes) {
    const base = baseMaterials.get(mesh.uuid)

    if (base) {
      mesh.material = base
    }
  }
}

export function applyDesignOverrides({
  root,
  overrides,
  maps,
  surface,
}: {
  root: Object3D
  overrides: MaterialOverride[]
  maps?: Record<string, Texture>
  /** The studio's Surface choice; the fabric's own relief when unset. */
  surface?: SurfaceChoice
}) {
  root.traverse((node) => {
    if (!isMesh(node)) {
      return
    }

    const override = findOverrideForMesh({ node, overrides })

    if (!override) {
      return
    }

    const { mapId } = override
    const map = mapId ? maps?.[mapId] : undefined
    const surfaceMaps = mapId
      ? { rough: maps?.[surfaceMapKey({ mapId, kind: 'rough' })], normal: maps?.[surfaceMapKey({ mapId, kind: 'normal' })] }
      : undefined
    const custom = customMapsFor({ override, maps })
    const uvMm = fabricUvMmOf({ node })

    if (Array.isArray(node.material)) {
      node.material = node.material.map((material) =>
        applyOverrideToSlot({ material, override, map, surfaceMaps, custom, surface, uvMm }),
      )
      return
    }

    node.material = applyOverrideToSlot({
      material: node.material,
      override,
      map,
      surfaceMaps,
      custom,
      surface,
      uvMm,
    })
  })

  return root
}

export function applyOverridesFromBases({
  meshes,
  baseMaterials,
  overrides,
  maps,
  surface,
}: {
  meshes: Mesh[]
  baseMaterials: Map<string, Mesh['material']>
  overrides: MaterialOverride[]
  maps?: Record<string, Texture>
  surface?: SurfaceChoice
}) {
  // The materials the last pass made are replaced below: free them, or each
  // edit leaves its shader programs counted as in use.
  const bases = new Set<Material>()

  for (const base of baseMaterials.values()) {
    for (const material of Array.isArray(base) ? base : [base]) {
      bases.add(material)
    }
  }

  const made = new Set<Material>()

  for (const mesh of meshes) {
    for (const material of meshMaterials({ mesh })) {
      if (!bases.has(material)) {
        made.add(material)
      }
    }
  }

  restoreMeshMaterials({ meshes, baseMaterials })

  for (const material of made) {
    material.dispose()
  }

  for (const mesh of meshes) {
    applyDesignOverrides({
      root: mesh,
      overrides,
      maps,
      surface,
    })
  }

  return meshes
}

function meshMaterials({ mesh }: { mesh: Mesh }) {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material]
}

export function applyLiveOverrides({
  meshes,
  baseMaterials,
  overrides,
  maps,
  animate = true,
  surface,
}: {
  meshes: Mesh[]
  baseMaterials: Map<string, Mesh['material']>
  overrides: MaterialOverride[]
  maps?: Record<string, Texture>
  animate?: boolean
  surface?: SurfaceChoice
}) {
  const priors = new Map<string, Color>()

  if (animate) {
    for (const mesh of meshes) {
      for (const material of meshMaterials({ mesh })) {
        if (material instanceof MeshStandardMaterial) {
          priors.set(mesh.uuid, material.color.clone())
          break
        }
      }
    }
  }

  applyOverridesFromBases({
    meshes,
    baseMaterials,
    overrides,
    maps,
    surface,
  })

  for (const mesh of meshes) {
    const prior = priors.get(mesh.uuid)

    for (const material of meshMaterials({ mesh })) {
      if (!(material instanceof MeshStandardMaterial)) {
        continue
      }

      material.userData.targetColor = material.color.clone()
      material.userData.targetRoughness = material.roughness

      if (animate && prior) {
        material.color.copy(prior)
      }
    }
  }

  return meshes
}
