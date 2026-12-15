import { describe, expect, test } from 'vitest'

import type { CanonicalPattern } from './pattern-document'
import { patternTemplateFor } from './templates'
import { DRESS_POCKET_REFUSAL, addButtonSomewhere, addPocket, defaultPocketPiece, defaultTrimPiece, takesPockets, trimIssues } from './trims'
import { describeGeometryIssue, validateGeometry } from './validate-geometry'

/**
 * Trims beyond the tee: back patch pockets on trousers and shorts, a fly
 * button on trousers, and the dresses, which take buttons but not pockets.
 */

const template = (templateId: string): CanonicalPattern => patternTemplateFor({ templateId, templateVersion: 1 })!.pattern

describe('trousers and shorts', () => {
  const trousers = template('trousers')

  test('a new pocket goes on the back, on the seat below the waist', () => {
    expect(defaultPocketPiece({ pattern: trousers })).toBe('trouserBack')
    const added = addPocket({ pattern: trousers, pieceId: 'trouserBack' })
    expect(added.ok).toBe(true)
    const pocket = added.ok ? added.pattern.trims!.pockets![0]! : null
    // Upper fifth of the piece (waist at 900 mm), off the centre back.
    expect(pocket!.y).toBeGreaterThan(680)
    expect(pocket!.y + pocket!.h / 2).toBeLessThan(900 - 20)
    expect(Math.abs(pocket!.x)).toBeGreaterThan(40)
  })

  test('a second back pocket mirrors the first, either side of the centre back', () => {
    const one = addPocket({ pattern: trousers, pieceId: 'trouserBack' })
    const two = one.ok ? addPocket({ pattern: one.pattern, pieceId: 'trouserBack' }) : one
    expect(two.ok).toBe(true)
    const [a, b] = two.ok ? two.pattern.trims!.pockets! : []
    expect(Math.sign(a!.x)).toBe(-Math.sign(b!.x))
    expect(a!.y).toBe(b!.y)
  })

  test('buttons still go on the front: the fly, where the middle has cloth', () => {
    expect(defaultTrimPiece({ pattern: trousers })).toBe('trouserFront')
    const added = addButtonSomewhere({ pattern: trousers, pieceId: 'trouserFront' })
    expect(added.ok).toBe(true)
    expect(added.ok && trimIssues({ pattern: added.pattern })).toEqual([])
    // The first one at the waistband (the top tenth of the piece), not down by the crotch.
    const button = added.ok ? added.pattern.trims!.buttons![0]! : null
    expect(button!.y).toBeGreaterThan(900 * 0.9)
  })
})

describe('the dresses take buttons, not pockets', () => {
  for (const templateId of ['dress', 'slip', 'overall', 'gown']) {
    test(templateId, () => {
      const pattern = template(templateId)
      expect(takesPockets({ pattern })).toBe(false)
      const front = defaultPocketPiece({ pattern })!
      expect(addPocket({ pattern, pieceId: front })).toEqual({ ok: false, message: DRESS_POCKET_REFUSAL })
      expect(addButtonSomewhere({ pattern, pieceId: front }).ok).toBe(true)
      // A pocket that arrives anyway (an old document, a redraw) is refused in plain words.
      const sneaked = { ...pattern, trims: { pockets: [{ id: 'pocket1', piece: front, x: 0, y: 300, w: 120, h: 135, sewn: ['right' as const, 'bottom' as const, 'left' as const] }] } }
      expect(trimIssues({ pattern: sneaked })).toEqual([{ code: 'pocket-on-dress', trim: 'pocket1', name: 'Pocket 1' }])
      const issue = validateGeometry({ pattern: sneaked }).find((entry) => entry.code === 'pocket-on-dress')!
      expect(describeGeometryIssue({ issue, labelOf: (id) => id })).toBe('Dresses take buttons but not patch pockets.')
    })
  }

  test('the vest and the crop top get a pocket on the chest, clear of the centre front', () => {
    // A vest's deep armhole and a crop top's short body leave no room at the usual chest spot;
    // the pocket must not then fall on the centre front, where the buttons go.
    for (const templateId of ['vest', 'crop']) {
      const added = addPocket({ pattern: template(templateId), pieceId: 'front' })
      expect(added.ok).toBe(true)
      const pocket = added.ok ? added.pattern.trims!.pockets![0]! : null
      expect(pocket!.x - pocket!.w / 2).toBeGreaterThanOrEqual(20)
    }
  })

  test('everything else still takes them', () => {
    for (const templateId of ['hoodie', 'coat', 'bomber', 'trucker', 'field', 'suit', 'tailored', 'mixed', 'vest', 'crop', 'trousers']) {
      expect(takesPockets({ pattern: template(templateId) })).toBe(true)
    }
  })
})
