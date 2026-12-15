import { beforeEach, describe, expect, test } from 'vitest'

import { requestGarmentAction, takeGarmentAction, useGarmentAction } from './garment-actions'

describe('the Garment step’s Edit sketch and Pattern buttons (15 Dec)', () => {
  beforeEach(() => useGarmentAction.setState({ pending: null }))

  test('an ask is taken once, by the entry point it is for', () => {
    requestGarmentAction({ action: 'pattern' })
    expect(takeGarmentAction({ action: 'sketch' })).toBe(false)
    expect(takeGarmentAction({ action: 'pattern' })).toBe(true)
    expect(takeGarmentAction({ action: 'pattern' })).toBe(false)
  })

  test('a later ask replaces one not yet taken', () => {
    requestGarmentAction({ action: 'pattern' })
    requestGarmentAction({ action: 'sketch' })
    expect(takeGarmentAction({ action: 'pattern' })).toBe(false)
    expect(takeGarmentAction({ action: 'sketch' })).toBe(true)
  })
})
