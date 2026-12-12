import { describe, expect, test } from 'vitest'

import { saveButtonLabel, saveButtonMark } from '../components/editor/SaveButton'

describe('Save button (client photo 1)', () => {
  test('says Save, Saving… while a press waits, then Saved once it is saved', () => {
    expect(saveButtonLabel({ pressed: 'idle', status: 'saved' })).toBe('Save')
    expect(saveButtonLabel({ pressed: 'waiting', status: 'saving' })).toBe('Saving…')
    expect(saveButtonLabel({ pressed: 'done', status: 'saved' })).toBe('Saved')
    // A save that stopped never reads as saved.
    expect(saveButtonLabel({ pressed: 'done', status: 'error' })).toBe('Save')
  })

  test('on a phone, its icon says saved, saving or a problem (header overlap, 12 Dec)', () => {
    expect(saveButtonMark({ pressed: 'idle', status: 'saved' })).toBe('saved')
    expect(saveButtonMark({ pressed: 'done', status: 'saved' })).toBe('saved')
    expect(saveButtonMark({ pressed: 'waiting', status: 'saved' })).toBe('busy')
    for (const status of ['unsaved', 'saving', 'waiting-for-images'] as const) {
      expect(saveButtonMark({ pressed: 'idle', status })).toBe('busy')
    }
    // A problem shows even while a press waits on it.
    for (const status of ['offline', 'failed', 'paused', 'conflict'] as const) {
      expect(saveButtonMark({ pressed: 'waiting', status })).toBe('problem')
    }
  })
})
