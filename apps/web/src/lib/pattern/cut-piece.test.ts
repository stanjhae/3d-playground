import { describe, expect, test } from 'vitest'

import { cutPiece, joinCutPieces } from './families'
import type { PatternPiece, PatternSeam } from './pattern-document'
import { patternTemplateFor } from './templates'

/** A plain front, 400 wide and 500 tall, hem at the bottom, sewn to a back at both sides. */
function plain(): { pieces: PatternPiece[]; seams: PatternSeam[] } {
  const place = { anchor: 'front', wrap: 0, offset: [0, 0, 0] } as unknown as PatternPiece['place']
  const outline = [
    { id: 'hemL', x: -200, y: 0 },
    { id: 'hemR', x: 200, y: 0 },
    { id: 'topR', x: 200, y: 500 },
    { id: 'topL', x: -200, y: 500 },
  ]
  return {
    pieces: [
      { id: 'front', panel: 'front', label: 'Front', panelOrigin: [0, 0], outline, roles: { hem: ['hemL', 'hemR'] }, place },
      { id: 'back', panel: 'back', label: 'Back', panelOrigin: [0, 0], outline: outline.map((p) => ({ ...p })), roles: { hem: ['hemL', 'hemR'] }, place: { ...place, anchor: 'back' } as PatternPiece['place'] },
    ],
    seams: [
      { id: 'sideR', kind: 'sew', a: { piece: 'front', from: 'hemR', to: 'topR' }, b: { piece: 'back', from: 'topL', to: 'hemL' } },
      { id: 'sideL', kind: 'sew', a: { piece: 'front', from: 'topL', to: 'hemL' }, b: { piece: 'back', from: 'hemR', to: 'topR' } },
    ],
  }
}

describe('cutPiece', () => {
  test('a cut across makes two pieces sewn along it, each side seam now a chain over both', () => {
    const cut = cutPiece({ ...plain(), cut: { piece: 'front', axis: 'y', at: 300, ids: ['yR', 'yL'], low: { id: 'lower', label: 'Front' }, high: { id: 'yoke', label: 'Yoke' } } })
    const lower = cut.pieces.find((p) => p.id === 'lower')!
    const yoke = cut.pieces.find((p) => p.id === 'yoke')!
    expect(lower.outline!.map((p) => p.id)).toEqual(['yL', 'hemL', 'hemR', 'yR'])
    expect(yoke.outline!.map((p) => [p.id, p.x, p.y])).toEqual([
      ['yR', 200, 300],
      ['topR', 200, 500],
      ['topL', -200, 500],
      ['yL', -200, 300],
    ])
    // The hem stays with the piece that has it.
    expect(lower.roles?.hem).toEqual(['hemL', 'hemR'])
    expect(yoke.roles?.hem).toBeUndefined()

    const sideR = cut.seams.find((s) => s.id === 'sideR')!
    // The back's whole side runs against the lower piece, then the yoke.
    expect(sideR.a).toEqual({ piece: 'back', from: 'topL', to: 'hemL' })
    expect([sideR.b, ...(sideR.chain ?? [])]).toEqual([
      { piece: 'lower', from: 'hemR', to: 'yR' },
      { piece: 'yoke', from: 'yR', to: 'topR' },
    ])
    expect(cut.seams.find((s) => s.id === 'lower-yoke')).toEqual({ id: 'lower-yoke', kind: 'sew', a: { piece: 'lower', from: 'yR', to: 'yL' }, b: { piece: 'yoke', from: 'yL', to: 'yR' } })
  })

  test('a cut down splits a piece into side panels; a cut over a curve is refused', () => {
    const cut = cutPiece({ ...plain(), cut: { piece: 'front', axis: 'x', at: 100, ids: ['pB', 'pT'], low: { id: 'centre', label: 'Centre' }, high: { id: 'side', label: 'Side' } } })
    expect(cut.pieces.find((p) => p.id === 'side')!.outline!.map((p) => p.id)).toEqual(['pB', 'hemR', 'topR', 'pT'])
    // A new point on the hem joins the hem.
    expect(cut.pieces.find((p) => p.id === 'side')!.roles?.hem?.slice().sort()).toEqual(['hemR', 'pB'])

    const curved = plain()
    curved.pieces[0]!.outline![2] = { id: 'topR', x: 200, y: 500, hi: [200, 400] } as never
    expect(() => cutPiece({ ...curved, cut: { piece: 'front', axis: 'y', at: 300, ids: ['a', 'b'], low: { id: 'l', label: 'l' }, high: { id: 'h', label: 'h' } } })).toThrow(/curved edge/)
  })

  test('joined back, cut pieces give the outline they were cut from', () => {
    const one = plain()
    const yoke = cutPiece({ ...one, cut: { piece: 'front', axis: 'y', at: 300, ids: ['yR', 'yL'], low: { id: 'lower', label: 'Front' }, high: { id: 'yoke', label: 'Yoke' } } })
    const panels = cutPiece({ ...yoke, cut: { piece: 'lower', axis: 'x', at: 0, ids: ['pB', 'pT'], low: { id: 'right', label: 'R' }, high: { id: 'left', label: 'L' } } })
    const joined = joinCutPieces(panels.pieces.filter((p) => p.panel === 'front'))!
    const ids = joined.map((p) => p.id).filter((id) => ['hemL', 'hemR', 'topR', 'topL'].includes(id))
    expect(ids.join(',')).toMatch(/hemL,hemR,topR,topL|hemR,topR,topL,hemL|topR,topL,hemL,hemR|topL,hemL,hemR,topR/)
    // The cut points left on the whole are the yoke's (on its sides), not the panel seam's.
    expect(joined.map((p) => p.id).filter((id) => !['hemL', 'hemR', 'topR', 'topL'].includes(id)).sort()).toEqual(['pB', 'yL', 'yR'])
    // Pieces on different placements don't join.
    expect(joinCutPieces(panels.pieces)).toBeNull()
  })

  test("the trucker's yoke and three front panels join into a whole front, neckline handles kept", () => {
    const { pattern } = patternTemplateFor({ templateId: 'trucker', templateVersion: 1 })!
    const front = pattern.pieces.filter((p) => ['frontYoke', 'frontSideR', 'frontCentre', 'frontSideL'].includes(p.id))
    const joined = joinCutPieces(front)!
    for (const id of ['hemL', 'hemR', 'armR', 'armL', 'shR', 'shL', 'neckR', 'neckL', 'neckC']) {
      expect(joined.some((p) => p.id === id), id).toBe(true)
    }
    expect(joined.find((p) => p.id === 'neckC')!.hi).toBeDefined()
  })
})
