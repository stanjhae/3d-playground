import { describe, expect, test, vi } from 'vitest'

import { feedbackAvailable, onFeedbackOpen, openFeedback } from './feedback-entry'

describe('feedbackAvailable', () => {
  test('needs both the Supabase URL and the publishable key', () => {
    expect(feedbackAvailable({ env: { VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' } })).toBe(true)
    expect(feedbackAvailable({ env: { VITE_SUPABASE_URL: 'http://127.0.0.1:54321' } })).toBe(false)
    expect(feedbackAvailable({ env: { VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' } })).toBe(false)
    expect(feedbackAvailable({ env: {} })).toBe(false)
  })
})

describe('openFeedback and onFeedbackOpen', () => {
  test('a menu’s request reaches the widget with the element to return focus to', () => {
    const target = new EventTarget()
    const onOpen = vi.fn()
    const stop = onFeedbackOpen({ onOpen, target })
    const menuButton = { focus() {} } as unknown as HTMLElement

    openFeedback({ returnFocus: menuButton, target })
    expect(onOpen).toHaveBeenCalledOnce()
    expect(onOpen).toHaveBeenCalledWith({ returnFocus: menuButton })

    stop()
    openFeedback({ returnFocus: null, target })
    expect(onOpen).toHaveBeenCalledOnce()
  })
})
