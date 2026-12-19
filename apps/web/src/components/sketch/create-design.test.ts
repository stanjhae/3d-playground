import { describe, expect, test } from 'vitest'

import { type CanonicalDocument, createEmptyCanonicalDocument, validateCanonicalDocument } from '../../lib/canonical-document'
import { layerCount } from './SketchEditor'
import { carriedDocument, layersLeftBehind } from './create-design'

/** A T-shirt with words on its front and back, in a colour of its own. */
function printedTee(): CanonicalDocument {
  const tee = createEmptyCanonicalDocument({ templateId: 'tee-crew-short' })
  const text = (id: string, content: string) => ({
    id,
    kind: 'text' as const,
    visible: true,
    opacity: 1,
    content,
    face: 'display' as const,
    color: '#c4a15a' as const,
    x: 0.5,
    y: 0.3,
    scale: 0.2,
    rotation: 0,
  })
  return {
    ...tee,
    base: { kind: 'solid', color: '#1d3557' },
    panels: { ...tee.panels, front: { layers: [text('front-words', 'FLP 26')] }, back: { layers: [text('back-words', 'BACK')] } },
  } as CanonicalDocument
}

describe('the late-edit guard (client, 18 Dec): a sketch that leaves the garment never loses prints silently', () => {
  test('a design’s prints, text and graphics are counted', () => {
    expect(layerCount(printedTee())).toBe(2)
    expect(layerCount(createEmptyCanonicalDocument({ templateId: 'tee-crew-short' }))).toBe(0)
    expect(layerCount(null)).toBe(0)
  })

  test('“Work on a copy” carries the colour and the prints onto the sides the new garment has', () => {
    const tee = printedTee()
    expect(validateCanonicalDocument({ value: tee }).ok).toBe(true)
    const dress = createEmptyCanonicalDocument({ templateId: 'dress' })
    const copy = carriedDocument({ base: dress, from: tee })

    expect(copy.template).toEqual(dress.template)
    expect(copy.base).toEqual(tee.base)
    expect(copy.panels.front!.layers.map((layer) => layer.id)).toEqual(['front-words'])
    expect(copy.panels.back!.layers.map((layer) => layer.id)).toEqual(['back-words'])
    expect(validateCanonicalDocument({ value: copy }).ok).toBe(true)
    // The design copied from is left as it was.
    expect(layerCount(tee)).toBe(2)
    expect(layersLeftBehind({ base: dress, from: tee })).toBe(0)
  })
})
