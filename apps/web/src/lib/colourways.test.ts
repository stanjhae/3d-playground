import { describe, expect, test } from 'vitest'

import { applyCanonicalCommand, createCanonicalStack, undoCanonical } from './canonical-commands'
import { type CanonicalDocument, createEmptyCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { GOLDEN_DOCUMENT } from './canonical-fixtures'
import { hashCanonicalDocument } from './canonical-hash'
import {
  applyColourway,
  cleanColourwayName,
  colourwaySwatches,
  makeColourwayFirst,
  nextColourwayName,
  printColourOf,
  publicColourways,
} from './colourways'

const word = (id: string, color: `#${string}`) => ({
  id,
  kind: 'text' as const,
  visible: true,
  opacity: 1,
  x: 0.5,
  y: 0.5,
  scale: 0.1,
  rotation: 0,
  content: 'FLV',
  face: 'display' as const,
  color,
})

function design(): CanonicalDocument {
  const empty = createEmptyCanonicalDocument()
  return {
    ...empty,
    base: { kind: 'solid', color: '#f4ead4' },
    panels: {
      ...empty.panels,
      front: { layers: [word('a', '#1a1c22'), word('b', '#1a1c22'), word('c', '#c4a15a')] },
    },
    colourways: [
      { id: 'ivory', name: 'Ivory' },
      { id: 'midnight', name: 'Midnight', cloth: '#1f2a44', print: '#f4ead4' },
      { id: 'brass', name: 'Brass', cloth: '#c4a15a' },
    ],
  }
}

function issues(value: unknown) {
  const result = validateCanonicalDocument({ value })
  return result.ok ? [] : result.issues.map((issue) => `${issue.path}: ${issue.message}`)
}

describe('colourways on the document', () => {
  test('a document without colourways is valid and hashes as before', async () => {
    expect(issues(GOLDEN_DOCUMENT)).toEqual([])
    expect(await hashCanonicalDocument({ document: structuredClone(GOLDEN_DOCUMENT) })).toBe(
      await hashCanonicalDocument({ document: GOLDEN_DOCUMENT }),
    )
  })

  test('two to four colourways validate', () => {
    expect(issues(design())).toEqual([])
  })

  test('refuses one colourway, five, colours on the first and a missing cloth', () => {
    const base = design()
    expect(issues({ ...base, colourways: [base.colourways![0]] })).toEqual([
      '$.colourways: expected 2 to 4 colourways; leave out a single one',
    ])
    expect(issues({ ...base, colourways: [...base.colourways!, { id: 'd', name: 'D', cloth: '#000000' }, { id: 'e', name: 'E', cloth: '#000000' }] })).toHaveLength(1)
    expect(issues({ ...base, colourways: [{ id: 'x', name: 'X', cloth: '#000000' }, base.colourways![1]] })).toEqual([
      '$.colourways[0].cloth: unknown field',
    ])
    expect(issues({ ...base, colourways: [base.colourways![0], { id: 'y', name: 'Y' }] })).toEqual(['$.colourways[1].cloth: required'])
  })

  test('refuses bad names, colours and ids, including one shared with a layer', () => {
    const base = design()
    const second = (patch: object) => ({ ...base, colourways: [base.colourways![0], { ...base.colourways![1], ...patch }] })
    expect(issues(second({ name: ' Midnight' }))).toEqual(['$.colourways[1].name: expected 1–24 characters, trimmed'])
    expect(issues(second({ name: 'x'.repeat(25) }))).toHaveLength(1)
    expect(issues(second({ name: 'a\u0007b' }))).toHaveLength(1)
    expect(issues(second({ cloth: '#FFF' }))).toEqual(['$.colourways[1].cloth: expected lowercase #rrggbb'])
    expect(issues(second({ id: 'a' }))).toEqual(['$.colourways[1].id: duplicate id a'])
  })
})

describe('showing a colourway', () => {
  test('the print colour is the one words and marks use most', () => {
    expect(printColourOf({ document: design() })).toBe('#1a1c22')
    expect(printColourOf({ document: createEmptyCanonicalDocument() })).toBeNull()
  })

  test('swaps the cloth and the print colour, and nothing else', () => {
    const shown = applyColourway({ document: design(), colourwayId: 'midnight' })
    expect(shown.base).toEqual({ kind: 'solid', color: '#1f2a44' })
    expect(shown.panels.front!.layers.map((layer) => (layer.kind === 'text' ? layer.color : null))).toEqual([
      '#f4ead4',
      '#f4ead4',
      '#c4a15a',
    ])
    expect(issues(shown)).toEqual([])
  })

  test('a colourway without a print keeps the design’s, and a pattern keeps its second colour', () => {
    const striped: CanonicalDocument = { ...design(), base: { kind: 'stripes', colors: ['#ffffff', '#6b1d2a'], period: 0.1, angle: 0 } }
    const shown = applyColourway({ document: striped, colourwayId: 'brass' })
    expect(shown.base).toEqual({ kind: 'stripes', colors: ['#c4a15a', '#6b1d2a'], period: 0.1, angle: 0 })
    expect(shown.panels.front).toEqual(striped.panels.front)
  })

  test('the first colourway, an unknown one or none is the design itself', () => {
    const document = design()
    expect(applyColourway({ document, colourwayId: 'ivory' })).toBe(document)
    expect(applyColourway({ document, colourwayId: 'gone' })).toBe(document)
    expect(applyColourway({ document, colourwayId: null })).toBe(document)
  })

  test('swatches give every colourway its colours', () => {
    expect(colourwaySwatches({ document: design() })).toEqual([
      { id: 'ivory', name: 'Ivory', cloth: '#f4ead4', print: '#1a1c22' },
      { id: 'midnight', name: 'Midnight', cloth: '#1f2a44', print: '#f4ead4' },
      { id: 'brass', name: 'Brass', cloth: '#c4a15a', print: '#1a1c22' },
    ])
  })
})

describe('making a colourway the first', () => {
  test('redraws the design in it and every colourway still looks the same', () => {
    const before = design()
    const after = makeColourwayFirst({ document: before, colourwayId: 'midnight' })
    expect(issues(after)).toEqual([])
    expect(after.colourways!.map((entry) => entry.id)).toEqual(['midnight', 'ivory', 'brass'])
    expect(applyColourway({ document: after, colourwayId: 'midnight' }).base).toEqual({ kind: 'solid', color: '#1f2a44' })
    expect(applyColourway({ document: after, colourwayId: 'ivory' }).base).toEqual(before.base)
    expect(applyColourway({ document: after, colourwayId: 'ivory' }).panels).toEqual(before.panels)
  })

  test('as commands: one undo step each, refused for an unknown id', () => {
    const stack = createCanonicalStack({ document: design() })
    const made = applyCanonicalCommand({ stack, command: { type: 'makeColourwayFirst', colourwayId: 'brass' } })
    expect(made.ok && made.stack.document.base).toEqual({ kind: 'solid', color: '#c4a15a' })
    expect(made.ok && undoCanonical({ stack: made.stack }).document).toEqual(design())
    expect(applyCanonicalCommand({ stack, command: { type: 'makeColourwayFirst', colourwayId: 'nope' } }).ok).toBe(false)
  })

  test('setColourways with fewer than two leaves them out', () => {
    const stack = createCanonicalStack({ document: design() })
    const cleared = applyCanonicalCommand({ stack, command: { type: 'setColourways', colourways: [{ id: 'ivory', name: 'Ivory' }] } })
    expect(cleared.ok && 'colourways' in cleared.stack.document).toBe(false)
  })

  test('reorder names every colourway once', () => {
    const stack = createCanonicalStack({ document: design() })
    const moved = applyCanonicalCommand({ stack, command: { type: 'reorderColourways', order: ['ivory', 'brass', 'midnight'] } })
    expect(moved.ok && moved.stack.document.colourways!.map((entry) => entry.id)).toEqual(['ivory', 'brass', 'midnight'])
    expect(applyCanonicalCommand({ stack, command: { type: 'reorderColourways', order: ['ivory', 'brass'] } }).ok).toBe(false)
  })
})

describe('names and the public read', () => {
  test('names are cleaned and numbered', () => {
    expect(cleanColourwayName({ value: '  Night\nsky  ' })).toBe('Night sky')
    expect(nextColourwayName({ taken: ['Colourway 2'] })).toBe('Colourway 3')
  })

  test('the share page gets id, name and cloth, or nothing for anything malformed', () => {
    const document = design()
    expect(publicColourways({ base: document.base, colourways: document.colourways })).toEqual([
      { id: 'ivory', name: 'Ivory', cloth: '#f4ead4' },
      { id: 'midnight', name: 'Midnight', cloth: '#1f2a44' },
      { id: 'brass', name: 'Brass', cloth: '#c4a15a' },
    ])
    expect(publicColourways({ base: document.base, colourways: null })).toBeNull()
    expect(publicColourways({ base: document.base, colourways: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] })).toBeNull()
    expect(publicColourways({ base: document.base, colourways: [{ id: 'a', name: 'A' }, { id: 'b c', name: 'B', cloth: '#000000' }] })).toBeNull()
  })
})
