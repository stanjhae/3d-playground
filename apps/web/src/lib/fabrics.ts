// Server code (og-page) reads this file, so: imports carry their extension.
import { FABRIC_LOOKS, type FabricLook } from './fabric-look.ts'

/** A cloth as the studio offers it: its name, colour and texture, and its look (`fabric-look.ts`). */
export type FabricPreset = FabricLook & {
  id: string
  name: string
  color: string
  mapId?: string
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
  { id: 'cotton', name: 'Cotton', color: '#f3efe6', mapId: 'cotton-weave', ...FABRIC_LOOKS.cotton },
  { id: 'silk', name: 'Silk', color: '#f6e7d8', mapId: 'silk-shine', ...FABRIC_LOOKS.silk },
  { id: 'wool', name: 'Wool', color: '#d8cfc2', mapId: 'wool-nap', ...FABRIC_LOOKS.wool },
  { id: 'denim', name: 'Denim', color: '#2c3d56', mapId: 'denim-twill', ...FABRIC_LOOKS.denim },
  { id: 'leather', name: 'Leather', color: '#4a2f22', mapId: 'leather-grain', ...FABRIC_LOOKS.leather },
  { id: 'linen', name: 'Linen', color: '#e6dccb', mapId: 'linen-slub', ...FABRIC_LOOKS.linen },
  { id: 'satin', name: 'Satin', color: '#e9d8b8', mapId: 'satin-sheen', ...FABRIC_LOOKS.satin },
  { id: 'jersey', name: 'Jersey', color: '#e4e2de', mapId: 'jersey-knit', ...FABRIC_LOOKS.jersey },
  { id: 'chiffon', name: 'Chiffon', color: '#f7f1ec', mapId: 'chiffon-gauze', ...FABRIC_LOOKS.chiffon },
  { id: 'canvas', name: 'Canvas', color: '#d9cdb4', mapId: 'canvas-duck', ...FABRIC_LOOKS.canvas },
  { id: 'velvet', name: 'Velvet', color: '#5a1f3c', mapId: 'velvet-pile', ...FABRIC_LOOKS.velvet },
  { id: 'corduroy', name: 'Corduroy', color: '#8b5e3c', mapId: 'corduroy-wale', ...FABRIC_LOOKS.corduroy },
  { id: 'tweed', name: 'Tweed', color: '#7a6d58', mapId: 'tweed-herringbone', ...FABRIC_LOOKS.tweed },
  { id: 'organza', name: 'Organza', color: '#f4eee6', mapId: 'organza-net', ...FABRIC_LOOKS.organza },
  { id: 'crepe', name: 'Crêpe', color: '#3a3440', mapId: 'crepe-pebble', ...FABRIC_LOOKS.crepe },
  { id: 'vinyl', name: 'Vinyl', color: '#17171a', mapId: 'vinyl-gloss', ...FABRIC_LOOKS.vinyl },
  { id: 'ivory-silk', name: 'Ivory Silk', color: '#f4ead4', mapId: 'silk-shine', ...FABRIC_LOOKS.silk },
  { id: 'ivory-cotton', name: 'Ivory Cotton', color: '#f3efe6', mapId: 'cotton-weave', ...FABRIC_LOOKS.cotton },
  { id: 'ink-cotton', name: 'Ink Cotton', color: '#1a1c22', mapId: 'cotton-weave', ...FABRIC_LOOKS.cotton },
  { id: 'atelier-wool', name: 'Atelier Wool', color: '#2b241c', mapId: 'wool-nap', ...FABRIC_LOOKS.wool },
  { id: 'brass-silk', name: 'Brass Silk', color: '#c4a15a', mapId: 'silk-shine', ...FABRIC_LOOKS.silk },
  { id: 'blush-silk', name: 'Blush Silk', color: '#e8c4b8', mapId: 'silk-shine', ...FABRIC_LOOKS.silk },
  { id: 'oxblood-leather', name: 'Oxblood Leather', color: '#6b1d2a', mapId: 'leather-grain', ...FABRIC_LOOKS.leather },
  { id: 'tobacco-leather', name: 'Tobacco Leather', color: '#7a4a28', mapId: 'leather-grain', ...FABRIC_LOOKS.leather },
  { id: 'slate-denim', name: 'Slate Denim', color: '#3d4a55', mapId: 'denim-twill', ...FABRIC_LOOKS.denim },
  { id: 'meadow-cotton', name: 'Meadow Cotton', color: '#6b7c4a', mapId: 'cotton-weave', ...FABRIC_LOOKS.cotton },
  { id: 'sage-linen', name: 'Sage Linen', color: '#a8b49a', mapId: 'linen-slub', ...FABRIC_LOOKS.linen },
  { id: 'clay-linen', name: 'Clay Linen', color: '#b9785a', mapId: 'linen-slub', ...FABRIC_LOOKS.linen },
  { id: 'midnight-satin', name: 'Midnight Satin', color: '#1d2240', mapId: 'satin-sheen', ...FABRIC_LOOKS.satin },
  { id: 'emerald-satin', name: 'Emerald Satin', color: '#1f5b47', mapId: 'satin-sheen', ...FABRIC_LOOKS.satin },
  { id: 'marl-jersey', name: 'Marl Jersey', color: '#8f8e8b', mapId: 'jersey-knit', ...FABRIC_LOOKS.jersey },
  { id: 'navy-jersey', name: 'Navy Jersey', color: '#27324a', mapId: 'jersey-knit', ...FABRIC_LOOKS.jersey },
  { id: 'rose-chiffon', name: 'Rose Chiffon', color: '#e7b7b5', mapId: 'chiffon-gauze', ...FABRIC_LOOKS.chiffon },
  { id: 'mist-chiffon', name: 'Mist Chiffon', color: '#c9d3dc', mapId: 'chiffon-gauze', ...FABRIC_LOOKS.chiffon },
  { id: 'olive-canvas', name: 'Olive Canvas', color: '#5f6243', mapId: 'canvas-duck', ...FABRIC_LOOKS.canvas },
  { id: 'rust-canvas', name: 'Rust Canvas', color: '#9c4a2b', mapId: 'canvas-duck', ...FABRIC_LOOKS.canvas },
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
