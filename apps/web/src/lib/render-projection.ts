import {
  type CanonicalDocument,
  type CanonicalFabricId,
  type CanonicalPanelId,
  baseClothColor,
  basePair,
  panelIdsOf,
} from './canonical-document.ts'
import { GRADIENT_MIDPOINT } from './base-gradient.ts'
import { type DesignDocument, type DesignLayer, type PanelId, type PanelSurface, documentFromDesign } from './design-document.ts'
import type { Design, MaterialOverride } from './design-schema.ts'
import {
  CUSTOM_FABRIC_MAP_SLOTS,
  type CanonicalCustomFabric,
  customFabricRepeat,
  customFabricTint,
} from './fabric-import/custom-fabric.ts'
import { getFabricById } from './fabrics.ts'
import { templateHasShape } from './garment-shape-params.ts'
import { CURRENT_TEMPLATE, TEMPLATE_IDS, type TemplateManifest, resolveTemplate } from './template-manifest.ts'
import { mapTrimPanels } from './trims/garment-trims.ts'
import { textStyleOf } from './text-style.ts'

/**
 * The single interim conversion (FLP E01 #152): canonical v2 → the v1
 * `DesignDocument` shape that the current atlas, paint canvas and layer UI
 * read. It goes away when R01 #164 renders from v2 directly.
 *
 * - Panels go through the template manifest, so canonical (wearer) `left`
 *   lands on the render panel that sleeve actually uses.
 * - The document's own template version decides how each panel's x maps:
 *   on @2 the back is mirrored (render x = 1 − x, rotation = −rotation) so
 *   the 2D canvas shows it as seen from behind; @1 documents keep the
 *   back exactly as stored (R02 #165). `mirrorToRender` is its own
 *   inverse, and the editor uses it to map render-space input back.
 * - Images need their bytes: `assetSources` maps asset id → src. An image
 *   without a source is reported in `missingAssets` and projected as a
 *   `missing` graphic with no src, which the atlas draws as a hatched
 *   placeholder at the layer's box (#154).
 * - Brush opacity rides in the stroke colour as `#rrggbbaa`, the same
 *   encoding the live stroke uses, and paint layer opacity as the layer's
 *   `opacity` (#158). The base `period` becomes the stamps' `period` (#161).
 */

export type RenderProjection = {
  document: DesignDocument
  missingAssets: string[]
}

function manifestFor({ template }: { template?: CanonicalDocument['template'] }) {
  if (!template) {
    return CURRENT_TEMPLATE
  }

  const resolved = resolveTemplate(template)
  // Unresolvable documents are refused on load (cloud-design-load.ts).
  return resolved.ok ? resolved.manifest : CURRENT_TEMPLATE
}

/**
 * UI and pointer code speak render panels; commands speak canonical.
 * Routing is the same in every version of a template; without one, the tee's.
 */
export function canonicalPanel({
  renderPanel,
  template,
}: {
  renderPanel: PanelId
  template?: CanonicalDocument['template']
}): CanonicalPanelId {
  const regions = manifestFor({ template }).regions
  return Object.keys(regions).find((panel) => regions[panel]!.renderPanel === renderPanel) ?? renderPanel
}

export function renderPanel({
  panel,
  template,
}: {
  panel: CanonicalPanelId
  template?: CanonicalDocument['template']
}): PanelId {
  return manifestFor({ template }).regions[panel]?.renderPanel ?? panel
}

/**
 * How a render panel lies on the cloth, as the projection gives it to that
 * panel's layers: a layer dragged onto another panel takes this one's.
 */
export function renderPanelSurface({
  panel,
  template,
}: {
  panel: PanelId
  template?: CanonicalDocument['template']
}): PanelSurface | undefined {
  const manifest = manifestFor({ template })
  const region = Object.values(manifest.regions).find((entry) => entry.renderPanel === panel)
  const surface = region?.surface

  if (!region || !surface) {
    return undefined
  }

  return manifest.geometry.kind === 'glb' ? { ...surface, uv: { ...region.uv } } : surface
}

/** Whether `panel` is drawn left-right reversed in the render document. */
export function rendersMirrored({
  template,
  panel,
}: {
  template: CanonicalDocument['template']
  panel: CanonicalPanelId
}) {
  return manifestFor({ template }).regions[panel]?.renderMirrorX ?? false
}

/**
 * Map a panel position between canonical and render space. Mirroring is
 * an involution, so the same call converts either way.
 */
