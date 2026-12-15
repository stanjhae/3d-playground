import type {
  HemId,
  NeckId,
  PanelId,
  SleeveId,
  StructuralParams,
} from './design-document.ts'
import type { GarmentId } from './design-schema.ts'
import { resolveGarmentId } from './design-schema.ts'
import { templateForGarment } from './template-manifest.ts'
import {
  GOWN_CREDIT_HREF,
  GOWN_LICENSE_HREF,
  HOUSE_COPY,
} from './house-copy.ts'

export type GarmentPartId =
  | 'body'
  | 'skirt'
  | 'lining'
  | 'collar'
  | 'hardware'

export type GarmentPart = {
  id: GarmentPartId
  label: string
}

export type GarmentCredit = {
  label: string
  /** Who made the model, as a short credit names them (the board's table). */
  author: string
  href: string
  license: string
  licenseHref: string
}

export type GarmentPanel = {
  id: PanelId
  label: string
}

export type StructuralFieldId = 'neck' | 'hem' | 'sleeve'

export type StructuralField = {
  id: StructuralFieldId
  label: string
  options: readonly { id: NeckId | HemId | SleeveId; label: string }[]
}

export type GarmentEntry = {
  id: GarmentId
  label: string
  /** A fuller name where there is room (the Garment step's details); `label` when unset. */
  longLabel?: string
  /** Labels it was shown under before: designs saved then still carry "Untitled <old label>". */
  formerLabels?: readonly string[]
  src: string
  parts: readonly GarmentPart[]
  rail: boolean
  credit?: GarmentCredit
  panels?: readonly GarmentPanel[]
  structural?: readonly StructuralField[]
  variants?: Partial<Record<NeckId, string>>
}

export const GARMENT_PARTS: readonly GarmentPart[] = [
  { id: 'body', label: 'Body' },
  { id: 'skirt', label: 'Skirt' },
  { id: 'lining', label: 'Lining' },
  { id: 'collar', label: 'Collar' },
  { id: 'hardware', label: 'Hardware' },
] as const

const STYLE3D_LICENSE = {
  license: 'CC BY 4.0',
  licenseHref: 'https://creativecommons.org/licenses/by/4.0/',
} as const

function partsNamed({
  ids,
}: {
  ids: readonly GarmentPartId[]
}): GarmentPart[] {
  return ids.map((id) => {
    const part = GARMENT_PARTS.find((entry) => entry.id === id)

    if (!part) {
      throw new Error(`Unknown garment part ${id}`)
    }

    return part
  })
}

/**
 * Panel ids name the render sleeve (built at −x for `left`), which is the
 * wearer's right; labels use the wearer's side (E02 #153). From the front
 * the wearer's right sleeve is on screen-left, so the order stays.
 */
const TEE_PANELS: readonly GarmentPanel[] = [
  { id: 'front', label: HOUSE_COPY.front },
  { id: 'back', label: HOUSE_COPY.back },
  { id: 'left', label: HOUSE_COPY.wearerRight },
  { id: 'right', label: HOUSE_COPY.wearerLeft },
]

const TEE_STRUCTURE: readonly StructuralField[] = [
  {
    id: 'neck',
    label: 'Neck',
    options: [
      { id: 'crew', label: 'Crew' },
      { id: 'v', label: 'V' },
    ],
  },
  {
    id: 'hem',
    label: 'Hem',
    options: [
      { id: 'crop', label: HOUSE_COPY.cropHem },
      { id: 'long', label: HOUSE_COPY.longHem },
    ],
  },
  {
    id: 'sleeve',
    label: HOUSE_COPY.sleeve,
    options: [
      { id: 'short', label: HOUSE_COPY.shortSleeve },
      { id: 'long', label: HOUSE_COPY.longSleeve },
    ],
  },
]

