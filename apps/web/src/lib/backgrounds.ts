/**
 * The stage's backgrounds (client clip 14, 11 Dec): one "Background"
 * choice on the Publish step, saved with the design (`CanonicalDocument.background`)
 * and shown wherever it is: the studio's stage, the colour behind the canvas
 * while it loads, the share page and the Virtual shoot.
 *
 * Black, White and Grey are gradients, top to bottom. Forest and Beach are
 * blurred pictures drawn in-house (`scripts/build-backgrounds.mjs`: shapes
 * and gradients on a canvas, no photo), with outdoor light. White is the
 * studio's pale grey sweep, the one every design had before, so a design
 * saved without a background looks as it always did.
 */
export const BACKGROUND_IDS = ['black', 'white', 'grey', 'forest', 'beach'] as const

export type BackgroundId = (typeof BACKGROUND_IDS)[number]

export const DEFAULT_BACKGROUND: BackgroundId = 'white'

export type StageBackground = {
  id: BackgroundId
  label: string
  /** Top of the gradient; with a picture, the colour shown while it loads. */
  top: string
  /** Bottom of the gradient. */
  bottom: string
  /** A blurred picture in public/backgrounds, drawn over the gradient. */
  image?: string
  /**
   * With a picture that has ground in it: how far down the picture (0 top,
   * 1 bottom) a figure's feet belong, well into the sand or the moss. The
   * stage lines that row up with its floor (`groundCrop`), so the garment
   * stands on the ground rather than floating at the horizon (client review,
   * 21 Dec: on Beach the feet sat on the waterline).
   */
  ground?: number
  /** The light on the garment: the studio's, or daylight for the outdoor pictures. */
  light: 'studio' | 'outdoor'
  environmentIntensity: number
  exposure: number
  keyIntensity: number
}

const STUDIO_LIGHT = { light: 'studio', environmentIntensity: 0.68, exposure: 0.8, keyIntensity: 1.7 } as const
const OUTDOOR_LIGHT = { light: 'outdoor', environmentIntensity: 1.15, exposure: 1.05, keyIntensity: 2.35 } as const

export const STAGE_BACKGROUNDS: readonly StageBackground[] = [
  // A soft charcoal, not pure black, so a black garment keeps its edge.
  { id: 'black', label: 'Black', top: '#3a3a3d', bottom: '#151517', ...STUDIO_LIGHT },
  // The studio's sweep (`studioEnvAppearance` 'studio' in landing-demo.ts).
  { id: 'white', label: 'White', top: '#efefef', bottom: '#e1e1e0', ...STUDIO_LIGHT },
  { id: 'grey', label: 'Grey', top: '#c9cacb', bottom: '#9fa1a3', ...STUDIO_LIGHT },
  // The mossy floor is the picture's bottom fifth (`scripts/build-backgrounds.mjs`).
  { id: 'forest', label: 'Forest', top: '#7fae70', bottom: '#2f4a29', image: '/backgrounds/forest.webp', ground: 0.9, ...OUTDOOR_LIGHT },
  // Blue sky at the top, yellow sand at the bottom: the sand starts about 63% down, past the surf.
  { id: 'beach', label: 'Beach', top: '#4a8fcf', bottom: '#e6c36c', image: '/backgrounds/beach.webp', ground: 0.8, ...OUTDOOR_LIGHT },
]

export function isBackgroundId(value: unknown): value is BackgroundId {
  return typeof value === 'string' && (BACKGROUND_IDS as readonly string[]).includes(value)
}

/** A background by id; none, or one this build doesn't know, is White. */
export function stageBackground({ id }: { id?: string | null }): StageBackground {
  return STAGE_BACKGROUNDS.find((entry) => entry.id === id) ?? STAGE_BACKGROUNDS.find((entry) => entry.id === DEFAULT_BACKGROUND)!
}

/**
 * The CSS `background` for a box behind the 3D view (or a still), so what
 * shows while the canvas loads, or beside a picture of another shape,
 * matches the stage.
 */
export function backgroundCss({ id }: { id?: string | null }) {
  const entry = stageBackground({ id })
  const gradient = `linear-gradient(180deg, ${entry.top}, ${entry.bottom})`
  return entry.image ? `url(${entry.image}) center / cover no-repeat, ${gradient}` : gradient
}

/** True when words on this background should be light. */
export function isDarkBackground({ id }: { id?: string | null }) {
  return stageBackground({ id }).id === 'black'
}

/** How much of a grounded picture the stage shows, so it can slide it to meet the floor. */
export const GROUND_ZOOM = 0.8

/**
 * The part of a grounded picture the stage shows (as a texture's `repeat`
 * and `offset`, v up from the bottom), so the picture's `ground` row sits
 * where the floor is on screen. `floorAt` is the floor's height on the stage,
 * 0 top, 1 bottom. The picture is shown at `GROUND_ZOOM` of its height and
 * slid up or down, never past its own edges: a floor far out of reach gets
 * as near as the picture allows.
 */
export function groundCrop({ ground, floorAt, zoom = GROUND_ZOOM }: { ground: number; floorAt: number; zoom?: number }) {
  const floor = Number.isFinite(floorAt) ? Math.min(1, Math.max(0, floorAt)) : 1
  const ideal = 1 - ground - zoom * (1 - floor)
  return { repeat: zoom, offsetX: (1 - zoom) / 2, offsetY: Math.min(1 - zoom, Math.max(0, ideal)) }
}
