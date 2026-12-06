import { describe, expect, it } from 'vitest'

import { avatarFigure } from './avatar-figure'
import { AVATAR_PRESETS } from './avatars'

const byId = (id: string) => AVATAR_PRESETS.find((avatar) => avatar.id === id)!

describe('avatarFigure', () => {
  it('draws every preset as a different figure', () => {
    const drawn = new Set(AVATAR_PRESETS.map((avatar) => avatarFigure({ avatar }).body))
    expect(drawn.size).toBe(AVATAR_PRESETS.length)
  })

  it('gives a woman’s figure long hair, and a man’s or the house figure none', () => {
    expect(avatarFigure({ avatar: byId('atelier-soft') }).hair).not.toBeNull()
    expect(avatarFigure({ avatar: byId('atelier-tall') }).hair).toBeNull()
    expect(avatarFigure({ avatar: byId('atelier-house') }).hair).toBeNull()
  })

  it('stands a taller preset taller, inside the box', () => {
    const tall = avatarFigure({ avatar: byId('atelier-tall') }).head
    const compact = avatarFigure({ avatar: byId('atelier-compact') }).head
    expect(tall.cy).toBeLessThan(compact.cy)
    expect(tall.cy - tall.r).toBeGreaterThanOrEqual(0)
  })
})
