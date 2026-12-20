import { beforeEach, describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument } from '../canonical-document'
import { getCanonicalDocument, useEditorStore } from '../editor-store'
import { commitPattern } from './commit-pattern'
import { addPocket, defaultPocketPiece, moveTrim } from './trims'

describe('commitPattern: pockets on a design in Pattern mode, with the pieces sheet closed', () => {
  beforeEach(async () => {
    useEditorStore.getState().hydrateCanonical({ document: createEmptyCanonicalDocument() })
    expect(await useEditorStore.getState().enablePattern()).toBe(true)
  })

  const stored = () => getCanonicalDocument().pattern!
  const withPocket = () => {
    const added = addPocket({ pattern: stored(), pieceId: defaultPocketPiece({ pattern: stored() })! })
    if (!added.ok) throw new Error(added.message)
    return added.pattern
  }

  test('a pocket that fits is stored as one undo step', () => {
    expect(commitPattern({ next: withPocket(), what: 'Added a pocket to Front' })).toEqual({ ok: true, changed: true })
    expect(stored().trims?.pockets).toHaveLength(1)
    useEditorStore.getState().undoLast()
    expect(stored().trims?.pockets ?? []).toHaveLength(0)
  })

  test('one pushed off its piece is refused with a reason, and nothing changes', () => {
    commitPattern({ next: withPocket(), what: 'Added a pocket to Front' })
    const before = stored()
    const result = commitPattern({ next: moveTrim({ pattern: before, id: 'pocket1', dx: 900, dy: 0 }), what: 'Moved Pocket 1 900 mm' })
    expect(result.ok).toBe(false)
    expect(result.ok ? [] : result.messages.length).toBeGreaterThan(0)
    expect(stored()).toEqual(before)
  })

  test('the same pattern again is no change', () => {
    expect(commitPattern({ next: stored(), what: 'Nothing' })).toEqual({ ok: true, changed: false })
  })
})
