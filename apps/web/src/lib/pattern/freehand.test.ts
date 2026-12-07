import { describe, expect, test } from 'vitest'

import { flattenOutline, signedArea } from './bezier'
import { clothFromPattern } from './build-cloth'
import { type PenPoint, addPenPiece, checkPen, penOutline, pullHandles, smoothPen } from './freehand'
import { checkPattern } from './pattern-document'
import { hashPattern } from './pattern-hash'
import { patternTemplateFor } from './templates'
import { validateGeometry } from './validate-geometry'

/** The tee's own pattern, as a design starts from it. */
function tee() {
  return patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!.pattern
}

const square = (size: number): PenPoint[] => [
  { x: 0, y: 0 },
  { x: size, y: 0 },
  { x: size, y: size },
  { x: 0, y: size },
]

function readerIssues(pattern: ReturnType<typeof tee>) {
  const issues: string[] = []
  const panels = [...new Set(tee().pieces.map((piece) => piece.panel))]
  checkPattern({ value: pattern, path: 'pattern', panels, templateId: pattern.basis.templateId, report: (path, message) => issues.push(`${path}: ${message}`) })
  return issues
}

describe('the pen outline', () => {
  test('a click is a corner; a drag pulls mirrored handles and makes the point smooth', () => {
    expect(pullHandles({ x: 10, y: 10 }, [12, 13])).toEqual({ x: 10, y: 10 })
    expect(pullHandles({ x: 10, y: 10 }, [70, 10])).toEqual({ x: 10, y: 10, ho: [60, 0], hi: [-60, 0], smooth: true })
    // Dragged back to a click, it is a corner again.
    expect(pullHandles({ x: 10, y: 10, ho: [60, 0], hi: [-60, 0], smooth: true }, [11, 10])).toEqual({ x: 10, y: 10 })
  })

  test('drawn either way round, the outline runs counter-clockwise, centred, its foot on y = 0', () => {
    const anticlockwise = penOutline(square(300))
    const clockwise = penOutline([...square(300)].reverse())

    for (const outline of [anticlockwise, clockwise]) {
      expect(signedArea(flattenOutline({ outline }).points)).toBeGreaterThan(0)
      expect(Math.min(...outline.map((point) => point.x))).toBe(-150)
      expect(Math.max(...outline.map((point) => point.x))).toBe(150)
      expect(Math.min(...outline.map((point) => point.y))).toBe(0)
      expect(outline.map((point) => point.id)).toEqual(['p1', 'p2', 'p3', 'p4'])
    }
  })

  test('reversing a curved outline swaps each point’s handles, so the curve is the same', () => {
    const drawn: PenPoint[] = [{ x: 0, y: 0 }, { x: 0, y: 300 }, pullHandles({ x: 300, y: 300 }, [300, 200]), { x: 300, y: 0 }]
    const outline = penOutline(drawn)
    const curved = outline.find((point) => point.hi)!

    expect(curved.k).toBe('s')
    // Clockwise as drawn, so it was reversed: the outgoing handle is now the incoming one.
    expect(curved.hi).toEqual([0, -100])
    expect(curved.ho).toEqual([0, 100])
  })

  test('smoothing uses the sketch tool’s curves, and keeps the corners asked for', () => {
    const smooth = smoothPen(square(300), { keep: [0] })

    expect(smooth[0]).toEqual({ x: 0, y: 0 })
    expect(smooth.slice(1).every((point) => point.smooth && point.hi && point.ho)).toBe(true)
    expect(checkPen(smooth).ok).toBe(true)
  })
})

describe('sewability checks on a drawn piece', () => {
  test('a good piece passes', () => {
    expect(checkPen(square(300))).toMatchObject({ ok: true })
  })

  test('too few points, too many, too small, a bow tie and a needle point are each refused in plain words', () => {
    expect(checkPen(square(300).slice(0, 2))).toMatchObject({ ok: false, messages: ['A piece needs at least three points.'] })

    const many: PenPoint[] = Array.from({ length: 65 }, (_, index) => ({
      x: Math.round(300 * Math.cos((index / 65) * Math.PI * 2)),
      y: Math.round(300 * Math.sin((index / 65) * Math.PI * 2)),
    }))
    expect(checkPen(many)).toMatchObject({ ok: false, messages: ['A piece can have 64 points at most.'] })

    expect(checkPen(square(40))).toMatchObject({ ok: false, messages: ['The new piece is too small to sew.'] })

    const bowTie = checkPen([
      { x: 0, y: 0 },
      { x: 300, y: 300 },
      { x: 300, y: 0 },
      { x: 0, y: 300 },
    ])
    expect(bowTie).toMatchObject({ ok: false, messages: ['The new piece crosses over itself.'] })
    // Where it crosses, to mark on the pad.
    expect(bowTie.ok ? null : bowTie.crossing).toEqual([150, 150])

    const needle = checkPen([
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 30 },
      { x: 0, y: 300 },
      { x: 2000, y: 310 },
    ])
    expect(needle.ok).toBe(false)
  })
})

describe('adding the drawn piece to a pattern', () => {
  test('it takes the garment’s fabric, a print frame centred in a real panel, and a place to drape from', () => {
    const before = tee()
    const added = addPenPiece({ pattern: before, points: square(300) })

    expect(added.ok).toBe(true)

    if (!added.ok) {
      return
    }

    const piece = added.pattern.pieces.find((entry) => entry.id === added.pieceId)!
    const front = before.pieces.find((entry) => entry.place.anchor === 'front')!
    const frame = patternTemplateFor({ templateId: before.basis.templateId, templateVersion: before.basis.templateVersion })!.frames[piece.panel]!

    expect(added.pieceId).toBe('piece1')
    expect(piece.label).toBe('Piece 1')
    expect(piece.fabric).toBe(front.fabric)
    expect(piece.panel).toBe(front.panel)
    // Centred: its middle at the frame's middle.
    expect(piece.panelOrigin).toEqual([Math.round(frame.width / 2), Math.round(frame.height / 2 - 150)])
    expect(piece.place).toEqual({ anchor: 'front', wrap: 'plane', offset: [0, -300, 120], rot: 0 })
    // It joins unsewn, the pattern still reads and sews, and it meshes into the cloth.
    expect(added.pattern.seams).toEqual(before.seams)
    expect(readerIssues(added.pattern)).toEqual([])
    expect(validateGeometry({ pattern: added.pattern })).toEqual([])
    const built = clothFromPattern({ pattern: added.pattern, colliders: [] })
    expect(built.pieceIds).toContain('piece1')

    const second = addPenPiece({ pattern: added.pattern, points: square(250), zone: 'back' })
    expect(second.ok && second.pieceId).toBe('piece2')
  })

  test('a refused outline leaves the pattern alone', () => {
    expect(addPenPiece({ pattern: tee(), points: square(40) })).toEqual({ ok: false, messages: ['The new piece is too small to sew.'] })
  })

  test('an old pattern still reads and hashes the same', async () => {
    const pattern = tee()
    const hash = await hashPattern({ pattern })

    expect(readerIssues(pattern)).toEqual([])
    expect(await hashPattern({ pattern: structuredClone(pattern) })).toBe(hash)
    // Pinned in templates.test.ts too; a new piece is a different pattern.
    const added = addPenPiece({ pattern, points: square(300) })
    expect(added.ok && (await hashPattern({ pattern: added.pattern }))).not.toBe(hash)
  })
})
