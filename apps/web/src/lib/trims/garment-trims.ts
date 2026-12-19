import { GRAPHIC_IDS } from '../graphics-ids.gen.ts'
import { POCKET_EDGES, type PocketEdge } from '../pattern/pattern-document.ts'

/**
 * Trims anywhere (7 Dec): patch pockets, buttons and a collar added at will
 * to any garment in the studio, not only in Pattern mode (`pattern.trims`,
 * which sews real cloth). Stored in the design document as `trims`, left
 * out when there are none, so a design without them reads and hashes as it
 * always did.
 *
 * Pockets and buttons sit on a print panel at a panel point (normalised
 * [0, 1], origin bottom-left, y up: the layers' frame), so they land on the
 * garment through the same panel ↔ 3D mapping as a print. Their sizes are
 * millimetres, so a 15 mm button is 15 mm on a sleeve and on the back; the
 * studio measures each panel on the model to turn one into the other
 * (`panel-scale.ts`). This module is the pure side kept in the first load:
 * the shape, the validator and the edits. The drawing is lazy.
 */

export const COLLAR_STYLES = ['rib', 'shirt', 'polo'] as const

export type CollarStyle = (typeof COLLAR_STYLES)[number]

export const TRIM_LIMITS = {
  /** About as many as a garment takes before it is all pockets. */
  pockets: 6,
  buttons: 24,
  /** A pocket's width and height. */
  pocketMm: { min: 40, max: 300 },
  /** Its bottom corners' radius; at most half its smaller side. */
  pocketRadiusMm: { min: 0, max: 60 },
  /** A button's diameter: a coat's toggle-sized button is 40 mm and more. */
  buttonMm: { min: 8, max: 50 },
  /** How far a pocket's flap hangs down from where it's sewn, as Pattern mode's. */
  flapMm: { min: 30, max: 100 },
  /** A woven label's width and height. */
  labelMm: { min: 15, max: 120 },
  /** How tall a collar stands (rib) or how deep it falls (shirt, polo). */
  collarMm: { min: 10, max: 90 },
  /** Drawstrings, zips and sets of belt loops, together. */
  fittings: 12,
  /** The gap between a drawstring's eyelets, centre to centre. */
  eyeletGapMm: { min: 20, max: 160 },
  /** How far a drawstring's cords hang below its eyelets. */
  cordMm: { min: 40, max: 400 },
  /** A zip's length, stop to stop. */
  zipMm: { min: 60, max: 800 },
  /** The span a set of belt loops covers, first loop to last. */
  loopSpanMm: { min: 60, max: 520 },
  /** A belt loop's height. */
  loopMm: { min: 30, max: 80 },
  /** Belt loops in a set. */
  loopCount: { min: 2, max: 8 },
  /** A sewn-on patch's width and height (a circle's diameter). */
  patchMm: { min: 25, max: 160 },
  /** The words a patch carries, in characters. */
  patchText: 24,
  /** A rivet's cap across: a jeans rivet is 8 to 10 mm. */
  rivetMm: { min: 6, max: 14 },
  /** A snap's cap across: a shirt's is 10 mm, a jacket's 15 to 20. */
  snapMm: { min: 9, max: 22 },
  /** How deep a ribbed cuff or hem band is, from the seam to its edge. */
  bandMm: { min: 20, max: 120 },
} as const

/**
 * More trims (client feedback, 15 Dec: "next in line"). A **patch** is a
 * pocket sewn all round (`style: 'patch'`), in its own cloth, a rectangle,
 * a circle or a shield, carrying a few words or a graphic from the
 * library. A **rivet** or a **snap** is a button of another kind
 * (`style`), in a metal finish. **Ribbed cuffs** and a **ribbed hem band**
 * are bands knitted onto the sleeve ends and the hem, as the rib collar is
 * onto the neckline.
 */
export const PATCH_SHAPES = ['rect', 'circle', 'shield'] as const
export type PatchShape = (typeof PATCH_SHAPES)[number]
export const PATCH_SHAPE_NAMES: Record<PatchShape, string> = { rect: 'Rectangle', circle: 'Circle', shield: 'Shield' }

export const BUTTON_STYLES = ['rivet', 'snap'] as const
export type ButtonStyle = (typeof BUTTON_STYLES)[number]

/** Metal finishes for rivets and snaps: the eyelets' and zips' nickel, brass, antique brass, gunmetal, copper, black. */
export const METAL_FINISHES = ['#c4c6c9', '#b08d3c', '#7d6236', '#4a4b4f', '#a8643a', '#1d1b19'] as const
export const METAL_NAMES: Record<(typeof METAL_FINISHES)[number], string> = {
  '#c4c6c9': 'Nickel',
  '#b08d3c': 'Brass',
  '#7d6236': 'Antique brass',
  '#4a4b4f': 'Gunmetal',
  '#a8643a': 'Copper',
  '#1d1b19': 'Black',
}

/** A finish's name, or its colour when it isn't one of ours. */
export function metalName(color: string) {
  return (METAL_NAMES as Record<string, string>)[color] ?? color
}

export const BAND_KINDS = ['cuffs', 'hem'] as const
export type BandKind = (typeof BAND_KINDS)[number]
export const BAND_NAMES: Record<BandKind, string> = { cuffs: 'Ribbed cuffs', hem: 'Ribbed hem band' }
export const DEFAULT_BAND_MM: Record<BandKind, number> = { cuffs: 60, hem: 60 }

export type GarmentPocket = {
  id: string
  panel: string
  /** The pocket's centre: a panel point. */
  x: number
  y: number
  /** Millimetres across and down. */
  w: number
  h: number
  /** The bottom corners' radius, millimetres; left out when square. */
  r?: number
  /**
   * Edges sewn down (two or three), in `POCKET_EDGES` order; the rest are
   * its mouth. A woven label is sewn on all four.
   */
  sewn: PocketEdge[]
  /** Its own cloth colour; left out, it is cut from the garment's cloth (and wears its print). */
  color?: `#${string}`
  /** A flap over its open top, sewn along the flap's top edge (a cargo pocket's). */
  flap?: PocketFlap
  /** A box pleat down its middle, for room (a cargo pocket's). */
  pleat?: true
  /** `label`: a small woven label; `patch`: a sewn-on patch. Both are sewn all round. Left out for a pocket. */
  style?: 'label' | 'patch'
  /** A patch's outline; left out, a rectangle (its corners rounded by `r`). A circle is as tall as it is wide. */
  shape?: Exclude<PatchShape, 'rect'>
  /** A patch's words, embroidered across it. */
  text?: string
  /** A patch's graphic, from the library (`GRAPHIC_IDS`); a patch carries words or a graphic, not both. */
  graphic?: string
  /** The words' or the graphic's thread colour. */
  ink?: `#${string}`
}

/** A flap's drop and whether a button holds it shut, as Pattern mode's (`PocketFlap`). */
export type PocketFlap = { h: number; button?: true }

export type GarmentButton = {
  id: string
  panel: string
  x: number
  y: number
  /** Diameter, millimetres. */
  size: number
  /** Its colour; a rivet's or a snap's metal finish (`METAL_FINISHES`). */
  color: `#${string}`
  /** A rivet or a snap (press stud); left out, a sewn button. */
  style?: ButtonStyle
}

/** A ribbed band knitted onto the sleeve ends or the hem. */
export type GarmentBand = {
  /** Millimetres from the seam to the band's edge. */
  height: number
  /** Left out: the garment's own colour. */
  color?: `#${string}`
}

export type GarmentCollar = {
  style: CollarStyle
  /** Millimetres: how tall a rib stands, how deep a shirt or polo collar falls. */
  height: number
  /** Left out: the garment's own colour. */
  color?: `#${string}`
}

/** Drawstrings, zips and belt loops (client feedback, 12 Dec): placed on a panel as a pocket is. */
export const FITTING_KINDS = ['drawstring', 'zip', 'belt-loops'] as const

export type FittingKind = (typeof FITTING_KINDS)[number]

/**
 * A drawstring (two metal eyelets and the cords through them), a zip
 * (tape, teeth and a pull) or a set of belt loops, on a panel. `x`, `y` is
 * the middle between a drawstring's eyelets (its cords hang below), and
 * the middle of a zip or a set of loops.
 */
export type GarmentFitting = {
  id: string
  kind: FittingKind
  panel: string
  x: number
  y: number
  /** Millimetres: the gap between the eyelets, the zip's length, or the span the loops cover. */
  w: number
  /** Millimetres: how far the cords hang, or each loop's height; a zip has none. */
  h?: number
  /** The cord's colour, the zip's tape; a belt loop's own cloth (left out, the garment's). */
  color?: `#${string}`
  /** A zip that runs across (a pocket's zip); left out, it runs down (a front zip). */
  across?: true
  /** A zip's teeth moulded in its tape's colour; left out, metal. */
  teeth?: 'match'
  /** How many belt loops. */
  count?: number
}

