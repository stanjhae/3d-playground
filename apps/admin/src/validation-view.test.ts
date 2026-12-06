import { describe, expect, test } from 'vitest'

import { biggestDrop, funnelRows, presetOf, presetRange, sectionPath } from './validation-view.ts'

const NOW = new Date('2026-12-06T15:00:00Z')

describe('range presets', () => {
  test('count today as one of the days', () => {
    expect(presetRange({ id: '7d', now: NOW })).toEqual({ from: '2026-11-30', to: '2026-12-06' })
    expect(presetRange({ id: '30d', now: NOW })).toEqual({ from: '2026-11-07', to: '2026-12-06' })
    expect(presetRange({ id: 'all', now: NOW })).toEqual({ from: null, to: null })
  })

  test('a range is shown as its preset when it is one', () => {
    expect(presetOf({ range: { from: '2026-11-30', to: '2026-12-06' }, now: NOW })).toBe('7d')
    expect(presetOf({ range: { from: null, to: null }, now: NOW })).toBe('all')
    expect(presetOf({ range: { from: '2026-11-01', to: '2026-12-06' }, now: NOW })).toBeNull()
  })
})

test('section paths carry only the ends that are set', () => {
  expect(sectionPath({ section: 'funnel', range: { from: null, to: null } })).toBe('/api/validation?section=funnel')
  expect(sectionPath({ section: 'wear-notes', range: { from: '2026-11-01', to: null }, csv: true })).toBe(
    '/api/validation?section=wear-notes&from=2026-11-01&format=csv',
  )
})

describe('the funnel', () => {
  const steps = [
    { step: 'signed_up', label: 'Signed up', accounts: 20, main: true },
    { step: 'created_design', label: 'Created a design', accounts: 15, main: true },
    { step: 'published', label: 'Published', accounts: 3, main: true },
    { step: 'received_vote', label: 'Got a vote', accounts: 2, main: true },
    { step: 'voted', label: 'Voted', accounts: 9, main: false },
  ]

  test('each step as a share of sign-ups and of the step before', () => {
    const { main, beside } = funnelRows(steps)
    expect(main.map((row) => [row.ofSignups, row.ofPrevious])).toEqual([
      [100, null],
      [75, 75],
      [15, 20],
      [10, 66.7],
    ])
    expect(beside).toEqual([{ ...steps[4], ofSignups: 45, ofPrevious: null }])
  })

  test('the biggest drop is the step that kept the smallest share', () => {
    expect(biggestDrop(funnelRows(steps).main)?.step).toBe('published')
    expect(biggestDrop([])).toBeNull()
  })

  test('no sign-ups: no percentages', () => {
    const { main } = funnelRows(steps.map((step) => ({ ...step, accounts: 0 })))
    expect(main.every((row) => row.ofSignups === null)).toBe(true)
    expect(biggestDrop(main)).toBeNull()
  })
})