export function mirrorToRender<T extends { x?: number; rotation?: number }>({
  mirrored,
  value,
}: {
  mirrored: boolean
  value: T
}): T {
  if (!mirrored) {
    return value
  }

  return {
    ...value,
    ...(value.x !== undefined ? { x: 1 - value.x } : {}),
    // `0 - r` rather than `-r` so an unrotated layer stays 0, not −0.
    ...(value.rotation !== undefined ? { rotation: 0 - value.rotation } : {}),
  }
}

/** `#rrggbb` when opaque, else `#rrggbbaa`, as `startStroke` encodes it. */
function strokeColor({ color, opacity }: { color: string; opacity: number }) {
  if (opacity >= 1) {
    return color
  }

  return `${color}${Math.round(opacity * 255).toString(16).padStart(2, '0')}`
}

function panelAspects({ manifest }: { manifest: TemplateManifest }) {
  const regions = Object.values(manifest.regions)
  return regions.every((region) => region.surface)
    ? { panelAspects: Object.fromEntries(regions.map((region) => [region.renderPanel, region.surface!.panelAspect])) }
    : {}
}

/**
 * Where a real model stands and where its sleeves are, for the camera to fit.
 * Sleeves are keyed by render panel, which is what the sleeve presets are
 * named for (`left` is the wearer's right).
 */
function modelFrameOf({ manifest }: { manifest: TemplateManifest }) {
  const bounds = manifest.geometry.bounds

  if (!bounds) {
    return {}
  }

  const sleeves: { left?: [number, number, number]; right?: [number, number, number] } = {}

  for (const region of Object.values(manifest.regions)) {
    if ((region.renderPanel === 'left' || region.renderPanel === 'right') && region.center) {
      sleeves[region.renderPanel] = region.center
    }
  }

  return { modelFrame: { min: bounds.min, max: bounds.max, sleeves } }
}

/** Template-built garments carry their own atlas rectangles; the tee uses the default. */
function panelUvOf({ manifest }: { manifest: TemplateManifest }) {
  if (manifest.geometry.kind === 'procedural') {
    return {}
  }

  const regions = Object.values(manifest.regions)
  return {
    panelUv: Object.fromEntries(regions.map((region) => [region.renderPanel, { ...region.uv }])),
    atlasSize: manifest.atlas.width,
    modelSrc: manifest.geometry.file,
    ...modelFrameOf({ manifest }),
  }
}

/** Flips and group, as the render layers carry them. */
function flipsOf(layer: { flipX?: true; flipY?: true; group?: string }) {
  return {
    ...(layer.flipX ? { flipX: true } : {}),
    ...(layer.flipY ? { flipY: true } : {}),
    ...(layer.group ? { group: layer.group } : {}),
  }
}

/** A stretched object's height scale (reader R2); a uniform one carries none. */
function scaleYOf(layer: { scaleY?: number }) {
  return layer.scaleY === undefined ? {} : { scaleY: layer.scaleY }
}

/**
 * The 3D surface of a chosen cloth (`base.fabric`, writer W): the preset's
 * finish, texture and relief. Its colour is not here: the cloth tints and
 * textures the garment's own colour, it never recolours it.
 */
export function fabricSurface({ fabric }: { fabric: CanonicalFabricId }): Omit<MaterialOverride, 'meshName' | 'color'> {
  const preset = getFabricById({ id: fabric })

  if (!preset) {
    return { roughness: 0.86, metalness: 0 }
  }

  const optional = {
    mapId: preset.mapId,
    sheen: preset.sheen,
    sheenRoughness: preset.sheenRoughness,
    sheenColor: preset.sheenColor,
    clearcoat: preset.clearcoat,
    clearcoatRoughness: preset.clearcoatRoughness,
    opacity: preset.opacity,
    detailId: preset.detailId,
    detailScale: preset.detailScale,
  }

  return {
    roughness: preset.roughness,
    metalness: preset.metalness,
    ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
  }
}

/**
 * The 3D surface of an imported fabric (`base.customFabric`): the closest
 * preset's surface, which draws until the maps load, with the import's own
 * finish and maps over it. A map whose bytes aren't known here yet is left
 * out; with none known, the preset alone draws.
 */