/** Each list is left out when empty, and the block when it has nothing. */
export type GarmentTrims = {
  pockets?: GarmentPocket[]
  buttons?: GarmentButton[]
  fittings?: GarmentFitting[]
  collar?: GarmentCollar
  cuffs?: GarmentBand
  hem?: GarmentBand
}

export type TrimKind = 'pocket' | 'button' | 'patch' | ButtonStyle | FittingKind

export function isFittingKind(kind: string): kind is FittingKind {
  return (FITTING_KINDS as readonly string[]).includes(kind)
}

/** A placed trim on a panel: a pocket, a button or a fitting. */
export type PlacedTrim = GarmentPocket | GarmentButton | GarmentFitting

export function isFitting(entry: PlacedTrim): entry is GarmentFitting {
  return 'kind' in entry
}

export function isPocket(entry: PlacedTrim): entry is GarmentPocket {
  return 'sewn' in entry
}

/** Every pocket, button and fitting, in that order: what the studio picks, lists and drags. */
export function placedTrims(trims: GarmentTrims | null | undefined): PlacedTrim[] {
  return [...(trims?.pockets ?? []), ...(trims?.buttons ?? []), ...(trims?.fittings ?? [])]
}

/** A drawstring's eyelet, outside diameter, mm. */
export const EYELET_MM = 12
/** A zip's tape across, both sides of the teeth, mm. */
export const ZIP_TAPE_MM = 26
/** A belt loop across, mm. */
export const LOOP_WIDE_MM = 12

/** Cord colours picked in a tap: white, black, navy, red, khaki, grey. */
export const CORD_SWATCHES = ['#f4f1ea', '#1d1b19', '#1f2a44', '#b3261e', '#b9a77f', '#8a8d91'] as const
/** Zip tape colours: black, navy, ecru, olive, red, grey. */
export const ZIP_SWATCHES = ['#1d1b19', '#1f2a44', '#efe8d8', '#5b6340', '#b3261e', '#8a8d91'] as const

export const FITTING_NAMES: Record<FittingKind, string> = { drawstring: 'Drawstring', zip: 'Zip', 'belt-loops': 'Belt loops' }

/**
 * Where each fitting makes sense: a drawstring at a hoodie's neckline or a
 * trouser's waist, belt loops on a trouser's waist; a zip on anything (a
 * front zip, a pocket's, a dress's back zip). The shorts suit's waist is
 * under its jacket's front, where the top of the cloth is the jacket's, so
 * it isn't offered them until its sides are told apart.
 */
const FITTING_GARMENTS: Record<FittingKind, readonly string[] | null> = {
  drawstring: ['hoodie', 'trousers'],
  zip: null,
  'belt-loops': ['trousers'],
}

export function fittingOffered({ kind, garmentId }: { kind: FittingKind; garmentId: string }) {
  const garments = FITTING_GARMENTS[kind]
  return garments === null || garments.includes(garmentId)
}

/** A new fitting's look on a garment: a hoodie's zip runs down its front, anything else's is a pocket zip. */
export function fittingDefaults({ kind, garmentId }: { kind: FittingKind; garmentId: string }): Omit<GarmentFitting, 'id' | 'kind' | 'panel' | 'x' | 'y'> {
  if (kind === 'drawstring') {
    return garmentId === 'hoodie' ? { w: 80, h: 240, color: '#f4f1ea' } : { w: 40, h: 200, color: '#f4f1ea' }
  }

  if (kind === 'zip') {
    return garmentId === 'hoodie' || garmentId === 'coat' || garmentId === 'jacket' ? { w: 420, color: '#1d1b19' } : { w: 160, across: true, color: '#1d1b19' }
  }

  return { w: 300, h: 50, count: 4 }
}

/** A fitting's size limits: its `w` and, but for a zip, its `h`. */
export function fittingLimits(kind: FittingKind) {
  return kind === 'drawstring'
    ? { w: TRIM_LIMITS.eyeletGapMm, h: TRIM_LIMITS.cordMm }
    : kind === 'zip'
      ? { w: TRIM_LIMITS.zipMm, h: null }
      : { w: TRIM_LIMITS.loopSpanMm, h: TRIM_LIMITS.loopMm }
}

/**
 * How far a fitting reaches from its `x`, `y`, millimetres: left, right,
 * up and down. A drawstring's cords hang below its eyelets.
 */
export function fittingReachMm(fitting: Pick<GarmentFitting, 'kind' | 'w' | 'h' | 'across'>) {
  const h = fitting.h ?? 0

  if (fitting.kind === 'drawstring') {
    return { l: fitting.w / 2 + EYELET_MM / 2, r: fitting.w / 2 + EYELET_MM / 2, t: EYELET_MM / 2, b: h }
  }

  if (fitting.kind === 'zip') {
    const along = fitting.w / 2
    return fitting.across ? { l: along, r: along, t: ZIP_TAPE_MM / 2, b: ZIP_TAPE_MM / 2 } : { l: ZIP_TAPE_MM / 2, r: ZIP_TAPE_MM / 2, t: along, b: along }
  }

  return { l: fitting.w / 2 + LOOP_WIDE_MM / 2, r: fitting.w / 2 + LOOP_WIDE_MM / 2, t: h / 2, b: h / 2 }
}

/** The same as shares of the panel. */
export function fittingReach({ fitting, scale }: { fitting: Pick<GarmentFitting, 'kind' | 'w' | 'h' | 'across'>; scale: PanelScale }) {
  const mm = fittingReachMm(fitting)
  return { l: mm.l / scale.mmX, r: mm.r / scale.mmX, t: mm.t / scale.mmY, b: mm.b / scale.mmY }
}

/** Where each belt loop of a set sits, millimetres across from the set's middle. */
export function beltLoopOffsets(fitting: Pick<GarmentFitting, 'w' | 'count'>) {
  const count = Math.max(1, fitting.count ?? 1)
  return Array.from({ length: count }, (_, k) => (count === 1 ? 0 : -fitting.w / 2 + (fitting.w * k) / (count - 1)))
}

export const DEFAULT_POCKET_MM = { w: 120, h: 140, r: 15 } as const
export const DEFAULT_SEWN: PocketEdge[] = ['right', 'bottom', 'left']
/** 20 mm: a shirt button is 11 to 15, but on a phone's view of a whole garment 15 read as a dot (client clip 5). */
export const DEFAULT_BUTTON = { size: 20, color: '#2b2622' } as const
export const DEFAULT_COLLAR_MM: Record<CollarStyle, number> = { rib: 22, shirt: 60, polo: 55 }
/** A button colour picked in a tap: horn, bone, navy, red, brass, white. */
export const BUTTON_SWATCHES = ['#2b2622', '#d9cdb4', '#1f2a44', '#b3261e', '#b08d3c', '#f6f3ec'] as const
/** A pocket or label in its own cloth, picked in a tap: navy, khaki, olive, black, oxblood, ecru. */
export const POCKET_SWATCHES = ['#1f2a44', '#b9a77f', '#5b6340', '#1d1b19', '#6e2028', '#efe8d8'] as const
/** Every edge: how a woven label is sewn. */
export const ALL_EDGES: PocketEdge[] = [...POCKET_EDGES]

export function isLabel(pocket: Pick<GarmentPocket, 'style'>) {
  return pocket.style === 'label'
}

export function isPatch(pocket: Pick<GarmentPocket, 'style'>) {
  return pocket.style === 'patch'
}

/** A label or a patch: sewn on all round, with no mouth, lip, flap or pleat. */
export function sewnAllRound(pocket: Pick<GarmentPocket, 'style'>) {
  return pocket.style === 'label' || pocket.style === 'patch'
}

/** A patch's shape, a rectangle when left out. */
export function patchShapeOf(pocket: Pick<GarmentPocket, 'shape'>): PatchShape {
  return pocket.shape ?? 'rect'
}

/** A new patch: a square of oxblood twill with ecru thread, sewn all round. */
export const PATCH_LOOK = { w: 80, h: 80, r: 6, sewn: ALL_EDGES, color: '#6e2028', style: 'patch', ink: '#efe8d8' } as const satisfies PocketLook
/** A patch's cloth, picked in a tap: oxblood, navy, olive, black, ecru, mustard. */
export const PATCH_SWATCHES = ['#6e2028', '#1f2a44', '#5b6340', '#1d1b19', '#efe8d8', '#c99a2e'] as const
/** A new rivet and snap: nickel, 9 and 14 mm. */
export const DEFAULT_RIVET = { size: 9, color: '#c4c6c9' } as const
export const DEFAULT_SNAP = { size: 14, color: '#c4c6c9' } as const

/** How small and large a button, rivet or snap may be. */
export function buttonSizeLimits(button: Pick<GarmentButton, 'style'>) {
  return button.style === 'rivet' ? TRIM_LIMITS.rivetMm : button.style === 'snap' ? TRIM_LIMITS.snapMm : TRIM_LIMITS.buttonMm
}

/** A library graphic's id in words: "star-five" is "star five", "mark-shield-classic" "shield classic". */
export function graphicWords(id: string) {
  return id.replace(/^(mark|logo|icon|shape)-/, '').replace(/-/g, ' ')
}

