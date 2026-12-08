import { describe, expect, test } from 'vitest'

import { actionLabel, aiPath, changeLabel, compact, formatBytes, formatUsd, hasNextPage, pageLabel, share, summarize, userFromHash, userHash } from './insights-view.ts'

const ID = '11111111-1111-4111-8111-111111111111'

describe('insights view helpers', () => {
  test('money from millionths of a dollar', () => {
    expect(formatUsd(0)).toBe('$0.00')
    expect(formatUsd(4_600)).toBe('$0.005')
    expect(formatUsd(12_345_678)).toBe('$12.35')
  })

  test('sizes', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(104_857_600)).toBe('100.0 MB')
  })

  test('share of a cap, clamped', () => {
    expect(share(5, 20)).toBe(25)
    expect(share(30, 20)).toBe(100)
    expect(share(1, 0)).toBe(0)
  })

  test('page labels and the next page', () => {
    expect(pageLabel({ page: 1, pageSize: 50, shown: 3, total: 3, noun: ['account', 'accounts'] })).toBe('3 accounts')
    expect(pageLabel({ page: 1, pageSize: 50, shown: 1, total: 1, noun: ['account', 'accounts'] })).toBe('1 account')
    expect(pageLabel({ page: 2, pageSize: 50, shown: 50, total: 230, noun: ['account', 'accounts'] })).toBe('51–100 of 230 accounts')
    expect(pageLabel({ page: 9, pageSize: 50, shown: 0, total: 0, noun: ['design', 'designs'] })).toBe('No designs on this page')
    expect(hasNextPage({ page: 2, pageSize: 50, total: 100 })).toBe(false)
    expect(hasNextPage({ page: 2, pageSize: 50, total: 101 })).toBe(true)
  })

  test('account links in the hash', () => {
    expect(userHash(ID)).toBe(`#user/${ID}`)
    expect(userFromHash(`#user/${ID}`)).toBe(ID)
    expect(userFromHash('#user/not-an-id')).toBeNull()
    expect(userFromHash('#users')).toBeNull()
  })

  test('the AI route carries only the dates set', () => {
    expect(aiPath({ from: null, to: null })).toBe('/api/ai')
    expect(aiPath({ from: '2026-12-01', to: null })).toBe('/api/ai?from=2026-12-01')
  })

  test('action labels', () => {
    expect(actionLabel('hold_clear')).toBe('Cleared a hold')
    expect(actionLabel('something_new')).toBe('something_new')
  })
})

describe('trend tiles', () => {
  const days = (values: number[]) => values.map((value, index) => ({ day: `2026-12-${String(index + 1).padStart(2, '0')}`, value }))

  test('compact numbers', () => {
    expect(compact(1284)).toBe('1,284')
    expect(compact(12_900)).toBe('12.9K')
    expect(compact(4_200_000)).toBe('4.2M')
    expect(compact(20_000)).toBe('20K')
  })

  test('yesterday against the 7 days before it; today is left out', () => {
    const summary = summarize(days([9, 10, 10, 10, 10, 10, 10, 10, 15, 999]), (day) => day.value, true)
    expect(summary).toMatchObject({ yesterday: 15, average: 10, change: 0.5, direction: 'up', tone: 'good' })
    expect(summary.series).toHaveLength(10)
    expect(changeLabel(summary)).toBe('+50% vs 7-day average')
  })

  test('up is bad for refusals, and small moves are level', () => {
    expect(summarize(days([4, 4, 4, 4, 4, 4, 4, 4, 8, 0]), (day) => day.value, false).tone).toBe('bad')
    const level = summarize(days([100, 100, 100, 100, 100, 100, 100, 100, 102, 0]), (day) => day.value, true)
    expect(level).toMatchObject({ direction: 'flat', tone: 'neutral' })
    expect(changeLabel(level)).toBe('level with the 7-day average')
  })

  test('a quiet week has no percentage', () => {
    const first = summarize(days([0, 0, 0, 0, 0, 0, 0, 0, 3, 1]), (day) => day.value, true)
    expect(first.change).toBeNull()
    expect(changeLabel(first)).toBe('new against a quiet week')
    expect(changeLabel(summarize(days([0, 0, 0]), (day) => day.value, true))).toBe('none this week')
  })
})
