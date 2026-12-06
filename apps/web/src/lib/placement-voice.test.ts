import { describe, expect, test } from 'vitest'

import type { PlaceableLayer } from './layer-hit'
import { placementVoice } from './placement-voice'

const word = (patch: Partial<PlaceableLayer> = {}) =>
  ({ id: 'w', kind: 'text', content: 'ONE', panel: 'front', visible: true, x: 0.5, y: 0.5, scale: 0.3, rotation: 0, ...patch }) as PlaceableLayer

describe('placementVoice', () => {
  test('says where a moved item now sits, in the inspector’s percent', () => {
    expect(placementVoice({ layer: word({ x: 0.51 }), before: word() })).toBe('ONE: position X 51%, Y 50%.')
  })

  test('says the new width and height after a resize, a stretch included', () => {
    expect(placementVoice({ layer: word({ scale: 0.35 }), before: word() })).toBe('ONE: width 35%, height 35%.')
    expect(placementVoice({ layer: word({ scale: 0.35, scaleY: 0.2 } as Partial<PlaceableLayer>), before: word({ scale: 0.35 }) })).toBe(
      'ONE: width 35%, height 20%.',
    )
  })

  test('says the angle after a turn, and joins what changed together', () => {
    expect(placementVoice({ layer: word({ rotation: Math.PI / 12, x: 0.6 }), before: word() })).toBe(
      'ONE: position X 60%, Y 50%; turned to 15°.',
    )
  })

  test('says nothing when nothing a person would notice changed', () => {
    expect(placementVoice({ layer: word({ x: 0.5001 }), before: word() })).toBeNull()
    expect(placementVoice({ layer: word({ rotation: -0.001 }), before: word() })).toBeNull()
  })
})
