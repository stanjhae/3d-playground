import { chestLineY } from '../../lib/panel-snap'
import { panelGuides } from '../../lib/panel-guides'
import {
  type GarmentPocket,
  type GarmentTrims,
  type PanelScale,
  type PlacedTrim,
  type TrimEdit,
  TRIM_LIMITS,
  editTrims,
  isFitting,
  isPocket,
  newTrimId,
  placedTrims,
} from '../../lib/trims/garment-trims'

/**
 * Placement help for pockets and buttons dragged on the garment (client
 * review, 19 Dec): they pull to the places a pattern-maker puts them, a
 * mirrored pair of pockets moves as one, and a row of buttons is spaced
 * evenly down the placket. Panel units throughout: x from the left, y from
 * the hem up, both 0 to 1.
 */

/** Where a chest pocket's middle sits either side of the centre front, as a share of the panel's width. */
export const CHEST_POCKET_OFFSET = 0.2
/** A hip pocket's, a little wider. */
export const HIP_POCKET_OFFSET = 0.24
/** The hip line, up from the hem, where a front has no measured one. */
export const HIP_LINE_Y = 0.2
/** The chest line where the template has none measured. */
const CHEST_FALLBACK_Y = 0.68
/** How near, in millimetres on the garment, a trim's middle must come before it snaps. */
export const ANCHOR_SNAP_MM = 12

export type TrimAnchor = { name: string; x?: number; y?: number }

/** The front's lines: chest, hip and the placket (centre front); the back has its centre line only. */
export function trimAnchors({ panel, entry }: { panel: string; entry: Pick<PlacedTrim, 'id'> & Partial<PlacedTrim> }): TrimAnchor[] {
  if (panel !== 'front' && panel !== 'back') {
    return []
  }

  const centre: TrimAnchor = { name: panel === 'front' ? 'Front placket' : 'Centre back', x: 0.5 }

  if (panel === 'back') {
    return [centre]
  }

  const chest = chestLineY({ panel }) ?? CHEST_FALLBACK_Y
  const pocket = isPocket(entry as PlacedTrim)

  if (pocket) {
    // A pocket pulls to its four usual spots, each a point, and to the chest and hip lines.
    return [
      { name: 'Left chest', x: 0.5 - CHEST_POCKET_OFFSET, y: chest },
      { name: 'Right chest', x: 0.5 + CHEST_POCKET_OFFSET, y: chest },
      { name: 'Left hip', x: 0.5 - HIP_POCKET_OFFSET, y: HIP_LINE_Y },
      { name: 'Right hip', x: 0.5 + HIP_POCKET_OFFSET, y: HIP_LINE_Y },
      { name: 'Chest', y: chest },
      { name: 'Hip', y: HIP_LINE_Y },
      centre,
    ]
  }

  // A button or a fitting: the placket, and the chest and hip lines across it.
  return [centre, { name: 'Chest', y: chest }, { name: 'Hip', y: HIP_LINE_Y }]
}

export type AnchorSnap = { x: number; y: number; anchors: TrimAnchor[] }

/**
 * A trim's middle pulled to the nearest anchor within `withinMm`. A point
 * (both x and y) takes both; otherwise each axis pulls to its own nearest
 * line. `anchors` are the ones it holds, for the guides.
 */
export function snapTrim({ x, y, anchors, scale, withinMm = ANCHOR_SNAP_MM }: { x: number; y: number; anchors: readonly TrimAnchor[]; scale: PanelScale; withinMm?: number }): AnchorSnap {
  const wx = withinMm / Math.max(1, scale.mmX)
  const wy = withinMm / Math.max(1, scale.mmY)
  const points = anchors.filter((anchor) => anchor.x !== undefined && anchor.y !== undefined)
  const point = points
    .map((anchor) => ({ anchor, d: Math.hypot((anchor.x! - x) / wx, (anchor.y! - y) / wy) }))
    .filter((each) => each.d <= 1)
    .sort((a, b) => a.d - b.d)[0]

  if (point) {
    return { x: point.anchor.x!, y: point.anchor.y!, anchors: [point.anchor] }
  }

  const nearest = (axis: 'x' | 'y', value: number, within: number) =>
    anchors
      .filter((anchor) => anchor[axis] !== undefined && anchor[axis === 'x' ? 'y' : 'x'] === undefined)
      .map((anchor) => ({ anchor, d: Math.abs(anchor[axis]! - value) }))
      .filter((each) => each.d <= within)
      .sort((a, b) => a.d - b.d)[0]?.anchor
  const ax = nearest('x', x, wx)
  const ay = nearest('y', y, wy)
  return { x: ax?.x ?? x, y: ay?.y ?? y, anchors: [ax, ay].filter((anchor): anchor is TrimAnchor => anchor !== undefined) }
}

/** How close (panel share) two pockets must mirror each other to count as a pair. */
const TWIN_SLACK = 0.012

/**
 * A pocket's mirrored twin: another pocket on the same panel, the same size,
 * reflected across the centre line (as "Mirror as a pair" makes it). Moved
 * together, so a pair stays a pair.
 */
