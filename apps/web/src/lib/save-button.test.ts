import { describe, expect, test } from 'vitest'

import { guestSaveLabel, saveButtonLabel, saveButtonMark } from '../components/editor/SaveButton'

describe('Save state chip (client review, 21 Dec)', () => {
  test('says Saved, Saving…, Offline or Not saved, the same on a phone and a desk', () => {
    expect(saveButtonLabel({ pressed: 'idle', status: 'saved' })).toBe('Saved')
    expect(saveButtonLabel({ pressed: 'done', status: 'saved' })).toBe('Saved')
    expect(saveButtonLabel({ pressed: 'waiting', status: 'saved' })).toBe('Saving…')
    for (const status of ['unsaved', 'saving', 'waiting-for-images'] as const) {
      expect(saveButtonLabel({ pressed: 'idle', status })).toBe('Saving…')
    }
    // Offline and a save that stopped are told apart, and never read as saved.
    expect(saveButtonLabel({ pressed: 'done', status: 'offline' })).toBe('Offline')
    for (const status of ['failed', 'paused', 'conflict'] as const) {
      expect(saveButtonLabel({ pressed: 'waiting', status })).toBe('Not saved')
    }
  })

  test('its icon says saved, saving, offline or a problem', () => {
    expect(saveButtonMark({ pressed: 'idle', status: 'saved' })).toBe('saved')
    expect(saveButtonMark({ pressed: 'waiting', status: 'saved' })).toBe('busy')
    expect(saveButtonMark({ pressed: 'idle', status: 'saving' })).toBe('busy')
    expect(saveButtonMark({ pressed: 'waiting', status: 'offline' })).toBe('offline')
    for (const status of ['failed', 'paused', 'conflict'] as const) {
      expect(saveButtonMark({ pressed: 'waiting', status })).toBe('problem')
    }
  })

  test('a guest draft says Saved once it is written, and Not saved if the browser refused it', () => {
    expect(guestSaveLabel({ status: 'idle' })).toBe('Saved')
    expect(guestSaveLabel({ status: 'saving' })).toBe('Saving…')
    expect(guestSaveLabel({ status: 'saved' })).toBe('Saved')
    expect(guestSaveLabel({ status: 'failed' })).toBe('Not saved')
  })
})
