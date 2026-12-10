// Server code (og-page) reads this file, so: a type-only import, with its extension.
import type { DetailId } from './fabric-detail.ts'

export type FabricPreset = {
  id: string
  name: string
  color: string
  roughness: number
  metalness: number
  mapId?: string
  sheen?: number
  sheenRoughness?: number
  sheenColor?: string
  clearcoat?: number
  clearcoatRoughness?: number
  /**
   * One stitch or yarn of its relief, mm, where this cloth's differs from
   * the detail's own (a wool knit is coarser than jersey). Every map is
   * laid at its real size (`fabric-scale.ts`): colour, roughness and grain
   * at `FABRIC_MAP_TILE_MM`, the relief at its stitch or yarn.
   */
  detailMm?: number
  /**
   * Sheer cloth (chiffon): below 1, the cloth is drawn see-through. Opacity,
   * not transmission: transmission reads a garment's own back faces, so
   * double-sided cloth would not show what is behind it.
   */
  opacity?: number
  /** The surface relief this cloth carries by default (`fabric-detail.ts`). */
  detailId?: DetailId
  /** Normal-map strength for that relief; 1 when unset. */
  detailScale?: number
  /**
   * For a cloth without a `detailId`: the strength of its own grain normal
   * map (`fabric-maps.ts`, drawn by scripts/build-fabric-maps.mjs); 1 when
   * unset.
   */
  grainScale?: number
}

/**
 * The base cloths, one per texture, that a canonical `base.fabric` may name
 * (reader R2; the last six since fabric-reader M6). Colourways ("Ivory Silk")
 * are left out: each carries a colour of its own, and the document's colour
 * is the base's, so a stored colourway would say two colours. The first
 * sixteen `FABRIC_PRESETS`, in order.
 */
export const BASE_FABRIC_IDS = [
  'cotton',
  'silk',
  'wool',
  'denim',
  'leather',
  'linen',
  'satin',
  'jersey',
  'chiffon',
  'canvas',
  'velvet',
  'corduroy',
  'tweed',
  'organza',
  'crepe',
  'vinyl',
] as const

export type BaseFabricId = (typeof BASE_FABRIC_IDS)[number]

/** The cloths added in M6, which every build reads but the studio offers only behind `VITE_MORE_FABRICS`. */
export const M6_FABRIC_IDS = ['velvet', 'corduroy', 'tweed', 'organza', 'crepe', 'vinyl'] as const satisfies readonly BaseFabricId[]

/**
 * Whether the studio offers the M6 cloths. Every build reads and renders a
 * design that names one; the pickers write one only when the build sets
 * `VITE_MORE_FABRICS=true`, which the owner turns on for beta
 * (`docs/release.md` has the rollback floor).
 */
export const MORE_FABRICS = import.meta.env?.VITE_MORE_FABRICS === 'true'

/** The base cloths a picker offers, from `order`: the M6 ones only when `more`. */
export function offeredFabricIds<T extends BaseFabricId>({
  order,
  more = MORE_FABRICS,
}: {
  order: readonly T[]
  more?: boolean
}): T[] {
  return order.filter((id) => more || !(M6_FABRIC_IDS as readonly string[]).includes(id))
}

export type FabricWeight = 'light' | 'medium' | 'heavy'

/**
 * Each base cloth's weight, in words: no gsm, which the alpha can't back
 * (docs/claims-audit.md).
 */
export const FABRIC_WEIGHT: Record<BaseFabricId, FabricWeight> = {
  organza: 'light',
  chiffon: 'light',
  silk: 'light',
  satin: 'light',
  crepe: 'light',
  jersey: 'medium',
  velvet: 'medium',
  cotton: 'medium',
  linen: 'medium',
  wool: 'medium',
  tweed: 'heavy',
  corduroy: 'heavy',
  denim: 'heavy',
  canvas: 'heavy',
  vinyl: 'heavy',
  leather: 'heavy',
}

export const FABRIC_WEIGHT_LABELS: Record<FabricWeight, string> = {
  light: 'Light',
  medium: 'Medium',
  heavy: 'Heavy',
}

/**
 * The base cloths from lightest to heaviest: the Materials list's order,
 * the same as the pattern editor's "Drapes as" list, since they are one
 * choice (expert audit P2-4). `BASE_FABRIC_IDS` keeps the stored order.
 */
export const FABRICS_BY_WEIGHT = [
  'organza',
  'chiffon',
  'silk',
  'satin',
  'crepe',
  'jersey',
  'velvet',
  'cotton',
  'linen',
  'wool',
  'tweed',
  'corduroy',
  'denim',
  'canvas',
  'vinyl',
  'leather',
] as const satisfies readonly BaseFabricId[]