export const GARMENTS: readonly GarmentEntry[] = [
  {
    id: 'gown',
    label: 'Gown',
    src: '/models/garment.glb',
    parts: partsNamed({ ids: ['body'] }),
    rail: true,
    credit: {
      label: HOUSE_COPY.gownCredit,
      author: 'Style3D CG',
      href: GOWN_CREDIT_HREF,
      license: HOUSE_COPY.gownLicense,
      licenseHref: GOWN_LICENSE_HREF,
    },
  },
  {
    id: 'tee',
    label: 'Tee',
    src: '/models/tee.glb',
    parts: partsNamed({ ids: ['body'] }),
    rail: true,
    panels: TEE_PANELS,
    structural: TEE_STRUCTURE,
    variants: {
      crew: '/models/tee.glb',
      v: '/models/tee-v.glb',
    },
    // New tee designs (@4) print on this real model; older ones on the house form.
    credit: {
      label: 'T-shirt by ajith98adithya (modified)',
      author: 'ajith98adithya',
      href: 'https://sketchfab.com/3d-models/tshirt-8c838d3ea1e8494396438b5f5dc78ad8',
      license: 'CC BY 4.0',
      licenseHref: 'https://creativecommons.org/licenses/by/4.0/',
    },
  },
  {
    id: 'slip',
    label: 'Slip',
    src: '/models/slip.glb',
    parts: partsNamed({ ids: ['body'] }),
    rail: true,
    credit: {
      label: 'Slip by Style3D CG',
      author: 'Style3D CG',
      href: 'https://sketchfab.com/3d-models/black-dress-b0b0e79eca3d4927b9bb25ded81221ec',
      ...STYLE3D_LICENSE,
    },
  },
  {
    id: 'mixed',
    label: 'Shirt & skirt',
    src: '/models/mixed.glb',
    parts: partsNamed({ ids: ['body', 'skirt', 'hardware'] }),
    rail: true,
    credit: {
      label: 'Shirt and skirt by Style3D CG',
      author: 'Style3D CG',
      href: 'https://sketchfab.com/3d-models/white-shirt-black-leather-skirt-outfit-9f9e3d05217a4f969cd08224ad0b0aee',
      ...STYLE3D_LICENSE,
    },
  },
  {
    // Named for what the model is (expert audit P1-8): a funnel-neck,
    // zip-through, drop-shoulder jacket with cuffs and a drawcord hem, hip
    // length; not a coat. The id stays `coat`: saved designs and links name it.
    id: 'coat',
    label: 'Zip jacket',
    longLabel: 'Funnel-neck zip jacket',
    formerLabels: ['Coat'],
    src: '/models/coat.glb',
    parts: partsNamed({ ids: ['body', 'hardware'] }),
    rail: true,
    credit: {
      label: 'Jacket by Style3D CG',
      author: 'Style3D CG',
      href: 'https://sketchfab.com/3d-models/black-jacket-coat-2181e25803164fd690c0debb4d4f391a',
      ...STYLE3D_LICENSE,
    },
  },
  {
    id: 'suit',
    // Named by what tells the two suits apart (2 Dec audit): shorts here, trousers on `tailored`.
    label: 'Shorts suit',
    src: '/models/suit.glb',
    parts: partsNamed({ ids: ['body', 'hardware'] }),
    rail: true,
    credit: {
      label: 'Suit by Style3D CG',
      author: 'Style3D CG',
      href: 'https://sketchfab.com/3d-models/white-suit-set-46111b5492f944bd862b8ca9ca4ba78b',
      ...STYLE3D_LICENSE,
    },
  },
  {
    id: 'hoodie',
    label: 'Hoodie',
    src: '/models/hoodie.glb',
    parts: partsNamed({ ids: ['body'] }),
    rail: true,
    credit: {
      label: 'Hoodie by Style3D CG',
      author: 'Style3D CG',
      href: 'https://sketchfab.com/3d-models/green-and-white-hoodie-af100701826e4bb9abc1ff1a1d24ab1e',
      ...STYLE3D_LICENSE,
    },
  },
  {
    id: 'overall',
    label: 'Overall dress',
    src: '/models/overall.glb',
    parts: partsNamed({ ids: ['body', 'hardware'] }),
    rail: true,
    credit: {
      label: 'Overall dress by Style3D CG',
      author: 'Style3D CG',
      href: 'https://sketchfab.com/3d-models/black-denim-overall-dress-09c6f4cdafee4ed2a566affa4cbebf66',
      ...STYLE3D_LICENSE,
    },
  },
  {
    id: 'tailored',
    label: 'Trouser suit',
    src: '/models/tailored.glb',
    parts: partsNamed({ ids: ['body', 'hardware'] }),
    rail: true,
    credit: {
      label: 'Tailored suit by Style3D CG (modified)',
      author: 'Style3D CG',
      href: 'https://sketchfab.com/3d-models/man-black-business-suit-7a669a06fb954d459985ccaa98672177',
      ...STYLE3D_LICENSE,
    },
  },
  // Roadmap D1: our own models, baked from their pattern recipes
  // (scripts/bake-pattern-glb.mjs), so they carry no third-party credit.
  // Trousers have no GLB variant for shorts: a saved design records its
  // template, not a variant, so shorts are a length preset of the trousers'
  // pattern instead (`patternPresetsFor`), in Pattern mode.
  {
    id: 'vest',
    label: 'Vest',
    src: '/models/vest.glb',
    parts: partsNamed({ ids: ['body'] }),
    rail: true,
  },
  {
    id: 'crop',
    label: 'Crop top',
    src: '/models/crop.glb',
    parts: partsNamed({ ids: ['body'] }),
    rail: true,
  },
  {
    id: 'dress',
    label: 'Dress',
    src: '/models/dress.glb',
    parts: partsNamed({ ids: ['body'] }),
    rail: true,
  },
  {
    id: 'trousers',
    label: 'Trousers',
    src: '/models/trousers.glb',
    parts: partsNamed({ ids: ['body'] }),
    rail: true,
  },
  // Outerwear from a download (bomber_jacket.glb), its sleeves bent down to
  // the figure's arms and its painted colour stripped
  // (`scripts/prepare-sourced-garment.mjs`). Its zip is a trim a new design
  // starts with (`garmentStartTrims`), so it can be changed or taken off.
  {
    id: 'bomber',
    label: 'Bomber jacket',
    longLabel: 'Rib-trimmed bomber jacket',
    src: '/models/bomber.glb',
    parts: partsNamed({ ids: ['body', 'hardware'] }),
    rail: true,
    credit: {
      label: 'Bomber jacket by cahendricks (modified)',
      author: 'cahendricks',
      href: 'https://sketchfab.com/3d-models/bomber-jacket-92fa765da6504d2e8ee2c0fe3f41f7df',
      license: 'CC BY 4.0',
      licenseHref: 'https://creativecommons.org/licenses/by/4.0/',
    },
  },
  // Outerwear from a download (modern_denim_jacket.glb), prepared as the
  // bomber is. Its buttons were painted on, so they are start trims.
  {
    id: 'trucker',
    label: 'Trucker jacket',
    longLabel: 'Denim trucker jacket',
    src: '/models/trucker.glb',
    parts: partsNamed({ ids: ['body'] }),
    rail: true,
    credit: {
      label: 'Modern Denim Jacket by OsvaldoOrtega (modified)',
      author: 'OsvaldoOrtega',
      href: 'https://sketchfab.com/3d-models/modern-denim-jacket-588fedde7a0a4c5e8a9c6986fb110947',
      license: 'CC BY 4.0',
      licenseHref: 'https://creativecommons.org/licenses/by/4.0/',
    },
  },
  {
    id: 'jacket',
    label: 'Jacket',
    src: '/models/jacket.glb',
    parts: partsNamed({ ids: ['body', 'lining', 'collar', 'hardware'] }),
    rail: false,
  },
]

