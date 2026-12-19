import { describe, expect, test } from 'vitest'

import { chestLineY } from '../../lib/panel-snap'
import { type GarmentTrims, type PanelScale, editTrims, placedTrims } from '../../lib/trims/garment-trims'
import {
  CHEST_POCKET_OFFSET,
  HIP_LINE_Y,
  buttonRowEdit,
  evenRow,
  mirrorPairEdit,
  mirroredTwin,
  moveWithTwin,
  placketButtons,
  placketSpan,
  snapTrim,
  trimAnchors,
} from './trim-placement'

const scale: PanelScale = { mmX: 500, mmY: 700 }
const pocket = { id: 'pocket-1', panel: 'front', x: 0.31, y: 0.66, w: 120, h: 140, sewn: ['right', 'bottom', 'left'] } as const
const tee: GarmentTrims = { pockets: [{ ...pocket, sewn: [...pocket.sewn] }], buttons: [{ id: 'button-1', panel: 'front', x: 0.5, y: 0.6, size: 15, color: '#2b2622' }] }

describe('anchors', () => {
  test('a pocket on the front pulls to the chest and hip spots and lines', () => {
    const names = trimAnchors({ panel: 'front', entry: tee.pockets![0]! }).map((anchor) => anchor.name)
    expect(names).toEqual(expect.arrayContaining(['Left chest', 'Right chest', 'Left hip', 'Right hip', 'Chest', 'Hip', 'Front placket']))
  })

  test('a button pulls to the placket, chest and hip lines', () => {
    expect(trimAnchors({ panel: 'front', entry: tee.buttons![0]! }).map((anchor) => anchor.name)).toEqual(['Front placket', 'Chest', 'Hip'])
  })

  test('a sleeve has none; the back only its centre line', () => {
    expect(trimAnchors({ panel: 'left', entry: tee.buttons![0]! })).toEqual([])
    expect(trimAnchors({ panel: 'back', entry: tee.buttons![0]! })).toEqual([{ name: 'Centre back', x: 0.5 }])
  })

  test('a pocket near the left chest spot takes it, both ways', () => {
    const chest = chestLineY({ panel: 'front' })!
    const anchors = trimAnchors({ panel: 'front', entry: tee.pockets![0]! })
    // 5 mm across and 4 mm down from the spot.
    const snapped = snapTrim({ x: 0.5 - CHEST_POCKET_OFFSET + 5 / scale.mmX, y: chest - 4 / scale.mmY, anchors, scale })
    expect(snapped.x).toBeCloseTo(0.5 - CHEST_POCKET_OFFSET)
    expect(snapped.y).toBeCloseTo(chest)
    expect(snapped.anchors.map((anchor) => anchor.name)).toEqual(['Left chest'])
  })

  test('a button near the placket takes its line only, and keeps its height', () => {
    const anchors = trimAnchors({ panel: 'front', entry: tee.buttons![0]! })
    const snapped = snapTrim({ x: 0.5 + 6 / scale.mmX, y: 0.45, anchors, scale })
    expect(snapped).toEqual({ x: 0.5, y: 0.45, anchors: [{ name: 'Front placket', x: 0.5 }] })
  })

  test('far from every anchor it stays where it is', () => {
    const anchors = trimAnchors({ panel: 'front', entry: tee.pockets![0]! })
    expect(snapTrim({ x: 0.1, y: 0.45, anchors, scale })).toEqual({ x: 0.1, y: 0.45, anchors: [] })
  })

  test('the hip line sits low on the front', () => {
    expect(HIP_LINE_Y).toBeLessThan(0.3)
  })
})