/** Words a patch can carry: printable, at most `TRIM_LIMITS.patchText` long, not blank. */
export function patchTextOk(text: unknown): text is string {
  return typeof text === 'string' && text.trim().length > 0 && [...text].length <= TRIM_LIMITS.patchText && [...text].every((char) => char.charCodeAt(0) >= 0x20 && char.charCodeAt(0) !== 0x7f)
}

/**
 * Ready-made trims (client feedback, 11 Dec): a tee's chest pocket, a
 * trouser's cargo pocket with flap, button and pleat, and a woven label.
 * Each is a pocket with a look; placed as a pocket is.
 */
export const TRIM_PRESETS = {
  'chest-pocket': { label: 'Chest pocket', look: { w: 100, h: 115, r: 10, sewn: ['right', 'bottom', 'left'] } },
  'cargo-pocket': { label: 'Cargo pocket', look: { w: 170, h: 190, r: 0, sewn: ['right', 'bottom', 'left'], flap: { h: 55, button: true }, pleat: true } },
  'woven-label': { label: 'Woven label', look: { w: 50, h: 22, r: 0, sewn: ALL_EDGES, color: '#1f2a44', style: 'label' } },
} as const satisfies Record<string, { label: string; look: PocketLook }>

export type TrimPresetId = keyof typeof TRIM_PRESETS

/** What a preset sets on a pocket. */
export type PocketLook = Partial<Pick<GarmentPocket, 'w' | 'h' | 'r' | 'sewn' | 'color' | 'flap' | 'pleat' | 'style' | 'shape' | 'text' | 'graphic' | 'ink'>>

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const COLOR_PATTERN = /^#[0-9a-f]{6}$/

type Report = (path: string, message: string) => void

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The validator for the stored block (`validateCanonicalDocument` calls it):
 * strict like the rest, never repairing. Panels must be the template's.
 */
export function checkGarmentTrims({ value, path, panels, report }: { value: unknown; path: string; panels: readonly string[]; report: Report }) {
  const fields = (entry: unknown, at: string, required: readonly string[], optional: readonly string[] = []) => {
    if (!isRecord(entry)) {
      report(at, 'expected an object')
      return null
    }

    const allowed = new Set([...required, ...optional])

    for (const key of Object.keys(entry)) {
      if (!allowed.has(key)) report(`${at}.${key}`, 'unknown field')
    }

    for (const key of required) {
      if (!(key in entry)) report(`${at}.${key}`, 'required')
    }

    return entry
  }
  const number = (entry: unknown, at: string, min: number, max: number) => {
    if (typeof entry !== 'number' || !Number.isFinite(entry) || entry < min || entry > max) {
      report(at, `expected a number from ${min} to ${max}`)
      return false
    }

    return true
  }
  const list = (entry: unknown, at: string, max: number) => {
    if (!Array.isArray(entry) || entry.length === 0 || entry.length > max) {
      report(at, `expected 1 to ${max} entries; leave it out when there are none`)
      return null
    }

    return entry as unknown[]
  }
  const ids = new Set<string>()
  const placed = (entry: Record<string, unknown>, at: string) => {
    if (typeof entry.id !== 'string' || !ID_PATTERN.test(entry.id) || ids.has(entry.id)) {
      report(`${at}.id`, 'expected a stable id, used once')
    } else {
      ids.add(entry.id)
    }

    if (typeof entry.panel !== 'string' || !panels.includes(entry.panel)) {
      report(`${at}.panel`, 'not a panel of this template')
    }

    number(entry.x, `${at}.x`, 0, 1)
    number(entry.y, `${at}.y`, 0, 1)
  }

  const trims = fields(value, path, [], ['pockets', 'buttons', 'fittings', 'collar', 'cuffs', 'hem'])

  if (!trims) {
    return
  }

  if (Object.keys(trims).length === 0) {
    report(path, 'no trims; leave it out')
  }

  if ('pockets' in trims) {
    list(trims.pockets, `${path}.pockets`, TRIM_LIMITS.pockets)?.forEach((entry, index) => {
      const at = `${path}.pockets[${index}]`
      const pocket = fields(entry, at, ['id', 'panel', 'x', 'y', 'w', 'h', 'sewn'], ['r', 'color', 'flap', 'pleat', 'style', 'shape', 'text', 'graphic', 'ink'])

      if (!pocket) {
        return
      }

      placed(pocket, at)
      const range = pocket.style === 'label' ? TRIM_LIMITS.labelMm : pocket.style === 'patch' ? TRIM_LIMITS.patchMm : TRIM_LIMITS.pocketMm
      const sized = number(pocket.w, `${at}.w`, range.min, range.max) && number(pocket.h, `${at}.h`, range.min, range.max)

      if ('r' in pocket && number(pocket.r, `${at}.r`, TRIM_LIMITS.pocketRadiusMm.min, TRIM_LIMITS.pocketRadiusMm.max) && sized) {
        if ((pocket.r as number) * 2 > Math.min(pocket.w as number, pocket.h as number)) {
          report(`${at}.r`, 'more than half the pocket')
        }
      }

      const sewn = pocket.sewn
      const patch = pocket.style === 'patch'
      // A label's and a patch's rules about edges, flaps and pleats are the same: sewn all round.
      const label = pocket.style === 'label' || patch

      if ('style' in pocket && pocket.style !== 'label' && pocket.style !== 'patch') {
        report(`${at}.style`, 'expected label or patch, or leave it out for a pocket')
      }

      if ('shape' in pocket) {
        if (!patch) report(`${at}.shape`, 'only a patch has a shape')
        else if (pocket.shape !== 'circle' && pocket.shape !== 'shield') report(`${at}.shape`, 'expected circle or shield, or leave it out for a rectangle')
        else if (pocket.shape === 'circle' && pocket.w !== pocket.h) report(`${at}.h`, 'a round patch is as tall as it is wide')

        if ('r' in pocket) report(`${at}.r`, 'only a rectangle has rounded corners')
      }

      if ('text' in pocket && (!patch || !patchTextOk(pocket.text))) {
        report(`${at}.text`, patch ? `expected 1 to ${TRIM_LIMITS.patchText} printable characters` : 'only a patch carries words')
      }

      if ('graphic' in pocket) {
        if (!patch || typeof pocket.graphic !== 'string' || !GRAPHIC_IDS.includes(pocket.graphic)) report(`${at}.graphic`, patch ? 'not a graphic in the library' : 'only a patch carries a graphic')
        if ('text' in pocket) report(`${at}.graphic`, 'a patch carries words or a graphic, not both')
      }

      if ('ink' in pocket && (!patch || typeof pocket.ink !== 'string' || !COLOR_PATTERN.test(pocket.ink))) {
        report(`${at}.ink`, patch ? 'expected #rrggbb' : 'only a patch has ink')
      }

      if ('color' in pocket && (typeof pocket.color !== 'string' || !COLOR_PATTERN.test(pocket.color))) {
        report(`${at}.color`, 'expected #rrggbb')
      }

      if ('pleat' in pocket && (pocket.pleat !== true || label)) {
        report(`${at}.pleat`, label ? 'a label has no pleat' : 'expected true, or leave it out')
      }

      if ('flap' in pocket) {
        const flap = fields(pocket.flap, `${at}.flap`, ['h'], ['button'])

        if (flap) {
          if (number(flap.h, `${at}.flap.h`, TRIM_LIMITS.flapMm.min, TRIM_LIMITS.flapMm.max) && sized && (flap.h as number) > (pocket.h as number)) {
            report(`${at}.flap.h`, 'longer than the pocket')
          }

          if ('button' in flap && flap.button !== true) {
            report(`${at}.flap.button`, 'expected true, or leave it out')
          }
        }

        if (label || (Array.isArray(sewn) && sewn.includes('top'))) {
          report(`${at}.flap`, label ? 'a label has no flap' : 'a flap needs the pocket open at the top')
        }
      }

      if (label) {
        if (!Array.isArray(sewn) || sewn.length !== POCKET_EDGES.length || POCKET_EDGES.some((edge, k) => sewn[k] !== edge)) {
          report(`${at}.sewn`, `expected every edge, in the order ${POCKET_EDGES.join(', ')}: a ${patch ? 'patch' : 'label'} is sewn all round`)
        }
      } else if (!Array.isArray(sewn) || sewn.length < 2 || sewn.length > 3 || sewn.some((edge) => !POCKET_EDGES.includes(edge as PocketEdge))) {
        report(`${at}.sewn`, 'expected two or three edges')
      } else if (sewn.some((edge, k) => k > 0 && POCKET_EDGES.indexOf(edge as PocketEdge) <= POCKET_EDGES.indexOf(sewn[k - 1] as PocketEdge))) {
        report(`${at}.sewn`, `expected distinct edges in the order ${POCKET_EDGES.join(', ')}`)
      }
    })
  }

  if ('buttons' in trims) {
    list(trims.buttons, `${path}.buttons`, TRIM_LIMITS.buttons)?.forEach((entry, index) => {
      const at = `${path}.buttons[${index}]`
      const button = fields(entry, at, ['id', 'panel', 'x', 'y', 'size', 'color'], ['style'])

      if (!button) {
        return
      }

      placed(button, at)

      if ('style' in button && !BUTTON_STYLES.includes(button.style as ButtonStyle)) {
        report(`${at}.style`, `expected one of ${BUTTON_STYLES.join(', ')}, or leave it out for a button`)
      }

      const sizes = buttonSizeLimits({ style: button.style as ButtonStyle | undefined })
      number(button.size, `${at}.size`, sizes.min, sizes.max)

      if (typeof button.color !== 'string' || !COLOR_PATTERN.test(button.color)) {
        report(`${at}.color`, 'expected #rrggbb')
      }
    })
  }

  if ('fittings' in trims) {
    list(trims.fittings, `${path}.fittings`, TRIM_LIMITS.fittings)?.forEach((entry, index) => {
      const at = `${path}.fittings[${index}]`
      const kind = isRecord(entry) ? entry.kind : undefined
      const optional = kind === 'drawstring' ? ['color'] : kind === 'zip' ? ['color', 'across', 'teeth'] : ['color']
      const required = kind === 'zip' ? ['id', 'kind', 'panel', 'x', 'y', 'w'] : kind === 'belt-loops' ? ['id', 'kind', 'panel', 'x', 'y', 'w', 'h', 'count'] : ['id', 'kind', 'panel', 'x', 'y', 'w', 'h']
      const fitting = fields(entry, at, required, optional)

      if (!fitting) {
        return
      }

      if (typeof kind !== 'string' || !isFittingKind(kind)) {
        report(`${at}.kind`, `expected one of ${FITTING_KINDS.join(', ')}`)
        return
      }

      placed(fitting, at)
      const limits = fittingLimits(kind)
      number(fitting.w, `${at}.w`, limits.w.min, limits.w.max)

      if (limits.h && 'h' in fitting) {
        number(fitting.h, `${at}.h`, limits.h.min, limits.h.max)
      }

      if ('count' in fitting) {
        if (!Number.isInteger(fitting.count)) report(`${at}.count`, 'expected a whole number')
        else number(fitting.count, `${at}.count`, TRIM_LIMITS.loopCount.min, TRIM_LIMITS.loopCount.max)
      }

      if ('color' in fitting && (typeof fitting.color !== 'string' || !COLOR_PATTERN.test(fitting.color))) {
        report(`${at}.color`, 'expected #rrggbb')
      }

      if (kind === 'drawstring' && !('color' in fitting)) {
        report(`${at}.color`, 'required')
      }

      if ('across' in fitting && fitting.across !== true) {
        report(`${at}.across`, 'expected true, or leave it out')
      }

      if ('teeth' in fitting && fitting.teeth !== 'match') {
        report(`${at}.teeth`, 'expected match, or leave it out for metal')
      }
    })
  }

  if ('collar' in trims) {
    const at = `${path}.collar`
    const collar = fields(trims.collar, at, ['style', 'height'], ['color'])

    if (collar) {
      if (!COLLAR_STYLES.includes(collar.style as CollarStyle)) {
        report(`${at}.style`, `expected one of ${COLLAR_STYLES.join(', ')}`)
      }

      number(collar.height, `${at}.height`, TRIM_LIMITS.collarMm.min, TRIM_LIMITS.collarMm.max)

      if ('color' in collar && (typeof collar.color !== 'string' || !COLOR_PATTERN.test(collar.color))) {
        report(`${at}.color`, 'expected #rrggbb')
      }
    }
  }

  for (const kind of BAND_KINDS) {
    if (!(kind in trims)) continue
    const at = `${path}.${kind}`
    const band = fields(trims[kind], at, ['height'], ['color'])

    if (band) {
      number(band.height, `${at}.height`, TRIM_LIMITS.bandMm.min, TRIM_LIMITS.bandMm.max)

      if ('color' in band && (typeof band.color !== 'string' || !COLOR_PATTERN.test(band.color))) {
        report(`${at}.color`, 'expected #rrggbb')
      }
    }
  }
}

