import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, type CanonicalDocument } from './canonical-document'
import { canonicalSketchHasWork, guestSketchSource } from './guest-adopt'
import { patternTemplateFor } from './pattern/templates'

describe('guest sketch adoption', () => {
  test('a blank garment is not a sketch, and a changed colour is', () => {
    const blank = createEmptyCanonicalDocument()
    expect(canonicalSketchHasWork({ document: blank })).toBe(false)

    const colored = createEmptyCanonicalDocument()
    colored.base = { kind: 'solid', color: '#112233' }
    expect(canonicalSketchHasWork({ document: colored })).toBe(true)
  })

  test('a pocket alone is work, and so is taking off a trim a jacket starts with', () => {
    const tee = createEmptyCanonicalDocument()
    tee.trims = { pockets: [{ id: 'pocket-1', panel: 'front', x: 0.65, y: 0.6, w: 120, h: 135, sewn: ['right', 'bottom', 'left'] }] }
    expect(canonicalSketchHasWork({ document: tee })).toBe(true)

    // The trucker's own collar, pockets and buttons are its starting point, not a change.
    const trucker = createEmptyCanonicalDocument({ templateId: 'trucker' })
    expect(trucker.trims).toBeDefined()
    expect(canonicalSketchHasWork({ document: trucker })).toBe(false)
    const bare = { ...trucker }
    delete bare.trims
    expect(canonicalSketchHasWork({ document: bare })).toBe(true)
  })

  test.each<[string, Partial<CanonicalDocument>]>([
    ['figure', { avatar: { id: 'atelier-tall' } }],
    ['backdrop', { background: { id: 'studio' } }],
    [
      'set of colourways',
      {
        colourways: [
          { id: 'a', name: 'Navy', cloth: '#112233' },
          { id: 'b', name: 'Red', cloth: '#cc2222' },
        ],
      },
    ],
  ])('a %s alone is how the garment is shown, not work', (_, shown) => {
    expect(canonicalSketchHasWork({ document: { ...createEmptyCanonicalDocument(), ...shown } })).toBe(false)
  })

  test('a garment re-cut from a sketch is one too, with nothing on it', () => {
    const cut = createEmptyCanonicalDocument()
    cut.pattern = patternTemplateFor({ templateId: cut.template.id, templateVersion: cut.template.version })!.pattern
    expect(canonicalSketchHasWork({ document: cut })).toBe(true)
  })

  test('the open sketch wins over the draft, and a blank visit saves nothing', () => {
    expect(guestSketchSource({ memoryIsCloud: false, memoryHasWork: true, draftHasWork: true })).toBe('memory')
    expect(guestSketchSource({ memoryIsCloud: false, memoryHasWork: false, draftHasWork: true })).toBe('draft')
    expect(guestSketchSource({ memoryIsCloud: false, memoryHasWork: false, draftHasWork: false })).toBe('none')
  })

  test('an open cloud design is the account’s already, so it is never saved again', () => {
    expect(guestSketchSource({ memoryIsCloud: true, memoryHasWork: true, draftHasWork: false })).toBe('none')
  })
})
