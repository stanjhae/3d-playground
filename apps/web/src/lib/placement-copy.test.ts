import { describe, expect, test } from 'vitest'

import { PLACEMENT_COPY } from './placement-copy'

const all = (touch: boolean) => [
  PLACEMENT_COPY.graphicsApply({ touch }),
  PLACEMENT_COPY.trimsIntro({ touch }),
  PLACEMENT_COPY.trimPlacing({ touch }),
  PLACEMENT_COPY.trimPrompt({ kind: 'pocket', touch }),
  PLACEMENT_COPY.landingGraphicsCaption({ touch }),
  PLACEMENT_COPY.landingGraphicsHint({ touch }),
]

describe('one rule, tap to add, drag to move (client clip 4, 11 Dec)', () => {
  test('on touch nothing tells a finger to drag from the library, click, or press a key', () => {
    for (const line of all(true)) {
      expect(line).not.toMatch(/drag (it )?onto|Click|click|arrow keys|Esc/)
    }
  })

  test('on touch adding is a tap and moving is a drag', () => {
    expect(PLACEMENT_COPY.graphicsApply({ touch: true })).toBe('Tap a graphic to add it to the side you are on, then drag it to move it.')
    expect(PLACEMENT_COPY.trimPrompt({ kind: 'button', touch: true })).toBe('Tap where the button goes, on a side or on the garment.')
    expect(PLACEMENT_COPY.landingGraphicsCaption({ touch: true })).toBe('Tap one to add it to the tee')
  })

  test('with a mouse, dragging from the library stays as an extra', () => {
    expect(PLACEMENT_COPY.graphicsApply({ touch: false })).toMatch(/drag it onto the garment/)
    expect(PLACEMENT_COPY.trimPrompt({ kind: 'pocket', touch: false })).toBe('Click where the pocket goes, on a side or on the garment. Esc cancels.')
  })
})