/** The block as stored: empty lists and an empty block left out. */
export function normalizeTrims(trims: GarmentTrims | null | undefined): GarmentTrims | undefined {
  if (!trims) {
    return undefined
  }

  const out: GarmentTrims = {}

  if (trims.pockets?.length) out.pockets = trims.pockets
  if (trims.buttons?.length) out.buttons = trims.buttons
  if (trims.fittings?.length) out.fittings = trims.fittings
  if (trims.collar) out.collar = trims.collar
  if (trims.cuffs) out.cuffs = trims.cuffs
  if (trims.hem) out.hem = trims.hem

  return Object.keys(out).length > 0 ? out : undefined
}

export function hasTrims(trims: GarmentTrims | null | undefined) {
  return normalizeTrims(trims) !== undefined
}

const MIRROR_EDGE: Record<PocketEdge, PocketEdge> = { top: 'top', bottom: 'bottom', left: 'right', right: 'left' }

/** A pocket's sewn edges seen left-right reversed, still in `POCKET_EDGES` order. */
export function mirrorSewn(sewn: readonly PocketEdge[]): PocketEdge[] {
  const flipped = new Set(sewn.map((edge) => MIRROR_EDGE[edge]))
  return POCKET_EDGES.filter((edge) => flipped.has(edge))
}

/** 1 − x, to the stored precision, so going there and back lands where it started. */
function flipX(x: number) {
  return Math.round((1 - x) * 1e6) / 1e6
}

/**
 * Trims between the stored frame and the studio's render panels: each
 * panel renamed and, where the template draws it reversed, its x and a
 * pocket's left and right swapped. Mirroring is its own inverse, so one
 * call converts either way.
 */
export function mapTrimPanels({
  trims,
  panelOf,
  mirrored,
}: {
  trims: GarmentTrims
  /** The panel in the other frame. */
  panelOf: (panel: string) => string
  /** Whether `panel` (in this frame) is drawn left-right reversed in the other. */
  mirrored: (panel: string) => boolean
}): GarmentTrims {
  return {
    ...(trims.pockets
      ? {
          pockets: trims.pockets.map((pocket) =>
            mirrored(pocket.panel) ? { ...pocket, panel: panelOf(pocket.panel), x: flipX(pocket.x), sewn: mirrorSewn(pocket.sewn) } : { ...pocket, panel: panelOf(pocket.panel) },
          ),
        }
      : {}),
    ...(trims.buttons
      ? { buttons: trims.buttons.map((button) => ({ ...button, panel: panelOf(button.panel), ...(mirrored(button.panel) ? { x: flipX(button.x) } : {}) })) }
      : {}),
    // A fitting is the same either way round: only its place mirrors.
    ...(trims.fittings
      ? { fittings: trims.fittings.map((fitting) => ({ ...fitting, panel: panelOf(fitting.panel), ...(mirrored(fitting.panel) ? { x: flipX(fitting.x) } : {}) })) }
      : {}),
    ...(trims.collar ? { collar: { ...trims.collar } } : {}),
    ...(trims.cuffs ? { cuffs: { ...trims.cuffs } } : {}),
    ...(trims.hem ? { hem: { ...trims.hem } } : {}),
  }
}

/** "Pocket 2", "Button 5": a trim as the studio names it, by its place in its list. */
export function trimName({ trims, id }: { trims: GarmentTrims | undefined; id: string }) {
  const pocket = trims?.pockets?.find((entry) => entry.id === id)

  if (pocket) {
    // Labels, patches and pockets are counted apart: "Label 1" beside "Pocket 2".
    const same = (trims?.pockets ?? []).filter((entry) => (entry.style ?? 'pocket') === (pocket.style ?? 'pocket'))
    return `${isLabel(pocket) ? 'Label' : isPatch(pocket) ? 'Patch' : 'Pocket'} ${same.indexOf(pocket) + 1}`
  }

  const stud = trims?.buttons?.find((entry) => entry.id === id)

  if (stud) {
    // Buttons, rivets and snaps are counted apart, as pockets and labels are.
    const same = (trims?.buttons ?? []).filter((entry) => entry.style === stud.style)
    return `${stud.style === 'rivet' ? 'Rivet' : stud.style === 'snap' ? 'Snap' : 'Button'} ${same.indexOf(stud) + 1}`
  }

  if ((id === 'cuffs' || id === 'hem') && trims?.[id]) {
    return BAND_NAMES[id]
  }

  const fitting = trims?.fittings?.find((entry) => entry.id === id)

  if (fitting) {
    // Counted by kind: "Zip 1" beside "Drawstring 1".
    const same = (trims?.fittings ?? []).filter((entry) => entry.kind === fitting.kind)
    return `${FITTING_NAMES[fitting.kind]} ${same.indexOf(fitting) + 1}`
  }

  return id === 'collar' && trims?.collar ? collarName(trims.collar.style) : 'A trim'
}

export function collarName(style: CollarStyle) {
  return `${style[0]!.toUpperCase()}${style.slice(1)} collar`
}