const FABRIC_PRESETS: readonly FabricPreset[] = [
  {
    id: 'cotton',
    name: 'Cotton',
    color: '#f3efe6',
    // Dry and matte, with a soft knit you can see (tester, 22 Nov: the
    // fabrics looked alike).
    roughness: 0.95,
    metalness: 0,
    mapId: 'cotton-weave',
    detailId: 'knit',
    detailScale: 0.7,
  },
  {
    id: 'silk',
    name: 'Silk',
    color: '#f6e7d8',
    roughness: 0.16,
    metalness: 0.04,
    mapId: 'silk-shine',
    sheen: 1,
    sheenRoughness: 0.28,
    sheenColor: '#fff6ea',
    detailId: 'satin',
    detailScale: 0.6,
  },
  {
    id: 'wool',
    name: 'Wool',
    color: '#d8cfc2',
    roughness: 1,
    metalness: 0,
    mapId: 'wool-nap',
    // A soft halo of fibres catching the light, over a deep knit.
    sheen: 0.7,
    sheenRoughness: 0.9,
    sheenColor: '#ffffff',
    detailId: 'knit',
    detailScale: 1.3,
    // A 12-gauge knit, not a fine jersey.
    detailMm: 2,
  },
  {
    id: 'denim',
    name: 'Denim',
    color: '#2c3d56',
    roughness: 0.85,
    metalness: 0,
    mapId: 'denim-twill',
    detailId: 'twill',
    detailScale: 1.4,
  },
  {
    id: 'leather',
    name: 'Leather',
    color: '#4a2f22',
    roughness: 0.38,
    metalness: 0.08,
    mapId: 'leather-grain',
    clearcoat: 0.22,
    clearcoatRoughness: 0.36,
    grainScale: 0.45,
  },
  {
    id: 'linen',
    name: 'Linen',
    color: '#e6dccb',
    roughness: 0.9,
    metalness: 0,
    mapId: 'linen-slub',
    detailId: 'canvas',
    detailScale: 0.35,
  },
  {
    id: 'satin',
    name: 'Satin',
    color: '#e9d8b8',
    roughness: 0.3,
    metalness: 0.04,
    mapId: 'satin-sheen',
    sheen: 1,
    sheenRoughness: 0.35,
    sheenColor: '#fff8ec',
    detailId: 'satin',
    detailScale: 0.12,
  },
  {
    id: 'jersey',
    name: 'Jersey',
    color: '#e4e2de',
    roughness: 0.82,
    metalness: 0,
    mapId: 'jersey-knit',
    sheen: 0.3,
    sheenRoughness: 0.6,
    sheenColor: '#ffffff',
    detailId: 'knit',
    detailScale: 0.6,
  },
  {
    id: 'chiffon',
    name: 'Chiffon',
    color: '#f7f1ec',
    roughness: 0.5,
    metalness: 0,
    mapId: 'chiffon-gauze',
    sheen: 0.5,
    sheenRoughness: 0.4,
    sheenColor: '#ffffff',
    opacity: 0.62,
  },
  {
    id: 'canvas',
    name: 'Canvas',
    color: '#d9cdb4',
    roughness: 0.97,
    metalness: 0,
    mapId: 'canvas-duck',
    detailId: 'canvas',
    detailScale: 0.4,
  },
  {
    id: 'velvet',
    name: 'Velvet',
    color: '#5a1f3c',
    // Matte at the pile's tips, with a strong sheen at grazing angles: the
    // bright rim and dark face of real velvet.
    roughness: 0.92,
    metalness: 0,
    mapId: 'velvet-pile',
    sheen: 1,
    sheenRoughness: 0.45,
    sheenColor: '#f3ece8',
    grainScale: 0.9,
  },
  {
    id: 'corduroy',
    name: 'Corduroy',
    color: '#8b5e3c',
    roughness: 0.95,
    metalness: 0,
    mapId: 'corduroy-wale',
    sheen: 0.4,
    sheenRoughness: 0.7,
    sheenColor: '#fff1e0',
    grainScale: 1,
  },
  {
    id: 'tweed',
    name: 'Tweed',
    color: '#7a6d58',
    roughness: 1,
    metalness: 0,
    mapId: 'tweed-herringbone',
    // Hairy yarn: a soft halo of fibres.
    sheen: 0.25,
    sheenRoughness: 0.95,
    sheenColor: '#ffffff',
    grainScale: 0.8,
  },
  {
    id: 'organza',
    name: 'Organza',
    color: '#f4eee6',
    roughness: 0.32,
    metalness: 0,
    mapId: 'organza-net',
    sheen: 0.8,
    sheenRoughness: 0.25,
    sheenColor: '#ffffff',
    // Crisper and more see-through than chiffon.
    opacity: 0.45,
    grainScale: 0.6,
  },
  {
    id: 'crepe',
    name: 'Crêpe',
    color: '#3a3440',
    roughness: 0.86,
    metalness: 0,
    mapId: 'crepe-pebble',
    sheen: 0.2,
    sheenRoughness: 0.6,
    sheenColor: '#ffffff',
    grainScale: 0.7,
  },
  {
    id: 'vinyl',
    name: 'Vinyl',
    color: '#17171a',
    // A hard, glossy coat over a smooth base.
    roughness: 0.3,
    metalness: 0,
    mapId: 'vinyl-gloss',
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    grainScale: 0.5,
  },
  {
    id: 'ivory-silk',
    name: 'Ivory Silk',
    color: '#f4ead4',
    roughness: 0.18,
    metalness: 0.04,
    mapId: 'silk-shine',
    sheen: 1,
    sheenRoughness: 0.26,
    sheenColor: '#fff4e4',
    detailId: 'satin',
    detailScale: 0.6,
  },
  {
    id: 'ivory-cotton',
    name: 'Ivory Cotton',
    color: '#f3efe6',
    roughness: 0.85,
    metalness: 0,
    mapId: 'cotton-weave',
    detailId: 'knit',
    detailScale: 0.7,
  },
  {
    id: 'ink-cotton',
    name: 'Ink Cotton',
    color: '#1a1c22',
    roughness: 0.84,
    metalness: 0,
    mapId: 'cotton-weave',
    detailId: 'knit',
    detailScale: 0.7,
  },
  {
    id: 'atelier-wool',
    name: 'Atelier Wool',
    color: '#2b241c',
    roughness: 0.9,
    metalness: 0,
    mapId: 'wool-nap',
    detailId: 'knit',
    detailScale: 1.3,
    detailMm: 2,
  },
  {
    id: 'brass-silk',
    name: 'Brass Silk',
    color: '#c4a15a',
    roughness: 0.2,
    metalness: 0.12,
    mapId: 'silk-shine',
    sheen: 0.85,
    sheenRoughness: 0.3,
    sheenColor: '#f3e2b0',
    detailId: 'satin',
    detailScale: 0.6,
  },
  {
    id: 'blush-silk',
    name: 'Blush Silk',
    color: '#e8c4b8',
    roughness: 0.18,
    metalness: 0.03,
    mapId: 'silk-shine',
    sheen: 1,
    sheenRoughness: 0.3,
    sheenColor: '#ffe8dc',
    detailId: 'satin',
    detailScale: 0.6,
  },
  {
    id: 'oxblood-leather',
    name: 'Oxblood Leather',
    color: '#6b1d2a',
    roughness: 0.36,
    metalness: 0.08,
    mapId: 'leather-grain',
    clearcoat: 0.28,
    clearcoatRoughness: 0.32,
    grainScale: 0.45,
  },
  {
    id: 'tobacco-leather',
    name: 'Tobacco Leather',
    color: '#7a4a28',
    roughness: 0.42,
    metalness: 0.06,
    mapId: 'leather-grain',
    clearcoat: 0.2,
    clearcoatRoughness: 0.4,
    grainScale: 0.45,
  },
  {
    id: 'slate-denim',
    name: 'Slate Denim',
    color: '#3d4a55',
    roughness: 0.76,
    metalness: 0,
    mapId: 'denim-twill',
    detailId: 'twill',
    detailScale: 1.4,
  },
  {
    id: 'meadow-cotton',
    name: 'Meadow Cotton',
    color: '#6b7c4a',
    roughness: 0.86,
    metalness: 0,
    mapId: 'cotton-weave',
    detailId: 'knit',
    detailScale: 0.7,
  },
  {
    id: 'sage-linen',
    name: 'Sage Linen',
    color: '#a8b49a',
    roughness: 0.9,
    metalness: 0,
    mapId: 'linen-slub',
    detailId: 'canvas',
    detailScale: 0.35,
  },
  {
    id: 'clay-linen',
    name: 'Clay Linen',
    color: '#b9785a',
    roughness: 0.9,
    metalness: 0,
    mapId: 'linen-slub',
    detailId: 'canvas',
    detailScale: 0.35,
  },
  {
    id: 'midnight-satin',
    name: 'Midnight Satin',
    color: '#1d2240',
    roughness: 0.3,
    metalness: 0.04,
    mapId: 'satin-sheen',
    sheen: 1,
    sheenRoughness: 0.35,
    sheenColor: '#fff8ec',
    detailId: 'satin',
    detailScale: 0.12,
  },
  {
    id: 'emerald-satin',
    name: 'Emerald Satin',
    color: '#1f5b47',
    roughness: 0.3,
    metalness: 0.04,
    mapId: 'satin-sheen',
    sheen: 1,
    sheenRoughness: 0.35,
    sheenColor: '#fff8ec',
    detailId: 'satin',
    detailScale: 0.12,
  },
  {
    id: 'marl-jersey',
    name: 'Marl Jersey',
    color: '#8f8e8b',
    roughness: 0.82,
    metalness: 0,
    mapId: 'jersey-knit',
    sheen: 0.3,
    sheenRoughness: 0.6,
    sheenColor: '#ffffff',
    detailId: 'knit',
    detailScale: 0.6,
  },
  {
    id: 'navy-jersey',
    name: 'Navy Jersey',
    color: '#27324a',
    roughness: 0.82,
    metalness: 0,
    mapId: 'jersey-knit',
    sheen: 0.3,
    sheenRoughness: 0.6,
    sheenColor: '#ffffff',
    detailId: 'knit',
    detailScale: 0.6,
  },
  {
    id: 'rose-chiffon',
    name: 'Rose Chiffon',
    color: '#e7b7b5',
    roughness: 0.5,
    metalness: 0,
    mapId: 'chiffon-gauze',
    sheen: 0.5,
    sheenRoughness: 0.4,
    sheenColor: '#ffffff',
    opacity: 0.62,
  },
  {
    id: 'mist-chiffon',
    name: 'Mist Chiffon',
    color: '#c9d3dc',
    roughness: 0.5,
    metalness: 0,
    mapId: 'chiffon-gauze',
    sheen: 0.5,
    sheenRoughness: 0.4,
    sheenColor: '#ffffff',
    opacity: 0.62,
  },
  {
    id: 'olive-canvas',
    name: 'Olive Canvas',
    color: '#5f6243',
    roughness: 0.97,
    metalness: 0,
    mapId: 'canvas-duck',
    detailId: 'canvas',
    detailScale: 0.4,
  },
  {
    id: 'rust-canvas',
    name: 'Rust Canvas',
    color: '#9c4a2b',
    roughness: 0.97,
    metalness: 0,
    mapId: 'canvas-duck',
    detailId: 'canvas',
    detailScale: 0.4,
  },
]

