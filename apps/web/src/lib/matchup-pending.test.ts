import { describe, expect, test } from 'vitest'

import { PENDING_PICK_MS, rememberPendingPick, takePendingPick } from './matchup-pending'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    size: () => values.size,
  }
}

describe('a pick waiting for sign-in', () => {
  test('comes back once, for the same matchup', () => {
    const storage = memoryStorage()
    rememberPendingPick({ storage, slug: 'k3f9mn2p', side: 'right', now: 1000 })
    expect(takePendingPick({ storage, slug: 'k3f9mn2p', now: 2000 })).toBe('right')
    expect(takePendingPick({ storage, slug: 'k3f9mn2p', now: 3000 })).toBeNull()
  })

  test('another matchup’s tap is left for its own page', () => {
    const storage = memoryStorage()
    rememberPendingPick({ storage, slug: 'k3f9mn2p', side: 'left', now: 1000 })
    expect(takePendingPick({ storage, slug: 'abcdefgh', now: 2000 })).toBeNull()
    expect(takePendingPick({ storage, slug: 'k3f9mn2p', now: 3000 })).toBe('left')
  })

  test('an old tap is dropped, never sent', () => {
    const storage = memoryStorage()
    rememberPendingPick({ storage, slug: 'k3f9mn2p', side: 'left', now: 0 })
    expect(takePendingPick({ storage, slug: 'k3f9mn2p', now: PENDING_PICK_MS + 1 })).toBeNull()
    expect(storage.size()).toBe(0)
  })

  test('garbage or no storage is nothing waiting', () => {
    const storage = memoryStorage()
    storage.setItem('flp-matchup-pending-pick', '{not json')
    expect(takePendingPick({ storage, slug: 'k3f9mn2p' })).toBeNull()
    expect(takePendingPick({ storage: null, slug: 'k3f9mn2p' })).toBeNull()
    expect(() => rememberPendingPick({ storage: null, slug: 'k3f9mn2p', side: 'left' })).not.toThrow()
  })
})
