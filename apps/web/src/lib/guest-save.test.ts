import { describe, expect, test, vi } from 'vitest'

import {
  KEEP_PROMPT_AFTER,
  askToKeepGuestStorage,
  busyForPrompt,
  dismissKeepPrompt,
  isTypingTarget,
  keepPromptDismissed,
  keepPromptDue,
  noteExitAfterSignUp,
  resetGuestStorageAsk,
  saveExitPlan,
  takeExitAfterSignUp,
} from './guest-save'

function memoryStore() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}

describe('Save & exit (client review, 21 Dec)', () => {
  test('an account design saves then leaves; a fresh draft with no change just leaves', () => {
    expect(saveExitPlan({ signedIn: true, cloud: true, hasWork: true })).toBe('save-then-leave')
    expect(saveExitPlan({ signedIn: true, cloud: false, hasWork: false })).toBe('leave')
    expect(saveExitPlan({ signedIn: false, cloud: false, hasWork: false })).toBe('leave')
  })

  test('a signed-in draft with a change is made a design first; a guest with work is asked to sign up', () => {
    expect(saveExitPlan({ signedIn: true, cloud: false, hasWork: true })).toBe('create-then-leave')
    expect(saveExitPlan({ signedIn: false, cloud: false, hasWork: true })).toBe('sign-up')
  })

  test('a guest who signs up from Save & exit goes to My Studio once', () => {
    const storage = memoryStore()
    expect(takeExitAfterSignUp({ storage })).toBe(false)
    noteExitAfterSignUp({ storage })
    expect(takeExitAfterSignUp({ storage })).toBe(true)
    expect(takeExitAfterSignUp({ storage })).toBe(false)
  })
})

describe('"Keep this design: sign up"', () => {
  test('never on arrival: only for a guest, after a few real changes, with work to keep', () => {
    expect(keepPromptDue({ signedIn: false, changes: 0, hasWork: false, dismissed: false })).toBe(false)
    expect(keepPromptDue({ signedIn: false, changes: KEEP_PROMPT_AFTER - 1, hasWork: true, dismissed: false })).toBe(false)
    expect(keepPromptDue({ signedIn: false, changes: KEEP_PROMPT_AFTER, hasWork: true, dismissed: false })).toBe(true)
    expect(keepPromptDue({ signedIn: false, changes: 10, hasWork: false, dismissed: false })).toBe(false)
    expect(keepPromptDue({ signedIn: true, changes: 10, hasWork: true, dismissed: false })).toBe(false)
  })

  test('once closed, not again this visit', () => {
    const storage = memoryStore()
    expect(keepPromptDismissed({ storage })).toBe(false)
    dismissKeepPrompt({ storage })
    expect(keepPromptDismissed({ storage })).toBe(true)
    expect(keepPromptDue({ signedIn: false, changes: 10, hasWork: true, dismissed: keepPromptDismissed({ storage }) })).toBe(false)
  })

  test('waits while a stroke, a drag, a held press or typing is under way', () => {
    const idle = { drawing: false, dragging: false, pointerDown: false, typing: false }
    expect(busyForPrompt(idle)).toBe(false)
    for (const key of Object.keys(idle) as (keyof typeof idle)[]) {
      expect(busyForPrompt({ ...idle, [key]: true })).toBe(true)
    }
  })

  test('typing means a text field or an editable area, not a button or a slider', () => {
    const field = (tagName: string, type?: string) => ({ tagName, type, isContentEditable: false }) as unknown as Element
    expect(isTypingTarget(field('INPUT', 'text'))).toBe(true)
    expect(isTypingTarget(field('INPUT', 'search'))).toBe(true)
    expect(isTypingTarget(field('TEXTAREA'))).toBe(true)
    expect(isTypingTarget(field('INPUT', 'range'))).toBe(false)
    expect(isTypingTarget(field('BUTTON'))).toBe(false)
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true } as unknown as Element)).toBe(true)
    expect(isTypingTarget(null)).toBe(false)
  })
})

describe("asking the browser to keep a guest's draft", () => {
  test('asks once a page load, and never throws', async () => {
    resetGuestStorageAsk()
    const storage = { persisted: vi.fn(async () => false), persist: vi.fn(async () => true) }
    expect(await askToKeepGuestStorage({ storage })).toBe(true)
    expect(await askToKeepGuestStorage({ storage })).toBe(false)
    expect(storage.persist).toHaveBeenCalledTimes(1)

    resetGuestStorageAsk()
    const refusing = { persisted: vi.fn(async () => false), persist: vi.fn(async () => Promise.reject(new Error('no'))) }
    expect(await askToKeepGuestStorage({ storage: refusing })).toBe(false)
  })

  test('already kept: not asked again', async () => {
    resetGuestStorageAsk()
    const storage = { persisted: vi.fn(async () => true), persist: vi.fn(async () => true) }
    expect(await askToKeepGuestStorage({ storage })).toBe(true)
    expect(storage.persist).not.toHaveBeenCalled()
  })
})
