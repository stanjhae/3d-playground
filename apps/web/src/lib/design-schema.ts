import type { DesignDocument } from './design-document.ts'
import type { DetailId } from './fabric-detail.ts'

/**
 * Garments a release reads before one makes them (docs/release.md). Each
 * one's template id is the same word (`UPCOMING_TEMPLATE_IDS`). Pattern-reader
 * R read the vest, crop, dress and trousers; D1 makes them, so none waits now.
 */
const UPCOMING_GARMENT_IDS_LIST = [] as const

export const GARMENT_IDS = [
  'gown',
  'slip',
  'mixed',
  'coat',
  'suit',
  'hoodie',
  'overall',
  'tailored',
  'jacket',
  'tee',
  // Read since pattern-reader R, made since D1.
  'vest',
  'crop',
  'dress',
  'trousers',
  // Outerwear baked from pattern recipes (11 Dec mockups).
  'bomber',
  'trucker',
  'field',
  ...UPCOMING_GARMENT_IDS_LIST,
] as const

export type GarmentId = (typeof GARMENT_IDS)[number]

/** Garments a later release adds; this build only reads their ids. */
export const UPCOMING_GARMENT_IDS: readonly GarmentId[] = UPCOMING_GARMENT_IDS_LIST

/**
 * True for a garment this build can name but not yet make (pattern-reader
 * R): it has no template or model, so the rail, studio, search and vote
 * filters leave it out.
 */
export function isUpcomingGarment({ garmentId }: { garmentId: string }) {
  return (UPCOMING_GARMENT_IDS as readonly string[]).includes(garmentId)
}

const GARMENT_ID_SET = new Set<string>(GARMENT_IDS)

const GARMENT_ALIASES: Record<string, GarmentId> = {
  column: 'gown',
}

export type MaterialOverride = {
  meshName: string
  color?: string
  roughness?: number
  metalness?: number
  mapId?: string
  /**
   * A chosen cloth's own surface (canonical `base.fabric`), written by the
   * projection so the 3D look never depends on guessing the preset from
   * its texture. Each is left out when the cloth has none.
   */
  sheen?: number
  sheenRoughness?: number
  sheenColor?: string
  clearcoat?: number
  clearcoatRoughness?: number
  /** Sheer cloth: below 1 the garment is drawn see-through (chiffon). */
  opacity?: number
  /** Surface relief (`fabric-detail.ts`) and its normal-map strength. */
  detailId?: DetailId
  detailScale?: number
  /**
   * An imported fabric (canonical `base.customFabric`): its maps' drawable
   * URLs, how often one repeat fits a unit of fabric UV, and the colour the
   * colour map is multiplied by (`customFabricTint`). Until its maps load,
   * or if they fail, the rest of the override (the closest preset) is drawn.
   */
  custom?: {
    maps: { color?: string; normal?: string; roughness?: string }
    repeat: [number, number]
    tint?: string
  }
}

export type DesignMethod = 'draw' | 'tech' | 'combined'

export type DesignVisibility = 'public' | 'private' | 'unlisted'

export const DESIGN_VISIBILITY_IDS = [
  'public',
  'private',
  'unlisted',
] as const

export type DesignAttachmentId =
  | 'garment'
  | 'avatar'
  | 'shoot'
  | 'video'

export const DESIGN_ATTACHMENT_IDS = [
  'garment',
  'avatar',
  'shoot',
  'video',
] as const

export type Design = {
  id: string
  title: string
  author: string
  votes: number
  thumbnailDataUrl: string
  overrides: MaterialOverride[]
  garmentId?: GarmentId
  artMap?: string
  document?: DesignDocument
  structural?: {
    neck?: 'crew' | 'v'
    hem?: 'crop' | 'long'
    sleeve?: 'short' | 'long'
  }
  tags?: string[]
  method?: DesignMethod
  challengeId?: string
  createdAt?: string
  avatarId?: string
  angleStills?: string[]
  description?: string
  visibility?: DesignVisibility
  attachments?: DesignAttachmentId[]
}

export function createEmptyDesign({ id }: { id: string }): Design {
  return {
    id,
    title: '',
    author: '',
    votes: 0,
    thumbnailDataUrl: '',
    overrides: [],
    garmentId: 'gown',
  }
}

export function resolveDesignVisibility({
  visibility,
}: {
  visibility?: string | null
}): DesignVisibility {
  if (
    visibility === 'public' ||
    visibility === 'private' ||
    visibility === 'unlisted'
  ) {
    return visibility
  }

  return 'public'
}

/** Looks that appear on the community board / rankings. */
export function isBoardVisibleLook({
  design,
}: {
  design: Pick<Design, 'visibility'>
}) {
  return resolveDesignVisibility({ visibility: design.visibility }) === 'public'
}

/** Looks that can be opened by direct link. Private is blocked without auth. */
export function isLinkVisibleLook({
  design,
}: {
  design: Pick<Design, 'visibility'>
}) {
  return resolveDesignVisibility({ visibility: design.visibility }) !== 'private'
}

export function resolveGarmentId({
  garmentId,
}: {
  garmentId?: string | null
}): GarmentId {
  if (!garmentId) {
    return 'gown'
  }

  const aliased = GARMENT_ALIASES[garmentId]

  if (aliased) {
    return aliased
  }

  if (GARMENT_ID_SET.has(garmentId)) {
    return garmentId as GarmentId
  }

  return 'gown'
}
