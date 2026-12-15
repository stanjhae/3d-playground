import { beforeEach, describe, expect, test } from 'vitest'

import { type CanonicalTextLayer, validateCanonicalDocument } from './canonical-document'
import { getCanonicalDocument, useEditorStore } from './editor-store'
import { glyphMessage } from './glyph-coverage'
import { layerBox } from './layer-hit'
import { toRenderDocument } from './render-projection'
import { textStyleKeyAction } from './studio-keys'
import { TEXT_FACE_CATALOGUE, faceCss, faceStyle } from './text-face-catalogue'
import { textCanvasFont } from './text-faces'
import { applyTextStylePatch, oneLineText, textLines, textStyleOf, textStylePatchChanges, tidyTextContent } from './text-style'

/** Bold, italic, underline and line alignment of a word (client mockups, 11 Dec). */

const store = () => useEditorStore.getState()
const word = () => {
  const layer = store().document.layers.find((entry) => entry.kind === 'text')
  if (!layer || layer.kind !== 'text') throw new Error('no word')
  return layer
}
const savedWord = (document = getCanonicalDocument()) => {
  const layer = document.panels.front.layers.find((entry) => entry.kind === 'text')
  if (!layer || layer.kind !== 'text') throw new Error('no saved word')
  return layer as CanonicalTextLayer
}

describe('the stored shape', () => {
  beforeEach(() => {
    store().reset()
    store().setPaintPanel({ paintPanel: 'front' })
    store().addText({ content: 'STYLE' })
  })

  test('a word added before styles existed saves with none of the new fields', () => {
    const saved = savedWord()
    for (const key of ['bold', 'italic', 'underline', 'align']) {
      expect(key in saved).toBe(false)
    }
    expect(textStyleOf(word())).toEqual({})
  })

  test('each style is saved, valid, and one undo step', () => {
    const id = word().id
    const steps = store().undoCount
    store().updateLayer({ layerId: id, patch: { bold: true } })
    store().updateLayer({ layerId: id, patch: { italic: true } })
    store().updateLayer({ layerId: id, patch: { underline: true } })
    store().updateLayer({ layerId: id, patch: { align: 'right' } })
    expect(store().undoCount).toBe(steps + 4)
    expect(savedWord()).toMatchObject({ bold: true, italic: true, underline: true, align: 'right' })
    expect(word()).toMatchObject({ bold: true, italic: true, underline: true, align: 'right' })
    expect(validateCanonicalDocument({ value: getCanonicalDocument() }).ok).toBe(true)

    store().undoLast()
    expect('align' in savedWord()).toBe(false)
    store().undoLast()
    expect('underline' in savedWord()).toBe(false)
    expect(savedWord().italic).toBe(true)
  })

  test('turning a style off, or centring, leaves the field out', () => {
    const id = word().id
    store().updateLayer({ layerId: id, patch: { bold: true, italic: true, underline: true, align: 'left' } })
    store().updateLayer({ layerId: id, patch: { bold: false, italic: false, underline: false, align: 'centre' } })
    const saved = savedWord()
    for (const key of ['bold', 'italic', 'underline', 'align']) {
      expect(key in saved).toBe(false)
    }
  })

  test('the same style again is no change and no undo step', () => {
    const id = word().id
    store().updateLayer({ layerId: id, patch: { bold: true } })
    const steps = store().undoCount
    store().updateLayer({ layerId: id, patch: { bold: true, align: 'centre' } })
    expect(store().undoCount).toBe(steps)
  })

  test('only the stored forms validate: true flags, left or right', () => {
    for (const [key, value, ok] of [
      ['bold', true, true],
      ['bold', false, false],
      ['italic', 'yes', false],
      ['underline', true, true],
      ['align', 'left', true],
      ['align', 'right', true],
      ['align', 'centre', false],
      ['align', 'justify', false],
    ] as const) {
      const document = structuredClone(getCanonicalDocument()) as unknown as { panels: { front: { layers: Record<string, unknown>[] } } }
      document.panels.front.layers[0]![key] = value
      expect(validateCanonicalDocument({ value: document }).ok, `${key}: ${String(value)}`).toBe(ok)
    }
  })

  test('a copy keeps its style', () => {
    store().updateLayer({ layerId: word().id, patch: { bold: true, underline: true, align: 'left' } })
    store().duplicateLayer({ layerId: word().id })
    const words = getCanonicalDocument().panels.front.layers.filter((entry) => entry.kind === 'text') as CanonicalTextLayer[]
    expect(words).toHaveLength(2)
    expect(words[1]).toMatchObject({ bold: true, underline: true, align: 'left' })
  })
})

