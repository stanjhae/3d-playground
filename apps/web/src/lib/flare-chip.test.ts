import { describe, expect, test } from 'vitest'

import { chipClass, flareChipClass } from '../components/ui/Button'

/** "Compare two" on Vote in the orange accent (client mockup, 11 Dec). */
describe('flareChipClass', () => {
  test('orange words in the darker ink that reads at AA, on a filled tint, a 44px target', () => {
    const classes = flareChipClass().split(' ')
    expect(classes).toContain('text-flv-flare-ink')
    expect(classes).toContain('bg-flv-flare/10')
    expect(classes).toContain('min-h-11')
    // Never the bright flare for words: it is 3:1 on white.
    expect(classes).not.toContain('text-flv-flare')
    expect(classes.some((name) => name.startsWith('focus-visible:outline'))).toBe(true)
  })

  test('it differs from the plain chip it replaces', () => {
    expect(flareChipClass()).not.toBe(chipClass({ selected: false }))
  })
})
