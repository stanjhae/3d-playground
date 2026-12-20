import { beforeEach, describe, expect, test } from 'vitest'

import type { TextLayer } from './design-document'
import { useEditorStore } from './editor-store'
import { usePanelShapes } from './panel-shape'
import { insideShape, moveWordTo, onSide, sideInView, tapMovesWord } from './word-tap'

const store = () => useEditorStore.getState()
const word = ({ id }: { id: string }) => store().document.layers.find((layer): layer is TextLayer => layer.id === id && layer.kind === 'text')!
const typed = ({ content }: { content: string }) => store().typeText({ layerId: null, content, session: content, panel: 'front' })!
const moves = ({ id, x, y }: { id: string; x: number; y: number }) => tapMovesWord({ document: store().document, word: word({ id }), at: { panel: 'front', x, y } })

describe('a tap moves the picked word (client review, 19 Dec)', () => {
  beforeEach(() => {
    store().reset()
  })

  test('on bare cloth and on a graphic alike, so a full front still takes it', () => {
    store().addGraphic({ src: '/graphics/cross-simple.svg', panel: 'front', x: 0.5, y: 0.3 })
    store().updateLayer({ layerId: store().selectedLayerId!, patch: { scale: 0.5 } })
    const id = typed({ content: 'HEY' })
    expect(moves({ id, x: 0.5, y: 0.3 })).toBe(true)
    expect(moves({ id, x: 0.95, y: 0.05 })).toBe(true)
  })

  test('not on the word itself, on another word, or when it is locked', () => {
    const first = typed({ content: 'ONE' })
    store().updateLayer({ layerId: first, patch: { x: 0.5, y: 0.2 } })
    const id = typed({ content: 'TWO' })
    const { x, y } = word({ id })
    expect(moves({ id, x, y })).toBe(false)
    expect(moves({ id, x: 0.5, y: 0.2 })).toBe(false)
    store().updateLayer({ layerId: id, patch: { locked: true } })
    expect(moves({ id, x: 0.95, y: 0.05 })).toBe(false)
  })

  test('moves the one word in one undo step, across sides too, and keeps it picked', () => {
    const id = typed({ content: 'HEY' })
    const from = word({ id })
    const steps = store().undoCount
    moveWordTo({ layerId: id, at: { panel: 'front', x: 0.4, y: 0.3 } })
    expect(word({ id })).toMatchObject({ panel: 'front', x: 0.4, y: 0.3, scale: from.scale })
    moveWordTo({ layerId: id, at: { panel: 'back', x: 0.6, y: 0.5 } })
    expect(word({ id })).toMatchObject({ panel: 'back', x: 0.6, y: 0.5 })
    expect(store().document.layers).toHaveLength(1)
    expect(store().selectedLayerId).toBe(id)
    expect(store().undoCount).toBe(steps + 2)
    store().undoLast()
    store().undoLast()
    expect(word({ id })).toMatchObject({ x: from.x, y: from.y, panel: 'front' })
  })
})

test('a new word goes on the side in view', () => {
  const at = { studioView: 'cloth', paintPanel: 'front', garmentId: 'tee' } as const
  expect(sideInView({ ...at, cameraPreset: 'back' })).toBe('back')
  expect(sideInView({ ...at, cameraPreset: 'orbit', paintPanel: 'left' })).toBe('left')
  expect(sideInView({ ...at, cameraPreset: 'threeQuarter' })).toBe('front')
  // A phone's flat view shows the side being worked on, whichever way the garment behind it faces.
  expect(sideInView({ ...at, cameraPreset: 'back', studioView: 'draw' })).toBe('front')
})

test('a point beside the shirt’s shape on a flat side is off it', () => {
  // A square from 0.2 to 0.8, its two triangles wound opposite ways.
  const triangles = [0.2, 0.2, 0.8, 0.2, 0.8, 0.8, 0.2, 0.2, 0.2, 0.8, 0.8, 0.8]
  expect(insideShape({ triangles, x: 0.7, y: 0.3 })).toBe(true)
  expect(insideShape({ triangles, x: 0.3, y: 0.7 })).toBe(true)
  expect(insideShape({ triangles, x: 0.05, y: 0.05 })).toBe(false)
})

test('a tap on a flat side is checked against the shape that side draws', () => {
  const square = [0.2, 0.2, 0.8, 0.2, 0.8, 0.8, 0.2, 0.2, 0.8, 0.8, 0.2, 0.8]
  const document = { modelSrc: '/models/word-tap.glb' }
  const at = ({ x, panel = 'front' as const }: { x: number; panel?: 'front' | 'back' }) => onSide({ document, panel, x, y: 0.5 })
  usePanelShapes.setState({ entries: {}, failed: null })
  expect(at({ x: 0.05 }), 'still loading').toBe(true)

  // Another garment's shape says nothing about this one.
  usePanelShapes.getState().setShapes({ src: '/models/other.glb', shapes: { front: square }, source: 'traced' })
  expect(at({ x: 0.05 }), 'another garment').toBe(true)

  usePanelShapes.getState().setShapes({ src: document.modelSrc, shapes: { front: square }, source: 'stored' })
  expect(at({ x: 0.5 })).toBe(true)
  expect(at({ x: 0.05 }), 'beside the shirt').toBe(false)
  expect(at({ x: 0.5, panel: 'back' }), 'a side nothing prints on').toBe(false)
  usePanelShapes.setState({ entries: {}, failed: null })
})
