import { describe, expect, it } from 'vitest'

import {
  EMPTY_MOOD_BOARD,
  MOOD_BOARD,
  type MoodBoardContent,
  addItem,
  addPaletteUnder,
  boardFull,
  bringToFront,
  clampItem,
  commit,
  itemHeight,
  moodBoardColours,
  nextSpot,
  parseMoodBoard,
  redo,
  removeItem,
  startHistory,
  undo,
  updateItem,
} from './mood-board'
import { swatchColours } from './mood-board-shared'

const ASSET = 'asset_0123456789abcdef0123456789abcdef'

const BOARD: MoodBoardContent = {
  items: [
    { id: 'i1', kind: 'image', assetId: ASSET, aspect: 2, x: 24, y: 24, w: 400 },
    { id: 's1', kind: 'swatch', color: '#c4a15a', x: 24, y: 300 },
    { id: 'n1', kind: 'note', text: 'Raw hems', x: 500, y: 24, w: 240 },
  ],
}

describe('parseMoodBoard', () => {
  it('accepts a board of images, colours and notes', () => {
    expect(parseMoodBoard({ value: BOARD })).toEqual({ ok: true, board: BOARD })
    expect(parseMoodBoard({ value: { items: [] } })).toEqual({ ok: true, board: EMPTY_MOOD_BOARD })
  })

  it('refuses unknown kinds, unknown fields, duplicate ids and items off the board', () => {
    const cases: unknown[] = [
      null,
      { items: [], extra: 1 },
      { items: [{ id: 'v', kind: 'video', x: 0, y: 0 }] },
      { items: [{ ...BOARD.items[1], secret: 'x' }] },
      { items: [BOARD.items[1], BOARD.items[1]] },
      { items: [{ ...BOARD.items[1], x: -1 }] },
      { items: [{ ...BOARD.items[1], color: '#C4A15A' }] },
      { items: [{ ...BOARD.items[0], assetId: 'asset_lib_cross-simple' }] },
      { items: [{ ...BOARD.items[0], assetId: 'https://example.com/x.png' }] },
      { items: [{ ...BOARD.items[2], text: 'x'.repeat(MOOD_BOARD.maxNoteChars + 1) }] },
    ]

    for (const value of cases) {
      expect(parseMoodBoard({ value }).ok, JSON.stringify(value)).toBe(false)
    }
  })

  it('caps the number of items and of images', () => {
    const swatches = Array.from({ length: MOOD_BOARD.maxItems + 1 }, (_, index) => ({ id: `s${index}`, kind: 'swatch', color: '#000000', x: 0, y: 0 }))
    expect(parseMoodBoard({ value: { items: swatches } }).ok).toBe(false)

    const images = Array.from({ length: MOOD_BOARD.maxImages + 1 }, (_, index) => ({ ...BOARD.items[0], id: `i${index}` }))
    expect(parseMoodBoard({ value: { items: images } }).ok).toBe(false)
    expect(boardFull({ board: { items: images.slice(0, MOOD_BOARD.maxImages) } as MoodBoardContent, kind: 'image' })).toMatch(/up to 24 images/)
  })
})

describe('board edits', () => {
  it('keeps items on the board and in size', () => {
    const image = clampItem({ item: { id: 'i', kind: 'image', assetId: ASSET, aspect: 1, x: 990, y: -5, w: 5000 } })
    expect(image.w).toBe(MOOD_BOARD.width)
    expect(image.x).toBe(0)
    expect(image.y).toBe(0)

    const note = clampItem({ item: { id: 'n', kind: 'note', text: '', x: 0, y: 0, w: 10 } })
    expect(note.w).toBe(MOOD_BOARD.minNoteWidth)
  })

  it('moves, resizes, raises and removes', () => {
    const moved = updateItem({ board: BOARD, id: 's1', patch: { x: 100, y: 120 } })
    expect(moved.items[1]).toMatchObject({ x: 100, y: 120 })

    const resized = updateItem({ board: BOARD, id: 'i1', patch: { w: 200 } })
    expect(itemHeight({ item: resized.items[0]! })).toBe(100)

    expect(bringToFront({ board: BOARD, id: 'i1' }).items.map((item) => item.id)).toEqual(['s1', 'n1', 'i1'])
    expect(removeItem({ board: BOARD, id: 'n1' }).items).toHaveLength(2)
  })

  it('finds a spot that overlaps nothing', () => {
    const spot = nextSpot({ board: BOARD, width: 80, height: 80 })
    const added = addItem({ board: BOARD, item: { id: 's2', kind: 'swatch', color: '#ffffff', ...spot } })
    const [first] = added.items.slice(-1)
    expect(first!.y >= 300 + 80 || first!.x >= 424 || first!.y + 80 <= 24).toBe(true)
  })

  it('lays an image’s colours out under it, skipping ones the board has', () => {
    let n = 0
    const next = addPaletteUnder({ board: BOARD, imageId: 'i1', colours: ['#c4a15a', '#112233', '#445566'], makeId: () => `p${(n += 1)}` })
    const added = next.items.slice(BOARD.items.length)
    expect(added.map((item) => item.kind === 'swatch' && item.color)).toEqual(['#112233', '#445566'])
    expect(added.every((item) => item.y === 24 + 200 + 8)).toBe(true)
    expect(moodBoardColours({ board: next })).toEqual(['#c4a15a', '#112233', '#445566'])
  })

  it('offers each colour once to the pickers', () => {
    const doubled = addItem({ board: BOARD, item: { id: 's9', kind: 'swatch', color: '#c4a15a', x: 0, y: 0 } })
    expect(moodBoardColours({ board: doubled })).toEqual(['#c4a15a'])
    expect(swatchColours({ content: doubled })).toEqual(['#c4a15a'])
    expect(swatchColours({ content: null })).toEqual([])
  })
})

describe('board undo', () => {
  it('undoes and redoes whole steps, and a no-op is not a step', () => {
    let history = startHistory({ board: BOARD })
    history = commit({ history, next: removeItem({ board: BOARD, id: 's1' }) })
    history = commit({ history, next: history.present })
    expect(history.past).toHaveLength(1)

    history = undo({ history })
    expect(history.present).toEqual(BOARD)
    history = redo({ history })
    expect(history.present.items).toHaveLength(2)
  })

  it('takes a drag as one step from where it began', () => {
    let history = startHistory({ board: BOARD })
    const before = history.present
    // Previews while dragging, then one commit.
    history = { ...history, present: updateItem({ board: before, id: 's1', patch: { x: 50 } }) }
    history = { ...history, present: updateItem({ board: before, id: 's1', patch: { x: 90 } }) }
    history = commit({ history, next: history.present, before })
    expect(history.past).toEqual([BOARD])
    expect(undo({ history }).present).toEqual(BOARD)
  })

  it('keeps a bounded history', () => {
    let history = startHistory({ board: EMPTY_MOOD_BOARD })

    for (let index = 0; index < MOOD_BOARD.historyLimit + 10; index += 1) {
      history = commit({ history, next: addItem({ board: history.present, item: { id: `s${index}`, kind: 'swatch', color: '#000000', x: 0, y: 0 } }) })
    }

    expect(history.past).toHaveLength(MOOD_BOARD.historyLimit)
  })
})
