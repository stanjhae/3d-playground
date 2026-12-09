import { describe, expect, test } from 'vitest'

import { artworkRightsConfirmed, artworkRightsKey, confirmArtworkRights } from './artwork-rights'

function memoryStore() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}

describe('artwork rights', () => {
  test('asked until confirmed, then remembered for that account only', () => {
    const storage = memoryStore()

    expect(artworkRightsConfirmed({ ownerId: 'a', storage })).toBe(false)
    confirmArtworkRights({ ownerId: 'a', storage })
    expect(artworkRightsConfirmed({ ownerId: 'a', storage })).toBe(true)
    expect(artworkRightsConfirmed({ ownerId: 'b', storage })).toBe(false)
    expect(artworkRightsConfirmed({ ownerId: null, storage })).toBe(false)
  })

  test('a guest has a key of its own', () => {
    expect(artworkRightsKey({ ownerId: null })).toBe('flv:artwork-rights:v1:guest')
  })

  test('blocked storage asks again instead of failing', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }

    expect(() => confirmArtworkRights({ ownerId: 'a', storage: blocked })).not.toThrow()
    expect(artworkRightsConfirmed({ ownerId: 'a', storage: blocked })).toBe(false)
  })
})
