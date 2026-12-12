import { describe, expect, test } from 'vitest'

import { saveButtonLabel } from '../components/editor/SaveButton'

describe('Save button (client photo 1)', () => {
  test('says Save, Saving… while a press waits, then Saved once it is saved', () => {
    expect(saveButtonLabel({ pressed: 'idle', status: 'saved' })).toBe('Save')
    expect(saveButtonLabel({ pressed: 'waiting', status: 'saving' })).toBe('Saving…')
    expect(saveButtonLabel({ pressed: 'done', status: 'saved' })).toBe('Saved')
    // A save that stopped never reads as saved.
    expect(saveButtonLabel({ pressed: 'done', status: 'error' })).toBe('Save')
  })
})