export function trimKindOf({ trims, id }: { trims: GarmentTrims | undefined; id: string }): TrimKind | 'collar' | null {
  const pocket = trims?.pockets?.find((entry) => entry.id === id)
  if (pocket) return isPatch(pocket) ? 'patch' : 'pocket'
  const button = trims?.buttons?.find((entry) => entry.id === id)
  if (button) return button.style ?? 'button'
  const fitting = trims?.fittings?.find((entry) => entry.id === id)
  if (fitting) return fitting.kind
  return id === 'collar' && trims?.collar ? 'collar' : null
}

/** "right side, bottom and left side": a pocket's sewn edges in words. */
export function sewnEdgesWords(edges: readonly PocketEdge[]) {
  const words = edges.map((edge) => (edge === 'top' || edge === 'bottom' ? edge : `${edge} side`))
  return words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

const cm = (mm: number) => (mm / 10).toFixed(1)

/** A trim in words, for its label and the announcer: "Pocket 1 on Front, 12.0 by 14.0 cm, sewn on the …". */
export function describeGarmentTrim({ trims, id, panelLabel }: { trims: GarmentTrims | undefined; id: string; panelLabel: (panel: string) => string }) {
  const pocket = trims?.pockets?.find((entry) => entry.id === id)

  if (pocket && isLabel(pocket)) {
    return `${trimName({ trims, id })} on ${panelLabel(pocket.panel)}, ${cm(pocket.w)} by ${cm(pocket.h)} cm, woven, stitched all round`
  }

  if (pocket && isPatch(pocket)) {
    const shape = patchShapeOf(pocket)
    const size = shape === 'circle' ? `${cm(pocket.w)} cm across` : `${cm(pocket.w)} by ${cm(pocket.h)} cm`
    const art = pocket.text ? `, with “${pocket.text}”` : pocket.graphic ? `, with the ${graphicWords(pocket.graphic)} graphic` : ''
    return `${trimName({ trims, id })} on ${panelLabel(pocket.panel)}, ${PATCH_SHAPE_NAMES[shape].toLowerCase()}, ${size}, stitched all round${art}`
  }

  if (pocket) {
    const extras = [pocket.flap ? `a ${cm(pocket.flap.h)} cm flap${pocket.flap.button ? ' and button' : ''}` : '', pocket.pleat ? 'a box pleat' : ''].filter(Boolean)
    return `${trimName({ trims, id })} on ${panelLabel(pocket.panel)}, ${cm(pocket.w)} by ${cm(pocket.h)} cm, sewn on the ${sewnEdgesWords(pocket.sewn)}${extras.length ? `, with ${extras.join(' and ')}` : ''}`
  }

  const button = trims?.buttons?.find((entry) => entry.id === id)

  if (button) {
    const finish = button.style ? `, ${metalName(button.color).toLowerCase()}` : ''
    return `${trimName({ trims, id })} on ${panelLabel(button.panel)}, ${cm(button.size)} cm across${finish}`
  }

  if ((id === 'cuffs' || id === 'hem') && trims?.[id]) {
    return `${BAND_NAMES[id]}, ${cm(trims[id]!.height)} cm deep${trims[id]!.color ? '' : ', in the garment’s colour'}`
  }

  const fitting = trims?.fittings?.find((entry) => entry.id === id)

  if (fitting) {
    return `${trimName({ trims, id })} on ${panelLabel(fitting.panel)}, ${fittingWords(fitting)}`
  }

  return trims?.collar && id === 'collar' ? `${collarName(trims.collar.style)}, ${cm(trims.collar.height)} cm` : ''
}

/** "eyelets 8.0 cm apart, cords 24.0 cm": a fitting's sizes in words. */
export function fittingWords(fitting: GarmentFitting) {
  if (fitting.kind === 'drawstring') {
    return `metal eyelets ${cm(fitting.w)} cm apart, cords hanging ${cm(fitting.h ?? 0)} cm`
  }

  if (fitting.kind === 'zip') {
    return `${cm(fitting.w)} cm long, running ${fitting.across ? 'across' : 'down'}, ${fitting.teeth === 'match' ? 'teeth in the tape’s colour' : 'metal teeth'}`
  }

  return `${fitting.count ?? 0} loops across ${cm(fitting.w)} cm, ${cm(fitting.h ?? 0)} cm high${fitting.color ? '' : ', in the garment’s cloth'}`
}

/**
 * Millimetres across a panel's full width and height on the model, so a
 * size in millimetres becomes a share of the panel (`panel-scale.ts`
 * measures it). Before it's measured, a garment-sized guess.
 */
export type PanelScale = { mmX: number; mmY: number }

export function fallbackPanelScale({ aspect }: { aspect: number }): PanelScale {
  return { mmX: 520, mmY: 520 / Math.max(0.2, aspect) }
}

/** How small and large a pocket may be, or a woven label. */
export function pocketSizeLimits(pocket: Pick<GarmentPocket, 'style'>) {
  return isLabel(pocket) ? TRIM_LIMITS.labelMm : isPatch(pocket) ? TRIM_LIMITS.patchMm : TRIM_LIMITS.pocketMm
}

/** A pocket's half-size as a share of its panel. */
export function pocketHalfExtent({ pocket, scale }: { pocket: Pick<GarmentPocket, 'w' | 'h'>; scale: PanelScale }) {
  return { hx: pocket.w / 2 / scale.mmX, hy: pocket.h / 2 / scale.mmY }
}

/** A centre kept so the whole pocket (or button) stays on its panel. */
export function clampOnPanel({ x, y, hx, hy }: { x: number; y: number; hx: number; hy: number }) {
  const keep = (value: number, half: number) => (half >= 0.5 ? 0.5 : Math.min(1 - half, Math.max(half, value)))
  return { x: round4(keep(x, hx)), y: round4(keep(y, hy)) }
}

function round4(value: number) {
  return Math.round(value * 10000) / 10000
}

function clampMm(value: number, { min, max }: { min: number; max: number }) {
  return Math.round(Math.min(max, Math.max(min, value)))
}

export type TrimEdit =
  /** `look` makes it a preset's (`TRIM_PRESETS`). */
  | { type: 'addPocket'; id: string; panel: string; x: number; y: number; scale: PanelScale; look?: PocketLook }
  | { type: 'addButton'; id: string; panel: string; x: number; y: number; scale: PanelScale; size?: number; color?: `#${string}`; style?: ButtonStyle }
  | { type: 'move'; id: string; x: number; y: number; scale: PanelScale }
  /** A pocket's size and corner, or a button's size and colour. */
  /** With `x` and `y`, a resize that keeps a corner in place, as one step. */
  /** A `null` colour, flap or pleat takes it off. */
  /** A patch's `shape` (`rect` its default), words, graphic and ink; a `null` takes words, graphic or ink off. */
  | {
      type: 'pocket'
      id: string
      patch: Partial<Pick<GarmentPocket, 'w' | 'h' | 'r' | 'sewn' | 'x' | 'y'>> & {
        color?: `#${string}` | null
        flap?: PocketFlap | null
        pleat?: true | null
        shape?: PatchShape
        text?: string | null
        graphic?: string | null
        ink?: `#${string}` | null
      }
      scale: PanelScale
    }
  | { type: 'button'; id: string; patch: Partial<Pick<GarmentButton, 'size' | 'color' | 'x' | 'y'>>; scale: PanelScale }
  /** A drawstring, zip or set of belt loops in its `look` (`fittingDefaults` for the garment); left out, any garment's. */
  | { type: 'addFitting'; id: string; kind: FittingKind; panel: string; x: number; y: number; scale: PanelScale; look?: Omit<GarmentFitting, 'id' | 'kind' | 'panel' | 'x' | 'y'> }
  /** A fitting's sizes, place, count and look; a `null` colour, `across` or `teeth` takes it off. */
  | {
      type: 'fitting'
      id: string
      patch: Partial<Pick<GarmentFitting, 'w' | 'h' | 'x' | 'y' | 'count'>> & { color?: `#${string}` | null; across?: true | null; teeth?: 'match' | null }
      scale: PanelScale
    }
  | { type: 'remove'; id: string }
  /** A copy beside it (`dx`, `dy` a share of the panel), with its own id. */
  | { type: 'duplicate'; id: string; newId: string; dx: number; dy: number; scale: PanelScale }
  /**
   * A copy on the other side of the body: the same panel reversed left to
   * right (the other chest), or the opposite panel when the panel is a
   * side of its own (the other sleeve). Null `panel` keeps the panel.
   */
  | { type: 'mirror'; id: string; newId: string; panel: string | null; scale: PanelScale }
  | { type: 'collar'; collar: GarmentCollar | null }
  /** Ribbed cuffs or a ribbed hem band on, changed, or (`null`) off. */
  | { type: 'band'; band: BandKind; value: GarmentBand | null }
  /** Several edits as one (a mirrored pair moved together, a row of buttons): all land, or none. */
  | { type: 'batch'; edits: readonly TrimEdit[] }

/** A fitting kept in its ranges and on its panel, as a drag keeps a pocket. */
function fittingFits(fitting: GarmentFitting, scale: PanelScale): GarmentFitting {
  const limits = fittingLimits(fitting.kind)
  const next: GarmentFitting = { ...fitting, w: clampMm(fitting.w, limits.w) }

  if (limits.h) {
    next.h = clampMm(fitting.h ?? limits.h.min, limits.h)
  } else {
    delete next.h
  }

  if (fitting.kind === 'belt-loops') {
    next.count = Math.round(Math.min(TRIM_LIMITS.loopCount.max, Math.max(TRIM_LIMITS.loopCount.min, fitting.count ?? 4)))
  } else {
    delete next.count
  }

  if (fitting.kind !== 'zip') {
    delete next.across
    delete next.teeth
  }

  const reach = fittingReach({ fitting: next, scale })
  return { ...next, ...clampReach({ x: next.x, y: next.y, ...reach }) }
}

/** A point kept so what reaches `l`, `r`, `t`, `b` (panel shares) from it stays on the panel. */
function clampReach({ x, y, l, r, t, b }: { x: number; y: number; l: number; r: number; t: number; b: number }) {
  const keep = (value: number, low: number, high: number) => (low + high >= 1 ? low + (1 - low - high) / 2 : Math.min(1 - high, Math.max(low, value)))
  return { x: round4(keep(x, l, r)), y: round4(keep(y, b, t)) }
}

export type TrimEditResult = { ok: true; trims: GarmentTrims | undefined; id: string | null } | { ok: false; reason: string }

/**
 * One edit of the trims, whole in, whole out (render frame). Sizes are
 * clamped to their limits and centres kept on the panel, as a drag is; a
 * new trim past the cap is refused with the reason.
 */
export function editTrims({ trims, edit }: { trims: GarmentTrims | undefined; edit: TrimEdit }): TrimEditResult {
  if (edit.type === 'batch') {
    let current = trims
    let id: string | null = null

    for (const each of edit.edits) {
      const result = editTrims({ trims: current, edit: each })

      if (!result.ok) {
        return result
      }

      current = result.trims
      id = id ?? result.id
    }

    return { ok: true, trims: current, id }
  }

  const pockets = [...(trims?.pockets ?? [])]
  const buttons = [...(trims?.buttons ?? [])]
  const fittings = [...(trims?.fittings ?? [])]
  let collar = trims?.collar
  const bands: Partial<Record<BandKind, GarmentBand>> = { ...(trims?.cuffs ? { cuffs: trims.cuffs } : {}), ...(trims?.hem ? { hem: trims.hem } : {}) }
  const done = (id: string | null): TrimEditResult => ({ ok: true, trims: normalizeTrims({ pockets, buttons, fittings, ...(collar ? { collar } : {}), ...bands }), id })
  const pocketFits = (pocket: GarmentPocket, scale: PanelScale): GarmentPocket => {
    const w = clampMm(pocket.w, pocketSizeLimits(pocket))
    // A round patch is as tall as it is wide.
    const h = pocket.shape === 'circle' ? w : clampMm(pocket.h, pocketSizeLimits(pocket))
    const r = pocket.r === undefined || pocket.shape ? undefined : Math.min(clampMm(pocket.r, TRIM_LIMITS.pocketRadiusMm), Math.floor(Math.min(w, h) / 2))
    const { hx, hy } = pocketHalfExtent({ pocket: { w, h }, scale })
    const { r: _r, flap: _flap, ...rest } = pocket
    // A flap hangs no longer than its pocket, within its own range.
    const flap = pocket.flap ? { ...pocket.flap, h: Math.min(h, clampMm(pocket.flap.h, TRIM_LIMITS.flapMm)) } : undefined
    return { ...rest, w, h, ...(r ? { r } : {}), ...(flap ? { flap } : {}), ...clampOnPanel({ x: pocket.x, y: pocket.y, hx, hy }) }
  }
  const buttonFits = (button: GarmentButton, scale: PanelScale): GarmentButton => {
    const size = clampMm(button.size, buttonSizeLimits(button))
    return { ...button, size, ...clampOnPanel({ x: button.x, y: button.y, hx: size / 2 / scale.mmX, hy: size / 2 / scale.mmY }) }
  }
  const pocketAt = (id: string) => pockets.findIndex((entry) => entry.id === id)
  const buttonAt = (id: string) => buttons.findIndex((entry) => entry.id === id)
  const fittingAt = (id: string) => fittings.findIndex((entry) => entry.id === id)
  const fullPockets = () => pockets.length >= TRIM_LIMITS.pockets
  const fullButtons = () => buttons.length >= TRIM_LIMITS.buttons
  const fullFittings = () => fittings.length >= TRIM_LIMITS.fittings
  const POCKETS_FULL = `${TRIM_LIMITS.pockets} pockets is the most a garment takes.`
  const BUTTONS_FULL = `${TRIM_LIMITS.buttons} buttons is the most a garment takes.`
  const FITTINGS_FULL = `${TRIM_LIMITS.fittings} drawstrings, zips and sets of loops is the most a garment takes.`

  switch (edit.type) {
    case 'addPocket': {
      if (fullPockets()) return { ok: false, reason: POCKETS_FULL }
      pockets.push(pocketFits({ id: edit.id, panel: edit.panel, x: edit.x, y: edit.y, ...DEFAULT_POCKET_MM, sewn: [...DEFAULT_SEWN], ...structuredClone(edit.look ?? {}) } as GarmentPocket, edit.scale))
      return done(edit.id)
    }
    case 'addButton': {
      if (fullButtons()) return { ok: false, reason: BUTTONS_FULL }
      const look = edit.style === 'rivet' ? DEFAULT_RIVET : edit.style === 'snap' ? DEFAULT_SNAP : DEFAULT_BUTTON
      buttons.push(buttonFits({ id: edit.id, panel: edit.panel, x: edit.x, y: edit.y, size: edit.size ?? look.size, color: edit.color ?? look.color, ...(edit.style ? { style: edit.style } : {}) }, edit.scale))
      return done(edit.id)
    }
    case 'addFitting': {
      if (fullFittings()) return { ok: false, reason: FITTINGS_FULL }
      fittings.push(fittingFits({ id: edit.id, kind: edit.kind, panel: edit.panel, x: edit.x, y: edit.y, ...structuredClone(edit.look ?? fittingDefaults({ kind: edit.kind, garmentId: '' })) }, edit.scale))
      return done(edit.id)
    }
    case 'fitting': {
      const f = fittingAt(edit.id)

      if (f < 0) return { ok: false, reason: 'That trim has gone.' }

      const { color, across, teeth, ...plain } = edit.patch
      const next: GarmentFitting = { ...fittings[f]!, ...plain }

      if (color === null) {
        if (next.kind === 'drawstring') return { ok: false, reason: 'A cord needs a colour.' }
        delete next.color
      } else if (color !== undefined) {
        if (!COLOR_PATTERN.test(color)) return { ok: false, reason: 'Pick a colour as #rrggbb.' }
        next.color = color
      }

      if ((across !== undefined || teeth !== undefined) && next.kind !== 'zip') {
        return { ok: false, reason: 'Only a zip runs across or has teeth.' }
      }

      if (across === null) delete next.across
      else if (across) next.across = true

      if (teeth === null) delete next.teeth
      else if (teeth) next.teeth = 'match'

      if (plain.count !== undefined && next.kind !== 'belt-loops') {
        return { ok: false, reason: 'Only belt loops come in a set.' }
      }

      fittings[f] = fittingFits(next, edit.scale)
      return done(edit.id)
    }
    case 'move': {
      const p = pocketAt(edit.id)
      const b = buttonAt(edit.id)
      const f = fittingAt(edit.id)

      if (p >= 0) {
        pockets[p] = pocketFits({ ...pockets[p]!, x: edit.x, y: edit.y }, edit.scale)
      } else if (b >= 0) {
        buttons[b] = buttonFits({ ...buttons[b]!, x: edit.x, y: edit.y }, edit.scale)
      } else if (f >= 0) {
        fittings[f] = fittingFits({ ...fittings[f]!, x: edit.x, y: edit.y }, edit.scale)
      } else {
        return { ok: false, reason: 'That trim has gone.' }
      }

      return done(edit.id)
    }
    case 'pocket': {
      const p = pocketAt(edit.id)

      if (p < 0) return { ok: false, reason: 'That pocket has gone.' }

      const sewn = edit.patch.sewn
      const patchy = isPatch(pockets[p]!)
      const label = sewnAllRound(pockets[p]!)

      if (sewn && label) {
        return { ok: false, reason: patchy ? 'A patch is sewn on all round.' : 'A woven label is sewn on all round.' }
      }

      if (sewn && (sewn.length < 2 || sewn.length > 3)) {
        return { ok: false, reason: sewn.length < 2 ? 'A pocket is sewn on at least two edges.' : 'Leave one edge open, or it isn’t a pocket.' }
      }

      const { color, flap, pleat, shape, text, graphic, ink, ...plain } = edit.patch
      const next: GarmentPocket = { ...pockets[p]!, ...plain, ...(sewn ? { sewn: POCKET_EDGES.filter((edge) => sewn.includes(edge)) } : {}) }

      if (edit.patch.r === 0) {
        delete next.r
      }

      if ((shape !== undefined || text !== undefined || graphic !== undefined || ink !== undefined) && !patchy) {
        return { ok: false, reason: 'Only a patch has a shape, words or a graphic.' }
      }

      if (shape === 'rect') delete next.shape
      else if (shape !== undefined) {
        if (!PATCH_SHAPES.includes(shape)) return { ok: false, reason: 'A patch is a rectangle, a circle or a shield.' }
        next.shape = shape
        delete next.r
        // A rectangle turned round keeps its width as its diameter.
        if (shape === 'circle') next.h = next.w
      }

      if (text === null) delete next.text
      else if (text !== undefined) {
        if (!patchTextOk(text)) return { ok: false, reason: `A patch takes 1 to ${TRIM_LIMITS.patchText} characters.` }
        next.text = text
        delete next.graphic
      }

      if (graphic === null) delete next.graphic
      else if (graphic !== undefined) {
        if (!GRAPHIC_IDS.includes(graphic)) return { ok: false, reason: 'That graphic isn’t in the library.' }
        next.graphic = graphic
        delete next.text
      }

      if (ink === null) delete next.ink
      else if (ink !== undefined) {
        if (!COLOR_PATTERN.test(ink)) return { ok: false, reason: 'Pick a colour as #rrggbb.' }
        next.ink = ink
      }

      if (color === null) delete next.color
      else if (color !== undefined) {
        if (!COLOR_PATTERN.test(color)) return { ok: false, reason: 'Pick a colour as #rrggbb.' }
        next.color = color
      }

      if (flap === null) delete next.flap
      else if (flap !== undefined) {
        if (label) return { ok: false, reason: patchy ? 'A patch has no flap.' : 'A label has no flap.' }
        next.flap = flap
      }

      if (pleat === null) delete next.pleat
      else if (pleat !== undefined) {
        if (label) return { ok: false, reason: patchy ? 'A patch has no pleat.' : 'A label has no pleat.' }
        next.pleat = true
      }

      // A flap covers the mouth: the top stays open under it.
      if (next.flap && next.sewn.includes('top')) {
        return { ok: false, reason: 'A flap needs the pocket open at the top.' }
      }

      pockets[p] = pocketFits(next, edit.scale)
      return done(edit.id)
    }
    case 'button': {
      const b = buttonAt(edit.id)

      if (b < 0) return { ok: false, reason: 'That button has gone.' }

      if (edit.patch.color !== undefined && !COLOR_PATTERN.test(edit.patch.color)) {
        return { ok: false, reason: 'Pick a colour as #rrggbb.' }
      }

      buttons[b] = buttonFits({ ...buttons[b]!, ...edit.patch }, edit.scale)
      return done(edit.id)
    }
    case 'remove': {
      const p = pocketAt(edit.id)
      const b = buttonAt(edit.id)

      const f = fittingAt(edit.id)

      if (p >= 0) pockets.splice(p, 1)
      else if (b >= 0) buttons.splice(b, 1)
      else if (f >= 0) fittings.splice(f, 1)
      else if (edit.id === 'collar') collar = undefined
      else if ((edit.id === 'cuffs' || edit.id === 'hem') && bands[edit.id]) delete bands[edit.id]
      else return { ok: false, reason: 'That trim has gone.' }

      return done(null)
    }
    case 'duplicate':
    case 'mirror': {
      const p = pocketAt(edit.id)
      const b = buttonAt(edit.id)
      const place = (entry: { panel: string; x: number; y: number }) =>
        edit.type === 'duplicate'
          ? { panel: entry.panel, x: entry.x + edit.dx, y: entry.y + edit.dy }
          : { panel: edit.panel ?? entry.panel, x: flipX(entry.x), y: entry.y }

      if (p >= 0) {
        if (fullPockets()) return { ok: false, reason: POCKETS_FULL }
        const from = pockets[p]!
        const sewn = edit.type === 'mirror' ? mirrorSewn(from.sewn) : [...from.sewn]
        pockets.splice(p + 1, 0, pocketFits({ ...from, id: edit.newId, sewn, ...place(from) }, edit.scale))
      } else if (b >= 0) {
        if (fullButtons()) return { ok: false, reason: BUTTONS_FULL }
        const from = buttons[b]!
        buttons.splice(b + 1, 0, buttonFits({ ...from, id: edit.newId, ...place(from) }, edit.scale))
      } else if (fittingAt(edit.id) >= 0) {
        if (fullFittings()) return { ok: false, reason: FITTINGS_FULL }
        const f = fittingAt(edit.id)
        const from = fittings[f]!
        fittings.splice(f + 1, 0, fittingFits({ ...from, id: edit.newId, ...place(from) }, edit.scale))
      } else {
        return { ok: false, reason: 'Pick a pocket, a button or a fitting first.' }
      }

      return done(edit.newId)
    }
    case 'collar': {
      if (edit.collar) {
        const height = clampMm(edit.collar.height, TRIM_LIMITS.collarMm)
        collar = { style: edit.collar.style, height, ...(edit.collar.color ? { color: edit.collar.color } : {}) }
      } else {
        collar = undefined
      }

      return done(edit.collar ? 'collar' : null)
    }
    case 'band': {
      if (edit.value) {
        if (edit.value.color !== undefined && !COLOR_PATTERN.test(edit.value.color)) return { ok: false, reason: 'Pick a colour as #rrggbb.' }
        bands[edit.band] = { height: clampMm(edit.value.height, TRIM_LIMITS.bandMm), ...(edit.value.color ? { color: edit.value.color } : {}) }
      } else {
        delete bands[edit.band]
      }

      return done(edit.value ? edit.band : null)
    }
  }
}

/** A fresh id for a new trim, unused in `trims`. */
export function newTrimId({ trims, kind }: { trims: GarmentTrims | undefined; kind: TrimKind }) {
  const taken = new Set(placedTrims(trims).map((entry) => entry.id))
  let n = 1

  while (taken.has(`${kind}-${n}`)) {
    n += 1
  }

  return `${kind}-${n}`
}

/** A trim's corners, in the order the resize handles use: top-left, top-right, bottom-right, bottom-left. */
export const TRIM_CORNERS = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
] as const