export function customFabricSurface({
  customFabric,
  fabric,
  color,
  assetSources,
}: {
  customFabric: CanonicalCustomFabric
  fabric: CanonicalFabricId
  color: string
  assetSources: Record<string, string>
}): Omit<MaterialOverride, 'meshName' | 'color'> {
  // Sheerness and a coat are the preset's own guesses (chiffon, leather); a
  // scan says neither, so the import is drawn opaque and uncoated, said
  // outright so the renderer never falls back to the preset's (even while
  // the preset draws for it, before its maps are known).
  const { opacity: _opacity, clearcoat: _clearcoat, clearcoatRoughness: _coatRoughness, ...preset } = fabricSurface({ fabric })
  const own = { opacity: 1, clearcoat: 0 }
  const maps = Object.fromEntries(
    CUSTOM_FABRIC_MAP_SLOTS.flatMap((slot) => {
      const assetId = customFabric.maps[slot]?.assetId
      const src = assetId ? assetSources[assetId] : undefined
      return src ? [[slot, src]] : []
    }),
  ) as NonNullable<MaterialOverride['custom']>['maps']
  const finish = {
    roughness: customFabric.roughness ?? preset.roughness,
    metalness: customFabric.metalness ?? preset.metalness,
    ...(customFabric.sheen !== undefined ? { sheen: customFabric.sheen, sheenRoughness: 0.5, sheenColor: '#ffffff' } : {}),
  }

  if (Object.keys(maps).length === 0) {
    return { ...preset, ...finish, ...own }
  }

  return {
    ...preset,
    ...finish,
    ...own,
    custom: {
      maps,
      repeat: customFabricRepeat({ repeatMm: customFabric.repeatMm }),
      ...(maps.color && customFabric.tone ? { tint: customFabricTint({ color, tone: customFabric.tone }) } : {}),
    },
  }
}

