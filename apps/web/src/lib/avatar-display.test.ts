import { beforeEach, describe, expect, test } from 'vitest'

import { proceduralFigureShown, styledBuild, useAvatarDisplay } from './avatar-display'
import { AVATAR_MODEL_PATHS, AVATAR_PRESETS, avatarModelPath } from './avatars'

describe('styled figure models', () => {
  test('a female build wears the female figure; male and neutral wear the male one', () => {
    expect(avatarModelPath({ build: 'female' })).toBe('/models/avatars/female.glb')
    expect(avatarModelPath({ build: 'male' })).toBe('/models/avatars/male.glb')
    expect(avatarModelPath({ build: 'neutral' })).toBe('/models/avatars/male.glb')
    expect(avatarModelPath({ build: null })).toBe(AVATAR_MODEL_PATHS.male)
    expect(styledBuild('female')).toBe('female')
    expect(styledBuild('neutral')).toBe('male')
  })

  test('every preset has a figure to load', () => {
    for (const preset of AVATAR_PRESETS) {
      expect(Object.values(AVATAR_MODEL_PATHS)).toContain(avatarModelPath({ build: preset.build }))
    }
  })
})

describe('the procedural figure as a fallback', () => {
  test('stands in while the styled figure loads, or if it failed', () => {
    expect(proceduralFigureShown({ styledReady: false, ghost: false })).toBe(true)
  })

  test('steps aside once the styled figure is ready', () => {
    expect(proceduralFigureShown({ styledReady: true, ghost: false })).toBe(false)
  })

  test('is never drawn in ghost mode', () => {
    expect(proceduralFigureShown({ styledReady: false, ghost: true })).toBe(false)
    expect(proceduralFigureShown({ styledReady: true, ghost: true })).toBe(false)
  })
})

describe('ghost display', () => {
  beforeEach(() => {
    useAvatarDisplay.setState({ display: 'figure' })
  })

  test('switches without storage (private mode, tests)', () => {
    useAvatarDisplay.getState().setDisplay('ghost')
    expect(useAvatarDisplay.getState().display).toBe('ghost')
    useAvatarDisplay.getState().setDisplay('figure')
    expect(useAvatarDisplay.getState().display).toBe('figure')
  })
})