const fabricById = new Map(
  FABRIC_PRESETS.map((preset) => [preset.id, preset]),
)

const fabricByMapId = new Map<string, FabricPreset>()

for (const preset of FABRIC_PRESETS) {
  if (preset.mapId && !fabricByMapId.has(preset.mapId)) {
    fabricByMapId.set(preset.mapId, preset)
  }
}

export function getFabricById({ id }: { id: string }) {
  return fabricById.get(id)
}

export function isBaseFabricId(id: string | null | undefined): id is BaseFabricId {
  return typeof id === 'string' && (BASE_FABRIC_IDS as readonly string[]).includes(id)
}

/**
 * The base cloth a preset is (writer W): itself for a base preset, else the
 * base preset with its texture ("Blush Silk" is silk). Null for none.
 */
export function baseFabricFor({ fabricId }: { fabricId: string }): BaseFabricId | null {
  if (isBaseFabricId(fabricId)) {
    return fabricId
  }

  const mapId = getFabricById({ id: fabricId })?.mapId
  const base = mapId ? FABRIC_PRESETS.find((preset) => preset.mapId === mapId && isBaseFabricId(preset.id)) : undefined
  return base && isBaseFabricId(base.id) ? base.id : null
}

export function getFabricByMapId({ mapId }: { mapId: string }) {
  return fabricByMapId.get(mapId)
}

export function getFabricForOverride({
  mapId,
  color,
}: {
  mapId?: string
  color?: string
}) {
  if (!mapId) {
    return undefined
  }

  const family = FABRIC_PRESETS.filter((preset) => preset.mapId === mapId)

  if (family.length === 0) {
    return undefined
  }

  if (color) {
    const match = family.find(
      (preset) => preset.color.toLowerCase() === color.toLowerCase(),
    )

    if (match) {
      return match
    }
  }

  return family[0]
}

export function listFabrics({ limit }: { limit?: number } = {}) {
  if (limit === 0) {
    return []
  }

  if (limit === undefined) {
    return [...FABRIC_PRESETS]
  }

  return FABRIC_PRESETS.slice(0, limit)
}
