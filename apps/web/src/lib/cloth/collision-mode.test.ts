import { describe, expect, test } from 'vitest'

import { collisionModeFor } from './collision-mode'

describe('which collision mode a device drapes with', () => {
  test('full on every device, phones included, until the light mode drapes faster', () => {
    expect(collisionModeFor({ cores: 8, memoryGb: 8 })).toBe('full')
    expect(collisionModeFor({})).toBe('full')
    expect(collisionModeFor({ cores: 4 })).toBe('full')
    expect(collisionModeFor({ cores: 2, memoryGb: 1 })).toBe('full')
  })

  test('the address can say which, and nothing else', () => {
    expect(collisionModeFor({ cores: 8, override: 'light' })).toBe('light')
    expect(collisionModeFor({ cores: 2, override: 'full' })).toBe('full')
    expect(collisionModeFor({ cores: 8, override: 'off' })).toBe('full')
  })
})