const garmentsById = new Map(
  GARMENTS.map((garment) => [garment.id, garment]),
)

export function getGarment({
  garmentId,
}: {
  garmentId?: string | null
}): GarmentEntry {
  const resolved = resolveGarmentId({ garmentId })

  return garmentsById.get(resolved) ?? GARMENTS[0]
}

export function listRailGarments(): GarmentEntry[] {
  const rail = GARMENTS.filter((garment) => garment.rail)

  if (rail.length > 0) {
    return [...rail]
  }

  return GARMENTS.filter((garment) => garment.id === 'jacket')
}

export function garmentSrc({
  garmentId,
  structural,
}: {
  garmentId?: string | null
  structural?: StructuralParams | null
}) {
  const garment = getGarment({ garmentId })
  const neck = structural?.neck

  if (neck && garment.variants?.[neck]) {
    return garment.variants[neck]
  }

  return garment.src
}

/** The tee's panel order (`TEE_PANELS`); a template's other panels follow in its own order. */
const RENDER_PANEL_ORDER = TEE_PANELS.map((panel) => panel.id)

/**
 * The panels a garment prints on, by render panel id (what the editor,
 * camera presets and side views speak): the tee's house list, else its
 * template's, routed like the tee's so render `left` is the wearer's right
 * on every garment, and in the tee's order.
 */
