import { describe, expect, test } from 'vitest'

import { RAIL_ENTRIES, phoneBarEntries } from '../components/editor/StudioRail'
import { type StudioEntryFlags, buildEntryFlags } from './studio-entries'
import { designOrder, nextStudioTool, type StudioToolId } from './studio-hints'

/** Every entry Next opens, pressed from Garment until it stops (Publish). */
function walkNext({ flags }: { flags: StudioEntryFlags }) {
  const visited: StudioToolId[] = ['garment']

  for (let next = nextStudioTool({ from: 'garment', flags }); next; next = nextStudioTool({ from: next, flags })) {
    visited.push(next)
    if (visited.length > 20) {
      throw new Error('Next never reached Publish')
    }
  }

  return visited
}

// Client, 19 Dec: the desktop rail had Pockets & buttons before Upload while
// Next and the phone bar had it after, so Next seemed to go back, then skip.
// Since the step bar (`studio-entries.ts`) Next passes over the advanced
// entries on purpose, and only those.
describe('one step order for the rail, the phone bar and Next', () => {
  for (const on of [true, false]) {
    test(`walking Next from Garment visits every basic bar entry once, in bar order (flags ${on ? 'on' : 'off'})`, () => {
      const flags = { patterns: on, sketch: on, trims: on }
      const bar = phoneBarEntries({ flags })
      const walked = walkNext({ flags })

      expect(bar.map((entry) => entry.id)).toEqual([...designOrder({ flags })])
      expect(walked).toEqual(bar.filter((entry) => !entry.advanced).map((entry) => entry.id))
      expect(new Set(walked).size).toBe(walked.length)
    })
  }

  test('the side rail lists the same entries in the same order', () => {
    const flags = buildEntryFlags()
    expect(RAIL_ENTRIES.map((entry) => entry.id)).toEqual(phoneBarEntries({ flags }).map((entry) => entry.id))
    expect(RAIL_ENTRIES.filter((entry) => !entry.advanced).map((entry) => entry.id)).toEqual(walkNext({ flags }))
  })
})