export function toRenderDocument({
  document,
  assetSources = {},
}: {
  document: CanonicalDocument
  assetSources?: Record<string, string>
}): RenderProjection {
  const { base } = document
  const manifest = manifestFor({ template: document.template })
  const baseColor = baseClothColor({ base })
  const layers: DesignLayer[] = []
  const missingAssets: string[] = []

  const panels = panelIdsOf({ document })
  const routeOf = (panel: CanonicalPanelId) => manifest.regions[panel]?.renderPanel ?? panel
  const regionOf = (panel: CanonicalPanelId) => manifest.regions[panel]

  if (base.kind === 'gradient' || base.kind === 'blend') {
    // One blend over the whole garment (21 Dec): every panel carries the same
    // gradient and, where the template places its panels in one print space,
    // the garment's box in it, so the panels read one height from the hem up.
    const frames = panels.map((panel) => regionOf(panel)?.frame).filter((frame) => frame !== undefined)
    const box =
      frames.length === panels.length && frames.length > 0
        ? {
            x0: Math.min(...frames.map((frame) => frame.x0)),
            x1: Math.max(...frames.map((frame) => frame.x1)),
            y0: Math.min(...frames.map((frame) => frame.y0)),
            y1: Math.max(...frames.map((frame) => frame.y1)),
          }
        : null
    const pair = basePair({ base })
    // Colour blend areas: each point on its render panel, as a layer's place is.
    const points =
      base.kind === 'blend'
        ? base.points.map((point) => ({
            panel: routeOf(point.panel),
            x: mirrorToRender({ mirrored: regionOf(point.panel)?.renderMirrorX ?? false, value: { x: point.x } }).x,
            y: point.y,
            color: point.color,
          }))
        : null
    const framesByPanel = Object.fromEntries(
      panels.flatMap((panel) => {
        const frame = regionOf(panel)?.frame
        return frame ? [[routeOf(panel), { frame: { ...frame }, mirrorX: regionOf(panel)?.renderMirrorX ?? false }]] : []
      }),
    )

    for (const panel of panels) {
      const render = routeOf(panel)
      const frame = regionOf(panel)?.frame
      layers.push({
        id: `base-fill-${render}`,
        kind: 'pattern',
        patternId: 'gradient',
        panel: render,
        color: pair[1],
        x: 0.5,
        y: 0.5,
        scale: 1.05,
        rotation: 0,
        opacity: 1,
        visible: true,
        gradient: {
          colors: [pair[0], pair[1]],
          direction: base.kind === 'gradient' ? base.direction : 'down',
          midpoint: base.kind === 'gradient' ? base.midpoint : GRADIENT_MIDPOINT,
          ...(points ? { points } : {}),
          ...(points && box ? { framesByPanel } : {}),
          ...(box && frame ? { frame: { ...frame }, box, mirrorX: regionOf(panel)?.renderMirrorX ?? false } : {}),
        },
      })
    }
  } else if (base.kind !== 'solid') {
    for (const panel of panels) {
      const render = routeOf(panel)
      // A check or motif is upright unless turned (2 Dec).
      const angle = base.angle ?? 0
      layers.push({
        id: `base-fill-${render}`,
        kind: 'pattern',
        patternId: base.kind === 'stripes' ? 'stripe' : base.kind === 'motif' ? base.motif : 'check',
        panel: render,
        color: base.colors[1],
        x: 0.5,
        y: 0.5,
        scale: 1.05,
        rotation: mirrorToRender({
          mirrored: regionOf(panel)?.renderMirrorX ?? false,
          value: { rotation: angle },
        }).rotation,
        // The picked colour at full strength: what you pick is what prints.
        opacity: 1,
        visible: true,
        period: base.period,
        // Templates that place panels in one print space phase it from there.
        ...(regionOf(panel)?.frame
          ? { garmentPhase: { frame: { ...regionOf(panel)!.frame! }, mirrorX: regionOf(panel)?.renderMirrorX ?? false, angle } }
          : {}),
      })
    }
  }

  for (const panel of panels) {
    const render = routeOf(panel)
    const mirrored = regionOf(panel)?.renderMirrorX ?? false
    const region = regionOf(panel)
    const regionSurface = region?.surface
    // Template-built garments carry their rectangle, so frames and hits use it.
    const surface = regionSurface
      ? { surface: manifest.geometry.kind === 'glb' ? { ...regionSurface, uv: { ...region!.uv } } : regionSurface }
      : {}
    const place = ({ x, rotation }: { x: number; rotation: number }) =>
      mirrorToRender({ mirrored, value: { x, rotation } })

    for (const layer of document.panels[panel]?.layers ?? []) {
      const label = layer.name ? { label: layer.name } : {}
      // The editor reads the lock from here; it draws nothing differently.
      const locked = layer.locked ? { locked: true as const } : {}

      if (layer.kind === 'paint') {
        layers.push({
          id: layer.id,
          kind: 'paint',
          visible: layer.visible,
          ...(layer.opacity < 1 ? { opacity: layer.opacity } : {}),
          ...label,
          ...locked,
          strokes: layer.strokes.map((stroke) => {
            const points = []

            for (let index = 0; index < stroke.points.length; index += 2) {
              const x = stroke.points[index]!
              const p = stroke.pressures?.[index / 2]
              points.push({ x: mirrored ? 1 - x : x, y: stroke.points[index + 1]!, ...(p === undefined ? {} : { p }) })
            }

            return {
              id: stroke.id,
              panel: render,
              points,
              color: stroke.tool === 'brush' ? strokeColor(stroke) : '#000000',
              width: stroke.width,
              tool: stroke.tool,
            }
          }),
        })
        continue
      }

      if (layer.kind === 'image') {
        const src = assetSources[layer.assetId]

        if (!src) {
          missingAssets.push(layer.assetId)
        }

        layers.push({
          id: layer.id,
          kind: 'graphic',
          panel: render,
          src: src ?? '',
          ...(src ? {} : { missing: true as const }),
          ...place(layer),
          y: layer.y,
          scale: layer.scale,
          ...scaleYOf(layer),
          opacity: layer.opacity,
          visible: layer.visible,
          ...(layer.aspect !== 1 ? { aspect: layer.aspect } : {}),
          ...(layer.saturation === undefined ? {} : { saturation: layer.saturation }),
          ...(layer.recolor ? { recolor: { ...layer.recolor } } : {}),
          ...flipsOf(layer),
          ...surface,
          ...label,
          ...locked,
        })
        continue
      }

      if (layer.kind === 'fill') {
        const { source } = layer
        const src = 'assetId' in source ? assetSources[source.assetId] : undefined

        if ('assetId' in source && !src) {
          missingAssets.push(source.assetId)
        }

        // A mirrored panel turns the other way and runs its phase backwards.
        const offsetX = layer.offsetX === undefined ? undefined : mirrored ? 1 - layer.offsetX : layer.offsetX

        layers.push({
          id: layer.id,
          kind: 'fill',
          panel: render,
          source:
            'assetId' in source
              ? { kind: 'image', src: src ?? '', aspect: source.aspect, ...(src ? {} : { missing: true as const }) }
              : { kind: 'pattern', patternId: source.pattern === 'stripes' ? 'stripe' : 'check', colors: [...source.colors] },
          tile: layer.tile,
          rotation: mirrorToRender({ mirrored, value: { rotation: layer.rotation } }).rotation,
          ...(offsetX === undefined ? {} : { offsetX }),
          ...(layer.offsetY === undefined ? {} : { offsetY: layer.offsetY }),
          opacity: layer.opacity,
          visible: layer.visible,
          ...surface,
          ...label,
          ...locked,
        })
        continue
      }

      layers.push({
        id: layer.id,
        kind: 'text',
        panel: render,
        content: layer.content,
        face: layer.face,
        color: layer.color,
        ...place(layer),
        y: layer.y,
        scale: layer.scale,
        ...scaleYOf(layer),
        ...(layer.curve ? { curve: layer.curve } : {}),
        ...(layer.tracking ? { tracking: layer.tracking } : {}),
        ...(layer.outline ? { outline: { ...layer.outline } } : {}),
        ...textStyleOf(layer),
        opacity: layer.opacity,
        visible: layer.visible,
        ...flipsOf(layer),
        ...surface,
        ...label,
        ...locked,
      })
    }
  }

  return {
    document: {
      garmentId: manifest.garmentId as DesignDocument['garmentId'],
      garmentVersion: manifest.geometry.kind === 'procedural' ? 2 : manifest.version,
      structural: { ...manifest.geometry.structural },
      overrides: base.fabric && base.customFabric
        ? [{ meshName: 'body', color: baseColor, ...customFabricSurface({ customFabric: base.customFabric, fabric: base.fabric, color: baseColor, assetSources }) }]
        : base.fabric
        ? [{ meshName: 'body', color: baseColor, ...fabricSurface({ fabric: base.fabric }) }]
        : base.kind === 'solid' && baseColor === manifest.material.color
          ? []
          : [{ meshName: 'body', color: baseColor, roughness: 0.86, metalness: 0 }],
      ...panelAspects({ manifest }),
      ...panelUvOf({ manifest }),
      // Only a model with a shape map deforms; the validator keeps it so.
      ...(document.shape && templateHasShape({ template: document.template }) ? { shape: { ...document.shape } } : {}),
      ...(document.pattern
        ? {
            pattern: {
              pattern: document.pattern,
              renderPanels: Object.fromEntries(Object.entries(manifest.regions).map(([panel, region]) => [panel, region.renderPanel])),
            },
          }
        : {}),
      // Trims anywhere, on the render panels the layers use.
      ...(document.trims
        ? {
            trims: mapTrimPanels({
              trims: document.trims,
              panelOf: routeOf,
              mirrored: (panel) => regionOf(panel)?.renderMirrorX ?? false,
            }),
          }
        : {}),
      layers: layers.length > 0 ? layers : [{ id: 'paint-empty', kind: 'paint', visible: true, strokes: [] }],
    },
    missingAssets,
  }
}

