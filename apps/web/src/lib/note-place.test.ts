import { describe, expect, test } from 'vitest'

import { notePlace } from './note-place'

describe('notePlace', () => {
  test('with room, the note hangs left from its button’s right edge', () => {
    expect(notePlace({ anchor: { left: 300, right: 344 }, bounds: { left: 0, right: 400 }, width: 240 })).toEqual({ left: -196, width: 240 })
  })

  test('a button near the left of the panel moves its note right, inside the panel (review of #556)', () => {
    // The wide studio's tool panel starts at 88 px; the Keep proportions button sat at 280.
    const place = notePlace({ anchor: { left: 280, right: 324 }, bounds: { left: 88, right: 408 }, width: 240 })
    expect(280 + place.left).toBe(96)
    expect(280 + place.left + place.width).toBeLessThanOrEqual(400)
  })

  test('a button near the right edge keeps its note inside on that side too', () => {
    const place = notePlace({ anchor: { left: 380, right: 424 }, bounds: { left: 0, right: 400 }, width: 240 })
    expect(380 + place.left + place.width).toBe(392)
  })

  test('a space narrower than the note narrows it', () => {
    expect(notePlace({ anchor: { left: 100, right: 144 }, bounds: { left: 0, right: 200 }, width: 240 })).toEqual({ left: -92, width: 184 })
  })
})