describe('round trip: saved, reopened, published and shared', () => {
  beforeEach(() => {
    store().reset()
    store().setPaintPanel({ paintPanel: 'front' })
    store().addText({ content: 'TOP' })
  })

  test('a styled design comes back as it was saved, through JSON and a reopen', () => {
    store().updateLayer({ layerId: word().id, patch: { content: 'TOP\nLINE', bold: true, italic: true, underline: true, align: 'left' } })
    const saved = getCanonicalDocument()
    const stored = JSON.parse(JSON.stringify(saved))
    expect(validateCanonicalDocument({ value: stored }).ok).toBe(true)

    store().reset()
    store().loadCanonical({ document: stored, cloud: { designId: 'd1', headSeq: 1, title: 'Styled' } })
    expect(getCanonicalDocument()).toEqual(saved)
    expect(word()).toMatchObject({ content: 'TOP\nLINE', bold: true, italic: true, underline: true, align: 'left' })
  })

  test('the projection that draws the share page and Virtual shoot carries the style', () => {
    store().updateLayer({ layerId: word().id, patch: { italic: true, align: 'right' } })
    const projected = toRenderDocument({ document: getCanonicalDocument() }).document.layers.find((layer) => layer.kind === 'text')
    expect(projected).toMatchObject({ italic: true, align: 'right' })
    expect(projected && 'bold' in projected).toBe(false)
  })

  test('a design saved before styles reopens and saves unchanged', () => {
    const saved = getCanonicalDocument()
    store().reset()
    store().loadCanonical({ document: JSON.parse(JSON.stringify(saved)), cloud: { designId: 'd1', headSeq: 1, title: 'Old' } })
    expect(getCanonicalDocument()).toEqual(saved)
    expect(textStyleOf(word())).toEqual({})
  })
})

describe('the next word', () => {
  beforeEach(() => {
    store().reset()
    store().setPaintPanel({ paintPanel: 'front' })
  })

  test('takes the style set in the Text panel, as it takes the font', () => {
    store().setTextStyle({ patch: { bold: true, align: 'right' } })
    store().addText({ content: 'NEXT' })
    expect(savedWord()).toMatchObject({ bold: true, align: 'right' })
    store().setTextStyle({ patch: { bold: false, align: 'centre' } })
    expect(store().textStyle).toEqual({})
  })

  test('keeps the lines it was typed on, tidied', () => {
    store().addText({ content: '  TOP \r\n\n  LINE  \n' })
    expect(word().content).toBe('TOP\nLINE')
    expect(validateCanonicalDocument({ value: getCanonicalDocument() }).ok).toBe(true)
  })
})

describe('lines', () => {
  test('one line is cut at 32 letters, as words always were', () => {
    expect(textLines('A'.repeat(40))).toEqual(['A'.repeat(32)])
  })

  test('up to four lines, each cut at 32', () => {
    expect(textLines(`1\n2\n${'B'.repeat(40)}\n4\n5`)).toEqual(['1', '2', 'B'.repeat(32), '4'])
  })

  test('tidying drops blank and surplus lines and trims each', () => {
    expect(tidyTextContent(' a \n\n b \n c\nd\ne ')).toBe('a\nb\nc\nd')
    expect(tidyTextContent('  one line  ')).toBe('one line')
    expect(oneLineText('TOP\nLINE')).toBe('TOP / LINE')
  })

  test('a line break is no missing glyph', () => {
    expect(glyphMessage({ text: 'TOP\nLINE', face: 'blackletter' })).toBeNull()
  })

  test('the frame grows a line taller for each line, and as wide as the widest', () => {
    const base = {
      id: 'w',
      kind: 'text' as const,
      panel: 'front' as const,
      face: 'sans' as const,
      color: '#000000',
      x: 0.5,
      y: 0.5,
      scale: 0.1,
      rotation: 0,
      opacity: 1,
      visible: true,
    }
    const one = layerBox({ layer: { ...base, content: 'WIDEST' } })
    const two = layerBox({ layer: { ...base, content: 'WIDEST\nAB' } })
    expect(two.width).toBeCloseTo(one.width)
    expect(two.height).toBeGreaterThan(one.height * 2)
  })
})

