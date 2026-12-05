import { describe, expect, it } from 'vitest'

import { COMPARE_PROMO_KEY, comparePromoDismissed, rememberComparePromoDismissed } from './compare-promo.ts'

function memoryStore() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    values,
  }
}

describe('compare promo dismissal', () => {
  it('shows until dismissed, then stays dismissed', () => {
    const store = memoryStore()
    expect(comparePromoDismissed({ store })).toBe(false)
    rememberComparePromoDismissed({ store })
    expect(store.values.get(COMPARE_PROMO_KEY)).toBe('1')
    expect(comparePromoDismissed({ store })).toBe(true)
  })

  it('survives storage that throws', () => {
    const store = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(comparePromoDismissed({ store })).toBe(false)
    expect(() => rememberComparePromoDismissed({ store })).not.toThrow()
  })
})
