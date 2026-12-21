import './testing/procedural-tee'
import { beforeEach, describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument } from './canonical-document'
import { useEditorStore } from './editor-store'
import { FIRST_CREATE_STEP } from './studio-mode'

/** Client photo 3 (11 Dec): a new design opened on Text, the tool the last design was left on. */
describe('a new design opens on Garment with no tool of the last one', () => {
  beforeEach(() => {
    useEditorStore.getState().reset()
  })

  test('a design made in My Studio opens on the Garment step', () => {
    expect(FIRST_CREATE_STEP).toBe('select')
  })

  test('opening another design lets go of the last one’s tool; reopening the same one keeps it', () => {
    const store = () => useEditorStore.getState()
    store().loadCanonical({ document: createEmptyCanonicalDocument(), cloud: { designId: 'first', headSeq: 1, title: 'First' } })
    store().setDesignTool({ designTool: 'text' })
    store().setPaintTool({ paintTool: 'eraser' })
    expect(store().designTool).toBe('text')

    // The same design again (a restore, or the head reloaded): the tool stays.
    store().loadCanonical({ document: createEmptyCanonicalDocument(), cloud: { designId: 'first', headSeq: 2, title: 'First' } })
    expect(store().designTool).toBe('text')

    store().loadCanonical({ document: createEmptyCanonicalDocument(), cloud: { designId: 'second', headSeq: 1, title: 'Second' } })
    expect(store().designTool).toBe('draw')
    expect(store().paintTool).toBe('brush')
  })

  // CI, 14 Dec: Pockets & buttons pressed during "Opening your design…" came back as Draw when it landed.
  test('a tool picked while another design opens is kept when it lands', () => {
    const store = () => useEditorStore.getState()
    store().loadCanonical({ document: createEmptyCanonicalDocument(), cloud: { designId: 'first', headSeq: 1, title: 'First' } })
    store().setDesignTool({ designTool: 'text' })

    store().beginCloudOpen({ designId: 'second' })
    expect(store().designTool).toBe('draw')
    store().setDesignTool({ designTool: 'trims' })

    store().loadCanonical({ document: createEmptyCanonicalDocument(), cloud: { designId: 'second', headSeq: 1, title: 'Second' } })
    expect(store().designTool).toBe('trims')
    expect(store().openingDesignId).toBeNull()

    // Reopening the same design (a retry) starts nothing afresh.
    store().beginCloudOpen({ designId: 'second' })
    expect(store().designTool).toBe('trims')
  })
})
