import { describe, expect, test } from 'vitest'

import { ordinal, standingLabel } from './studio-standing'

describe('studio standing', () => {
  test('says a place as people do', () => {
    expect([1, 2, 3, 4, 5, 10, 11, 12, 13, 21, 22, 23, 101, 111, 112].map((rank) => ordinal({ rank }))).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '5th',
      '10th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '101st',
      '111th',
      '112th',
    ])
  })

  test('says a tie in words, not "=5" (beta audit, 10 Dec)', () => {
    expect(standingLabel({ rank: 5, tied: true })).toBe('Tied 5th')
    expect(standingLabel({ rank: 5, tied: false })).toBe('5th')
    expect(standingLabel({ rank: 1, tied: false })).toBe('1st')
  })
})