/** A pocket's or button's half-size as a share of its panel (a button's square round its disc). */
export function trimHalfExtent({ entry, scale }: { entry: GarmentPocket | GarmentButton; scale: PanelScale }) {
  return 'w' in entry ? pocketHalfExtent({ pocket: entry, scale }) : { hx: entry.size / 2 / scale.mmX, hy: entry.size / 2 / scale.mmY }
}

/** How far a trim reaches from its `x`, `y` each way, as shares of its panel (a fitting's needn't be even). */
export function trimReach({ entry, scale }: { entry: PlacedTrim; scale: PanelScale }) {
  if (isFitting(entry)) {
    return fittingReach({ fitting: entry, scale })
  }

  const { hx, hy } = trimHalfExtent({ entry, scale })
  return { l: hx, r: hx, t: hy, b: hy }
}

/** A trim's box on its panel: its left, right, top and bottom as panel shares. */
export function trimBox({ entry, scale }: { entry: PlacedTrim; scale: PanelScale }) {
  const reach = trimReach({ entry, scale })
  return { left: entry.x - reach.l, right: entry.x + reach.r, top: entry.y + reach.t, bottom: entry.y - reach.b }
}

/** A trim's four corners as panel points (`TRIM_CORNERS` order). */
export function trimCornerPoints({ entry, scale }: { entry: PlacedTrim; scale: PanelScale }) {
  const box = trimBox({ entry, scale })
  return TRIM_CORNERS.map(([sx, sy]) => ({ x: sx < 0 ? box.left : box.right, y: sy > 0 ? box.top : box.bottom })) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }]
}

