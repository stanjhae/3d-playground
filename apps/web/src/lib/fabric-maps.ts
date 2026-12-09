/**
 * The maps behind every fabric `mapId`, served from public/fabrics/ and all
 * drawn by scripts/build-fabric-maps.mjs (`pnpm fabric-maps`):
 * - the colour map (near-white, tinted by the preset's colour);
 * - a roughness map, which the preset's `roughness` is multiplied by;
 * - for a cloth whose relief is its own grain rather than one of the
 *   in-browser details (`fabric-detail.ts`), a normal map.
 *
 * The scene loads only the maps of the fabrics a garment wears
 * (`fabric-textures.ts`). fabrics.test.ts checks that every preset's maps
 * are listed here and that each file exists.
 */
export const FABRIC_MAP_SRC = {
  'cotton-weave': '/fabrics/cotton-weave.png',
  'silk-shine': '/fabrics/silk-shine.png',
  'wool-nap': '/fabrics/wool-nap.png',
  'denim-twill': '/fabrics/denim-twill.png',
  'leather-grain': '/fabrics/leather-grain.png',
  'linen-slub': '/fabrics/linen-slub.png',
  'satin-sheen': '/fabrics/satin-sheen.png',
  'jersey-knit': '/fabrics/jersey-knit.png',
  'chiffon-gauze': '/fabrics/chiffon-gauze.png',
  'canvas-duck': '/fabrics/canvas-duck.png',
  'velvet-pile': '/fabrics/velvet-pile.png',
  'corduroy-wale': '/fabrics/corduroy-wale.png',
  'tweed-herringbone': '/fabrics/tweed-herringbone.png',
  'organza-net': '/fabrics/organza-net.png',
  'crepe-pebble': '/fabrics/crepe-pebble.png',
  'vinyl-gloss': '/fabrics/vinyl-gloss.png',
} as const

export type FabricMapId = keyof typeof FABRIC_MAP_SRC

/** The cloths with a grain normal map of their own. */
const GRAIN_NORMAL_MAP_IDS: ReadonlySet<string> = new Set([
  'leather-grain',
  'chiffon-gauze',
  'velvet-pile',
  'corduroy-wale',
  'tweed-herringbone',
  'organza-net',
  'crepe-pebble',
  'vinyl-gloss',
])

export function isFabricMapId(value: unknown): value is FabricMapId {
  return typeof value === 'string' && value in FABRIC_MAP_SRC
}

/** Every file a fabric's look needs: colour, roughness and, for some, a normal map. */
export function fabricMapFiles({ mapId }: { mapId: FabricMapId }) {
  const base = FABRIC_MAP_SRC[mapId].replace(/\.png$/, '')
  return {
    map: FABRIC_MAP_SRC[mapId],
    rough: `${base}-rough.png`,
    normal: GRAIN_NORMAL_MAP_IDS.has(mapId) ? `${base}-normal.png` : undefined,
  }
}

/** The key a fabric's roughness or normal map has in a loaded-maps record. */
export function surfaceMapKey({ mapId, kind }: { mapId: string; kind: 'rough' | 'normal' }) {
  return `${mapId}:${kind}`
}

/**
 * The key of an imported fabric's map (`MaterialOverride.custom`) in a
 * loaded-maps record: its URL, which names its bytes (an object URL, or the
 * share page's asset route).
 */
export function customMapKey({ url }: { url: string }) {
  return `custom:${url}`
}
