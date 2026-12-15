import { describe, expect, test } from 'vitest'

import { patternTemplateFor } from './templates'
import { addButtonSomewhere, addPocket } from './trims'
import { locateOnPiece, patternTrimById, patternTrimCorners, pieceFrame, resizePatternTrimFromCorner } from './trim-resize-3d'
import type { PatternButton, PatternPocket } from './pattern-document'

/**
 * Corner handles on a drawn garment's drape (rough edges, 15 Dec): a
 * pocket or button picked in the Pattern editor resizes from a 3D corner
 * as on the sheet, a pocket's width and height apart with the corner
 * across kept, a button about its centre.
 */

const trousers = patternTemplateFor({ templateId: 'trousers', templateVersion: 1 })!.pattern

function withPocket() {
  const added = addPocket({ pattern: trousers, pieceId: 'trouserBack' })
  if (!added.ok || !added.id) throw new Error('no pocket')
  return { pattern: added.pattern, id: added.id }
}

describe('a drawn garment’s pocket or button from a 3D corner', () => {
  test.each([0, 1, 2, 3])('a pocket from corner %i: wider and shorter, the corner across where it was', (corner) => {
    const { pattern, id } = withPocket()
    const before = patternTrimById({ pattern, id }) as PatternPocket
    const resized = resizePatternTrimFromCorner({ pattern, id, corner, ratio: 1, ratioX: 1.25, ratioY: 0.8 })
    const after = patternTrimById({ pattern: resized, id }) as PatternPocket
    expect(after.w).toBe(Math.round(before.w * 1.25))
    expect(after.h).toBe(Math.round(before.h * 0.8))
    const across = (corner + 2) % 4
    const [bx, by] = patternTrimCorners(before)[across]!
    const [ax, ay] = patternTrimCorners(after)[across]!
    expect(Math.abs(ax - bx)).toBeLessThanOrEqual(1)
    expect(Math.abs(ay - by)).toBeLessThanOrEqual(1)
  })

  test('kept in the pocket’s range, as the sheet keeps it', () => {
    const { pattern, id } = withPocket()
    const huge = patternTrimById({ pattern: resizePatternTrimFromCorner({ pattern, id, corner: 2, ratio: 1, ratioX: 10, ratioY: 0.01 }), id }) as PatternPocket
    expect(huge.w).toBe(300)
    expect(huge.h).toBe(60)
  })

  test('a button grows about its centre, in its range', () => {
    const added = addButtonSomewhere({ pattern: trousers, pieceId: 'trouserFront' })
    if (!added.ok || !added.id) throw new Error('no button')
    const before = patternTrimById({ pattern: added.pattern, id: added.id }) as PatternButton
    const after = patternTrimById({ pattern: resizePatternTrimFromCorner({ pattern: added.pattern, id: added.id, corner: 2, ratio: 1.2 }), id: added.id }) as PatternButton
    expect(after.size).toBe(Math.round(before.size * 1.2))
    expect({ x: after.x, y: after.y }).toEqual({ x: before.x, y: before.y })
  })

  test('a piece point is found on the cloth, and a point well off it isn’t', () => {
    // A flat 100 × 100 mm piece in two triangles.
    const mesh = { flat: Float32Array.from([0, 0, 100, 0, 100, 100, 0, 100]), pieceOf: Uint16Array.from([0, 0, 0, 0]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]) }
    expect(pieceFrame({ ...mesh, piece: 0 })).toEqual({ minX: 0, minY: 0, width: 100, height: 100 })
    expect(locateOnPiece({ mesh, piece: 0, x: 30, y: 60 })).not.toBeNull()
    expect(locateOnPiece({ mesh, piece: 0, x: 130, y: 60 })).toBeNull()
    expect(locateOnPiece({ mesh, piece: 1, x: 30, y: 60 })).toBeNull()
  })
})
