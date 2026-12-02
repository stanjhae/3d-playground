import './testing/procedural-tee'
import { beforeEach, describe, expect, test } from 'vitest'

import { AVATAR_PRESETS, avatarMeasurementsFor } from './avatars'
import { applyCanonicalCommand, createCanonicalStack, undoCanonical } from './canonical-commands'
import { createEmptyCanonicalDocument, readCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { hashCanonicalDocument } from './canonical-hash'
import { getCanonicalDocument, useEditorStore } from './editor-store'

/**
 * The figure a design is tried on is saved with it (beta audit, Dec 2026:
 * it was "Preview only"), so the share page can show it worn.
 */
describe('the canonical document keeps the chosen figure', () => {
  test('a document with a figure reads; one without still reads as it always did', () => {
    const plain = createEmptyCanonicalDocument()
    expect(readCanonicalDocument({ value: plain }).ok).toBe(true)
    expect(validateCanonicalDocument({ value: { ...plain, avatar: { id: 'atelier-tall' } } }).ok).toBe(true)
    // A figure a later release adds still reads (it's drawn without one here).
    expect(validateCanonicalDocument({ value: { ...plain, avatar: { id: 'atelier-new-2027' } } }).ok).toBe(true)
  })

  test('the strict reader refuses a malformed figure, with its path', () => {
    const plain = createEmptyCanonicalDocument()
    const issues = (value: unknown) => {
      const result = validateCanonicalDocument({ value: { ...plain, avatar: value } })
      return result.ok ? [] : result.issues.map((issue) => issue.path)
    }

    expect(issues('atelier-tall')).toEqual(['$.avatar'])
    expect(issues({})).toEqual(['$.avatar.id'])
    expect(issues({ id: 'Atelier Tall' })).toEqual(['$.avatar.id'])
    expect(issues({ id: 'x'.repeat(65) })).toEqual(['$.avatar.id'])
    expect(issues({ id: 'atelier-tall', height: 190 })).toEqual(['$.avatar.height'])
  })

  test('a design without a figure hashes as before; picking one changes the hash', async () => {
    const plain = createEmptyCanonicalDocument()
    const before = await hashCanonicalDocument({ document: plain })
    expect(await hashCanonicalDocument({ document: structuredClone(plain) })).toBe(before)
    expect(await hashCanonicalDocument({ document: { ...plain, avatar: { id: 'atelier-tall' } } })).not.toBe(before)
  })

  test('setAvatar sets and clears the figure, one undo step each', () => {
    const stack = createCanonicalStack({ document: createEmptyCanonicalDocument() })
    const set = applyCanonicalCommand({ stack, command: { type: 'setAvatar', avatar: { id: 'atelier-soft' } } })
    expect(set.ok && set.stack.document.avatar).toEqual({ id: 'atelier-soft' })

    const cleared = applyCanonicalCommand({ stack: set.stack, command: { type: 'setAvatar', avatar: null } })
    expect(cleared.ok && 'avatar' in cleared.stack.document).toBe(false)
    expect(undoCanonical({ stack: cleared.stack }).document.avatar).toEqual({ id: 'atelier-soft' })

    const bad = applyCanonicalCommand({ stack, command: { type: 'setAvatar', avatar: { id: 'Not An Id' } } })
    expect(bad.ok).toBe(false)
  })
})

describe('the studio saves the figure with the design', () => {
  beforeEach(() => {
    useEditorStore.getState().reset()
  })

  test('picking a figure writes it to the document, with its measurements; undo and reopening follow it', () => {
    const store = () => useEditorStore.getState()
    const soft = AVATAR_PRESETS.find((preset) => preset.id === 'atelier-soft')!
    store().setGarmentId({ garmentId: 'tee' })
    const revision = store().revision

    store().setAvatarId({ avatarId: soft.id })
    expect(getCanonicalDocument().avatar).toEqual({ id: soft.id })
    expect(store().avatarId).toBe(soft.id)
    expect(store().avatarMeasurements).toEqual({ height: soft.heightCm, chest: soft.chestCm, waist: soft.waistCm, hip: soft.hipCm, build: soft.build })
    // An edit: autosave and publishing pick it up.
    expect(store().revision).toBeGreaterThan(revision)

    store().undoLast()
    expect(getCanonicalDocument().avatar).toBeUndefined()
    expect(store().avatarId).toBeNull()

    const document = { ...createEmptyCanonicalDocument(), avatar: { id: 'atelier-broad' } }
    store().loadCanonical({ document, cloud: { designId: 'd1', headSeq: 1, title: 'Reopened' } })
    expect(store().avatarId).toBe('atelier-broad')
    expect(store().avatarMeasurements).toBe(avatarMeasurementsFor({ avatarId: 'atelier-broad' }))
  })

  test('a figure this build does not know opens as no figure, and stays in the document', () => {
    const document = { ...createEmptyCanonicalDocument(), avatar: { id: 'atelier-new-2027' } }
    useEditorStore.getState().loadCanonical({ document, cloud: { designId: 'd1', headSeq: 1, title: 'Later' } })
    expect(useEditorStore.getState().avatarId).toBeNull()
    expect(getCanonicalDocument().avatar).toEqual({ id: 'atelier-new-2027' })
  })

  test('hiding the figure for the pictures is not an edit', () => {
    const store = () => useEditorStore.getState()
    store().setGarmentId({ garmentId: 'tee' })
    store().setAvatarId({ avatarId: 'atelier-tall' })
    const revision = store().revision

    store().setAvatarHidden({ hidden: true })
    expect(store().avatarHidden).toBe(true)
    expect(store().avatarId).toBe('atelier-tall')
    store().setAvatarHidden({ hidden: false })
    expect(store().revision).toBe(revision)
    expect(getCanonicalDocument().avatar).toEqual({ id: 'atelier-tall' })
  })

  test('a preset’s measurements are the same object each time (the mannequin rebuilds only on a change)', () => {
    expect(avatarMeasurementsFor({ avatarId: 'atelier-tall' })).toBe(avatarMeasurementsFor({ avatarId: 'atelier-tall' }))
    expect(avatarMeasurementsFor({ avatarId: 'nobody' })).toBeUndefined()
    expect(avatarMeasurementsFor({ avatarId: null })).toBeUndefined()
  })
})
