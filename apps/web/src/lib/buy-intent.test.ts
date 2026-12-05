import { describe, expect, it } from 'vitest'

import { buyingAnswers } from './buy-intent.ts'

const previous = { wouldWear: true, priceBand: '25_50' as const, size: 'm' as const, tags: [], note: null }

describe('buyingAnswers', () => {
  it('sends the answers as chosen when the buying questions are on', () => {
    expect(buyingAnswers({ buyIntent: true, chosen: { priceBand: 'under_25', size: null }, previous })).toEqual({
      priceBand: 'under_25',
      size: null,
    })
    expect(buyingAnswers({ buyIntent: true, chosen: { priceBand: null, size: 's' }, previous: null })).toEqual({
      priceBand: null,
      size: 's',
    })
  })

  it('asks nothing when they are off: a new answer is "no price given" and no size', () => {
    expect(buyingAnswers({ buyIntent: false, chosen: { priceBand: 'over_100', size: 'xl' }, previous: null })).toEqual({
      priceBand: 'skip',
      size: null,
    })
  })

  it('keeps what an earlier answer had when they are off, so no stored answer is rewritten', () => {
    expect(buyingAnswers({ buyIntent: false, chosen: { priceBand: null, size: null }, previous })).toEqual({
      priceBand: '25_50',
      size: 'm',
    })
  })
})