describe('a mirrored pair', () => {
  test('Mirror as a pair makes a twin across the centre line, and the two move together', () => {
    const pair = mirrorPairEdit({ trims: tee, entry: tee.pockets![0]!, scale })
    const made = editTrims({ trims: tee, edit: pair })
    expect(made.ok).toBe(true)
    const trims = made.ok ? made.trims : undefined
    const [left, right] = trims!.pockets!
    expect(right!.x).toBeCloseTo(1 - left!.x)
    expect(mirroredTwin({ trims, entry: left! })?.id).toBe(right!.id)

    const moved = editTrims({ trims, edit: moveWithTwin({ trims, entry: left!, x: 0.28, y: 0.5, scale }) })
    expect(moved.ok).toBe(true)
    const after = moved.ok ? moved.trims!.pockets! : []
    expect(after[0]).toMatchObject({ x: 0.28, y: 0.5 })
    expect(after[1]).toMatchObject({ x: 0.72, y: 0.5 })
  })

  test('a pocket with no twin moves alone', () => {
    expect(moveWithTwin({ trims: tee, entry: tee.pockets![0]!, x: 0.3, y: 0.5, scale })).toEqual({ type: 'move', id: 'pocket-1', x: 0.3, y: 0.5, scale })
  })

  test('a pocket on the centre line is first set to one side', () => {
    const centred: GarmentTrims = { pockets: [{ ...tee.pockets![0]!, x: 0.5 }] }
    const made = editTrims({ trims: centred, edit: mirrorPairEdit({ trims: centred, entry: centred.pockets![0]!, scale }) })
    const xs = made.ok ? made.trims!.pockets!.map((each) => each.x) : []
    expect(xs[0]).toBeCloseTo(0.5 - CHEST_POCKET_OFFSET)
    expect(xs[1]).toBeCloseTo(0.5 + CHEST_POCKET_OFFSET)
  })
})

describe('a row of buttons', () => {
  test('evenly spaced, top first', () => {
    expect(evenRow({ count: 4, top: 0.8, bottom: 0.2 }).map((y) => Number(y.toFixed(3)))).toEqual([0.8, 0.6, 0.4, 0.2])
  })

  test('lays out N buttons down the placket like the picked one, as one edit', () => {
    const edit = buttonRowEdit({ trims: tee, entry: tee.buttons![0]!, count: 5, scale })
    expect('refused' in edit).toBe(false)
    const result = editTrims({ trims: tee, edit: edit as Exclude<typeof edit, { refused: string }> })
    expect(result.ok).toBe(true)
    const buttons = result.ok ? result.trims!.buttons! : []
    expect(buttons).toHaveLength(5)
    expect(buttons.every((each) => each.x === 0.5 && each.size === 15 && each.color === '#2b2622')).toBe(true)
    const ys = buttons.map((each) => each.y).sort((a, b) => b - a)
    const gaps = ys.slice(1).map((y, index) => ys[index]! - y)
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.002)
    const { top, bottom } = placketSpan({ panel: 'front' })
    expect(ys[0]).toBeCloseTo(top, 3)
    expect(ys[4]).toBeCloseTo(bottom, 3)
    // The picked one leads the row.
    expect(buttons.find((each) => each.id === 'button-1')!.y).toBeCloseTo(top, 3)
  })

  test('fewer takes the extra ones off its line, and leaves other buttons alone', () => {
    const five = editTrims({ trims: tee, edit: buttonRowEdit({ trims: tee, entry: tee.buttons![0]!, count: 5, scale }) as never })
    const withCuff = five.ok ? { ...five.trims!, buttons: [...five.trims!.buttons!, { id: 'cuff', panel: 'left', x: 0.5, y: 0.1, size: 12, color: '#2b2622' as const }] } : undefined
    const entry = withCuff!.buttons!.find((each) => each.id === 'button-1')!
    const three = editTrims({ trims: withCuff, edit: buttonRowEdit({ trims: withCuff, entry, count: 3, scale }) as never })
    expect(three.ok).toBe(true)
    const all = three.ok ? placedTrims(three.trims) : []
    expect(placketButtons({ trims: three.ok ? three.trims : undefined, entry })).toHaveLength(3)
    expect(all.some((each) => each.id === 'cuff')).toBe(true)
  })

  test('a pocket makes no row', () => {
    expect(buttonRowEdit({ trims: tee, entry: tee.pockets![0]!, count: 3, scale })).toEqual({ refused: 'A row is made of buttons.' })
  })
})
