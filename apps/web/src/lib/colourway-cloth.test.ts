import { describe, expect, it } from 'vitest'
import type { CanonicalDocument, Color } from './canonical-document'
import { newColourwayCloth } from './colourway-cloth'

const CHOICES = ['#1a1c22', '#f3efe6', '#c8a85a', '#6b1f2a'] as Color[]

function tee({ cloth, print, colourways }: { cloth: Color; print?: Color; colourways?: CanonicalDocument['colourways'] }): CanonicalDocument {
  const layers = print ? [{ id: 'txt_1', kind: 'text', visible: true, text: 'BOLD', color: print }] : []
  return {
    schemaVersion: 2,
    template: { id: 'tee-crew-short', version: 7 },
    base: { kind: 'solid', color: cloth },
    panels: { front: { layers }, back: { layers: [] }, left: { layers: [] }, right: { layers: [] } },
    ...(colourways ? { colourways } : {}),
  } as unknown as CanonicalDocument
}

describe('newColourwayCloth', () => {
  it('skips a colour the print would vanish on', () => {
    // White tee with black words: the first unused colour, black, would hide them.
    expect(newColourwayCloth({ document: tee({ cloth: '#ffffff' as Color, print: '#1a1c22' as Color }), choices: CHOICES })).not.toBe('#1a1c22')
  })

  it('takes the first unused colour when there is no print', () => {
    expect(newColourwayCloth({ document: tee({ cloth: '#ffffff' as Color }), choices: CHOICES })).toBe('#1a1c22')
  })

  it('never repeats the design or another colourway', () => {
    const document = tee({
      cloth: '#f3efe6' as Color,
      print: '#1a1c22' as Color,
      colourways: [
        { id: 'cw_1', name: 'Original' },
        { id: 'cw_2', name: 'Gold', cloth: '#c8a85a' as Color },
      ],
    })
    expect(newColourwayCloth({ document, choices: CHOICES })).toBe('#6b1f2a')
  })
})
