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
} as const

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
  /** `label`: a small woven label, sewn all round, not a pocket. Left out for a pocket. */
  style?: 'label'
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
  color: `#${string}`
}

export type GarmentCollar = {
  style: CollarStyle
  /** Millimetres: how tall a rib stands, how deep a shirt or polo collar falls. */
  height: number
  /** Left out: the garment's own colour. */
  color?: `#${string}`
}

/** Each list is left out when empty, and the block when it has nothing. */
export type GarmentTrims = {
  pockets?: GarmentPocket[]
  buttons?: GarmentButton[]
  collar?: GarmentCollar
}

export type TrimKind = 'pocket' | 'button'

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
export type PocketLook = Partial<Pick<GarmentPocket, 'w' | 'h' | 'r' | 'sewn' | 'color' | 'flap' | 'pleat' | 'style'>>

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

  const trims = fields(value, path, [], ['pockets', 'buttons', 'collar'])

  if (!trims) {
    return
  }

  if (Object.keys(trims).length === 0) {
    report(path, 'no trims; leave it out')
  }

  if ('pockets' in trims) {
    list(trims.pockets, `${path}.pockets`, TRIM_LIMITS.pockets)?.forEach((entry, index) => {
      const at = `${path}.pockets[${index}]`
      const pocket = fields(entry, at, ['id', 'panel', 'x', 'y', 'w', 'h', 'sewn'], ['r', 'color', 'flap', 'pleat', 'style'])

      if (!pocket) {
        return
      }

      placed(pocket, at)
      const range = pocket.style === 'label' ? TRIM_LIMITS.labelMm : TRIM_LIMITS.pocketMm
      const sized = number(pocket.w, `${at}.w`, range.min, range.max) && number(pocket.h, `${at}.h`, range.min, range.max)

      if ('r' in pocket && number(pocket.r, `${at}.r`, TRIM_LIMITS.pocketRadiusMm.min, TRIM_LIMITS.pocketRadiusMm.max) && sized) {
        if ((pocket.r as number) * 2 > Math.min(pocket.w as number, pocket.h as number)) {
          report(`${at}.r`, 'more than half the pocket')
        }
      }

      const sewn = pocket.sewn
      const label = pocket.style === 'label'

      if ('style' in pocket && pocket.style !== 'label') {
        report(`${at}.style`, 'expected label, or leave it out for a pocket')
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
          report(`${at}.sewn`, `expected every edge, in the order ${POCKET_EDGES.join(', ')}: a label is sewn all round`)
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
      const button = fields(entry, at, ['id', 'panel', 'x', 'y', 'size', 'color'])

      if (!button) {
        return
      }

      placed(button, at)
      number(button.size, `${at}.size`, TRIM_LIMITS.buttonMm.min, TRIM_LIMITS.buttonMm.max)

      if (typeof button.color !== 'string' || !COLOR_PATTERN.test(button.color)) {
        report(`${at}.color`, 'expected #rrggbb')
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
}

/** The block as stored: empty lists and an empty block left out. */
export function normalizeTrims(trims: GarmentTrims | null | undefined): GarmentTrims | undefined {
  if (!trims) {
    return undefined
  }

  const out: GarmentTrims = {}

  if (trims.pockets?.length) out.pockets = trims.pockets
  if (trims.buttons?.length) out.buttons = trims.buttons
  if (trims.collar) out.collar = trims.collar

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
    ...(trims.collar ? { collar: { ...trims.collar } } : {}),
  }
}

/** "Pocket 2", "Button 5": a trim as the studio names it, by its place in its list. */
export function trimName({ trims, id }: { trims: GarmentTrims | undefined; id: string }) {
  const pocket = trims?.pockets?.find((entry) => entry.id === id)

  if (pocket) {
    // Labels and pockets are counted apart: "Label 1" beside "Pocket 2".
    const same = (trims?.pockets ?? []).filter((entry) => isLabel(entry) === isLabel(pocket))
    return `${isLabel(pocket) ? 'Label' : 'Pocket'} ${same.indexOf(pocket) + 1}`
  }

  const button = trims?.buttons?.findIndex((entry) => entry.id === id) ?? -1
  return button >= 0 ? `Button ${button + 1}` : id === 'collar' && trims?.collar ? collarName(trims.collar.style) : 'A trim'
}

export function collarName(style: CollarStyle) {
  return `${style[0]!.toUpperCase()}${style.slice(1)} collar`
}

export function trimKindOf({ trims, id }: { trims: GarmentTrims | undefined; id: string }): TrimKind | 'collar' | null {
  if (trims?.pockets?.some((entry) => entry.id === id)) return 'pocket'
  if (trims?.buttons?.some((entry) => entry.id === id)) return 'button'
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

  if (pocket) {
    const extras = [pocket.flap ? `a ${cm(pocket.flap.h)} cm flap${pocket.flap.button ? ' and button' : ''}` : '', pocket.pleat ? 'a box pleat' : ''].filter(Boolean)
    return `${trimName({ trims, id })} on ${panelLabel(pocket.panel)}, ${cm(pocket.w)} by ${cm(pocket.h)} cm, sewn on the ${sewnEdgesWords(pocket.sewn)}${extras.length ? `, with ${extras.join(' and ')}` : ''}`
  }

  const button = trims?.buttons?.find((entry) => entry.id === id)

  if (button) {
    return `${trimName({ trims, id })} on ${panelLabel(button.panel)}, ${cm(button.size)} cm across`
  }

  return trims?.collar && id === 'collar' ? `${collarName(trims.collar.style)}, ${cm(trims.collar.height)} cm` : ''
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
  return isLabel(pocket) ? TRIM_LIMITS.labelMm : TRIM_LIMITS.pocketMm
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
  | { type: 'addButton'; id: string; panel: string; x: number; y: number; scale: PanelScale; size?: number; color?: `#${string}` }
  | { type: 'move'; id: string; x: number; y: number; scale: PanelScale }
  /** A pocket's size and corner, or a button's size and colour. */
  /** With `x` and `y`, a resize that keeps a corner in place, as one step. */
  /** A `null` colour, flap or pleat takes it off. */
  | { type: 'pocket'; id: string; patch: Partial<Pick<GarmentPocket, 'w' | 'h' | 'r' | 'sewn' | 'x' | 'y'>> & { color?: `#${string}` | null; flap?: PocketFlap | null; pleat?: true | null }; scale: PanelScale }
  | { type: 'button'; id: string; patch: Partial<Pick<GarmentButton, 'size' | 'color' | 'x' | 'y'>>; scale: PanelScale }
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

export type TrimEditResult = { ok: true; trims: GarmentTrims | undefined; id: string | null } | { ok: false; reason: string }

/**
 * One edit of the trims, whole in, whole out (render frame). Sizes are
 * clamped to their limits and centres kept on the panel, as a drag is; a
 * new trim past the cap is refused with the reason.
 */
export function editTrims({ trims, edit }: { trims: GarmentTrims | undefined; edit: TrimEdit }): TrimEditResult {
  const pockets = [...(trims?.pockets ?? [])]
  const buttons = [...(trims?.buttons ?? [])]
  let collar = trims?.collar
  const done = (id: string | null): TrimEditResult => ({ ok: true, trims: normalizeTrims({ pockets, buttons, ...(collar ? { collar } : {}) }), id })
  const pocketFits = (pocket: GarmentPocket, scale: PanelScale): GarmentPocket => {
    const w = clampMm(pocket.w, pocketSizeLimits(pocket))
    const h = clampMm(pocket.h, pocketSizeLimits(pocket))
    const r = pocket.r === undefined ? undefined : Math.min(clampMm(pocket.r, TRIM_LIMITS.pocketRadiusMm), Math.floor(Math.min(w, h) / 2))
    const { hx, hy } = pocketHalfExtent({ pocket: { w, h }, scale })
    const { r: _r, flap: _flap, ...rest } = pocket
    // A flap hangs no longer than its pocket, within its own range.
    const flap = pocket.flap ? { ...pocket.flap, h: Math.min(h, clampMm(pocket.flap.h, TRIM_LIMITS.flapMm)) } : undefined
    return { ...rest, w, h, ...(r ? { r } : {}), ...(flap ? { flap } : {}), ...clampOnPanel({ x: pocket.x, y: pocket.y, hx, hy }) }
  }
  const buttonFits = (button: GarmentButton, scale: PanelScale): GarmentButton => {
    const size = clampMm(button.size, TRIM_LIMITS.buttonMm)
    return { ...button, size, ...clampOnPanel({ x: button.x, y: button.y, hx: size / 2 / scale.mmX, hy: size / 2 / scale.mmY }) }
  }
  const pocketAt = (id: string) => pockets.findIndex((entry) => entry.id === id)
  const buttonAt = (id: string) => buttons.findIndex((entry) => entry.id === id)
  const fullPockets = () => pockets.length >= TRIM_LIMITS.pockets
  const fullButtons = () => buttons.length >= TRIM_LIMITS.buttons
  const POCKETS_FULL = `${TRIM_LIMITS.pockets} pockets is the most a garment takes.`
  const BUTTONS_FULL = `${TRIM_LIMITS.buttons} buttons is the most a garment takes.`

  switch (edit.type) {
    case 'addPocket': {
      if (fullPockets()) return { ok: false, reason: POCKETS_FULL }
      pockets.push(pocketFits({ id: edit.id, panel: edit.panel, x: edit.x, y: edit.y, ...DEFAULT_POCKET_MM, sewn: [...DEFAULT_SEWN], ...structuredClone(edit.look ?? {}) } as GarmentPocket, edit.scale))
      return done(edit.id)
    }
    case 'addButton': {
      if (fullButtons()) return { ok: false, reason: BUTTONS_FULL }
      buttons.push(buttonFits({ id: edit.id, panel: edit.panel, x: edit.x, y: edit.y, size: edit.size ?? DEFAULT_BUTTON.size, color: edit.color ?? DEFAULT_BUTTON.color }, edit.scale))
      return done(edit.id)
    }
    case 'move': {
      const p = pocketAt(edit.id)
      const b = buttonAt(edit.id)

      if (p >= 0) {
        pockets[p] = pocketFits({ ...pockets[p]!, x: edit.x, y: edit.y }, edit.scale)
      } else if (b >= 0) {
        buttons[b] = buttonFits({ ...buttons[b]!, x: edit.x, y: edit.y }, edit.scale)
      } else {
        return { ok: false, reason: 'That trim has gone.' }
      }

      return done(edit.id)
    }
    case 'pocket': {
      const p = pocketAt(edit.id)

      if (p < 0) return { ok: false, reason: 'That pocket has gone.' }

      const sewn = edit.patch.sewn
      const label = isLabel(pockets[p]!)

      if (sewn && label) {
        return { ok: false, reason: 'A woven label is sewn on all round.' }
      }

      if (sewn && (sewn.length < 2 || sewn.length > 3)) {
        return { ok: false, reason: sewn.length < 2 ? 'A pocket is sewn on at least two edges.' : 'Leave one edge open, or it isn’t a pocket.' }
      }

      const { color, flap, pleat, ...plain } = edit.patch
      const next: GarmentPocket = { ...pockets[p]!, ...plain, ...(sewn ? { sewn: POCKET_EDGES.filter((edge) => sewn.includes(edge)) } : {}) }

      if (edit.patch.r === 0) {
        delete next.r
      }

      if (color === null) delete next.color
      else if (color !== undefined) {
        if (!COLOR_PATTERN.test(color)) return { ok: false, reason: 'Pick a colour as #rrggbb.' }
        next.color = color
      }

      if (flap === null) delete next.flap
      else if (flap !== undefined) {
        if (label) return { ok: false, reason: 'A label has no flap.' }
        next.flap = flap
      }

      if (pleat === null) delete next.pleat
      else if (pleat !== undefined) {
        if (label) return { ok: false, reason: 'A label has no pleat.' }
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

      if (p >= 0) pockets.splice(p, 1)
      else if (b >= 0) buttons.splice(b, 1)
      else if (edit.id === 'collar') collar = undefined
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
      } else {
        return { ok: false, reason: 'Pick a pocket or a button first.' }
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
  }
}

/** A fresh id for a new pocket or button, unused in `trims`. */
export function newTrimId({ trims, kind }: { trims: GarmentTrims | undefined; kind: TrimKind }) {
  const taken = new Set([...(trims?.pockets ?? []), ...(trims?.buttons ?? [])].map((entry) => entry.id))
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

/** A trim's four corners as panel points (`TRIM_CORNERS` order). */
export function trimCornerPoints({ entry, scale }: { entry: GarmentPocket | GarmentButton; scale: PanelScale }) {
  const { hx, hy } = trimHalfExtent({ entry, scale })
  return TRIM_CORNERS.map(([sx, sy]) => ({ x: entry.x + sx * hx, y: entry.y + sy * hy })) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }]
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
  entry: GarmentPocket | GarmentButton
  /** Index into `TRIM_CORNERS`: the corner being dragged. */
  corner: number
  ratio: number
  ratioY?: number
  scale: PanelScale
}): TrimEdit {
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

  const size = Math.round(Math.min(TRIM_LIMITS.buttonMm.max, Math.max(TRIM_LIMITS.buttonMm.min, entry.size * k)))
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
  return preset ? TRIM_PRESETS[preset].label : kind === 'pocket' ? 'Pocket' : 'Button'
}