/**
 * A fitting scaled by `ratio`, its sizes kept in range together (a zip by
 * its length alone), about a fixed point of its box (`corner`, a
 * `TRIM_CORNERS` index, is the one that moves), or about its own `x`, `y`
 * without one: the Smaller and Larger buttons.
 */
export function scaleFitting({ fitting, ratio, scale, corner }: { fitting: GarmentFitting; ratio: number; scale: PanelScale; corner?: number }): TrimEdit {
  const limits = fittingLimits(fitting.kind)
  const h = fitting.h ?? 0
  const low = Math.max(limits.w.min / fitting.w, limits.h && h ? limits.h.min / h : 0)
  const high = Math.min(limits.w.max / fitting.w, limits.h && h ? limits.h.max / h : Infinity)
  const k = Math.min(high, Math.max(low, Number.isFinite(ratio) ? ratio : 1))
  const sized = { ...fitting, w: Math.round(fitting.w * k), ...(limits.h ? { h: Math.round(h * k) } : {}) }

  if (corner === undefined) {
    return { type: 'fitting', id: fitting.id, patch: { w: sized.w, ...(limits.h ? { h: sized.h } : {}) }, scale }
  }

  const [sx, sy] = TRIM_CORNERS[corner] ?? TRIM_CORNERS[2]
  const before = fittingReach({ fitting, scale })
  const after = fittingReach({ fitting: sized, scale })
  // The opposite corner stays where it was.
  const anchorX = sx > 0 ? fitting.x - before.l : fitting.x + before.r
  const anchorY = sy > 0 ? fitting.y - before.b : fitting.y + before.t
  const x = sx > 0 ? anchorX + after.l : anchorX - after.r
  const y = sy > 0 ? anchorY + after.b : anchorY - after.t
  return { type: 'fitting', id: fitting.id, patch: { w: sized.w, ...(limits.h ? { h: sized.h } : {}), x, y }, scale }
}