export function garmentPanels({
  garmentId,
}: {
  garmentId?: string | null
}): readonly GarmentPanel[] {
  const garment = getGarment({ garmentId })

  if (garment.panels) {
    return garment.panels
  }

  const template = templateForGarment({ garmentId: garment.id })

  if (!template) {
    return []
  }

  const rank = (id: string) => {
    const at = RENDER_PANEL_ORDER.indexOf(id)
    return at === -1 ? RENDER_PANEL_ORDER.length : at
  }

  return Object.values(template.regions)
    .map((region) => ({ id: region.renderPanel, label: region.label }))
    .sort((a, b) => rank(a.id) - rank(b.id))
}

/** The areas a garment prints on, in tab order: "Front · Back · Right sleeve · …". */
export function printAreas({ garmentId }: { garmentId?: string | null }) {
  return garmentPanels({ garmentId })
    .map((panel) => panel.label)
    .join(' · ')
}

/**
 * Whether the side views of a garment show sleeves. A template-built garment
 * without sleeve panels (a gown, a slip) shows its sides instead; garments
 * without a template are tee-shaped and have them.
 */
export function garmentHasSleeves({ garmentId }: { garmentId?: string | null }) {
  const template = templateForGarment({ garmentId: getGarment({ garmentId }).id })
  return !template || 'left' in template.regions || 'right' in template.regions
}

/** A side view's alt text: "wearer's right sleeve", or "… side" without sleeves. */
export function sideViewAlt({ alt, garmentId }: { alt: string; garmentId?: string | null }) {
  return garmentHasSleeves({ garmentId }) ? alt : alt.replace(/ sleeve$/, ' side')
}

/**
 * A side view's caption on the share page. Render `left` is the wearer's
 * right (`TEE_PANELS`); on a garment without sleeves the view shows a side,
 * so it says so rather than reading as a sleeve (gown audit, 2 Dec).
 */
export function sideViewLabel({ panel, garmentId }: { panel: 'left' | 'right'; garmentId?: string | null }) {
  const side = panel === 'left' ? 'right' : 'left'
  return garmentHasSleeves({ garmentId }) ? `Wearer's ${side}` : `Wearer's ${side} side`
}

/** What a publication's five views show, in words: "… back and both sleeves", or "both sides" without sleeves. */
export function publishedViewsPhrase({ garmentId }: { garmentId?: string | null }) {
  return `front, three-quarter, back and both ${garmentHasSleeves({ garmentId }) ? 'sleeves' : 'sides'}`
}

/**
 * The garment's sleeve panels, by render panel, with their tab names: what
 * the camera bar's sleeve views follow. None on a gown, a slip or a dress.
 */
export function sleevePanels({ garmentId }: { garmentId?: string | null }) {
  return garmentPanels({ garmentId }).filter((panel) => panel.id === 'left' || panel.id === 'right')
}

export function garmentCanPaint({
  garmentId,
}: {
  garmentId?: string | null
}) {
  return garmentPanels({ garmentId }).length > 0
}

export function garmentStructural({
  garmentId,
}: {
  garmentId?: string | null
}) {
  return getGarment({ garmentId }).structural ?? []
}

export function garmentParts({
  garmentId,
}: {
  garmentId?: string | null
}) {
  return getGarment({ garmentId }).parts
}

export function garmentCredit({
  garmentId,
}: {
  garmentId?: string | null
}) {
  return getGarment({ garmentId }).credit
}

/** The short credit a look's garment carries on the board: "Style3D CG · CC BY 4.0". */
export function garmentCreditLine({
  garmentId,
}: {
  garmentId?: string | null
}) {
  const credit = garmentCredit({ garmentId })

  return credit ? `${credit.author} · ${credit.license}` : null
}

export function partLabel({ meshName }: { meshName: string }) {
  const [head] = meshName.split('-')
  const known = GARMENT_PARTS.find((part) => part.id === head)

  return known?.label ?? head.charAt(0).toUpperCase() + head.slice(1)
}
