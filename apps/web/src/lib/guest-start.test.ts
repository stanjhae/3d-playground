import { describe, expect, it, vi } from 'vitest'

import { createEmptyCanonicalDocument } from './canonical-document'
import type { EditorDraft } from './design-draft'
import { getCanonicalDocument, useEditorStore } from './editor-store'
import { GUEST_START_SEARCH, draftHasWork, guestDraftHasWork, startGuestDesign } from './guest-start'
import { templateForGarment } from './template-manifest'

function blankDraft({ garmentId }: { garmentId: 'tee' | 'hoodie' }): EditorDraft {
  const canonical = createEmptyCanonicalDocument({ templateId: templateForGarment({ garmentId })!.id })
  return { garmentId, document: useEditorStore.getState().document, canonical }
}

describe('a guest starts on the garment tiles', () => {
  it('a blank draft is nothing to keep; a coloured one is', () => {
    const blank = blankDraft({ garmentId: 'tee' })
    expect(draftHasWork({ draft: null })).toBe(false)
    expect(draftHasWork({ draft: blank })).toBe(false)

    const coloured = { ...blank, canonical: { ...blank.canonical!, base: { ...blank.canonical!.base, color: '#123456' } } } as EditorDraft
    expect(draftHasWork({ draft: coloured })).toBe(true)
  })

  it('a draft that cannot be read is treated as none, without throwing', async () => {
    expect(await guestDraftHasWork({ load: () => Promise.reject(new Error('no storage')) })).toBe(false)
    expect(await guestDraftHasWork({ load: () => Promise.resolve(null) })).toBe(false)
  })

  it('a tile makes its garment the device draft before the studio opens, on Garment', async () => {
    const order: string[] = []
    const saved: EditorDraft[] = []
    const navigate = vi.fn(() => void order.push('navigate'))

    await startGuestDesign({
      garmentId: 'hoodie',
      navigate,
      save: async (draft) => {
        order.push('save')
        saved.push(draft)
        return '{}'
      },
    })

    expect(order).toEqual(['save', 'navigate'])
    expect(saved[0]!.garmentId).toBe('hoodie')
    expect(saved[0]!.canonical?.template.id).toBe(templateForGarment({ garmentId: 'hoodie' })!.id)
    expect(getCanonicalDocument().template.id).toBe(templateForGarment({ garmentId: 'hoodie' })!.id)
    // No garment in the address: a reload opens the draft, whatever it has become.
    expect(navigate).toHaveBeenCalledWith({ to: '/create', search: GUEST_START_SEARCH })
    expect(GUEST_START_SEARCH).toEqual({ step: 'select' })
  })

  it('the studio still opens when the draft cannot be saved', async () => {
    const navigate = vi.fn()
    await startGuestDesign({ garmentId: 'tee', navigate, save: () => Promise.reject(new Error('private mode')) })
    expect(navigate).toHaveBeenCalledTimes(1)
  })
})