describe('faces', () => {
  test('a regular word asks for the same font it always did', () => {
    expect(faceCss({ face: 'display', size: 32 })).toBe('600 32px "Cormorant Garamond"')
    expect(faceCss({ face: 'sans', size: 32 })).toBe('600 32px "Outfit"')
    expect(textCanvasFont({ face: 'display', size: 20, state: 'ready' })).toMatch(/^600 20px "Cormorant Garamond", /)
  })

  test('bold takes the real heavier face where one is bundled', () => {
    expect(faceCss({ face: 'display', size: 32, bold: true })).toBe('700 32px "Cormorant Garamond"')
    expect(faceCss({ face: 'sans', size: 32, bold: true })).toBe('800 32px "Outfit Heavy"')
    expect(faceCss({ face: 'slab', size: 32, bold: true })).toBe('900 32px "Roboto Slab"')
    expect(faceCss({ face: 'condensed', size: 32, bold: true })).toBe('700 32px "Oswald"')
  })

  test('italic is the real italic for Serif and Mono, a slant for the plain faces, none for the rest', () => {
    expect(faceCss({ face: 'display', size: 32, italic: true })).toBe('italic 600 32px "Cormorant Garamond"')
    expect(faceCss({ face: 'display', size: 32, bold: true, italic: true })).toBe('italic 700 32px "Cormorant Garamond"')
    expect(faceCss({ face: 'mono', size: 32, italic: true })).toBe('italic 700 32px "Space Mono"')
    expect(faceStyle({ face: 'sans', italic: true })).toMatchObject({ italicFace: false, slant: true })
    expect(faceStyle({ face: 'script', italic: true })).toMatchObject({ italicFace: false, slant: false })
  })

  test('a face with no bold or italic draws as regular, and says why', () => {
    for (const face of ['script', 'marker', 'blackletter'] as const) {
      expect(faceCss({ face, size: 32, bold: true, italic: true })).toBe(faceCss({ face, size: 32 }))
      expect(TEXT_FACE_CATALOGUE[face].styleNote).toBeTruthy()
    }
    expect(faceCss({ face: 'mono', size: 32, bold: true })).toBe(faceCss({ face: 'mono', size: 32 }))
    expect(TEXT_FACE_CATALOGUE.mono.styleNote).toMatch(/boldest/)
  })
})

describe('patches and keys', () => {
  test('a patch writes only the stored forms', () => {
    const layer: Parameters<typeof applyTextStylePatch>[0]['layer'] = {}
    applyTextStylePatch({ layer, patch: { bold: true, align: 'left' } })
    expect(layer).toEqual({ bold: true, align: 'left' })
    expect(textStylePatchChanges({ layer, patch: { bold: true, align: 'left' } })).toBe(false)
    expect(textStylePatchChanges({ layer, patch: { align: 'centre' } })).toBe(true)
    applyTextStylePatch({ layer, patch: { bold: false, align: 'centre' } })
    expect(layer).toEqual({})
  })

  test('⌘B, ⌘I and ⌘U, outside other fields and dialogs', () => {
    expect(textStyleKeyAction({ key: 'b', metaKey: true })).toBe('bold')
    expect(textStyleKeyAction({ key: 'I', ctrlKey: true })).toBe('italic')
    expect(textStyleKeyAction({ key: 'u', metaKey: true })).toBe('underline')
    expect(textStyleKeyAction({ key: 'b' })).toBeNull()
    expect(textStyleKeyAction({ key: 'b', metaKey: true, shiftKey: true })).toBeNull()
    expect(textStyleKeyAction({ key: 'b', metaKey: true, altKey: true })).toBeNull()
    const field = (selector: string | null) => ({ tagName: 'TEXTAREA', closest: (query: string) => (query === selector ? {} : null) })
    expect(textStyleKeyAction({ key: 'b', metaKey: true, target: field('[data-type-field]') })).toBe('bold')
    expect(textStyleKeyAction({ key: 'b', metaKey: true, target: field(null) })).toBeNull()
    expect(textStyleKeyAction({ key: 'b', metaKey: true, target: { tagName: 'BUTTON', closest: (query: string) => (query.includes('dialog') ? {} : null) } })).toBeNull()
  })
})
