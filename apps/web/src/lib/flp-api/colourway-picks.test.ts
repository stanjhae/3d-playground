import { describe, expect, test } from 'vitest'

import { colourwayPickView, parseColourwayPick, pickCountLabel } from './colourway-picks'

const offered = ['ivory', 'midnight']

describe('favourite colourway', () => {
  test('a pick names one of the colourways the version offers', () => {
    expect(parseColourwayPick({ value: { colourwayId: 'midnight' }, offered })).toEqual({ ok: true, colourwayId: 'midnight' })
    expect(parseColourwayPick({ value: { colourwayId: 'gone' }, offered }).ok).toBe(false)
    expect(parseColourwayPick({ value: null, offered }).ok).toBe(false)
    expect(parseColourwayPick({ value: { colourwayId: 'ivory' }, offered: [] }).ok).toBe(false)
  })

  test('counts every offered colourway, and only those', () => {
    expect(
      colourwayPickView({
        offered,
        rows: [
          { colourway_id: 'midnight', picks: 3 },
          { colourway_id: 'removed', picks: 9 },
        ],
        pick: 'midnight',
        own: false,
      }),
    ).toEqual({ counts: { ivory: 0, midnight: 3 }, total: 3, pick: 'midnight', own: false })
  })

  test('a pick of a colourway no longer offered reads as none', () => {
    expect(colourwayPickView({ offered, rows: [], pick: 'removed', own: false }).pick).toBeNull()
  })

  test('labels', () => {
    expect(pickCountLabel({ count: 1 })).toBe('1 pick')
    expect(pickCountLabel({ count: 0 })).toBe('0 picks')
  })
})