/**
 * The template a stored render document was projected from: its garment and
 * `garmentVersion` (the manifest's version for a real model, 2 for the
 * procedural tee). Null when this build has no such template.
 */
function storedTemplateOf({ document }: { document: Pick<DesignDocument, 'garmentId' | 'garmentVersion'> }) {
  for (const id of TEMPLATE_IDS) {
    const resolved = resolveTemplate({ id, version: document.garmentVersion })

    if (resolved.ok && resolved.manifest.garmentId === document.garmentId) {
      return resolved.manifest
    }
  }

  return null
}

/**
 * A board look as the 3D viewer draws it. A published look stores its
 * render document without the model it was projected onto (`parseDocument`
 * keeps garment, version, overrides and layers only), so without this a
 * tee on the real model (@4 and up) fell back to the procedural house form
 * and its live layers were dropped for the baked `artMap`, which is laid
 * out for the real model's atlas. The model, its atlas rectangles and its
 * frame come back from the pinned template. Looks with no stored document
 * (house seeds, older entries) keep the artMap path unchanged.
 */
export function lookRenderDocument({
  design,
}: {
  design: Pick<Design, 'garmentId' | 'overrides' | 'artMap' | 'structural' | 'document'>
}): DesignDocument {
  const document = documentFromDesign({ design })

  if (!design.document || document.modelSrc) {
    return document
  }

  const manifest = storedTemplateOf({ document })

  if (!manifest || manifest.geometry.kind === 'procedural') {
    return document
  }

  return { ...document, ...panelAspects({ manifest }), ...panelUvOf({ manifest }) }
}
