import { describe, expect, test } from 'vitest'

import { RAIL_ENTRIES, phoneBarEntries } from '../components/editor/StudioRail'
import { TRIMS } from './studio-flags'
import { designOrder, nextStudioTool, type StudioToolId } from './studio-hints'

/** Every entry Next opens, pressed from Garment until it stops (Publish). */
function walkNext({ trims }: { trims: boolean }) {
  const visited: StudioToolId[] = ['garment']

  for (let next = nextStudioTool({ from: 'garment', trims }); next; next = nextStudioTool({ from: next, trims })) {
    visited.push(next)
    if (visited.length > 20) {
      throw new Error('Next never reached Publish')
    }
  }

  return visited
}

// Client, 19 Dec: the desktop rail had Pockets & buttons before Upload while
// Next and the phone bar had it after, so Next seemed to go back, then skip.
describe('one step order for the rail, the phone bar and Next', () => {
  for (const trims of [true, false]) {
    test(`walking Next from Garment visits every bar entry once, in bar order (trims ${trims ? 'on' : 'off'})`, () => {
      const bar = phoneBarEntries({ trims }).map((entry) => entry.id)
      const walked = walkNext({ trims })

      expect(walked).toEqual(bar)
      expect(new Set(walked).size).toBe(walked.length)
      expect(walked).toEqual([...designOrder({ trims })])
    })
  }

  test('the bar reads Garment, Colour & fabric, Draw, Text, Graphics, Upload, Pockets & buttons, Publish', () => {
    expect(phoneBarEntries({ trims: true }).map((entry) => entry.label)).toEqual([
      'Garment',
      'Colour & fabric',
      'Draw',
      'Text',
      'Graphics',
      'Upload',
      'Pockets & buttons',
      'Publish',
    ])
  })

  test('the side rail lists the same entries in the same order', () => {
    expect(RAIL_ENTRIES.map((entry) => entry.id)).toEqual(phoneBarEntries({ trims: TRIMS }).map((entry) => entry.id))
    expect(RAIL_ENTRIES.map((entry) => entry.id)).toEqual(walkNext({ trims: TRIMS }))
  })
})