/**
 * How far a corner drag has gone: the pointer's distance from the fixed
 * point now over its distance at the press. Any units, as long as both
 * are the same: millimetres on a flat side, pixels on the 3D garment.
 */
export function cornerRatio({ anchor, from, to }: { anchor: { x: number; y: number }; from: { x: number; y: number }; to: { x: number; y: number } }) {
  return Math.hypot(to.x - anchor.x, to.y - anchor.y) / Math.max(1e-6, Math.hypot(from.x - anchor.x, from.y - anchor.y))
}

/**
 * A pocket or button resized from one corner while the opposite corner
 * stays put, on a flat side and on the 3D garment alike. Proportions hold
 * (`ratio`), clamped so neither side leaves its range; with `ratioY` the
 * width and height follow separately (Shift on a flat side). One edit, so
 * the drag is one undo step.
 */
export function resizeTrimFromCorner({
  entry,
  corner,
  ratio,
  ratioY,
  scale,
}: {
  entry: PlacedTrim
  /** Index into `TRIM_CORNERS`: the corner being dragged. */
  corner: number
  ratio: number
  ratioY?: number
  scale: PanelScale
}): TrimEdit {
  if (isFitting(entry)) {
    return scaleFitting({ fitting: entry, ratio, scale, corner })
  }

  const [sx, sy] = TRIM_CORNERS[corner] ?? TRIM_CORNERS[2]
  const before = trimHalfExtent({ entry, scale })
  const anchor = { x: entry.x - sx * before.hx, y: entry.y - sy * before.hy }
  const k = Number.isFinite(ratio) ? Math.max(0, ratio) : 1

  if ('w' in entry) {
    const { min, max } = pocketSizeLimits(entry)
    const fit = (value: number, side: number) => Math.min(max / side, Math.max(min / side, value))
    const kx = ratioY === undefined ? Math.min(max / Math.max(entry.w, entry.h), Math.max(min / Math.min(entry.w, entry.h), k)) : fit(k, entry.w)
    const ky = ratioY === undefined ? kx : fit(Number.isFinite(ratioY) ? ratioY : 1, entry.h)
    const w = Math.round(entry.w * kx)
    const h = Math.round(entry.h * ky)
    const after = pocketHalfExtent({ pocket: { w, h }, scale })
    return { type: 'pocket', id: entry.id, patch: { w, h, x: anchor.x + sx * after.hx, y: anchor.y + sy * after.hy }, scale }
  }

  const sizes = buttonSizeLimits(entry)
  const size = Math.round(Math.min(sizes.max, Math.max(sizes.min, entry.size * k)))
  return { type: 'button', id: entry.id, patch: { size, x: anchor.x + sx * (size / 2 / scale.mmX), y: anchor.y + sy * (size / 2 / scale.mmY) }, scale }
}

/**
 * Adding a pocket waiting to be placed: a plain one, or a preset's
 * (`TRIM_PRESETS`) when one was picked. Every placer (a side, the
 * garment, the keyboard) adds through this, so they agree.
 */
export function placePocketEdit({ id, panel, x, y, scale, preset }: { id: string; panel: string; x: number; y: number; scale: PanelScale; preset?: TrimPresetId | null }): TrimEdit {
  return { type: 'addPocket', id, panel, x, y, scale, ...(preset ? { look: TRIM_PRESETS[preset].look as PocketLook } : {}) }
}

/** What a preset is called once placed, for the announcer: "Cargo pocket added on Front." */
export function placedName({ kind, preset }: { kind: TrimKind; preset?: TrimPresetId | null }) {
  const names: Record<'pocket' | 'button' | 'patch' | ButtonStyle, string> = { pocket: 'Pocket', button: 'Button', patch: 'Patch', rivet: 'Rivet', snap: 'Snap' }
  return preset ? TRIM_PRESETS[preset].label : isFittingKind(kind) ? FITTING_NAMES[kind] : names[kind]
}

/** A trim waiting to be placed, as a prompt names it: "Tap where the set of belt loops goes". */
export function placingNoun(kind: TrimKind) {
  return kind === 'belt-loops' ? 'set of belt loops' : kind
}

/**
 * Adding any trim waiting to be placed, at a panel point: every placer (a
 * side, the garment, the keyboard) adds through this, so they agree.
 * `garmentId` picks a fitting's look for the garment (`fittingDefaults`).
 */
export function placeTrimEdit({ kind, id, panel, x, y, scale, preset, garmentId }: { kind: TrimKind; id: string; panel: string; x: number; y: number; scale: PanelScale; preset?: TrimPresetId | null; garmentId: string }): TrimEdit {
  if (kind === 'pocket') {
    return placePocketEdit({ id, panel, x, y, scale, preset })
  }

  if (kind === 'button') {
    return { type: 'addButton', id, panel, x, y, scale }
  }

  if (kind === 'patch') {
    return { type: 'addPocket', id, panel, x, y, scale, look: structuredClone(PATCH_LOOK) as PocketLook }
  }

  if (kind === 'rivet' || kind === 'snap') {
    return { type: 'addButton', id, panel, x, y, scale, style: kind }
  }

  return { type: 'addFitting', id, kind, panel, x, y, scale, look: fittingDefaults({ kind, garmentId }) }
}

/**
 * The top of the cloth down a panel's line at `x` (a hoodie's neckline, a
 * trouser's waist): the highest panel point on the cloth, scanning down
 * from the top in steps of 0.005 and then halving the last step six times
 * (to well under a millimetre on any garment). Null when the line has no
 * cloth. `onCloth` must be the cloth itself, not a hit that snaps onto a
 * nearby edge (`SurfaceMap.covers`): a snapping one reads a free edge as
 * far above it as it snaps.
 */
export function topOfCloth({ onCloth, panel, x }: { onCloth: (panel: string, x: number, y: number) => boolean; panel: string; x: number }) {
  for (let y = 0.995; y > 0; y -= 0.005) {
    if (onCloth(panel, x, y)) {
      let on = y
      let off = Math.min(1, y + 0.005)

      for (let step = 0; step < 6; step += 1) {
        const mid = (on + off) / 2
        if (onCloth(panel, x, mid)) on = mid
        else off = mid
      }

      return Math.round(on * 10000) / 10000
    }
  }

  return null
}

/**
 * Where a drawstring or a set of belt loops goes on a panel: centred at
 * the top of the cloth (the waist, a hoodie's neckline), its eyelets or
 * loops just below the edge. Null for a zip, or when the panel has no top
 * to find; it then goes where it was put.
 */
export function fittingSpot({
  kind,
  garmentId,
  panel,
  centreX,
  scale,
  onCloth,
}: {
  kind: TrimKind
  garmentId: string
  panel: string
  /** The body's centre line across the panel. */
  centreX: number
  scale: PanelScale
  onCloth: ((panel: string, x: number, y: number) => boolean) | null
}) {
  if (kind !== 'drawstring' && kind !== 'belt-loops') {
    return null
  }

  const look = fittingDefaults({ kind, garmentId })
  // Belt loops are sewn along the waist: their tops go under its lowest
  // point across the set, so none starts above the edge (a waist that
  // dips at the fly or the sides). A drawstring's eyelets, by the middle.
  const across = kind === 'belt-loops' ? beltLoopOffsets(look).map((offset) => centreX + offset / scale.mmX) : [centreX]
  // Before the model is measured, a guess at a waist or neckline.
  const middle = onCloth ? topOfCloth({ onCloth, panel, x: centreX }) : 0.97

  if (middle === null) {
    return null
  }

  // A loop past the cloth's side (a narrow garment) is left out of the waist line.
  const tops = onCloth ? across.flatMap((x) => topOfCloth({ onCloth, panel, x }) ?? []) : []
  const top = Math.min(middle, ...tops)
  // Eyelets sit in the band 25 mm down (a hood's casing, a waistband); loops' tops 8 mm under the waist edge.
  const down = kind === 'drawstring' ? (garmentId === 'hoodie' ? 30 : 22) : 8 + (look.h ?? 0) / 2
  return { x: centreX, y: Math.max(0.05, top - down / scale.mmY) }
}
