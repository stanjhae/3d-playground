import { describe, expect, test } from 'vitest'

import { CREATE_STEP_IDS } from './create-steps'
import {
  ADVANCED_NOTE,
  DESIGN_TOOLS,
  PATTERNS_STEP,
  STUDIO_ENTRIES,
  activeEntry,
  advancedEntries,
  advancedStepsEntry,
  basicEntries,
  entryAccessibleName,
  nextEntry,
  studioEntries,
  studioEntry,
  type StudioEntryFlags,
  type StudioEntryId,
} from './studio-entries'

const ALL: StudioEntryFlags = { patterns: true, sketch: true, trims: true }
const NONE: StudioEntryFlags = { patterns: false, sketch: false, trims: false }
const BETA: StudioEntryFlags = { patterns: false, sketch: true, trims: true }

function walk({ flags, from = 'garment' }: { flags: StudioEntryFlags; from?: StudioEntryId }) {
  const seen: StudioEntryId[] = [from]

  for (let id = nextEntry({ from, flags }); id; id = nextEntry({ from: id, flags })) {
    seen.push(id)
  }

  return seen
}

describe('the step bar (client review, 17 Dec)', () => {
  test('one order, the same on phone and desktop', () => {
    expect(STUDIO_ENTRIES.map((entry) => entry.label)).toEqual([
      'Garment',
      'Colour & fabric',
      'Patterns',
      'Draw',
      'Text',
      'Graphics',
      'Upload',
      'Edit sketch',
      'Sewing pattern & pockets',
      'Publish',
    ])
  })

  test('keeps the four steps the address and analytics use', () => {
    expect(new Set(STUDIO_ENTRIES.map((entry) => entry.step))).toEqual(new Set(CREATE_STEP_IDS))
    // Every tool entry names a store tool; Sewing pattern & pockets opens the old trims tool.
    for (const entry of STUDIO_ENTRIES.filter((each) => each.tool)) {
      expect(DESIGN_TOOLS, entry.id).toContain(entry.tool)
      expect(entry.step, entry.id).toBe('design')
    }
    expect(studioEntry({ id: 'sewing' }).tool).toBe('trims')
  })

  test('only Edit sketch and Sewing pattern & pockets are advanced, just before Publish', () => {
    expect(advancedEntries({ flags: ALL }).map((entry) => entry.id)).toEqual(['sketch', 'sewing'])
    const ids = studioEntries({ flags: ALL }).map((entry) => entry.id)
    expect(ids.slice(-3)).toEqual(['sketch', 'sewing', 'publish'])
  })

  test('each flag hides its entry', () => {
    expect(studioEntries({ flags: NONE }).map((entry) => entry.id)).toEqual(['garment', 'cloth', 'draw', 'text', 'graphics', 'upload', 'publish'])
    expect(studioEntries({ flags: BETA }).map((entry) => entry.id)).toEqual([
      'garment',
      'cloth',
      'draw',
      'text',
      'graphics',
      'upload',
      'sketch',
      'sewing',
      'publish',
    ])
    expect(studioEntries({ flags: { ...NONE, trims: true } }).map((entry) => entry.id)).toContain('sewing')
    expect(studioEntries({ flags: { ...NONE, trims: true } }).map((entry) => entry.id)).not.toContain('sketch')
  })

  test('Patterns is on, a basic step between Colour & fabric and Draw (client, 19 Dec)', () => {
    expect(PATTERNS_STEP).toBe(true)
    const ids = studioEntries().map((entry) => entry.id)
    expect(ids.slice(1, 4)).toEqual(['cloth', 'patterns', 'draw'])
    expect(nextEntry({ from: 'cloth' })).toBe('patterns')
  })
})

describe('Next', () => {
  test('walks the basic entries only, with every flag on', () => {
    expect(walk({ flags: ALL })).toEqual(['garment', 'cloth', 'patterns', 'draw', 'text', 'graphics', 'upload', 'publish'])
    expect(walk({ flags: ALL })).toEqual(basicEntries({ flags: ALL }).map((entry) => entry.id))
  })

  test('walks the basic entries only, with every flag off', () => {
    expect(walk({ flags: NONE })).toEqual(['garment', 'cloth', 'draw', 'text', 'graphics', 'upload', 'publish'])
  })

  test('walks the basic entries only, as on beta (sketch and trims on, Patterns hidden)', () => {
    expect(walk({ flags: BETA })).toEqual(['garment', 'cloth', 'draw', 'text', 'graphics', 'upload', 'publish'])
  })

  test('goes from Upload to Publish, and offers Advanced steps there when the build has any', () => {
    expect(nextEntry({ from: 'upload', flags: BETA })).toBe('publish')
    expect(advancedStepsEntry({ from: 'upload', flags: BETA })).toBe('sketch')
    expect(advancedStepsEntry({ from: 'upload', flags: { ...NONE, trims: true } })).toBe('sewing')
    expect(advancedStepsEntry({ from: 'upload', flags: NONE })).toBeNull()
    // Only on the last basic entry before Publish.
    expect(advancedStepsEntry({ from: 'graphics', flags: BETA })).toBeNull()
    expect(advancedStepsEntry({ from: 'publish', flags: BETA })).toBeNull()
    expect(advancedStepsEntry({ from: 'sketch', flags: BETA })).toBeNull()
  })

  test('from an advanced entry goes through the rest of them, then Publish', () => {
    expect(walk({ flags: BETA, from: 'sketch' })).toEqual(['sketch', 'sewing', 'publish'])
    expect(walk({ flags: { ...NONE, trims: true }, from: 'sewing' })).toEqual(['sewing', 'publish'])
  })

  test('an entry the build hides goes on as from the one before it (an old link)', () => {
    expect(nextEntry({ from: 'sewing', flags: NONE })).toBe('publish')
    expect(nextEntry({ from: 'patterns', flags: BETA })).toBe('draw')
  })
})

describe('the open entry', () => {
  test('is found by step, and on the design step by tool', () => {
    expect(activeEntry({ step: 'select', tool: 'text', flags: ALL }).id).toBe('garment')
    expect(activeEntry({ step: 'color', tool: 'text', flags: ALL }).id).toBe('cloth')
    expect(activeEntry({ step: 'design', tool: 'text', flags: ALL }).id).toBe('text')
    expect(activeEntry({ step: 'design', tool: 'trims', flags: ALL }).id).toBe('sewing')
    expect(activeEntry({ step: 'design', tool: 'sketch', flags: ALL }).id).toBe('sketch')
    expect(activeEntry({ step: 'share', tool: 'draw', flags: ALL }).id).toBe('publish')
  })

  test('a tool this build hides falls back to the first tool shown', () => {
    expect(activeEntry({ step: 'design', tool: 'trims', flags: NONE }).id).toBe('draw')
  })
})

describe('advanced panels', () => {
  test('say "advanced" in their name and the one line', () => {
    expect(entryAccessibleName({ entry: studioEntry({ id: 'sketch' }) })).toBe('Edit sketch, advanced')
    expect(entryAccessibleName({ entry: studioEntry({ id: 'sewing' }) })).toBe('Sewing pattern & pockets, advanced')
    expect(entryAccessibleName({ entry: studioEntry({ id: 'draw' }) })).toBe('Draw')
    expect(ADVANCED_NOTE).toBe('For experienced designers. You can skip this step.')
  })
})