export function mirroredTwin({ trims, entry }: { trims: GarmentTrims | undefined; entry: PlacedTrim }): GarmentPocket | null {
  if (!isPocket(entry) || Math.abs(entry.x - 0.5) < TWIN_SLACK) {
    return null
  }

  return (
    (trims?.pockets ?? []).find(
      (other) =>
        other.id !== entry.id &&
        other.panel === entry.panel &&
        other.w === entry.w &&
        other.h === entry.h &&
        Math.abs(other.x - (1 - entry.x)) <= TWIN_SLACK &&
        Math.abs(other.y - entry.y) <= TWIN_SLACK,
    ) ?? null
  )
}

/** A move of a trim, with its mirrored twin following across the centre line, as one edit. */
export function moveWithTwin({ trims, entry, x, y, scale }: { trims: GarmentTrims | undefined; entry: PlacedTrim; x: number; y: number; scale: PanelScale }): TrimEdit {
  const move: TrimEdit = { type: 'move', id: entry.id, x, y, scale }
  const twin = mirroredTwin({ trims, entry })
  return twin ? { type: 'batch', edits: [move, { type: 'move', id: twin.id, x: 1 - x, y, scale }] } : move
}

/**
 * "Mirror as a pair": a copy of the pocket reflected across the centre
 * front, on the same panel, so the two move together after. A pocket on
 * the centre line is first set a chest pocket's width to one side.
 */
export function mirrorPairEdit({ trims, entry, scale }: { trims: GarmentTrims | undefined; entry: GarmentPocket; scale: PanelScale }): TrimEdit {
  const newId = newTrimId({ trims, kind: 'pocket' })
  const off = Math.abs(entry.x - 0.5) < TWIN_SLACK
  const mirror: TrimEdit = { type: 'mirror', id: entry.id, newId, panel: null, scale }
  return off ? { type: 'batch', edits: [{ type: 'move', id: entry.id, x: 0.5 - CHEST_POCKET_OFFSET, y: entry.y, scale }, mirror] } : mirror
}

/** The buttons on the same placket line as this one: same panel, same x. */
export function placketButtons({ trims, entry }: { trims: GarmentTrims | undefined; entry: PlacedTrim }) {
  return placedTrims(trims).filter((other) => !isPocket(other) && !isFitting(other) && other.panel === entry.panel && Math.abs(other.x - entry.x) <= TWIN_SLACK)
}

/** Where a placket runs on a panel, from below the collar to above the hem (panel y). */
export function placketSpan({ panel }: { panel: string }) {
  const guides = panelGuides({ panel })
  const top = guides ? 1 - guides.collarFromTop - 0.05 : 0.85
  return { top, bottom: 0.12 }
}

/** `count` heights spaced evenly from `top` down to `bottom`, top first. */
export function evenRow({ count, top, bottom }: { count: number; top: number; bottom: number }) {
  if (count <= 1) {
    return [top]
  }

  return Array.from({ length: count }, (_, index) => top - ((top - bottom) * index) / (count - 1))
}

export const BUTTON_ROW_LIMITS = { min: 2, max: 10 } as const

/**
 * A row of `count` buttons down this button's placket, spaced evenly
 * between the collar and the hem, each like it. The picked button takes
 * the top place; the rest on its line are moved into the row, or added,
 * or taken off, as the count asks. One edit, one undo step.
 */
export function buttonRowEdit({ trims, entry, count, scale }: { trims: GarmentTrims | undefined; entry: PlacedTrim; count: number; scale: PanelScale }): TrimEdit | { refused: string } {
  if (isPocket(entry) || isFitting(entry)) {
    return { refused: 'A row is made of buttons.' }
  }

  const others = placedTrims(trims).filter((each) => !isPocket(each) && !isFitting(each)).length
  const line = placketButtons({ trims, entry }).filter((each) => each.id !== entry.id)
  const wanted = Math.round(Math.min(BUTTON_ROW_LIMITS.max, Math.max(BUTTON_ROW_LIMITS.min, count)))
  const room = TRIM_LIMITS.buttons - (others - line.length - 1)

  if (wanted > room) {
    return { refused: `${TRIM_LIMITS.buttons} buttons is the most a garment takes.` }
  }

  const { top, bottom } = placketSpan({ panel: entry.panel })
  const ys = evenRow({ count: wanted, top, bottom })
  const edits: TrimEdit[] = [{ type: 'move', id: entry.id, x: entry.x, y: ys[0]!, scale }]
  let current = editTrims({ trims, edit: edits[0]! })
  const keep = line.slice(0, wanted - 1)

  keep.forEach((each, index) => {
    edits.push({ type: 'move', id: each.id, x: entry.x, y: ys[index + 1]!, scale })
  })

  for (const each of line.slice(wanted - 1)) {
    edits.push({ type: 'remove', id: each.id })
  }

  let working = current.ok ? current.trims : trims

  for (const edit of edits.slice(1)) {
    const result = editTrims({ trims: working, edit })
    working = result.ok ? result.trims : working
  }

  const button = entry as Extract<PlacedTrim, { size: number }>

  for (let index = keep.length + 1; index < wanted; index += 1) {
    const id = newTrimId({ trims: working, kind: 'button' })
    const add: TrimEdit = {
      type: 'addButton',
      id,
      panel: entry.panel,
      x: entry.x,
      y: ys[index]!,
      scale,
      size: button.size,
      color: button.color as `#${string}`,
      ...('style' in button && button.style ? { style: button.style } : {}),
    }
    edits.push(add)
    current = editTrims({ trims: working, edit: add })
    working = current.ok ? current.trims : working
  }

  return { type: 'batch', edits }
}
